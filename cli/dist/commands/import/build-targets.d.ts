import type { ImportPlannedService } from "./plan.js";
import type { CoverageFinding } from "./summary.js";
/**
 * Compose `build.target`: the importer names the stage in its plan but does not write it, so Flisk built the last stage
 * of the Dockerfile. The importer lives in its own repo (flisk-import), so `flisk import` adds `buildTarget` to the
 * service.json files it wrote. Services whose file was kept (`exists-kept`), that build no Dockerfile, or whose target
 * is not a stage name are left alone. Best effort: a failure leaves the file as the importer wrote it. Returns the
 * paths that changed.
 */
export declare function syncImportedBuildTargets(services: ImportPlannedService[], dir: string): string[];
/**
 * What happens to each planned `build.target`: written to `buildTarget`, or dropped when it is not a stage name or the
 * kept service.json does not have it. A service that gets no file or no Dockerfile has its own finding.
 */
export declare function buildTargetFindings(services: ImportPlannedService[], dir: string): {
    dropped: CoverageFinding[];
    byDesign: CoverageFinding[];
};
