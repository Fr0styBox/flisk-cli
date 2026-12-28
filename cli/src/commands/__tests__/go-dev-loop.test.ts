// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { evaluateStarlark, tiltAvailable } from "../../test-support/index.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const languageDockerfile = join(
  repoRoot,
  "runtime/engine/topologies/platform/docker/dockerfile/language_dockerfile.star",
);
const hasTilt = tiltAvailable();

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// Dockerfile text exactly as the engine generates it, written out with local() because tilt's result JSON does not carry print output.
function generatedGoDockerfile(dev: boolean): string {
  const dir = mkdtempSync(join(tmpdir(), "flisk-go-dockerfile-"));
  dirs.push(dir);
  const out = join(dir, "Dockerfile");
  const result = evaluateStarlark(languageDockerfile, {
    args: `load(${JSON.stringify(languageDockerfile)}, 'generate_language_dockerfile')
local('cat > "' + ${JSON.stringify(out)} + '"', quiet = True, stdin = generate_language_dockerfile('services/shop/orders', 'go', 4100, ${dev ? "True" : "False"}))
`,
  });
  expect(result.status, result.stderr).toBe(0);
  return readFileSync(out, "utf-8");
}

// Opt-in Go development loop (#369): a `development` Docker target that rebuilds and restarts on source edits.
describe.skipIf(!hasTilt)("Go development Dockerfile", { timeout: 30_000 }, () => {
  it("adds a development target with the watcher and build caches, and leaves the default Dockerfile free of it", () => {
    const result = evaluateStarlark(languageDockerfile, {
      args: `load(${JSON.stringify(languageDockerfile)}, 'generate_language_dockerfile')
default = generate_language_dockerfile('services/shop/orders', 'go', 4100)
dev = generate_language_dockerfile('services/shop/orders', 'go', 4100, True)
if 'AS development' in default: fail('the default Go Dockerfile must not gain a development target')
if 'air-verse' in default: fail('the default Go Dockerfile must not mention Air')
if 'AS development' not in dev: fail('missing development target')
if 'flisk-go-watch' in default: fail('the default Go Dockerfile must not mention the watcher')
if 'COPY --chmod=755 <<' not in dev or '/usr/local/bin/flisk-go-watch' not in dev: fail('the watcher script is not installed')
if 'CMD ["flisk-go-watch"]' not in dev: fail('the development target must run the watcher')
if 'air-verse' in dev or 'cosmtrek' in dev: fail('Air stops the app before it compiles, so the watcher replaced it')
if '--mount=type=cache,target=/go/pkg/mod' in dev: fail('modules must be downloaded into an image layer, not a cache mount that the priming build cannot see')
if "RUN go build -ldflags='-s -w' -o /tmp/app ." not in dev: fail('the image must prime the Go build cache (a RUN, not a cache mount, so the warm cache is kept in the image the watcher runs from)')
if 'go mod download' not in dev: fail('dependencies must be installed in their own layer so edits do not redownload them')
if 'AS production' not in dev: fail('the production target must remain available')
if 'EXPOSE 4100' not in dev: fail('port contract changed')
`,
    });
    expect(result.status, result.stderr).toBe(0);
  });

  it("builds into a staging binary and stops the running app only after the build succeeded", () => {
    const dev = generatedGoDockerfile(true);
    const build = dev.indexOf(`go build -ldflags='-s -w' -o "$next" .`);
    const stop = dev.indexOf("if stop_app && mv ", build);
    const swap = dev.indexOf('mv "$next" "$app"', stop);
    expect(build).toBeGreaterThan(-1);
    // Stopping first is what Air does and what left the service down for the whole compile (#369 measurement).
    expect(stop).toBeGreaterThan(build);
    expect(swap).toBeGreaterThan(stop);
    expect(dev).toContain("build failed; the last good build keeps running");
    expect(dev).toContain("trap 'stop_app; exit 0' TERM INT");
  });

  it("ships a watcher script the shell accepts", () => {
    const dev = generatedGoDockerfile(true);
    const start = dev.indexOf("<<'FLISK_GO_DEV_WATCH'");
    expect(start).toBeGreaterThan(-1);
    const bodyStart = dev.indexOf("\n", start) + 1;
    const bodyEnd = dev.indexOf("\nFLISK_GO_DEV_WATCH\n", bodyStart);
    expect(bodyEnd).toBeGreaterThan(bodyStart);
    const dir = mkdtempSync(join(tmpdir(), "flisk-go-watch-"));
    dirs.push(dir);
    const script = join(dir, "flisk-go-watch");
    writeFileSync(script, `${dev.slice(bodyStart, bodyEnd)}\n`);
    // `find -printf` needs GNU find, so the script itself only runs in the image; here it is parsed, not executed.
    const parsed = spawnSync("sh", ["-n", script], { encoding: "utf-8" });
    expect(parsed.status, parsed.stderr).toBe(0);
    // `\n` must reach the shell as backslash-n inside find's -printf format, not as a real newline.
    expect(readFileSync(script, "utf-8")).toContain("-printf '%p %T@ %s\\n'");
  });

  it("lets Go fetch the toolchain go.mod asks for, in the development and the default build stage", () => {
    // golang:1.23 sets GOTOOLCHAIN=local, so Gin 1.12 (go 1.25) stopped with "go.mod requires go >= 1.25" (checked in the image).
    const dev = generatedGoDockerfile(true);
    const plain = generatedGoDockerfile(false);
    const count = (text: string) => (text.match(/ENV GOTOOLCHAIN=auto/g) ?? []).length;
    expect(count(plain)).toBe(1);
    expect(count(dev)).toBe(2);
  });

  it("does not offer a development target for other languages", () => {
    const result = evaluateStarlark(languageDockerfile, {
      args: `load(${JSON.stringify(languageDockerfile)}, 'generate_language_dockerfile')
for lang in ['python', 'rust', 'rattle']:
    plain = generate_language_dockerfile('services/shop/orders', lang, 4100)
    flagged = generate_language_dockerfile('services/shop/orders', lang, 4100, True)
    if plain != flagged: fail(lang + ' output must not change when dev is requested')
`,
    });
    expect(result.status, result.stderr).toBe(0);
  });
});

