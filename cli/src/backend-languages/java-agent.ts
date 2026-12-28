// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { JUNIT_VERSION } from "./java-worker.js";
import type { BackendLanguageFile } from "./types.js";

/** Compiles and runs the agent in one Maven command, for a developer and for `--local`. */
export const JAVA_AGENT_DEV_COMMAND = "mvn compile exec:java";

const POSTGRES_DEPENDENCY = `
    <dependency>
      <groupId>org.postgresql</groupId>
      <artifactId>postgresql</artifactId>
      <version>42.7.15</version>
    </dependency>`;

const pomXml = (
  name: string,
  javaRelease: string,
  postgres: boolean,
) => `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>

  <groupId>app</groupId>
  <artifactId>${name}</artifactId>
  <version>1.0.0</version>

  <properties>
    <maven.compiler.release>${javaRelease}</maven.compiler.release>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
    <jackson.version>2.23.1</jackson.version>
    <junit.version>${JUNIT_VERSION}</junit.version>
  </properties>

  <dependencies>
    <dependency>
      <groupId>com.fasterxml.jackson.core</groupId>
      <artifactId>jackson-databind</artifactId>
      <version>\${jackson.version}</version>
    </dependency>${postgres ? POSTGRES_DEPENDENCY : ""}
    <dependency>
      <groupId>org.junit.jupiter</groupId>
      <artifactId>junit-jupiter</artifactId>
      <version>\${junit.version}</version>
      <scope>test</scope>
    </dependency>
  </dependencies>

  <build>
    <!-- The image copies the JAR by this fixed name: target/app.jar, with its libraries inside. -->
    <finalName>app</finalName>
    <plugins>
      <plugin>
        <artifactId>maven-surefire-plugin</artifactId>
        <version>3.5.4</version>
      </plugin>
      <plugin>
        <artifactId>maven-shade-plugin</artifactId>
        <version>3.6.2</version>
        <executions>
          <execution>
            <phase>package</phase>
            <goals>
              <goal>shade</goal>
            </goals>
            <configuration>
              <createDependencyReducedPom>false</createDependencyReducedPom>
              <transformers>
                <transformer implementation="org.apache.maven.plugins.shade.resource.ManifestResourceTransformer">
                  <mainClass>app.Agent</mainClass>
                </transformer>
                <!-- Keeps the database driver's service registration. -->
                <transformer implementation="org.apache.maven.plugins.shade.resource.ServicesResourceTransformer"/>
              </transformers>
              <filters>
                <filter>
                  <artifact>*:*</artifact>
                  <excludes>
                    <exclude>module-info.class</exclude>
                    <exclude>META-INF/versions/*/module-info.class</exclude>
                    <exclude>META-INF/MANIFEST.MF</exclude>
                  </excludes>
                </filter>
              </filters>
            </configuration>
          </execution>
        </executions>
      </plugin>
      <plugin>
        <groupId>org.codehaus.mojo</groupId>
        <artifactId>exec-maven-plugin</artifactId>
        <version>3.6.3</version>
        <configuration>
          <mainClass>app.Agent</mainClass>
        </configuration>
      </plugin>
    </plugins>
  </build>
</project>
`;

