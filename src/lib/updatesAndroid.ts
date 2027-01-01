/**
 * Android-Update-Adapter (address-feedback-round-3, Design D10).
 *
 * Android erlaubt kein stilles Selbst-Update: Der Rust-Kern prüft GitHub-
 * Releases, lädt das Universal-APK mit Fortschritt in den Cache und öffnet
 * über das Kotlin-Plugin den System-Installer. Dieser Adapter übersetzt die
 * drei Befehle in das gemeinsame `UpdatesAdapter`-Interface.
 */
import { Channel, invoke } from "@tauri-apps/api/core";
import {
  RELEASE_URL,
  type UpdateCheckResult,
  type UpdateInstallOutcome,
  type UpdateProgress,
  type UpdatesAdapter,
} from "./updates";
import { APP_VERSION } from "./version";

interface AndroidCheckResponse {
  status: string;
  version?: string | null;
  notes?: string | null;
  assetUrl?: string | null;
  assetSize?: number | null;
  digest?: string | null;
  message?: string | null;
}

interface AndroidInstallResponse {
  status: string;
  message?: string | null;
}

interface AndroidRelease {
  version: string;
  assetUrl: string;
  assetSize: number | null;
  digest: string | null;
}

const DEFAULT_PERMISSION_MESSAGE =
  "Bitte erlaube „Unbekannte Apps installieren“ für Bible Study Notes und tippe danach auf „Erneut installieren“.";
const DEFAULT_INSTALLER_MESSAGE = "Installer geöffnet — Installation dort bestätigen.";

export function androidUpdatesAdapter(): UpdatesAdapter {
  /** Zuletzt gefundene Release, damit `install` nicht erneut prüfen muss. */
  let lastRelease: AndroidRelease | null = null;

  async function check(): Promise<UpdateCheckResult> {
    const res = await invoke<AndroidCheckResponse>("android_check_update");
    if (res.status === "available" && res.version && res.assetUrl) {
      lastRelease = {
        version: res.version,
        assetUrl: res.assetUrl,
        assetSize: res.assetSize ?? null,
        digest: res.digest ?? null,
      };
      return {
        status: "available",
        version: res.version,
        notes: res.notes ?? undefined,
      };
    }
    lastRelease = null;
    if (res.status === "up-to-date") {
      return { status: "up-to-date", version: res.version ?? APP_VERSION };
    }
    return { status: "failed" };
  }

  return {
    check,
    async install(version, onProgress): Promise<UpdateInstallOutcome> {
      let release = lastRelease && lastRelease.version === version ? lastRelease : null;
      if (!release) {
        const result = await check();
        if (result.status !== "available") {
          return {
            kind: "failed",
            message: "Das angezeigte Update ist nicht mehr verfügbar.",
            releaseUrl: RELEASE_URL,
          };
        }
        release = lastRelease;
      }
      if (!release) {
        return {
          kind: "failed",
          message: "Das angezeigte Update ist nicht mehr verfügbar.",
          releaseUrl: RELEASE_URL,
        };
      }

      const channel = new Channel<UpdateProgress>();
      channel.onmessage = (progress) => {
        onProgress?.({
          received: progress.received,
          total: progress.total ?? null,
        });
      };
      // Fehler werfen und von updates.ts in deutsche Meldungen mappen lassen.
      await invoke("android_download_update", {
        version,
        assetUrl: release.assetUrl,
        assetSize: release.assetSize,
        digest: release.digest,
        onProgress: channel,
      });
      const install = await invoke<AndroidInstallResponse>("android_install_update", {
        version,
      });
      if (install.status === "needs-permission") {
        return {
          kind: "needs-permission",
          message: install.message || DEFAULT_PERMISSION_MESSAGE,
        };
      }
      if (install.status === "installer-opened") {
        return {
          kind: "installer-opened",
          message: install.message || DEFAULT_INSTALLER_MESSAGE,
        };
      }
      return {
        kind: "failed",
        message: install.message || "Installation fehlgeschlagen.",
        releaseUrl: RELEASE_URL,
      };
    },
  };
}
