import type { BackendLanguageFile } from "./types.js";
/** The Quarkus MCP server extension. The 2.1 line is built on the same Quarkus long-term-support release as the backends. */
export declare const QUARKUS_MCP_VERSION = "2.1.1";
/**
 * `--type mcp --language java`: the same contract as the Bun server (Streamable HTTP at /mcp, an `echo` tool and an
 * `echo_message` prompt, /health, /icon-512.png and a local-only Host and Origin guard) on Quarkus's MCP extension.
 * `pom` is the Java backend's pom.xml, so the two cannot drift apart.
 */
export declare function createJavaMcpFiles(name: string, backendPom: string): BackendLanguageFile[];