const agentJava = (name: string, postgres: boolean, port: number) => `package app;

import com.fasterxml.jackson.core.JacksonException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.ReentrantLock;
import java.util.regex.Pattern;

/**
 * The agent process. Contract with Flisk (see docs/agents/ai-agents.md):
 *   AGENT_DURABILITY           set by Flisk from service.json agent.durability
 *   AGENT_STATE_DIR            where files checkpoints live
 *   DATABASE_URL               the Postgres connection, for postgres durability
 *   AGENT_MAX_TURN_BODY_BYTES  max POST /turn body in bytes (default 1048576); over the limit: 413 payload_too_large
 *   PORT                       port to listen on
 * /health: the process is alive. /ready: the checkpoint store is reachable. Idle is healthy, so /health never checks it.
 * Replace the work in Turn.java; leave this contract alone.
 */
public class Agent {

    private static final String DURABILITY = "${postgres ? "postgres" : "files"}";
    private static final Pattern SESSION_ID = Pattern.compile("[A-Za-z0-9_-]{1,128}");
    private static final long DRAIN_TIMEOUT_MS = 10_000;
    private static final int SESSION_LIST_LIMIT = 500;

    private final ObjectMapper json = new ObjectMapper();
    private final Store store;
    private final int maxBodyBytes = (int) setting("AGENT_MAX_TURN_BODY_BYTES", 1_048_576);
    private final AtomicInteger inFlight = new AtomicInteger();
    private volatile boolean draining;

    // One lock per session with a turn waiting or running: turns of a session run one after another, in order.
    private record Active(ReentrantLock lock, int turns) {}

    private final Map<String, Active> active = new ConcurrentHashMap<>();

    Agent(Store store) {
        this.store = store;
    }

    public static void main(String[] args) throws IOException {
        Agent agent = new Agent(${postgres ? "PostgresStore" : "FilesStore"}.fromEnv());
        int port = (int) setting("PORT", ${port});
        // Bind beyond loopback: Traefik reaches the container over the Docker network.
        HttpServer server = agent.start(new InetSocketAddress("0.0.0.0", port));
        System.out.println("${name} agent on http://localhost:" + port + " (durability: " + DURABILITY + ")");

        // A checkpoint is kept until its session has been quiet this long; without the sweep the store only grows.
        long idle = setting("SESSION_IDLE_TIMEOUT_MS", 86_400_000);
        long every = setting("SESSION_CLEANUP_INTERVAL_MS", 3_600_000);
        ScheduledExecutorService sweeper = Executors.newSingleThreadScheduledExecutor(task -> {
            Thread thread = new Thread(task, "sweep");
            thread.setDaemon(true);
            return thread;
        });
        sweeper.scheduleWithFixedDelay(() -> agent.sweep(idle), every, every, TimeUnit.MILLISECONDS);

        // Drain on SIGTERM (flisk down, restart, docker stop): take no more turns, let running ones finish, exit 0.
        // A checkpoint is written before its turn is answered, so a drained exit loses no acknowledged turn.
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            sweeper.shutdownNow();
            agent.drain();
            server.stop(0);
            System.out.flush();
            Runtime.getRuntime().halt(0);
        }));
    }

    private static long setting(String name, long fallback) {
        try {
            long value = Long.parseLong(System.getenv(name));
            return value > 0 ? value : fallback;
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    HttpServer start(InetSocketAddress address) throws IOException {
        HttpServer server = HttpServer.create(address, 0);
        server.createContext("/", this::handle);
        server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
        server.start();
        return server;
    }

    private void drain() {
        draining = true;
        System.out.println("[agent] SIGTERM received, draining " + inFlight.get() + " in-flight request(s)");
        long deadline = System.currentTimeMillis() + DRAIN_TIMEOUT_MS;
        while (inFlight.get() > 0 && System.currentTimeMillis() < deadline) {
            try {
                Thread.sleep(100);
            } catch (InterruptedException e) {
                return;
            }
        }
    }

    // A session with a turn running is never swept, however old its checkpoint looks: the turn is about to write it.
    private void sweep(long idleMs) {
        if (draining) {
            return;
        }
        try {
            Instant idleBefore = Instant.now().minusMillis(idleMs);
            for (Store.Summary session : store.list()) {
                if (!active.containsKey(session.sessionId()) && session.lastActivity().isBefore(idleBefore)) {
                    store.delete(session.sessionId());
                }
            }
        } catch (Exception e) {
            System.err.println("[agent] idle sweep failed: " + e);
        }
    }

    private void handle(HttpExchange exchange) {
        inFlight.incrementAndGet();
        try (exchange) {
            try {
                route(exchange);
            } catch (Exception e) {
                System.err.println("[agent] request failed: " + e);
                send(exchange, 500, Map.of("error", "internal_error"));
            }
        } catch (IOException e) {
            System.err.println("[agent] could not answer: " + e);
        } finally {
            inFlight.decrementAndGet();
        }
    }

    private void route(HttpExchange exchange) throws Exception {
        String path = exchange.getRequestURI().getPath();
        String method = exchange.getRequestMethod();
        if (path.equals("/health")) {
            send(exchange, 200, ordered("status", "ok", "service", "${name}", "draining", draining));
        } else if (path.equals("/ready")) {
            boolean ok = !draining && store.ready();
            send(exchange, ok ? 200 : 503, ordered("ready", ok, "durability", DURABILITY));
        } else if (path.equals("/turn") && method.equals("POST")) {
            turn(exchange);
        } else if (path.equals("/session") && (method.equals("GET") || method.equals("DELETE"))) {
            session(exchange);
        } else if (path.equals("/sessions") && method.equals("GET")) {
            sessions(exchange);
        } else {
            send(exchange, 404, Map.of("error", "not_found"));
        }
    }

    // Session routing: the id comes from the x-session-id header, so several instances of one agent can share a route.
    private static String sessionId(HttpExchange exchange) {
        String id = exchange.getRequestHeaders().getFirst("x-session-id");
        return id != null && SESSION_ID.matcher(id).matches() ? id : null;
    }

    private void turn(HttpExchange exchange) throws Exception {
        if (draining) {
            send(exchange, 503, Map.of("error", "draining"));
            return;
        }
        String id = sessionId(exchange);
        if (id == null) {
            send(exchange, 400, Map.of("error", "x-session-id header is required (1-128 letters, digits, - or _)"));
            return;
        }
        // Read no further than one byte past the limit, so one request cannot fill the memory or the store.
        byte[] raw = exchange.getRequestBody().readNBytes(maxBodyBytes + 1);
        if (raw.length > maxBodyBytes) {
            exchange.getResponseHeaders().set("connection", "close");
            send(exchange, 413, Map.of("error", "payload_too_large"));
            return;
        }
        JsonNode body;
        try {
            body = json.readTree(raw.length == 0 ? "{}".getBytes() : raw);
        } catch (JacksonException e) {
            body = null;
        }
        if (body == null || !body.isObject()) {
            send(exchange, 400, Map.of("error", "invalid_json"));
            return;
        }
        // Only "input" is read: answer 400 instead of running a turn on an empty prompt when a client sends another field.
        JsonNode input = body.get("input");
        if (input == null || !input.isTextual() || input.asText().isEmpty()) {
            send(exchange, 400, ordered("error", "input_required", "hint", "send {\\"input\\": \\"...\\"}"));
            return;
        }

        Active session = active.compute(id, (key, old) -> old == null
                ? new Active(new ReentrantLock(true), 1)
                : new Active(old.lock(), old.turns() + 1));
        session.lock().lock();
        try {
            Store.Checkpoint checkpoint = store.find(id);
            if (checkpoint == null) {
                checkpoint = new Store.Checkpoint(id, new ArrayList<>(), new ArrayList<>());
            }
            checkpoint.messages().add(message("user", input.asText()));
            String reply = Turn.run(checkpoint, input.asText());
            checkpoint.messages().add(message("agent", reply));
            store.save(checkpoint);
            send(exchange, 200, ordered("sessionId", id, "reply", reply, "turns", checkpoint.messages().size() / 2));
        } finally {
            session.lock().unlock();
            active.computeIfPresent(id, (key, old) ->
                    old.turns() == 1 ? null : new Active(old.lock(), old.turns() - 1));
        }
    }

    private static Store.Message message(String role, String content) {
        return new Store.Message(role, content, Instant.now().truncatedTo(ChronoUnit.MILLIS).toString());
    }

    private void session(HttpExchange exchange) throws Exception {
        String id = sessionId(exchange);
        if (id == null) {
            send(exchange, 400, Map.of("error", "x-session-id header is required"));
        } else if (exchange.getRequestMethod().equals("DELETE")) {
            if (active.containsKey(id)) {
                send(exchange, 409, Map.of("error", "turn_in_flight"));
                return;
            }
            store.delete(id);
            send(exchange, 200, Map.of("deleted", id));
        } else {
            Store.Checkpoint checkpoint = store.find(id);
            if (checkpoint == null) {
                send(exchange, 404, ordered("error", "session_not_found", "sessionId", id));
                return;
            }
            exchange.getResponseHeaders().set("x-session-exists", "true");
            send(exchange, 200, ordered(
                    "sessionId", id,
                    "turns", checkpoint.messages().size() / 2,
                    "messages", checkpoint.messages(),
                    "toolCalls", checkpoint.toolCalls()));
        }
    }

    // Most recent first. status is "active" while this instance runs a turn for the session.
    private void sessions(HttpExchange exchange) throws Exception {
        List<Store.Summary> all = new ArrayList<>(store.list());
        all.sort(Comparator.comparing(Store.Summary::lastActivity).reversed());
        var rows = all.stream().limit(SESSION_LIST_LIMIT).map(s -> ordered(
                "sessionId", s.sessionId(),
                "lastActivity", s.lastActivity().truncatedTo(ChronoUnit.MILLIS).toString(),
                "checkpointBytes", s.checkpointBytes(),
                "status", active.containsKey(s.sessionId()) ? "active" : "idle")).toList();
        send(exchange, 200, ordered("sessions", rows, "total", all.size()));
    }

    private static Map<String, Object> ordered(Object... pairs) {
        Map<String, Object> map = new LinkedHashMap<>();
        for (int i = 0; i < pairs.length; i += 2) {
            map.put((String) pairs[i], pairs[i + 1]);
        }
        return map;
    }

    private void send(HttpExchange exchange, int status, Object body) throws IOException {
        byte[] bytes = json.writeValueAsBytes(body);
        exchange.getResponseHeaders().set("content-type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        exchange.getResponseBody().write(bytes);
    }
}
`;

