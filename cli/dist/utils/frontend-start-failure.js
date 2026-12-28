import { getDeferredResourceNames } from "./doctor-runtime.js";
import { runtimeDependencies } from "./platform-services.js";
import { buildStartupReport } from "./startup-report.js";
/**
 * The start failures of `names`, or null while at least one of them can still come up by itself. Only a failed build or
 * task (`updateStatus: error`) that never succeeded before is final: Tilt runs it again after a change, not on its own.
 * A container that crashed or fails its health check is restarted, and one from before a failed rebuild keeps running, so
 * those are still worth waiting for.
 */
export function findStartFailures(tiltJson, names, resources) {
    if (names.length === 0)
        return null;
    try {
        const items = JSON.parse(tiltJson).items ?? [];
        const statuses = new Map(items.map((item) => [item.metadata?.name, item.status]));
        const hasStartedBefore = (name) => Boolean(statuses.get(name)?.lastDeployTime) || statuses.get(name)?.runtimeStatus === "ok";
        const hasFailedBuild = (name) => statuses.get(name)?.updateStatus === "error" && !hasStartedBefore(name);
        const report = buildStartupReport(tiltJson, runtimeDependencies(resources), getDeferredResourceNames([...resources]));
        const failures = [];
        for (const name of names) {
            if (hasFailedBuild(name)) {
                failures.push({ name, because: [] });
                continue;
            }
            if (hasStartedBefore(name))
                return null;
            const blocked = report.blocked.find((entry) => entry.name === name);
            const because = (blocked?.because ?? []).filter(hasFailedBuild);
            if (because.length === 0)
                return null;
            failures.push({ name, because });
        }
        return failures;
    }
    catch {
        // Output that cannot be read says nothing about the services, so the caller keeps waiting.
        return null;
    }
}
