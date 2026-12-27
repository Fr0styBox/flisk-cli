// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { isPlainObject } from "../../utils/is-plain-object.js";
import { BUILD_TARGET_PATTERN } from "../../utils/service-manifest-build-env.js";
import { findMissingBuildContexts } from "./build-contexts.js";
/**
 * Compose `build.target`: the importer names the stage in its plan but does not write it, so Flisk built the last stage
 * of the Dockerfile. The importer lives in its own repo (flisk-import), so `flisk import` adds `buildTarget` to the
 * service.json files it wrote. Services whose file was kept (`exists-kept`), that build no Dockerfile, or whose target
 * is not a stage name are left alone. Best effort: a failure leaves the file as the importer wrote it. Returns the
 * paths that changed.
 */
export function syncImportedBuildTargets(services, dir) {
    const updated = [];
    for (const { build, write } of services) {
        if (!build?.target || !BUILD_TARGET_PATTERN.test(build.target))
            continue;
        if (!write || write.action === "exists-kept")
            continue;
        const path = resolve(dir, write.path);
        try {
            if (!existsSync(path))
                continue;
            const manifest = JSON.parse(readFileSync(path, "utf-8"));
            if (!isPlainObject(manifest) || typeof manifest.dockerfile !== "string")
                continue;
            if (manifest.buildTarget !== undefined)
                continue;
            // Next to `dockerfile`, where a reader looks for it.
            const entries = Object.entries(manifest).flatMap(([key, value]) => key === "dockerfile"
                ? [
                    [key, value],
                    ["buildTarget", build.target],
                ]
                : [[key, value]]);
            writeFileSync(path, `${JSON.stringify(Object.fromEntries(entries), null, 2)}\n`, "utf-8");
            updated.push(path);
        }
        catch {
            // Best-effort post-processing; ignore unreadable files.
        }
    }
    return updated;
}
/** The `buildTarget` a kept service.json already has, or undefined. */
function keptBuildTarget(path) {
    try {
        const manifest = JSON.parse(readFileSync(path, "utf-8"));
        return isPlainObject(manifest) ? manifest.buildTarget : undefined;
    }
    catch {
        return undefined;
    }
}
/**
 * What happens to each planned `build.target`: written to `buildTarget`, or dropped when it is not a stage name or the
 * kept service.json does not have it. A service that gets no file or no Dockerfile has its own finding.
 */
export function buildTargetFindings(services, dir) {
    const dropped = [];
    const byDesign = [];
    const anchor = "cov-build-target";
    const missing = new Set(findMissingBuildContexts(services, dir).map((entry) => entry.service));
    for (const { name, build, write } of services) {
        if (!build?.target || !write || missing.has(name))
            continue;
        const subject = `build.target "${build.target}" for ${name}`;
        if (write.action === "exists-kept") {
            if (keptBuildTarget(resolve(dir, write.path)) === build.target)
                continue;
            dropped.push({
                label: `${subject} is not in the service.json that was kept; add buildTarget there, or import with --force`,
                anchor,
            });
        }
        else if (BUILD_TARGET_PATTERN.test(build.target)) {
            byDesign.push({ label: `${subject} is written to service.json buildTarget`, anchor });
        }
        else {
            dropped.push({
                label: `${subject} is not carried over; Flisk builds the default Dockerfile stage`,
                anchor,
            });
        }
    }
    return { dropped, byDesign };
}
