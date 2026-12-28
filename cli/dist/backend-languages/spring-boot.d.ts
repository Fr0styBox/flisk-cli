import type { BackendLanguageProvider } from "./types.js";
export declare const SPRING_BOOT_VERSION = "4.2.1";
export declare const SPRING_BOOT_DEV_COMMAND = "mvn spring-boot:run";
/**
 * Java's second framework. It builds the same `target/app.jar` as Quarkus, so both use the engine's one Java image, and
 * everything not named here (the language id, the watched files, the build output) is Java's own.
 */
export declare const springBootProvider: BackendLanguageProvider;
