import type { BackendLanguageFile } from "./types.js";
/** Compiles and runs the worker in one Maven command, for a developer and for `--local`. */
export declare const JAVA_WORKER_DEV_COMMAND = "mvn compile exec:java";
export declare const JUNIT_VERSION = "6.1.3";
/**
 * A worker serves no HTTP, so it needs no web framework: one class with a loop, as the Bun worker is. It builds the same
 * `target/app.jar` as a Java backend, so the engine's one Java image (and its reload on save) serves it too.
 */
export declare function createJavaWorkerFiles(name: string, javaRelease: string): BackendLanguageFile[];
