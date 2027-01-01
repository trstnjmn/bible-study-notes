/**
 * Update-Prüfung und -Installation (Task-Gruppe 12; Anbindung aus 5.5).
 *
 * Die UI meldet vier Zustände: prüft, aktuell, Update verfügbar,
 * fehlgeschlagen. Ein Fehlschlag blockiert die App nie — Notizen und
 * Einstellungen bleiben nutzbar. Tests können einen Stub-Adapter
 * injizieren; ohne Adapter gilt die App als aktuell.
 *
 * Der echte Adapter (tauri-plugin-updater, signierte GitHub-Releases)
 * lebt in updatesTauri.ts und wird von App.svelte registriert.
 */
import { APP_VERSION } from "./version";

export type UpdateCheckStatus = "checking" | "up-to-date" | "available" | "failed";

export interface UpdateCheckResult {
  status: UpdateCheckStatus;
  /** Version des verfügbaren Updates (nur bei status === "available"). */
  version?: string;
  /** Release-Hinweise aus dem Manifest (nur bei status === "available"). */
  notes?: string;
}

/** Fortschritt eines laufenden Downloads (Bytes). */
export interface UpdateProgress {
  received: number;
  /** Gesamtgröße, wenn der Server sie meldet. */
  total: number | null;
}

export type UpdateInstallOutcome =
  | { kind: "installed" }
  | { kind: "cancelled" }
  /** Android: Installationsberechtigung fehlt; die Systemseite wurde geöffnet. */
  | { kind: "needs-permission"; message: string }
  /** Android: System-Installer wurde geöffnet; Bestätigung dort durch Nutzer. */
  | { kind: "installer-opened"; message: string }
  | { kind: "failed"; message: string; releaseUrl?: string };

export interface UpdatesAdapter {
  check(): Promise<UpdateCheckResult>;
  /**
   * Lädt und installiert das angezeigte Update (Signatur-Prüfung
   * übernimmt das Plugin). `install` ist optional, damit Simple-Tests
   * nur `check` bereitstellen müssen.
   */
  install?(
    version: string,
    onProgress?: (progress: UpdateProgress) => void,
  ): Promise<UpdateInstallOutcome>;
}

/** Seite, auf der Nutzer manuell nach dem Release suchen können. */
export const RELEASE_URL =
  "https://github.com/trstnjmn/bible-study-notes/releases/latest";

let adapter: UpdatesAdapter | null = null;

/** Adapter setzen (Tests oder Tauri-Start) oder mit null zurücknehmen. */
export function setUpdatesAdapter(a: UpdatesAdapter | null): void {
  adapter = a;
}

/**
 * Semantischer Versionsvergleich: > 0 wenn `a` neuer als `b`,
 * 0 wenn gleich, < 0 wenn älter. Nicht-numerische Segmente werden als 0
 * behandelt; Präfixe vor der Zahl (z. B. „v“) werden ignoriert.
 */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string): number[] =>
    v
      .replace(/^v/i, "")
      .split(/[.\-+]/)
      .map((p) => {
        const n = parseInt(p, 10);
        return Number.isFinite(n) ? n : 0;
      });
  const pa = parts(a);
  const pb = parts(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da - db;
  }
  return 0;
}

/** Manuelle Prüfung; ohne Adapter gilt die App als aktuell. */
export async function checkForUpdates(): Promise<UpdateCheckResult> {
  if (!adapter) {
    return { status: "up-to-date", version: APP_VERSION };
  }
  try {
    return await adapter.check();
  } catch {
    return { status: "failed" };
  }
}

/**
 * Übersetzt einen Fehler aus Check/Installation in einen deutschen
 * Meldungs-Text. Die Plugin-Fehler sind Rust-Fehlertexte; wir ordnen sie
 * nach Schlüsselwörtern zu (Task 12.3: Signatur, nicht beschreibbar).
 */
export function mapInstallError(error: unknown): UpdateInstallOutcome {
  const raw = error instanceof Error ? error.message : String(error);
  const msg = raw.toLowerCase();
  if (/signatur|signature/.test(msg)) {
    return {
      kind: "failed",
      message:
        "Die Update-Signatur ist ungültig — das Update wurde nicht installiert.",
      releaseUrl: RELEASE_URL,
    };
  }
  if (/not writable|nicht beschreibbar|permission denied|schreibgeschützt/.test(msg)) {
    return {
      kind: "failed",
      message:
        "Die App-Datei ist nicht beschreibbar — das Update konnte nicht installiert werden. Bitte die Release-Seite nutzen.",
      releaseUrl: RELEASE_URL,
    };
  }
  if (/download|netzwerk|network/.test(msg)) {
    return {
      kind: "failed",
      message: "Der Download ist fehlgeschlagen — bitte später erneut versuchen.",
      releaseUrl: RELEASE_URL,
    };
  }
  return {
    kind: "failed",
    message: `Installation fehlgeschlagen: ${raw}`,
    releaseUrl: RELEASE_URL,
  };
}

/**
 * Startet Download + Installation (Signatur-Prüfung im Plugin). Ohne
 * Adapter (Browser/Tests ohne Stub) meldet der Outcome einen Fehler mit
 * Release-Link; die App bleibt nutzbar.
 */
export async function installUpdate(
  result: UpdateCheckResult,
  onProgress?: (progress: UpdateProgress) => void,
): Promise<UpdateInstallOutcome> {
  if (!result.version) {
    return { kind: "failed", message: "Kein Update ausgewählt.", releaseUrl: RELEASE_URL };
  }
  if (!adapter?.install) {
    return {
      kind: "failed",
      message: "Installation ist hier nicht möglich — bitte Release-Seite nutzen.",
      releaseUrl: RELEASE_URL,
    };
  }
  try {
    return await adapter.install(result.version, onProgress);
  } catch (error) {
    return mapInstallError(error);
  }
}