import type { BackendLanguageProvider } from "./types.js";
export declare const DEFAULT_BACKEND_LANGUAGE = "bun";
export declare const BACKEND_LANGUAGES: Record<string, BackendLanguageProvider>;
/**
 * The frameworks a language offers beside its default one, by `--framework` id. Each is a whole scaffold whose `id` is the
 * language it belongs to, and `service.json` records it as `framework`. The default (Quarkus for Java) records none.
 */
export declare const LANGUAGE_FRAMEWORKS: Record<string, BackendLanguageProvider>;
export interface LanguageFramework {
    id: string;
    provider: BackendLanguageProvider;
}
/** The extra framework an id names, or undefined for any other id. */
export declare function findLanguageFramework(frameworkId?: string): LanguageFramework | undefined;
export declare function getBackendLanguage(languageId?: string): BackendLanguageProvider;
/** Returns the provider for a backend, or undefined for other types. Rejects --language elsewhere. */
export declare function resolveBackendLanguage(resourceType: string, languageId?: string): BackendLanguageProvider | undefined;