describe.skipIf(!hasTilt)("Java development Dockerfile", { timeout: 30_000 }, () => {
  it("adds a development target that packs offline and swaps the JAR, and leaves the default Dockerfile free of it", () => {
    const result = evaluateStarlark(languageDockerfile, {
      args: `load(${JSON.stringify(languageDockerfile)}, 'generate_language_dockerfile')
default = generate_language_dockerfile('services/shop/orders', 'java', 4100)
dev = generate_language_dockerfile('services/shop/orders', 'java', 4100, True)
if 'AS development' in default or 'flisk-java-watch' in default: fail('the default Java Dockerfile must not gain a development target')
if 'FROM source AS development' not in dev or 'CMD ["flisk-java-watch"]' not in dev: fail('missing development target')
if 'cp -a /m2-cache/repository /root/.m2/' not in dev: fail('the running container has no cache mount, so the packages must be in the image')
if 'if rm -rf target/classes && mvn -o -q -B -Dmaven.test.skip=true package && cp target/app.jar "$next" ; then' not in dev: fail('the watcher must build into a staging file, offline')
if 'setsid java -jar "$app" &' not in dev: fail('the watcher must run the packed JAR')
if "-not -path './target/*'" not in dev: fail('its own build output must not trigger a build')
for word in ['LANGUAGE_NAME', 'APP_FILE', 'IGNORED', 'START_COMMAND', 'BUILD_COMMAND']:
    if word in dev: fail(word + ' was not filled in')
if 'AS production' not in dev: fail('the production target must remain available')
`,
    });
    expect(result.status, result.stderr).toBe(0);
  });

  it("lifts the CPU limit only while a Java service reloads", () => {
    const byoContainer = join(
      repoRoot,
      "runtime/engine/topologies/platform/docker/compose/byo_container.star",
    );
    const result = evaluateStarlark(byoContainer, {
      args: `load(${JSON.stringify(byoContainer)}, 'byo_container_options', 'DEFAULT_DEPLOY_SECTION')
on = {'dev': {'liveReload': True}}
java = byo_container_options(dict(on, language='java')).deploy
if 'cpus' in java or 'memory: 1G' not in java: fail('Maven needs more than half a CPU: ' + java)
if byo_container_options({'language': 'java'}).deploy != DEFAULT_DEPLOY_SECTION: fail('java without liveReload keeps the limits')
if byo_container_options(dict(on, language='go')).deploy != DEFAULT_DEPLOY_SECTION: fail('go keeps the limits')
`,
    });
    expect(result.status, result.stderr).toBe(0);
  });
});

const read = (...parts: string[]) => readFileSync(join(repoRoot, ...parts), "utf-8");
// Image build and prebuild moved to image_build.star and the live-update rules to live_update.star
// (#4959); the wiring is pinned in the modules that own it now.
const imageBuild = read("runtime/engine/topologies/tilt/resources/orchestrator/image_build.star");
const liveUpdate = read("runtime/engine/topologies/tilt/resources/orchestrator/live_update.star");
const tsBuilder = read(
  "runtime/engine/topologies/tilt/resources/orchestrator/builders/typescript.star",
);
const manifestResource = read(
  "runtime/engine/topologies/tilt/resources/orchestrator/generators/manifest_resource.star",
);

