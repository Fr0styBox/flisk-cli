import type { BackendLanguageProvider } from "./types.js";
/** The long-term-support line: Quarkus 4.0 is newer, but each of its minor releases is supported for weeks, not a year. */
export declare const QUARKUS_VERSION = "3.40.2";
/** The Java release both the scaffold and the engine's `eclipse-temurin` images use. */
export declare const JAVA_RELEASE = "21";
/**
 * What a developer runs by hand, and what `--local` runs. In the image Java is compiled into a JAR and nothing reloads it,
 * so Tilt rebuilds the image when a watched file changes. `-Ddebug=false` keeps two services from fighting over port 5005.
 */
export declare const JAVA_DEV_COMMAND = "mvn quarkus:dev -Ddebug=false";
export declare const javaBackendProvider: BackendLanguageProvider;
