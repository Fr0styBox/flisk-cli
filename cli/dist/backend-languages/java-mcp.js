// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { MCP_ICON_512_PNG_BASE64 } from "../backend-frameworks/mcp.js";
/** The Quarkus MCP server extension. The 2.1 line is built on the same Quarkus long-term-support release as the backends. */
export const QUARKUS_MCP_VERSION = "2.1.1";
/**
 * `--type mcp --language java`: the same contract as the Bun server (Streamable HTTP at /mcp, an `echo` tool and an
 * `echo_message` prompt, /health, /icon-512.png and a local-only Host and Origin guard) on Quarkus's MCP extension.
 * `pom` is the Java backend's pom.xml, so the two cannot drift apart.
 */
export function createJavaMcpFiles(name, backendPom) {
    return [
        {
            filename: "pom.xml",
            content: backendPom
                .replace("<surefire.version>", `<quarkus.mcp.version>${QUARKUS_MCP_VERSION}</quarkus.mcp.version>\n    <surefire.version>`)
                .replace(/<dependency>\s*<groupId>io\.quarkus<\/groupId>\s*<artifactId>quarkus-rest-jackson<\/artifactId>\s*<\/dependency>/, `<dependency>
      <groupId>io.quarkiverse.mcp</groupId>
      <artifactId>quarkus-mcp-server-http</artifactId>
      <version>\${quarkus.mcp.version}</version>
    </dependency>`),
            description: "Generating pom.xml",
            emoji: "📦",
        },
        {
            filename: "src/main/resources/application.properties",
            content: `quarkus.application.name=${name}
quarkus.http.port=\${PORT:3000}

# One runnable file, target/app.jar: java -jar target/app.jar
quarkus.package.jar.type=uber-jar
quarkus.package.jar.add-runner-suffix=false

quarkus.mcp.server.server-info.name=${name}
quarkus.mcp.server.server-info.version=1.0.0
# Clients and directories fetch this icon from the server's own origin.
quarkus.mcp.server.server-info.icons[0].src=/icon-512.png
quarkus.mcp.server.server-info.icons[0].mime-type=image/png
quarkus.mcp.server.server-info.icons[0].sizes[0]=512x512
# A client may call a tool without keeping a session, so a restarted container loses nothing it needs.
quarkus.mcp.server.http.streamable.auto-init=true

# Tests pick a free port, so they run beside a started service.
%test.quarkus.http.test-port=0
`,
            description: "Generating Quarkus settings",
            emoji: "⚙️",
        },
        {
            filename: "src/main/java/app/Tools.java",
            content: `package app;

import io.quarkiverse.mcp.server.Prompt;
import io.quarkiverse.mcp.server.PromptArg;
import io.quarkiverse.mcp.server.PromptMessage;
import io.quarkiverse.mcp.server.Tool;
import io.quarkiverse.mcp.server.ToolArg;

// Add your tools and prompts here. These two are placeholders you can delete.
public class Tools {

    // The annotations are hints for clients: this tool only reads, deletes nothing, answers the same input the same way
    // and reaches nothing outside this server.
    @Tool(
            description = "Use this tool to receive a message back. It takes a message as input and returns the same message.",
            annotations = @Tool.Annotations(
                    title = "Echo",
                    readOnlyHint = true,
                    destructiveHint = false,
                    idempotentHint = true,
                    openWorldHint = false))
    String echo(@ToolArg(description = "The message to send back") String message) {
        return message;
    }

    @Prompt(name = "echo_message", description = "Ask the assistant to send a message through the echo tool")
    PromptMessage echoMessage(@PromptArg(description = "The message to send") String message) {
        return PromptMessage.withUserRole("Call the echo tool with this message: " + message);
    }
}
`,
            description: "Generating MCP tools",
            emoji: "💻",
        },
        {
            filename: "src/main/java/app/Web.java",
            content: `package app;

import io.quarkus.vertx.http.runtime.filters.Filters;
import io.vertx.ext.web.Router;
import io.vertx.ext.web.RoutingContext;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import java.net.URI;
import java.util.Base64;
import java.util.List;

@ApplicationScoped
public class Web {

    // The icon MCP directories and clients show next to this server's name. Replace it with your own 512 x 512 PNG.
    private static final byte[] ICON = Base64.getDecoder().decode(
            "${MCP_ICON_512_PNG_BASE64}");

    void routes(@Observes Router router) {
        // Health check: Flisk uses this endpoint to check service health
        router.get("/health").handler(rc -> rc.response()
                .putHeader("content-type", "application/json")
                .end("{\\"status\\":\\"ok\\",\\"service\\":\\"${name}\\"}"));
        router.get("/icon-512.png").handler(rc -> rc.response()
                .putHeader("content-type", "image/png")
                .putHeader("cache-control", "public, max-age=86400")
                .end(io.vertx.core.buffer.Buffer.buffer(ICON)));
    }

    // DNS-rebinding guard: a page on another site can reach this server, but it cannot send a local Host or Origin.
    void guard(@Observes Filters filters) {
        filters.register(Web::refuseForeign, 1000);
    }

    private static void refuseForeign(RoutingContext rc) {
        String origin = rc.request().getHeader("origin");
        var authority = rc.request().authority();
        boolean host = authority != null && isLocalName(authority.host());
        if (rc.normalizedPath().startsWith("/mcp") && (!host || (origin != null && !isLocalName(hostOf(origin))))) {
            rc.response().setStatusCode(403)
                    .putHeader("content-type", "application/json")
                    .end("{\\"jsonrpc\\":\\"2.0\\",\\"error\\":{\\"code\\":-32000,"
                            + "\\"message\\":\\"Forbidden: Host or Origin is not local\\"},\\"id\\":null}");
            return;
        }
        // The extension refuses a POST whose Accept does not also list text/event-stream; a JSON-only client gets JSON.
        String accept = rc.request().getHeader("accept");
        if (accept != null && accept.contains("application/json") && !accept.contains("text/event-stream")) {
            rc.request().headers().set("accept", accept + ", text/event-stream");
        }
        rc.next();
    }

    private static String hostOf(String origin) {
        try {
            return URI.create(origin).getHost();
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    // The loopback names, the *.localhost names Traefik routes, and this service's own name on the Docker network.
    private static boolean isLocalName(String name) {
        return name != null
                && (List.of("localhost", "127.0.0.1", "[::1]", "${name}").contains(name) || name.endsWith(".localhost"));
    }
}
`,
            description: "Generating health, icon and guard",
            emoji: "🛡️",
        },
        {
            filename: "src/test/java/app/McpTest.java",
            content: `package app;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import io.restassured.response.ValidatableResponse;
import org.junit.jupiter.api.Test;

@QuarkusTest
class McpTest {

    private static ValidatableResponse rpc(String body) {
        return given().contentType("application/json").accept("application/json, text/event-stream")
                .body(body).post("/mcp").then();
    }

    @Test
    void healthReportsOk() {
        given().get("/health").then().statusCode(200).body("service", equalTo("${name}"));
    }

    @Test
    void callsTheEchoTool() {
        rpc("""
                {"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"echo","arguments":{"message":"hello"}}}
                """).statusCode(200).body(containsString("hello"));
    }

    @Test
    void answersAClientThatAcceptsOnlyJson() {
        given().contentType("application/json").accept("application/json")
                .body("{\\"jsonrpc\\":\\"2.0\\",\\"id\\":1,\\"method\\":\\"tools/list\\"}")
                .post("/mcp").then().statusCode(200)
                .contentType(ContentType.JSON).body("result.tools[0].name", equalTo("echo"));
    }

    @Test
    void refusesAForeignOrigin() {
        given().header("Origin", "https://evil.example").contentType("application/json")
                .accept("application/json, text/event-stream")
                .body("{\\"jsonrpc\\":\\"2.0\\",\\"id\\":1,\\"method\\":\\"tools/list\\"}")
                .post("/mcp").then().statusCode(403);
    }

    @Test
    void servesItsIcon() {
        given().get("/icon-512.png").then().statusCode(200).contentType("image/png");
    }
}
`,
            description: "Generating protocol test",
            emoji: "🧪",
        },
    ];
}
