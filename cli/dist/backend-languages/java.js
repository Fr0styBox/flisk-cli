// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { LOCAL_FRONTEND_CORS_REASON, LOCAL_FRONTEND_ORIGIN_PATTERN_NO_BACKSLASH, } from "../utils/generated-cors.js";
import { createJavaAgentFiles, JAVA_AGENT_DEV_COMMAND } from "./java-agent.js";
import { createJavaMcpFiles } from "./java-mcp.js";
import { createJavaWorkerFiles, JAVA_WORKER_DEV_COMMAND } from "./java-worker.js";
/** The long-term-support line: Quarkus 4.0 is newer, but each of its minor releases is supported for weeks, not a year. */
export const QUARKUS_VERSION = "3.40.2";
/** The Java release both the scaffold and the engine's `eclipse-temurin` images use. */
export const JAVA_RELEASE = "21";
/**
 * What a developer runs by hand, and what `--local` runs. In the image Java is compiled into a JAR and nothing reloads it,
 * so Tilt rebuilds the image when a watched file changes. `-Ddebug=false` keeps two services from fighting over port 5005.
 */
export const JAVA_DEV_COMMAND = "mvn quarkus:dev -Ddebug=false";
/**
 * Quarkus answers 403 to an origin it does not know, where the other backends only leave out the CORS header. With `--local`
 * the website's dev server passes on the browser's own origin, http://localhost:<port>, so dev mode has to know it.
 */
const LOCALHOST_ORIGIN_PATTERN = "^https?://localhost(:[0-9]+)?$";
export const javaBackendProvider = {
    id: "java",
    label: "Java 21 (Quarkus)",
    serverFrameworks: ["quarkus"],
    devCommand: JAVA_DEV_COMMAND,
    watch: ["src/**/*", "pom.xml"],
    gitignore: ["target/"],
    installHint: "mvn compile   # optional: Docker builds the JAR for you",
    worker: {
        devCommand: JAVA_WORKER_DEV_COMMAND,
        createFiles: (name) => createJavaWorkerFiles(name, JAVA_RELEASE),
    },
    agent: {
        devCommand: JAVA_AGENT_DEV_COMMAND,
        createFiles: (name, options) => createJavaAgentFiles(name, JAVA_RELEASE, options),
    },
    mcp: {
        devCommand: JAVA_DEV_COMMAND,
        // The backend's own pom.xml, with the MCP extension in place of the REST one.
        createFiles: (name) => createJavaMcpFiles(name, javaBackendProvider.createFiles?.(name)[0]?.content ?? ""),
    },
    createFiles(name) {
        return [
            {
                filename: "pom.xml",
                content: `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>

  <groupId>app</groupId>
  <artifactId>${name}</artifactId>
  <version>1.0.0</version>

  <properties>
    <maven.compiler.release>${JAVA_RELEASE}</maven.compiler.release>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
    <quarkus.version>${QUARKUS_VERSION}</quarkus.version>
    <surefire.version>3.5.4</surefire.version>
  </properties>

  <dependencyManagement>
    <dependencies>
      <dependency>
        <groupId>io.quarkus.platform</groupId>
        <artifactId>quarkus-bom</artifactId>
        <version>\${quarkus.version}</version>
        <type>pom</type>
        <scope>import</scope>
      </dependency>
    </dependencies>
  </dependencyManagement>

  <dependencies>
    <dependency>
      <groupId>io.quarkus</groupId>
      <artifactId>quarkus-rest-jackson</artifactId>
    </dependency>
    <dependency>
      <groupId>io.quarkus</groupId>
      <artifactId>quarkus-junit</artifactId>
      <scope>test</scope>
    </dependency>
    <dependency>
      <groupId>io.rest-assured</groupId>
      <artifactId>rest-assured</artifactId>
      <scope>test</scope>
    </dependency>
  </dependencies>

  <build>
    <!-- The image copies the JAR by this fixed name: target/app.jar. -->
    <finalName>app</finalName>
    <plugins>
      <plugin>
        <groupId>io.quarkus.platform</groupId>
        <artifactId>quarkus-maven-plugin</artifactId>
        <version>\${quarkus.version}</version>
        <extensions>true</extensions>
        <executions>
          <execution>
            <goals>
              <goal>build</goal>
              <goal>generate-code</goal>
              <goal>generate-code-tests</goal>
            </goals>
          </execution>
        </executions>
      </plugin>
      <plugin>
        <artifactId>maven-surefire-plugin</artifactId>
        <version>\${surefire.version}</version>
        <configuration>
          <systemPropertyVariables>
            <java.util.logging.manager>org.jboss.logmanager.LogManager</java.util.logging.manager>
          </systemPropertyVariables>
        </configuration>
      </plugin>
    </plugins>
  </build>
</project>
`,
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

# ${LOCAL_FRONTEND_CORS_REASON}
quarkus.http.cors.enabled=true
quarkus.http.cors.origins=/${LOCAL_FRONTEND_ORIGIN_PATTERN_NO_BACKSLASH}/
# mvn quarkus:dev runs without the *.localhost gateway, so a page on plain http://localhost:<port> may call it too.
%dev.quarkus.http.cors.origins=/${LOCAL_FRONTEND_ORIGIN_PATTERN_NO_BACKSLASH}/,/${LOCALHOST_ORIGIN_PATTERN}/

# Tests pick a free port, so they run beside a started service.
%test.quarkus.http.test-port=0
`,
                description: "Generating Quarkus settings",
                emoji: "⚙️",
            },
            {
                filename: "src/main/java/app/ApiResource.java",
                content: `package app;

import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import java.util.List;

@Path("/")
public class ApiResource {

    public record Info(String service, String version, List<String> endpoints) {}

    public record Health(String status, String service) {}

    @GET
    public Info root() {
        return new Info("${name}", "1.0.0", List.of("/health"));
    }

    // Health check: Flisk uses this endpoint to check service health
    @GET
    @Path("health")
    public Health health() {
        return new Health("ok", "${name}");
    }
}
`,
                description: "Generating backend source",
                emoji: "💻",
            },
            {
                filename: "src/test/java/app/ApiResourceTest.java",
                content: `package app;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.nullValue;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

@QuarkusTest
class ApiResourceTest {

    @Test
    void healthReportsOk() {
        given().get("/health").then()
                .statusCode(200)
                .contentType(ContentType.JSON)
                .body("status", equalTo("ok"))
                .body("service", equalTo("${name}"));
    }

    @Test
    void rootReportsServiceMetadata() {
        given().get("/").then()
                .statusCode(200)
                .contentType(ContentType.JSON)
                .body("service", equalTo("${name}"))
                .body("version", equalTo("1.0.0"))
                .body("endpoints", contains("/health"));
    }

    @Test
    void onlyLocalFrontendsMayCallFromABrowser() {
        String local = "http://app.shop.localhost:8080";
        given().header("Origin", local).get("/health").then()
                .statusCode(200)
                .header("Access-Control-Allow-Origin", equalTo(local));

        given().header("Origin", "https://localhost.example.com").get("/health").then()
                .header("Access-Control-Allow-Origin", nullValue());
    }
}
`,
                description: "Generating smoke test",
                emoji: "🧪",
            },
        ];
    },
};
