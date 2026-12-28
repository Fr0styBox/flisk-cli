// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import {
  LOCAL_FRONTEND_ORIGIN_PATTERN,
  LOCAL_FRONTEND_ORIGIN_PATTERN_NO_BACKSLASH,
} from "../utils/generated-cors.js";
import { JAVA_DEV_COMMAND, JAVA_RELEASE, javaBackendProvider, QUARKUS_VERSION } from "./java.js";

const SETTINGS = "src/main/resources/application.properties";

function generatedFile(name: string, filename: string): string {
  const file = (javaBackendProvider.createFiles?.(name) ?? []).find(
    (entry) => entry.filename === filename,
  );
  if (!file) throw new Error(`missing generated file ${filename}`);
  return file.content;
}

describe("Java backend language module", () => {
  it("exposes the provider id, label, dev command and build outputs", () => {
    expect(javaBackendProvider.id).toBe("java");
    expect(javaBackendProvider.label).toBe("Java 21 (Quarkus)");
    expect(javaBackendProvider.devCommand).toBe(JAVA_DEV_COMMAND);
    expect(javaBackendProvider.gitignore).toEqual(["target/"]);
  });

  it("pins Quarkus and Java to exact versions in the pom", () => {
    const pom = generatedFile("orders", "pom.xml");
    expect(QUARKUS_VERSION).toMatch(/^3\.40\.\d+$/);
    expect(pom).toContain(`<quarkus.version>${QUARKUS_VERSION}</quarkus.version>`);
    expect(pom).toContain(`<maven.compiler.release>${JAVA_RELEASE}</maven.compiler.release>`);
  });

  it("builds one JAR with a fixed name, which the image copies", () => {
    expect(generatedFile("orders", "pom.xml")).toContain("<finalName>app</finalName>");
    const settings = generatedFile("orders", SETTINGS);
    expect(settings).toContain("quarkus.package.jar.type=uber-jar");
    expect(settings).toContain("quarkus.package.jar.add-runner-suffix=false");
  });

  it("writes the resource name into the service, also when it starts with a digit", () => {
    for (const name of ["orders", "1api"]) {
      expect(generatedFile(name, "pom.xml")).toContain(`<artifactId>${name}</artifactId>`);
      expect(generatedFile(name, SETTINGS)).toContain(`quarkus.application.name=${name}`);
      expect(generatedFile(name, "src/main/java/app/ApiResource.java")).toContain(
        `new Health("ok", "${name}")`,
      );
    }
  });

  it("lets a page on plain localhost call the service in dev mode only, where Quarkus would answer 403", () => {
    const lines = generatedFile("orders", SETTINGS).split("\n");
    const origins = (key: string) => lines.find((line) => line.startsWith(`${key}=`)) ?? "";
    expect(origins("%dev.quarkus.http.cors.origins")).toContain("/^https?://localhost(:[0-9]+)?$/");
    expect(origins("quarkus.http.cors.origins")).not.toContain("//localhost");
  });

  it("puts no backslash in the settings file, where Quarkus would drop it from the CORS rule", () => {
    expect(generatedFile("orders", SETTINGS)).not.toContain("\\");
    const plain = new RegExp(LOCAL_FRONTEND_ORIGIN_PATTERN);
    const rewritten = new RegExp(LOCAL_FRONTEND_ORIGIN_PATTERN_NO_BACKSLASH);
    for (const origin of [
      "http://app.shop.localhost",
      "https://app.shop.localhost:8443",
      "http://localhost",
      "http://appxlocalhost",
      "https://localhost.example.com",
    ]) {
      expect(rewritten.test(origin), origin).toBe(plain.test(origin));
    }
  });
});
