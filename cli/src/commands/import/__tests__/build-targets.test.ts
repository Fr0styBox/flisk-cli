// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
// biome-ignore-all lint/suspicious/noTemplateCurlyInString: tests assert literal ${VAR} placeholder strings
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createTempDir } from "../../../test-support/index.js";
import { syncImportedBuildContexts } from "../build-contexts.js";
import { buildTargetFindings, syncImportedBuildTargets } from "../build-targets.js";
import { parseImportPlan, presentBuildTargetLine } from "../plan.js";

const PATH = "services/shop/api/service.json";

const plan = (target: string, action = "create") =>
  parseImportPlan(
    [
      "  api  (service, api/)",
      `    build:     api/ with docker/Dev.Dockerfile (target ${target}, not written; final stage built)`,
      `    write:     ${PATH}  [${action}]`,
      "",
    ].join("\n"),
  ).services;

function project(manifest: Record<string, unknown>): string {
  const dir = createTempDir("flisk-build-target-");
  mkdirSync(join(dir, "services/shop/api"), { recursive: true });
  mkdirSync(join(dir, "api/docker"), { recursive: true });
  writeFileSync(join(dir, "api/docker/Dev.Dockerfile"), "FROM a AS dev\nFROM b AS prod\n");
  writeFileSync(join(dir, PATH), JSON.stringify(manifest));
  return dir;
}

const read = (dir: string) => JSON.parse(readFileSync(join(dir, PATH), "utf-8"));
const MANIFEST = {
  appName: "api",
  buildContext: "../../../api",
  dockerfile: "docker/Dev.Dockerfile",
  port: 4000,
};

describe("Compose build.target on import", () => {
  it("reads the target apart from the Dockerfile name", () => {
    expect(plan("dev")[0]?.build).toEqual({
      context: "api",
      dockerfile: "docker/Dev.Dockerfile",
      target: "dev",
    });
  });

  it("writes buildTarget next to the dockerfile, which the build context check keeps", () => {
    const dir = project(MANIFEST);
    expect(syncImportedBuildContexts(plan("dev"), dir)).toEqual([]);
    expect(syncImportedBuildTargets(plan("dev"), dir)).toEqual([join(dir, PATH)]);
    expect(read(dir)).toEqual({ ...MANIFEST, buildTarget: "dev" });
    expect(Object.keys(read(dir)).indexOf("buildTarget")).toBe(3);
  });

  it.each([
    ["a kept file", MANIFEST, plan("dev", "exists, kept (use --force to overwrite)")],
    ["a target that is not a stage name", MANIFEST, plan("${STAGE}")],
    ["a service without a Dockerfile", { appName: "api", image: "nginx" }, plan("dev")],
    ["a target already written", { ...MANIFEST, buildTarget: "prod" }, plan("dev")],
  ])("leaves %s alone", (_name, manifest, services) => {
    const dir = project(manifest);
    expect(syncImportedBuildTargets(services, dir)).toEqual([]);
    expect(read(dir)).toEqual(manifest);
  });

  it("reports a written, a refused and a missing target, and nothing for a service without a file", () => {
    const dir = project(MANIFEST);
    const kept = plan("dev", "exists, kept (use --force to overwrite)");
    expect(buildTargetFindings(plan("dev"), dir).byDesign[0]?.label).toContain("is written to");
    expect(buildTargetFindings(plan("${STAGE}"), dir).dropped[0]?.label).toContain(
      "is not carried over",
    );
    expect(buildTargetFindings(kept, dir).dropped[0]?.label).toContain("that was kept");

    const none = { dropped: [], byDesign: [] };
    const done = project({ ...MANIFEST, buildTarget: "dev" });
    expect(buildTargetFindings(kept, done)).toEqual(none);
    const rejected = plan("dev").map(({ write: _write, ...service }) => service);
    expect(buildTargetFindings(rejected, dir)).toEqual(none);
    expect(buildTargetFindings(plan("dev"), createTempDir("flisk-no-context-"))).toEqual(none);
  });

  it("prints the plan line without the importer's not-written note", () => {
    const line = "    build:     api/ with Dockerfile (target dev, not written; final stage built)";
    expect(presentBuildTargetLine(line)).toBe("    build:     api/ with Dockerfile (target dev)");
    const variable = line.replace("dev", "${STAGE}");
    expect(presentBuildTargetLine(variable)).toBe(variable);
    expect(presentBuildTargetLine("  wrote x")).toBe("  wrote x");
  });
});
