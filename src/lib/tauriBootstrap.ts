/**
 * Tauri-Bootstrapping (add-android-build Task 2.3).
 *
 * Kapselt das, was App.svelte beim Start innerhalb von Tauri einmalig tut:
 * das SQLite-Backend aktivieren und plattformabhängig den Update-Adapter
 * registrieren: Desktop nutzt `tauri-plugin-updater`, Android den eigenen
 * GitHub-Release-/System-Installer-Weg (address-feedback-round-3, D10).
 *
 * Als eigenes Modul, damit die Registrierung per Test prüfbar ist
 * (gemocktes `platform_kind`, kein Mount der ganzen App).
 */
import { setBackend } from "./state.svelte";
import { tauriBackend } from "./api";
import { initPlatform, platform } from "./platform.svelte";
import { setUpdatesAdapter } from "./updates";
import { tauriUpdatesAdapter } from "./updatesTauri";
import { androidUpdatesAdapter } from "./updatesAndroid";

export async function bootstrapTauri(): Promise<void> {
  // Echtes SQLite-Backend nur innerhalb von Tauri; im Browser bleibt das
  // In-Memory-Backend aktiv (Entwurf-/Testbetrieb).
  setBackend(tauriBackend);
  await initPlatform();
  // Signierten Update-Check über GitHub-Releases registrieren (Task 12.1);
  // Tests injizieren einen Stub-Adapter. Unter Android übernimmt der eigene
  // GitHub-/System-Installer-Adapter (D10).
  setUpdatesAdapter(
    platform() === "android" ? androidUpdatesAdapter() : tauriUpdatesAdapter(),
  );
}