const STORE_JAVA = `package app;

import java.time.Instant;
import java.util.List;

/** Where sessions are kept between turns. */
public interface Store {

    record ToolCall(String name, String args, String resultSummary, boolean ok, long ms) {}

    record Message(String role, String content, String at) {}

    /** toolCalls holds one list per turn, in turn order. */
    record Checkpoint(String sessionId, List<Message> messages, List<List<ToolCall>> toolCalls) {}

    /** What is stored, not what is in it, so listing never reads a whole conversation. */
    record Summary(String sessionId, Instant lastActivity, long checkpointBytes) {}

    boolean ready();

    /** The stored session, or null. */
    Checkpoint find(String sessionId) throws Exception;

    void save(Checkpoint checkpoint) throws Exception;

    void delete(String sessionId) throws Exception;

    List<Summary> list() throws Exception;
}
`;

const FILES_STORE_JAVA = `package app;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;

/**
 * One JSON checkpoint per session in AGENT_STATE_DIR (a named volume that survives flisk down), written atomically
 * (temporary file, then rename), so a kill mid-write leaves the previous checkpoint intact.
 */
public class FilesStore implements Store {

    private final ObjectMapper json = new ObjectMapper();
    private final Path dir;

    public FilesStore(Path dir) {
        this.dir = dir;
    }

    public static Store fromEnv() {
        String configured = System.getenv("AGENT_STATE_DIR");
        return new FilesStore(Path.of(configured == null || configured.isEmpty() ? ".agent-state" : configured));
    }

    private Path file(String sessionId) {
        return dir.resolve(sessionId + ".json");
    }

    @Override
    public boolean ready() {
        try {
            Files.createDirectories(dir);
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    @Override
    public Checkpoint find(String sessionId) throws IOException {
        try {
            return json.readValue(Files.readAllBytes(file(sessionId)), Checkpoint.class);
        } catch (NoSuchFileException e) {
            return null;
        }
    }

    @Override
    public void save(Checkpoint checkpoint) throws IOException {
        Files.createDirectories(dir);
        Path temporary = dir.resolve(checkpoint.sessionId() + ".json." + ProcessHandle.current().pid() + ".tmp");
        Files.write(temporary, json.writeValueAsBytes(checkpoint));
        Files.move(temporary, file(checkpoint.sessionId()), StandardCopyOption.ATOMIC_MOVE);
    }

    @Override
    public void delete(String sessionId) throws IOException {
        Files.deleteIfExists(file(sessionId));
    }

    @Override
    public List<Summary> list() throws IOException {
        List<Summary> sessions = new ArrayList<>();
        if (!Files.isDirectory(dir)) {
            return sessions;
        }
        // Only finished checkpoints: an in-progress write is still a .tmp file.
        try (var entries = Files.newDirectoryStream(dir, "*.json")) {
            for (Path entry : entries) {
                String name = entry.getFileName().toString();
                try {
                    sessions.add(new Summary(
                            name.substring(0, name.length() - ".json".length()),
                            Files.getLastModifiedTime(entry).toInstant(),
                            Files.size(entry)));
                } catch (NoSuchFileException e) {
                    // Removed between the directory read and the look at it.
                }
            }
        }
        return sessions;
    }
}
`;