describe.skipIf(!hasTilt)("Go live reload switch", { timeout: 30_000 }, () => {
  it("is on only for a Go or Java service with dev.liveReload true", () => {
    const result = evaluateStarlark(languageDockerfile, {
      args: `load(${JSON.stringify(languageDockerfile)}, 'opt_in_live_reload_enabled')
if not opt_in_live_reload_enabled({'language': 'go', 'dev': {'liveReload': True}}): fail('go + liveReload must enable it')
if not opt_in_live_reload_enabled({'language': 'java', 'framework': 'spring-boot', 'dev': {'liveReload': True}}): fail('java + liveReload must enable it')
if opt_in_live_reload_enabled({'language': 'java'}): fail('java must stay off by default')
if opt_in_live_reload_enabled({'language': 'go'}): fail('default must stay off')
if opt_in_live_reload_enabled({'language': 'go', 'dev': {'liveReload': False}}): fail('false must stay off')
if opt_in_live_reload_enabled({'language': 'python', 'dev': {'liveReload': True}}): fail('python reloads by itself')
if opt_in_live_reload_enabled({'dev': {'liveReload': True}}): fail('a missing language is Bun')
if opt_in_live_reload_enabled({'language': 'go', 'dev': 'yes'}): fail('a malformed dev block must not enable it')
if opt_in_live_reload_enabled(None): fail('no manifest must not enable it')
`,
    });
    expect(result.status, result.stderr).toBe(0);
  });
});

// The engine wiring is checked as source text, like live-update-sync-paths.test.ts: these paths need Tilt's
// docker_build and live_update objects, which a unit evaluation cannot create.
describe("Go development wiring", () => {
  it("generates the development Dockerfile target only when the switch is on", () => {
    expect(manifestResource).toContain("dev=Docker.opt_in_live_reload(manifest)");
  });

  it("builds the development target in Tilt instead of production when the switch is on", () => {
    expect(tsBuilder).toContain(
      "def _build_typescript_service(name, context, dockerfile, live_update_rules, deps, env=None, target='production', prebuilt=None)",
    );
    expect(tsBuilder).toContain("target=target,");
    expect(imageBuild).toContain(
      "return 'development' if opt_in_live_reload(config) else 'production'",
    );
    expect(imageBuild).toContain(
      "if _uses_generated_dockerfile(config) and Docker.bun_live_reload(manifest, config['res_path']):",
    );
    // A Dockerfile the user wrote has no `development` stage.
    expect(imageBuild).toContain(
      "return _uses_generated_dockerfile(config) and Docker.opt_in_live_reload(config.get('manifest', {}))",
    );
    // docker_build gets its target from the shared helper.
    expect(imageBuild).toContain("target = image_target(config),");
  });

  it("prebuilds the same target for a deferStart service as docker_build does", () => {
    // A deferStart Go service with liveReload would otherwise be prebuilt as `production` under the tag its container runs.
    const start = imageBuild.indexOf("def register_deferred_image_prebuild(");
    expect(start).toBeGreaterThan(-1);
    const next = imageBuild.indexOf("\ndef ", start + 1);
    const prebuild = imageBuild.slice(start, next === -1 ? undefined : next);
    // The target comes from the shared helper through _prebuild_args, as the fourth positional argument after "sh".
    const argsStart = imageBuild.indexOf("def _prebuild_args(");
    expect(argsStart).toBeGreaterThan(-1);
    const argsEnd = imageBuild.indexOf("\ndef ", argsStart + 1);
    const argsBody = imageBuild.slice(argsStart, argsEnd === -1 ? undefined : argsEnd);
    expect(argsBody).toContain("image_target(config),");
    expect(prebuild).toContain("args = _prebuild_args(config)");
    // The first attempt now lives in the shared _IMAGE_BUILD_SCRIPT (flisk#4226); it still uses arg 4 as the target.
    expect(prebuild).toContain('cmd = ["sh", "-c", _IMAGE_BUILD_SCRIPT, "sh"] + args');
    const scriptStart = imageBuild.indexOf("_IMAGE_BUILD_SCRIPT = (");
    expect(scriptStart).toBeGreaterThan(-1);
    const scriptEnd = imageBuild.indexOf("\n\n", scriptStart + 1);
    const buildScript = imageBuild.slice(scriptStart, scriptEnd === -1 ? undefined : scriptEnd);
    expect(buildScript).toContain('--target "$target"');
    expect(prebuild).not.toMatch(/--target\s+production/);
  });

  it("syncs the Go sources and falls back to a rebuild for go.mod, go.sum and the Dockerfile", () => {
    expect(liveUpdate).toContain("fall_back_on(");
    expect(liveUpdate).toContain("'go.mod'");
    expect(liveUpdate).toContain("'go.sum'");
    // Java syncs only src/, so a target/ built on the host never lands in the container.
    expect(liveUpdate).toContain("fall_back_on([source_dir + 'pom.xml'");
    expect(liveUpdate).toContain("sync(source_dir + 'src', '/app/' + full_res_path + '/src'),");
    // Without the switch Go still has no live-update rules.
    expect(liveUpdate).toContain("if language_rebuilds_on_change(language, opt_in_live_reload):");
    expect(
      liveUpdate.indexOf("if language_rebuilds_on_change(language, opt_in_live_reload):"),
    ).toBeLessThan(liveUpdate.indexOf("live_update_rules.append(sync(full_sync_path, dest))"));
  });
});
