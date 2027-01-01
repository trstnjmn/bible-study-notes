/**
 * Typdeklaration für scripts/version-sync.mjs (Task 12.1), damit Tests
 * und svelte-check die exportierte Logik typisiert nutzen können.
 */

export interface ExtractedVersions {
  packageJson: string | null;
  cargo: string | null;
  tauriConf: string | null;
  errors: string[];
}

export function extractVersions(texts: {
  pkg: string;
  cargo: string;
  tauriConf: string;
}): ExtractedVersions;

export function findMismatches(v: ExtractedVersions): string[];

/**
 * Android-Versions-Prüfung für `tauri.properties` (gitignoret; fehlt die
 * Datei, gilt die Prüfung als bestanden). versionName muss zur App-Version
 * passen, versionCode nach der Tauri-Formel
 * `major*1000000 + minor*1000 + patch`. Leer = ok.
 */
export function checkAndroidProperties(input: {
  version: string | null;
  properties: string | null;
}): string[];

/**
 * Strukturelle Prüfung von src/lib/version.ts (kein Literal, aber
 * `__APP_VERSION__`-Define). Leer = ok.
 */
export function checkVersionSource(versionTs: string): string[];