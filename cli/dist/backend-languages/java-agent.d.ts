import type { BackendLanguageFile } from "./types.js";
/** Compiles and runs the agent in one Maven command, for a developer and for `--local`. */
export declare const JAVA_AGENT_DEV_COMMAND = "mvn compile exec:java";
/**
 * `--type agent --language java`: the Bun custom runtime's process contract (health, readiness, session checkpoints,
 * a body limit, a SIGTERM drain) on the JDK's own HTTP server, with no agent framework and no model SDK.
 */
export declare function createJavaAgentFiles(name: string, javaRelease: string, options?: {
    durability?: "files" | "postgres";
    port?: number;
}): BackendLanguageFile[];
