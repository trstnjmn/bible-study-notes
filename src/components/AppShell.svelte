<script lang="ts">
  import { onMount } from "svelte";
  import { ui, requestCloseCompactEditor } from "../lib/state.svelte";
  import { currentLayout, isMobile, watchLayout } from "../lib/layout.svelte";
  import { isKeyboardOpen } from "../lib/mobileKeyboard";
  import { initSidebar, sidebarCollapsed } from "../lib/sidebar.svelte";
  import {
    reading,
    readerSurfaceFor,
    readerSidebarWidthPx,
  } from "../lib/reading.svelte";
  import { settings } from "../lib/settings.svelte";
  import SidebarNav from "./SidebarNav.svelte";
  import TabStrip from "./TabStrip.svelte";
  import BottomNav from "./BottomNav.svelte";
  import ExplorerPane from "./ExplorerPane.svelte";
  import NoteEditorPane from "./NoteEditorPane.svelte";
  import BibleArea from "./BibleArea.svelte";
  import ReadingSurface from "./ReadingSurface.svelte";
  import ImportArea from "./ImportArea.svelte";
  import SettingsSection from "./SettingsSection.svelte";
  import SaveGuardDialog from "./SaveGuardDialog.svelte";
  import DeleteNoteDialog from "./DeleteNoteDialog.svelte";
  import DeleteFolderDialog from "./DeleteFolderDialog.svelte";
  import TagManagerDialog from "./TagManagerDialog.svelte";

  // Layout wird bei Resize/Orientierung neu berechnet (Task 3.1/3.5).
  onMount(() => {
    initSidebar();
    return watchLayout();
  });

  const layout = $derived(currentLayout());
  // Mobil (mobile-layout D1/D2): die Plattform entscheidet, nicht die Breite —
  // auf Android sitzt die Navigation in beiden Ausrichtungen unten, die
  // Seiten-Leiste gibt es dort nicht.
  const mobile = $derived(isMobile());
  // Kompakt-Verzweigung (mobile-layout D3): im compact-Layout immer, auf
  // Android (isMobile) in beiden Ausrichtungen — der Editor dann im
  // Einzelpane-Stil (compact) mit eigenem Zurück-Knopf. Auf Desktop füllt
  // der Vollfenster-Editor (showBack) stattdessen das Hauptgebiet.
  const compactBranch = $derived(layout === "compact" || mobile);
  const collapsed = $derived(
    !mobile && layout === "expanded" && sidebarCollapsed(),
  );

  // Lesefläche (Task 8.7): Sidebar-Modus braucht eine zusätzliche
  // Raster-Spalte; die Breite hängt von der Viewport-Begrenzung ab und
  // wird bei Resize neu berechnet (Placement ändert sich, die Fläche
  // bleibt offen und der Editor behält seinen Zustand).
  let resizeTick = $state(0);
  onMount(() => {
    const bump = (): void => {
      resizeTick++;
    };
    window.addEventListener("resize", bump);
    return () => window.removeEventListener("resize", bump);
  });

  // Offene Soft-Tastatur (Nutzer-Wunsch Dez 2026): die untere Navigations-
  // leiste sitzt dann direkt über der Tastatur und verdeckt Inhalt, ohne
  // erreichbar zu sein — sie wird ausgeblendet und kommt mit der Tastatur
  // wieder. Erkennung über die Viewport-Schrumpfung (`isKeyboardOpen`);
  // greift nur auf Android (`mobile`), ein schmales Desktop-Fenster hat
  // keine Tastatur.
  let keyboardOpen = $state(false);
  onMount(() => {
    const onResize = (): void => {
      keyboardOpen = isKeyboardOpen();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  });

  // Die Lesefläche gibt es nur im Notizen-Bereich (Task 7.2, Issue #7):
  // in Bibel/Import/Einstellungen läge sie störend über fremdem Inhalt.
  // Der Lese-Zustand bleibt global — beim Zurückwechseln in die Notizen
  // taucht die Fläche wieder auf.
  const surface = $derived(
    reading.open && ui.activeArea === "notizen"
      ? readerSurfaceFor(layout)
      : null,
  );
  const readerWidth = $derived.by(() => {
    void resizeTick;
    return surface === "sidebar" ? readerSidebarWidthPx() : 0;
  });

  // Gitter-Breite der Lesefläche als CSS-Variable, nur wenn sie als
  // Seitenleiste steht (Breite zieht die Einstellungen-Sektion; per
  // Trenner wird sie seit redesign-note-explorer nicht mehr gezogen).
  const shellStyle = $derived(
    surface === "sidebar" ? `--reader-w: ${readerWidth}px` : "",
  );
</script>

<!--
  Adaptive Hülle (redesign-note-explorer D1, mobile-layout 2.1/3.1):
  - compact  (<600px):   Einzelpane (Explorer ODER Editor) + untere Leiste
  - medium   (600–1023): Navigation + Hauptfläche, obere Navigationsleiste
  - expanded (>=1024px): Navigation + Hauptfläche (Explorer ODER Editor)
  Mobil (Android, beide Ausrichtungen): Navigationsleiste immer unten (D2)
  und der Kompakt-Mechanismus gilt ebenfalls (D3 — Explorer ODER Editor, nie
  beide); die Breiten-Klassen bringen auf Mobil keine Pane-Spalten mehr mit.
  Der Editor füllt auf Desktop das ganze Hauptgebiet (Zurück-Button über
  `ui.compactEditorOpen`); Explorer und Editor teilen sich das Gebiet
  „main", deshalb braucht das Raster keine Area-Switch-Varianten mehr —
  `data-compact-view` dient nur noch der Landscape-Keyboard-Regel.
-->
<div
  class={[
    "app-shell",
    `layout-${layout}`,
    mobile && "mobile",
    mobile && keyboardOpen && "keyboard-open",
    surface === "topsheet" && "reader-top",
    collapsed && "nav-collapsed",
    surface === "sidebar"
      ? settings.readerSidebarSide === "left"
        ? "reader-left"
        : "reader-right"
      : "",
  ]}
  style={shellStyle}
  data-layout={layout}
  data-area={ui.activeArea}
  data-compact-view={ui.activeArea === "notizen" && ui.compactEditorOpen ? "editor" : "list"}
>
  {#if mobile || layout === "compact"}
    <BottomNav />
  {:else if layout === "expanded"}
    <SidebarNav />
  {:else}
    <TabStrip />
  {/if}

  {#if ui.activeArea === "notizen"}
    {#if ui.compactEditorOpen}
      <!-- Vollfenster-Editor (Desktop) bzw. Einzelpane-Editor (Mobil):
           ersetzt den Explorer im selben Gebiet. -->
      <NoteEditorPane
        compact={compactBranch}
        showBack={!compactBranch}
        onBack={requestCloseCompactEditor}
      />
    {:else}
      <ExplorerPane />
    {/if}
  {:else if ui.activeArea === "einstellungen"}
    <SettingsSection />
  {:else if ui.activeArea === "bibel"}
    <BibleArea />
  {:else if ui.activeArea === "import"}
    <ImportArea />
  {/if}

  <!-- Lesefläche für Bibelstellen (Task 8.7): nur im Notizen-Bereich
       (Task 7.2). Der Lese-Zustand bleibt global; die Notiz bleibt beim
       Lesen bearbeitbar, und beim Zurückwechseln in die Notizen kehrt
       die Fläche zurück. -->
  {#if ui.activeArea === "notizen"}
    <ReadingSurface />
  {/if}

  <!-- Globale Dialoge: Navigations-Guard, Lösch-Bestätigung (Task 6.2/6.3),
       Ordner-Lösch-Warnung (add-note-folders 6.1) und Tag-Verwaltung
       (address-user-feedback 2.1). -->
  <SaveGuardDialog />
  <DeleteNoteDialog />
  <DeleteFolderDialog />
  <TagManagerDialog />
</div>

<style>
  .app-shell {
    --nav-w: 236px;
    height: 100%;
    width: 100%;
    display: grid;
    background: var(--panel);
  }
  /* Eingeklappte Seitenleiste: schmale Icon-Spalte (nur expanded). */
  .app-shell.nav-collapsed {
    --nav-w: 60px;
  }

  /* Navigation + Hauptfläche (expanded). Explorer und Editor teilen sich
     das Gebiet „main" (redesign-note-explorer D1) — das Raster wechselt
     nicht mehr, wenn der Editor über die Notizen liegt. */
  .layout-expanded {
    grid-template-columns: var(--nav-w) 1fr;
    grid-template-rows: 1fr;
    grid-template-areas: "nav main";
  }

  /* Obere Navigationsleiste + Hauptfläche (medium) */
  .layout-medium {
    grid-template-columns: 1fr;
    grid-template-rows: 56px 1fr;
    grid-template-areas:
      "nav nav"
      "main main";
  }

  /* Einzelpane + untere Leiste (compact) */
  .layout-compact {
    grid-template-columns: 1fr;
    grid-template-rows: 1fr auto;
    grid-template-areas:
      "main"
      "nav";
  }

  /* Lesefläche als Seitenleiste (Task 8.7): zusätzliche Spalte mit Breite
     --reader-w (aus readerSidebarWidthPx(), bei Resize neu berechnet; die
     Breite stellt die Einstellungen-Sektion ein). Die Fläche gibt es seit
     Task 7.2 nur in den Notizen. */
  .layout-expanded.reader-right {
    grid-template-columns: var(--nav-w) 1fr var(--reader-w);
    grid-template-areas: "nav main reader";
  }
  .layout-expanded.reader-left {
    grid-template-columns: var(--reader-w) var(--nav-w) 1fr;
    grid-template-areas: "reader nav main";
  }
  .layout-medium.reader-right {
    grid-template-columns: 1fr var(--reader-w);
    grid-template-areas:
      "nav nav"
      "main reader";
  }
  .layout-medium.reader-left {
    grid-template-columns: var(--reader-w) 1fr;
    grid-template-areas:
      "nav nav"
      "reader main";
  }

  /* --- Mobil (mobile-layout D2/D3) ----------------------------------------
     Auf Android (Klasse `mobile`) sitzt die Navigationsleiste in beiden
     Ausrichtungen unten (D2). Alle Bereiche (Notizen, Bibel, Import,
     Einstellungen) stehen vollbreit über der Leiste — Explorer und Editor
     teilen sich das Gebiet „main" (D3, nie beide zugleich). Die
     Breiten-Klassen bringen auf Mobil keine Pane-Spalten mehr mit; die
     Regeln stehen am Ende, bei gleicher Specificity gewinnt die spätere. */

  .mobile.layout-medium,
  .mobile.layout-expanded {
    grid-template-columns: 1fr;
    grid-template-rows: 1fr auto;
    grid-template-areas:
      "main"
      "nav";
  }

  /* Notizen + Lesefläche als Seitenleiste (Tablet-Querformat; Tablet-Check
     offen, add-android-build 7.3): Hauptflächen-Spalte + Leseflächen-
     Spalte, Leiste unten. Ohne Trenner (auf Mobil wird die Breite nicht
     per Trenner gezogen). */
  .mobile.layout-medium.reader-right[data-area="notizen"],
  .mobile.layout-expanded.reader-right[data-area="notizen"] {
    grid-template-columns: 1fr var(--reader-w);
    grid-template-rows: 1fr auto;
    grid-template-areas:
      "main reader"
      "nav nav";
  }
  .mobile.layout-medium.reader-left[data-area="notizen"],
  .mobile.layout-expanded.reader-left[data-area="notizen"] {
    grid-template-columns: var(--reader-w) 1fr;
    grid-template-rows: 1fr auto;
    grid-template-areas:
      "reader main"
      "nav nav";
  }
  /* Offene Soft-Tastatur (Nutzer-Wunsch Dez 2026): die untere Leiste sitzt
     dann direkt über der Tastatur und wird ausgeblendet; mit der Tastatur
     kommt sie über das `resize`-Signal wieder. */
  .app-shell.mobile.keyboard-open :global([data-testid="bottom-nav"]) {
    display: none;
  }
  /* Querformat-Entflechtung (mobile-polish-einschub 3.3, Design D4): im
     Querformat belegen der Einschub (oben, max. 45 % Viewport) und die
     Tastatur (unten) den Großteil des Bildschirms — Kopfzeile,
     Werkzeugleiste und untere Leiste weichen, bis die Stelle oder die
     Tastatur geschlossen wird, damit Bibeltext und Schreibzeile sichtbar
     bleiben. Die `keyboard-open`-Klasse stammt aus dem bestehenden
     Mechanismus (Viewport-Schrumpfung via `isKeyboardOpen`) und wird hier
     auf den Top-Sheet-Kontext (`reader-top`) ausgedehnt; die untere Leiste
     deckt bereits die Regel oben ab. */
  @media (orientation: landscape) {
    .app-shell.mobile.keyboard-open.reader-top[data-area="notizen"][data-compact-view="editor"]
      :global(.editor-top),
    .app-shell.mobile.keyboard-open.reader-top[data-area="notizen"][data-compact-view="editor"]
      :global(.editor-toolbar) {
      display: none;
    }
  }
</style>