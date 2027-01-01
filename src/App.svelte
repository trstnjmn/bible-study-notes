<script lang="ts">
  import { onMount } from "svelte";
  import { isTauri } from "@tauri-apps/api/core";
  import { initTheme } from "./lib/theme.svelte";
  import { initSettings } from "./lib/settings.svelte";
  import { refreshAppStatus } from "./lib/status.svelte";
  import { applyStartupArea } from "./lib/startup";
  import { refreshNotes, refreshFolders } from "./lib/state.svelte";
  import { runAutoUpdateCheck } from "./lib/updateFlow.svelte";
  import { platform } from "./lib/platform.svelte";
  import { registerAndroidBackHandler } from "./lib/androidBack.svelte";
  import { bootstrapTauri } from "./lib/tauriBootstrap";
  import AppShell from "./components/AppShell.svelte";

  onMount(async () => {
    // Echtes SQLite-Backend und (nur Desktop) Update-Adapter registrieren
    // (add-android-build Task 2.3); Tests injizieren einen Stub-Adapter.
    if (await isTauri()) {
      await bootstrapTauri();
    }
    // Darstellungslage laden und Token anwenden (Task 4.1); initTheme wählt
    // den passenden Adapter (Tauri-Store oder localStorage).
    await initTheme();
    // Einstellungen laden (Task 5.1); ungültige Werte fallen auf die
    // dokumentierten Defaults zurück.
    await initSettings();
    await refreshNotes();
    // Ordner-Baum für den Ordner-Filter (Spec: note-folders).
    await refreshFolders();
    // Speicherstand für Import/Daten-Gruppen (Task 5.5).
    await refreshAppStatus();
    // Erststart (#35): ohne importierte Bibel auf der Bibel-Seite starten.
    applyStartupArea();
    // Automatischer Update-Check (Task 12.2): feuer-und-vergessen, nur
    // wenn die Einstellung aktiv ist; Fehler bleiben still. Läuft auch
    // unter Android (dortiger Adapter: android-updates).
    if (platform() === "desktop" || platform() === "android") {
      void runAutoUpdateCheck();
    }
    // Android-Zurück-Taste/Geste: die Native-Seite fragt bei jedem Tritt
    // hier die Kette ab (add-android-build, Nutzer-Feedback). Desktop und
    // Browser behalten das plattformeigene Verhalten.
    if (platform() === "android") {
      registerAndroidBackHandler();
    }
  });
</script>

<AppShell />