const POSTGRES_STORE_JAVA = `package app;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.Properties;

/** One row per session in flisk_agent_sessions, the table the Bun agent uses. DATABASE_URL is injected by Flisk. */
public class PostgresStore implements Store {

    private final ObjectMapper json = new ObjectMapper();
    private final String url;
    private final Properties properties = new Properties();
    private Connection connection;

    /** Takes the postgresql://user:password@host:port/database form of DATABASE_URL. */
    public PostgresStore(String databaseUrl) {
        url = jdbcUrl(databaseUrl);
        String authority = URI.create(databaseUrl).getRawAuthority();
        int at = authority.lastIndexOf('@');
        if (at >= 0) {
            String[] user = authority.substring(0, at).split(":", 2);
            properties.setProperty("user", decode(user[0]));
            if (user.length > 1) {
                properties.setProperty("password", decode(user[1]));
            }
        }
        properties.setProperty("connectTimeout", "5");
    }

    // Read from the authority, not URI.getHost(): that returns null for a Docker host name with an underscore.
    static String jdbcUrl(String databaseUrl) {
        URI uri = URI.create(databaseUrl);
        String authority = uri.getRawAuthority();
        String address = authority.substring(authority.lastIndexOf('@') + 1);
        if (!address.matches(".*:\\\\d+")) {
            address += ":5432";
        }
        String query = uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery();
        return "jdbc:postgresql://" + address + uri.getRawPath() + query;
    }

    public static Store fromEnv() {
        String configured = System.getenv("DATABASE_URL");
        return new PostgresStore(configured == null || configured.isEmpty()
                ? "postgresql://postgres:postgres@localhost:5432/postgres"
                : configured);
    }

    private static String decode(String value) {
        return URLDecoder.decode(value.replace("+", "%2B"), StandardCharsets.UTF_8);
    }

    // One connection, used by one request at a time (every method is synchronized). Add a pool when turns queue on it.
    private Connection connection() throws SQLException {
        if (connection != null && connection.isValid(2)) {
            return connection;
        }
        Connection opened = DriverManager.getConnection(url, properties);
        try (Statement statement = opened.createStatement()) {
            statement.execute("""
                    CREATE TABLE IF NOT EXISTS flisk_agent_sessions (
                      session_id VARCHAR(128) PRIMARY KEY,
                      messages JSONB NOT NULL DEFAULT '[]'::jsonb,
                      tool_calls JSONB NOT NULL DEFAULT '[]'::jsonb,
                      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    )""");
            // A table made by an earlier agent may lack the column.
            statement.execute("ALTER TABLE flisk_agent_sessions "
                    + "ADD COLUMN IF NOT EXISTS tool_calls JSONB NOT NULL DEFAULT '[]'::jsonb");
        }
        connection = opened;
        return opened;
    }

    @Override
    public synchronized boolean ready() {
        try (Statement statement = connection().createStatement()) {
            statement.execute("SELECT 1");
            return true;
        } catch (SQLException e) {
            return false;
        }
    }

    @Override
    public synchronized Checkpoint find(String sessionId) throws Exception {
        try (PreparedStatement statement = connection()
                .prepareStatement("SELECT messages, tool_calls FROM flisk_agent_sessions WHERE session_id = ?")) {
            statement.setString(1, sessionId);
            try (ResultSet row = statement.executeQuery()) {
                if (!row.next()) {
                    return null;
                }
                return new Checkpoint(
                        sessionId,
                        json.readValue(row.getString(1), new TypeReference<List<Message>>() {}),
                        json.readValue(row.getString(2), new TypeReference<List<List<ToolCall>>>() {}));
            }
        }
    }

    @Override
    public synchronized void save(Checkpoint checkpoint) throws Exception {
        try (PreparedStatement statement = connection().prepareStatement("""
                INSERT INTO flisk_agent_sessions (session_id, messages, tool_calls, updated_at)
                VALUES (?, ?::jsonb, ?::jsonb, NOW())
                ON CONFLICT (session_id) DO UPDATE
                SET messages = EXCLUDED.messages, tool_calls = EXCLUDED.tool_calls, updated_at = NOW()""")) {
            statement.setString(1, checkpoint.sessionId());
            statement.setString(2, json.writeValueAsString(checkpoint.messages()));
            statement.setString(3, json.writeValueAsString(checkpoint.toolCalls()));
            statement.executeUpdate();
        }
    }

    @Override
    public synchronized void delete(String sessionId) throws SQLException {
        try (PreparedStatement statement =
                connection().prepareStatement("DELETE FROM flisk_agent_sessions WHERE session_id = ?")) {
            statement.setString(1, sessionId);
            statement.executeUpdate();
        }
    }

    @Override
    public synchronized List<Summary> list() throws SQLException {
        List<Summary> sessions = new ArrayList<>();
        try (Statement statement = connection().createStatement();
                ResultSet row = statement.executeQuery("SELECT session_id, updated_at, "
                        + "octet_length(messages::text || tool_calls::text) FROM flisk_agent_sessions")) {
            while (row.next()) {
                sessions.add(new Summary(row.getString(1), row.getTimestamp(2).toInstant(), row.getLong(3)));
            }
        }
        return sessions;
    }
}
`;

