// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { LOCAL_FRONTEND_CORS_REASON, LOCAL_FRONTEND_ORIGIN_PATTERN_NO_BACKSLASH, } from "../utils/generated-cors.js";
import { JAVA_RELEASE, javaBackendProvider } from "./java.js";
export const SPRING_BOOT_VERSION = "4.2.1";
export const SPRING_BOOT_DEV_COMMAND = "mvn spring-boot:run";
/**
 * Java's second framework. It builds the same `target/app.jar` as Quarkus, so both use the engine's one Java image, and
 * everything not named here (the language id, the watched files, the build output) is Java's own.
 */
export const springBootProvider = {
    ...javaBackendProvider,
    label: "Java 21 (Spring Boot)",
    serverFrameworks: ["spring-boot"],
    devCommand: SPRING_BOOT_DEV_COMMAND,
    createFiles(name) {
        return [
            {
                filename: "pom.xml",
                content: `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>

  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>${SPRING_BOOT_VERSION}</version>
    <relativePath/>
  </parent>

  <groupId>app</groupId>
  <artifactId>${name}</artifactId>
  <version>1.0.0</version>

  <properties>
    <java.version>${JAVA_RELEASE}</java.version>
  </properties>

  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-webmvc</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-webmvc-test</artifactId>
      <scope>test</scope>
    </dependency>
  </dependencies>

  <build>
    <!-- The image copies the JAR by this fixed name: target/app.jar. -->
    <finalName>app</finalName>
    <plugins>
      <plugin>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-maven-plugin</artifactId>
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
                content: `spring.application.name=${name}
server.port=\${PORT:3000}
# Every interface, which Traefik needs inside the container network.
server.address=0.0.0.0
`,
                description: "Generating Spring Boot settings",
                emoji: "⚙️",
            },
            {
                filename: "src/main/java/app/Application.java",
                content: `package app;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class Application {

    public static void main(String[] args) {
        SpringApplication.run(Application.class, args);
    }
}
`,
                description: "Generating the entry point",
                emoji: "💻",
            },
            {
                filename: "src/main/java/app/ApiController.java",
                content: `package app;

import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ApiController {

    public record Info(String service, String version, List<String> endpoints) {}

    public record Health(String status, String service) {}

    @GetMapping("/")
    public Info root() {
        return new Info("${name}", "1.0.0", List.of("/health"));
    }

    // Health check: Flisk uses this endpoint to check service health
    @GetMapping("/health")
    public Health health() {
        return new Health("ok", "${name}");
    }
}
`,
                description: "Generating backend source",
                emoji: "💻",
            },
            {
                filename: "src/main/java/app/LocalFrontendCors.java",
                content: `package app;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

// ${LOCAL_FRONTEND_CORS_REASON}
@Component
public class LocalFrontendCors extends OncePerRequestFilter {

    private static final Pattern LOCAL_FRONTEND = Pattern.compile("${LOCAL_FRONTEND_ORIGIN_PATTERN_NO_BACKSLASH}");

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        response.addHeader("Vary", "Origin");
        String origin = request.getHeader("Origin");
        if (origin != null && LOCAL_FRONTEND.matcher(origin).matches()) {
            response.setHeader("Access-Control-Allow-Origin", origin);
            if ("OPTIONS".equals(request.getMethod())) {
                response.setHeader("Access-Control-Allow-Methods", "GET, HEAD, PUT, POST, DELETE, PATCH");
                String headers = request.getHeader("Access-Control-Request-Headers");
                if (headers != null) response.setHeader("Access-Control-Allow-Headers", headers);
                response.setStatus(HttpServletResponse.SC_NO_CONTENT);
                return;
            }
        }
        chain.doFilter(request, response);
    }
}
`,
                description: "Generating the browser access rule",
                emoji: "🔒",
            },
            {
                filename: "src/test/java/app/ApiControllerTest.java",
                content: `package app;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
class ApiControllerTest {

    @Autowired
    private MockMvc http;

    @Test
    void healthReportsOk() throws Exception {
        http.perform(get("/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ok"))
                .andExpect(jsonPath("$.service").value("${name}"));
    }

    @Test
    void rootReportsServiceMetadata() throws Exception {
        http.perform(get("/"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.service").value("${name}"))
                .andExpect(jsonPath("$.version").value("1.0.0"))
                .andExpect(jsonPath("$.endpoints[0]").value("/health"));
    }

    @Test
    void onlyLocalFrontendsMayCallFromABrowser() throws Exception {
        String local = "http://app.shop.localhost:8080";
        http.perform(get("/health").header("Origin", local))
                .andExpect(header().string("Access-Control-Allow-Origin", local));
        http.perform(options("/health").header("Origin", local).header("Access-Control-Request-Method", "PUT"))
                .andExpect(status().isNoContent());
        http.perform(get("/health").header("Origin", "https://localhost.example.com"))
                .andExpect(header().doesNotExist("Access-Control-Allow-Origin"));
    }
}
`,
                description: "Generating smoke test",
                emoji: "🧪",
            },
        ];
    },
};
