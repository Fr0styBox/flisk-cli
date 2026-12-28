// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { javaBackendProvider } from "./java.js";
import { findLanguageFramework } from "./registry.js";
import { SPRING_BOOT_VERSION, springBootProvider } from "./spring-boot.js";

function generatedFile(name: string, filename: string): string {
  const file = (springBootProvider.createFiles?.(name) ?? []).find(
    (entry) => entry.filename === filename,
  );
  if (!file) throw new Error(`missing generated file ${filename}`);
  return file.content;
}

describe("Spring Boot, Java's second framework", () => {
  it("is found by its framework id and belongs to the java language", () => {
    expect(findLanguageFramework(" Spring-Boot ")).toEqual({
      id: "spring-boot",
      provider: springBootProvider,
    });
    expect(findLanguageFramework("quarkus")).toBeUndefined();
    expect(findLanguageFramework(undefined)).toBeUndefined();
    expect(springBootProvider.id).toBe(javaBackendProvider.id);
  });

  it("pins Spring Boot and builds the JAR name the shared Java image copies", () => {
    const pom = generatedFile("orders", "pom.xml");
    expect(pom).toContain(`<version>${SPRING_BOOT_VERSION}</version>`);
    expect(pom).toContain("<artifactId>orders</artifactId>");
    expect(pom).toContain("<finalName>app</finalName>");
  });

  it("reads PORT and writes the bind address in the form --local rewrites to localhost", () => {
    const settings = generatedFile("orders", "src/main/resources/application.properties");
    expect(settings).toContain("server.port=${PORT:3000}");
    expect(settings).toContain("server.address=0.0.0.0");
  });
});
