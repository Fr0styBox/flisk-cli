import type { DiscoveredResource } from "../types/index.js";
/** Why a service will not start without a change: its own build failed, or something it waits for did. */
export interface StartFailure {
    name: string;
    /** The failed resources it waits for. Empty when its own build failed. */
    because: string[];
}
/**
 * The start failures of `names`, or null while at least one of them can still come up by itself. Only a failed build or
 * task (`updateStatus: error`) that never succeeded before is final: Tilt runs it again after a change, not on its own.
 * A container that crashed or fails its health check is restarted, and one from before a failed rebuild keeps running, so
 * those are still worth waiting for.
 */
export declare function findStartFailures(tiltJson: string, names: readonly string[], resources: readonly DiscoveredResource[]): StartFailure[] | null;
