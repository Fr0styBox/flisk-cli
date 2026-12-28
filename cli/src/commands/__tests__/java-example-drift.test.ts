// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { javaBackendProvider } from "../../backend-languages/java.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const exampleDir = join(
  repoRoot,
  "examples",
  "one-backend-java",
  "services",
  "one-backend-java",
  "api",
);

// The example is what `flisk resource api-backend --type backend --language java
// --stack one-backend-java` generates. If the Java provider changes, regenerate the example.
describe("examples/one-backend-java", () => {
  const generated = javaBackendProvider.createFiles?.("api-backend") ?? [];

  it("generates files to compare against", () => {
    expect(generated.map((file) => file.filename).sort()).toEqual([
      "pom.xml",
      "src/main/java/app/ApiResource.java",
      "src/main/resources/application.properties",
      "src/test/java/app/ApiResourceTest.java",
    ]);
  });

  for (const file of generated) {
    it(`${file.filename} matches the Java provider output`, () => {
      expect(readFileSync(join(exampleDir, file.filename), "utf-8")).toBe(file.content);
    });
  }

  it("declares the java provider and the routed health path", () => {
    const service = JSON.parse(readFileSync(join(exampleDir, "service.json"), "utf-8"));
    expect(service).toMatchObject({
      appName: "api-backend",
      appType: "backend",
      stack: "one-backend-java",
      language: "java",
      healthCheckPath: "/health",
    });
  });
});