const TURN_JAVA = `package app;

import java.util.ArrayList;
import java.util.List;

public final class Turn {

    private Turn() {}

    // Replace this with the agent's work: call your model, record every tool with record, and return the reply.
    // Keep it a function of the checkpoint so a resumed session continues from what was saved.
    static String run(Store.Checkpoint checkpoint, String input) throws Exception {
        long started = System.currentTimeMillis();
        // The placeholder tool shows the shape flisk agent sessions --session-id prints; replace it with real tool calls.
        record(checkpoint, "echo", input, "echoed " + input, true, System.currentTimeMillis() - started);
        // The caller has already appended this turn's user message, so the turn number is half the count, rounded up.
        return "received " + input + " (turn " + (checkpoint.messages().size() + 1) / 2 + ")";
    }

    /** Attaches the record of one tool call to the turn being answered. */
    static void record(Store.Checkpoint checkpoint, String name, String args, String result, boolean ok, long ms) {
        int turn = Math.max(0, (checkpoint.messages().size() + 1) / 2 - 1);
        List<List<Store.ToolCall>> calls = checkpoint.toolCalls();
        while (calls.size() <= turn) {
            calls.add(new ArrayList<>());
        }
        calls.get(turn).add(new Store.ToolCall(name, preview(args), preview(result), ok, ms));
    }

    private static String preview(String text) {
        if (text.length() <= 200) {
            return text;
        }
        // Never between the two halves of an emoji: half a character cannot be written as UTF-8.
        int end = Character.isHighSurrogate(text.charAt(196)) ? 196 : 197;
        return text.substring(0, end) + "...";
    }
}
`;

const AGENT_TEST_JAVA = `package app;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Path;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class AgentTest {

    @TempDir
    Path state;

    private HttpServer server;

    // The contract is the same whatever keeps the sessions, so the test keeps them in a temporary folder.
    @BeforeEach
    void start() throws Exception {
        server = new Agent(new FilesStore(state)).start(new InetSocketAddress("127.0.0.1", 0));
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private HttpResponse<String> call(String method, String path, String session, String body) throws Exception {
        var request = HttpRequest.newBuilder(
                        URI.create("http://127.0.0.1:" + server.getAddress().getPort() + path))
                .method(method, HttpRequest.BodyPublishers.ofString(body));
        if (session != null) {
            request.header("x-session-id", session);
        }
        return HttpClient.newHttpClient().send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void aTurnIsCheckpointedAndReadBack() throws Exception {
        assertTrue(call("POST", "/turn", "s1", "{\\"input\\":\\"hello\\"}").body().contains("received hello (turn 1)"));
        assertTrue(call("POST", "/turn", "s1", "{\\"input\\":\\"again\\"}").body().contains("received again (turn 2)"));
        assertTrue(call("GET", "/session", "s1", "").body().contains("\\"turns\\":2"));
        assertTrue(call("GET", "/sessions", null, "").body().contains("\\"total\\":1"));
        assertEquals(200, call("DELETE", "/session", "s1", "").statusCode());
        assertEquals(404, call("GET", "/session", "s1", "").statusCode());
    }

    @Test
    void aLongInputWithEmojiIsStillSaved() throws Exception {
        String input = "a".repeat(196) + Character.toString(0x1F600).repeat(10);
        assertEquals(200, call("POST", "/turn", "s2", "{\\"input\\":\\"" + input + "\\"}").statusCode());
    }

    @Test
    void refusesWhatItCannotRun() throws Exception {
        assertEquals(400, call("POST", "/turn", null, "{\\"input\\":\\"hello\\"}").statusCode());
        assertEquals(400, call("POST", "/turn", "s1", "not json").statusCode());
        assertEquals(400, call("POST", "/turn", "s1", "{\\"prompt\\":\\"hello\\"}").statusCode());
        assertEquals(404, call("GET", "/nothing", null, "").statusCode());
    }

    @Test
    void healthAndReadyAnswer() throws Exception {
        assertEquals(200, call("GET", "/health", null, "").statusCode());
        assertEquals(200, call("GET", "/ready", null, "").statusCode());
    }
}
`;

const POSTGRES_TEST_JAVA = `package app;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

class PostgresStoreTest {

    @Test
    void readsTheDatabaseUrlFlisktInjects() {
        // Docker host names may hold underscores, which java.net.URI does not accept as a host.
        assertEquals(
                "jdbc:postgresql://my_app_postgres:5432/my_app_shop",
                PostgresStore.jdbcUrl("postgresql://user:secret@my_app_postgres:5432/my_app_shop"));
        assertEquals("jdbc:postgresql://db:5432/app", PostgresStore.jdbcUrl("postgresql://db/app"));
    }
}
`;

/**
 * `--type agent --language java`: the Bun custom runtime's process contract (health, readiness, session checkpoints,
 * a body limit, a SIGTERM drain) on the JDK's own HTTP server, with no agent framework and no model SDK.
 */
export function createJavaAgentFiles(
  name: string,
  javaRelease: string,
  options: { durability?: "files" | "postgres"; port?: number } = {},
): BackendLanguageFile[] {
  const postgres = options.durability === "postgres";
  const source = (path: string, content: string, description: string): BackendLanguageFile => ({
    filename: path,
    content,
    description,
    emoji: "💻",
  });
  return [
    {
      ...source("pom.xml", pomXml(name, javaRelease, postgres), "Generating pom.xml"),
      emoji: "📦",
    },
    source(
      "src/main/java/app/Agent.java",
      agentJava(name, postgres, options.port ?? 3000),
      "Generating the agent",
    ),
    source("src/main/java/app/Turn.java", TURN_JAVA, "Generating the turn to replace"),
    source("src/main/java/app/Store.java", STORE_JAVA, "Generating the session store"),
    source("src/main/java/app/FilesStore.java", FILES_STORE_JAVA, "Generating the files store"),
    ...(postgres
      ? [
          source(
            "src/main/java/app/PostgresStore.java",
            POSTGRES_STORE_JAVA,
            "Generating the Postgres store",
          ),
        ]
      : []),
    {
      ...source("src/test/java/app/AgentTest.java", AGENT_TEST_JAVA, "Generating contract test"),
      emoji: "🧪",
    },
    ...(postgres
      ? [
          source(
            "src/test/java/app/PostgresStoreTest.java",
            POSTGRES_TEST_JAVA,
            "Generating database URL test",
          ),
        ]
      : []),
  ];
}
