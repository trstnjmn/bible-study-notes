<script lang="ts">
  import { onMount } from "svelte";
  import {
    ui,
    requestCloseCompactEditor,
    initNotesCollapsed,
    toggleNotesCollapsed,
  } from "../lib/state.svelte";
  import { currentLayout, isMobile, watchLayout } from "../lib/layout.svelte";
  import { isKeyboardOpen } from "../lib/mobileKeyboard";
  import { initSidebar, sidebarCollapsed } from "../lib/sidebar.svelte";
  import {
    initPanes,
    listWidthPx,
    setListWidth,
  } from "../lib/panes.svelte";
  import {
    reading,
    closeReader,
    readerSurfaceFor,
    readerSidebarWidthPx,
  } from "../lib/reading.svelte";
  import {
    settings,
    setSetting,
    SIDEBAR_WIDTH_MIN,
    SIDEBAR_WIDTH_MAX,
  } from "../lib/settings.svelte";
  import SidebarNav from "./SidebarNav.svelte";
  import TabStrip from "./TabStrip.svelte";
  import BottomNav from "./BottomNav.svelte";
  import NoteListPane from "./NoteListPane.svelte";
  import NoteEditorPane from "./NoteEditorPane.svelte";
  import PaneDivider from "./PaneDivider.svelte";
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
    initPanes();
    initNotesCollapsed();
    return watchLayout();
  });

  const layout = $derived(currentLayout());
  // Mobil (mobile-layout D1/D2): die Plattform entscheidet, nicht die Breite —
  // auf Android sitzt die Navigation in beiden Ausrichtungen unten, die
  // Seiten-Leiste/Einklappung gibt es dort nicht.
  const mobile = $derived(isMobile());
  // Kompakt-Verzweigung (mobile-layout D3): im compact-Layout immer, auf
  // Android (isMobile) in beiden Ausrichtungen — Liste ODER Editor, nie
  // beide Pane. Auf Desktop bleibt sie dem compact-Layout vorbehalten.
  const compactBranch = $derived(layout === "compact" || mobile);
  const collapsed = $derived(
    !mobile && layout === "expanded" && sidebarCollapsed(),
  );
  // Notizspalte eingeklappt (mobile-layout D4): nur im Desktop-expanded-
  // Layout. In medium/compact wird die Liste immer angezeigt — dort greift
  // der Kompakt-Mechanismus bzw. das Zwei-Pane-Raster.
  const notesCollapsedActive = $derived(
    !mobile && layout === "expanded" && ui.notesCollapsed,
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

  /** Zurück zur Liste: der Einschub sperrt den Editor nicht und bliebe sonst
   *  über der Notizliste stehen. */
  function closeEditor(): void {
    if (surface === "topsheet") closeReader();
    requestCloseCompactEditor();
  }

  // --- Resize-Trenner (Task 8.1, Issue #10) --------------------------------
  // Linker Trenner: Notizliste <-> Editor (Breite aus panes.svelte.ts,
  // sofort persistiert). Rechter Trenner: Editor <-> Leseflächen-
  // Seitenleiste (Breite aus settings.readerSidebarWidth; laufend nur
  // geklemmt, persistiert beim Loslassen). Pfeiltasten: 16-px-Schritte.
  const KEYBOARD_STEP = 16;

  let listDrag = $state<{ x0: number; w0: number } | null>(null);

  function listGrab(clientX: number): void {
    listDrag = { x0: clientX, w0: listWidthPx() };
  }
  function listMove(clientX: number): void {
    if (!listDrag) return;
    setListWidth(listDrag.w0 + (clientX - listDrag.x0));
  }
  function listRelease(): void {
    listDrag = null;
  }
  function listKey(direction: number): void {
    setListWidth(listWidthPx() + direction * KEYBOARD_STEP);
  }

  let readerDrag = $state<{ x0: number; w0: number; sign: number } | null>(
    null,
  );

  function readerGrab(clientX: number): void {
    readerDrag = {
      x0: clientX,
      w0: settings.readerSidebarWidth,
      // Links liegt die Lesefläche vor der Navigation: nach rechts ziehen
      // macht sie breiter. Rechts liegt sie nach dem Editor: nach links.
      sign: settings.readerSidebarSide === "left" ? 1 : -1,
    };
  }
  function readerMove(clientX: number): void {
    if (!readerDrag) return;
    const px = readerDrag.w0 + readerDrag.sign * (clientX - readerDrag.x0);
    settings.readerSidebarWidth = Math.max(
      SIDEBAR_WIDTH_MIN,
      Math.min(SIDEBAR_WIDTH_MAX, Math.round(px)),
    );
  }
  function readerRelease(): void {
    if (!readerDrag) return;
    // Endwert erneut klemmen und persistieren (setSetting validiert).
    setSetting("readerSidebarWidth", settings.readerSidebarWidth);
    readerDrag = null;
  }
  function readerKey(direction: number): void {
    // Rechts = Seitenleiste breiter, links = schmaler — unabhängig davon,
    // auf welcher Seite sie steht.
    settings.readerSidebarWidth = Math.max(
      SIDEBAR_WIDTH_MIN,
      Math.min(SIDEBAR_WIDTH_MAX, settings.readerSidebarWidth + direction * KEYBOARD_STEP),
    );
  }

  // Gitter-Breite(n) als CSS-Variablen: Liste immer, Lesefläche nur wenn
  // sie als Seitenleiste steht.
  const shellStyle = $derived(
    [
      `--list-w: ${listWidthPx()}px`,
      surface === "sidebar" ? `--reader-w: ${readerWidth}px` : "",
    ]
      .filter(Boolean)
      .join("; "),
  );
</script>

<!--
  Adaptive Hülle (OpenSpec tasks 3.1–3.3, mobile-layout 2.1/3.1):
  - compact  (<600px):   Einzelpane (Liste ODER Editor) + untere Leiste
  - medium   (600–1023): Liste + Editor, obere Navigationsleiste
  - expanded (>=1024px): Navigation + Liste + Editor (drei Pane)
  Mobil (Android, beide Ausrichtungen): Navigationsleiste immer unten (D2)
  und der Kompakt-Mechanismus gilt ebenfalls (D3 — Liste ODER Editor, nie
  beide); die Breiten-Klassen bringen auf Mobil keine Pane-Spalten mehr mit.
-->
<div
  class={[
    "app-shell",
    `layout-${layout}`,
    mobile && "mobile",
    mobile && keyboardOpen && "keyboard-open",
    surface === "topsheet" && "reader-top",
    collapsed && "nav-collapsed",
    notesCollapsedActive && "notes-collapsed",
    surface === "sidebar"
      ? settings.readerSidebarSide === "left"
        ? "reader-left"
        : "reader-right"
      : "",
  ]}
  style={shellStyle}
  data-layout={layout}
  data-area={ui.activeArea}
  data-compact-view={compactBranch && ui.activeArea === "notizen" && ui.compactEditorOpen ? "editor" : "list"}
>
  {#if mobile || layout === "compact"}
    <BottomNav />
  {:else if layout === "expanded"}
    <SidebarNav />
  {:else}
    <TabStrip />
  {/if}

  {#if ui.activeArea === "notizen"}
    {#if compactBranch}
      {#if ui.compactEditorOpen}
        <NoteEditorPane compact={true} onBack={closeEditor} />
      {:else}
        <NoteListPane />
      {/if}
    {:else if notesCollapsedActive}
      <!-- Notizspalte eingeklappt (mobile-layout D4): schmale Rail zum
           Wieder-Öffnen; Editor und Lesefläche nutzen die gewonnene Breite.
           Der Listen-Trenner wird nicht gerendert (siehe unten). -->
      <button
        type="button"
        class="notes-rail"
        aria-label="Notizspalte einblenden"
        title="Notizspalte einblenden"
        data-testid="notes-rail-open"
        onclick={() => toggleNotesCollapsed()}
      >
        <svg class="ico" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <polyline points="10 9 13 12 10 15" />
        </svg>
      </button>
      <NoteEditorPane />
    {:else}
      <NoteListPane />
      <NoteEditorPane />
    {/if}
  {:else if ui.activeArea === "einstellungen"}
    <SettingsSection />
  {:else if ui.activeArea === "bibel"}
    <BibleArea />
  {:else if ui.activeArea === "import"}
    <ImportArea />
  {/if}

  <!-- Resize-Trenner (Task 8.1, Issue #10): nur im Desktop-Layout mit
       Notizen. Der linke trennt Liste und Editor, der rechte (nur wenn die
       Lesefläche als Seitenleiste steht) Editor und Seitenleiste. Auf Mobil
       gibt es keine Zwei-Pane-Struktur (D3), deshalb keine Trenner. Ist die
       Notizspalte eingeklappt (D4), entfällt der linke Trenner mit. -->
  {#if layout === "expanded" && ui.activeArea === "notizen" && !mobile}
    {#if !notesCollapsedActive}
      <PaneDivider
        area="div"
        label="Breite der Notizliste ändern"
        testId="pane-divider-list"
        onGrab={listGrab}
        onMove={listMove}
        onRelease={listRelease}
        onKey={listKey}
      />
    {/if}
    {#if surface === "sidebar"}
      <PaneDivider
        area="div2"
        label="Breite der Lese-Seitenleiste ändern"
        testId="pane-divider-reader"
        onGrab={readerGrab}
        onMove={readerMove}
        onRelease={readerRelease}
        onKey={readerKey}
      />
    {/if}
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
    /* Fallback; live gesetzt aus panes.svelte.ts (Task 8.1). */
    --list-w: 332px;
    height: 100%;
    width: 100%;
    display: grid;
    background: var(--panel);
  }
  /* Eingeklappte Seitenleiste: schmale Icon-Spalte (nur expanded). */
  .app-shell.nav-collapsed {
    --nav-w: 60px;
  }

  /* Drei Pane (expanded). Zwischen Liste und Editor steht eine 8-px-Trenner-
     spalte ("div"), über die die Listenbreite zieht (Task 8.1). */
  .layout-expanded {
    grid-template-columns: var(--nav-w) var(--list-w) 8px 1fr;
    grid-template-rows: 1fr;
    grid-template-areas: "nav list div editor";
  }

  /* Zwei Pane + obere Leiste (medium) */
  .layout-medium {
    grid-template-columns: 312px 1fr;
    grid-template-rows: 56px 1fr;
    grid-template-areas:
      "nav nav"
      "list editor";
  }

  /* Einzelpane + untere Leiste (compact) */
  .layout-compact {
    grid-template-columns: 1fr;
    grid-template-rows: 1fr auto;
    grid-template-areas:
      "list"
      "nav";
  }
  /* Der Editor ersetzt die Liste, sobald er im Einzelpane offen ist.
     Attribut statt :has(), weil Svelte :has()-Selektoren auf den
     Komponenten-Scope begrenzt — über Komponentengrenzen hinweg hätte
     der Selektor nie gegriffen. */
  .layout-compact[data-compact-view="editor"] {
    grid-template-areas:
      "editor"
      "nav";
  }

  /* Bereiche ohne Notiz-Pane (Bibel, Import, Einstellungen) nutzen das
     "main"-Gebiet; die Notizen-Gitter bleiben unverändert. */
  .layout-expanded[data-area]:not([data-area="notizen"]) {
    grid-template-columns: var(--nav-w) 1fr;
    grid-template-areas: "nav main";
  }
  .layout-medium[data-area]:not([data-area="notizen"]) {
    grid-template-areas:
      "nav nav"
      "main main";
  }
  .layout-compact[data-area]:not([data-area="notizen"]) {
    grid-template-areas:
      "main"
      "nav";
  }

  /* Lesefläche als Seitenleiste (Task 8.7): zusätzliche Spalte mit Breite
     --reader-w (aus readerSidebarWidthPx(), bei Resize neu berechnet; per
     Trenner resizeable, Task 8.1 — Trennerspalte "div2" an ihrer Kante).
     Die Fläche gibt es seit Task 7.2 nur in den Notizen — für die anderen
     Bereiche braucht es keine Raster-Varianten mehr. */
  .layout-expanded.reader-right {
    grid-template-columns: var(--nav-w) var(--list-w) 8px 1fr 8px var(--reader-w);
    grid-template-areas: "nav list div editor div2 reader";
  }
  .layout-expanded.reader-left {
    grid-template-columns: var(--reader-w) 8px var(--nav-w) var(--list-w) 8px 1fr;
    grid-template-areas: "reader div2 nav list div editor";
  }
  .layout-medium.reader-right {
    grid-template-columns: 312px 1fr var(--reader-w);
    grid-template-areas:
      "nav nav"
      "list editor reader";
  }
  .layout-medium.reader-left {
    grid-template-columns: var(--reader-w) 312px 1fr;
    grid-template-areas:
      "nav nav"
      "reader list editor";
  }

  /* Notizspalte eingeklappt (mobile-layout D4, nur Desktop-expanded): eine
     schmale Rail (44 px) ersetzt die Listen-Spalte, Editor/Lesefläche nutzen
     die gewonnene Breite; der Listen-Trenner („div") wird nicht gerendert.
     Höhere Specificity als die drei-Pane-Regeln oben, deshalb kein Umbau. */
  .layout-expanded.notes-collapsed {
    grid-template-columns: var(--nav-w) 44px 1fr;
    grid-template-areas: "nav rail editor";
  }
  .layout-expanded.notes-collapsed.reader-right {
    grid-template-columns: var(--nav-w) 44px 1fr 8px var(--reader-w);
    grid-template-areas: "nav rail editor div2 reader";
  }
  .layout-expanded.notes-collapsed.reader-left {
    grid-template-columns: var(--reader-w) 8px var(--nav-w) 44px 1fr;
    grid-template-areas: "reader div2 nav rail editor";
  }
  .notes-rail {
    grid-area: rail;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 12px 0;
    border-right: 1px solid var(--line);
    background: var(--panel);
    color: var(--muted);
  }
  .notes-rail:hover {
    color: var(--text);
    background: var(--panel-2);
  }
  .notes-rail .ico {
    width: 20px;
    height: 20px;
  }

  /* --- Mobil (mobile-layout D2/D3) ----------------------------------------
     Auf Android (Klasse `mobile`) sitzt die Navigationsleiste in beiden
     Ausrichtungen unten (D2). Der Kompakt-Mechanismus (D3) gilt ebenfalls
     in beiden Ausrichtungen: im Notizen-Bereich wird Liste ODER Editor
     gerendert (nie beide), vollbreit über der Leiste — das Raster-Gebiet
     des Panes wechselt per `data-compact-view` (wie im compact-Layout).
     Die Breiten-Klassen bringen auf Mobil keine Pane-Spalten mehr mit; die
     Regeln stehen am Ende, bei gleicher Specificity gewinnt die spätere. */

  /* Bereiche ohne Notiz-Pane (Bibel, Import, Einstellungen): vollbreit
     über die Leiste (Spec: Bible uses full width on mobile). */
  .mobile.layout-medium[data-area]:not([data-area="notizen"]),
  .mobile.layout-expanded[data-area]:not([data-area="notizen"]) {
    grid-template-columns: 1fr;
    grid-template-rows: 1fr auto;
    grid-template-areas:
      "main"
      "nav";
  }

  /* Notizen ohne Lesefläche: eine inhaltliche Spalte (Liste oder Editor)
     über der Leiste. */
  .mobile.layout-medium[data-area="notizen"],
  .mobile.layout-expanded[data-area="notizen"] {
    grid-template-columns: 1fr;
    grid-template-rows: 1fr auto;
    grid-template-areas:
      "list"
      "nav";
  }
  .mobile.layout-medium[data-area="notizen"][data-compact-view="editor"],
  .mobile.layout-expanded[data-area="notizen"][data-compact-view="editor"] {
    grid-template-areas:
      "editor"
      "nav";
  }

  /* Notizen + Lesefläche als Seitenleiste (Tablet-Querformat; Tablet-Check
     offen, add-android-build 7.3): Pane-Spalte + Leseflächen-Spalte, Leiste
     unten. Ohne Trenner (auf Mobil wird die Breite nicht per Trenner
     gezogen). Das Pane-Gebiet folgt `data-compact-view`. */
  .mobile.layout-medium.reader-right[data-area="notizen"],
  .mobile.layout-expanded.reader-right[data-area="notizen"] {
    grid-template-columns: 1fr var(--reader-w);
    grid-template-rows: 1fr auto;
    grid-template-areas:
      "list reader"
      "nav nav";
  }
  .mobile.layout-medium.reader-right[data-area="notizen"][data-compact-view="editor"],
  .mobile.layout-expanded.reader-right[data-area="notizen"][data-compact-view="editor"] {
    grid-template-areas:
      "editor reader"
      "nav nav";
  }
  .mobile.layout-medium.reader-left[data-area="notizen"],
  .mobile.layout-expanded.reader-left[data-area="notizen"] {
    grid-template-columns: var(--reader-w) 1fr;
    grid-template-rows: 1fr auto;
    grid-template-areas:
      "reader list"
      "nav nav";
  }
  .mobile.layout-medium.reader-left[data-area="notizen"][data-compact-view="editor"],
  .mobile.layout-expanded.reader-left[data-area="notizen"][data-compact-view="editor"] {
    grid-template-areas:
      "reader editor"
      "nav nav";
  }

  /* Einschub von oben (Handys, auf Tablets wählbar): eigene Zeile über dem
     Pane — die Notiz rückt nach unten, nichts wird verdeckt. */
  .app-shell.mobile.reader-top[data-area="notizen"] {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr) auto;
    grid-template-areas:
      "reader"
      "list"
      "nav";
  }
  .app-shell.mobile.reader-top[data-area="notizen"][data-compact-view="editor"] {
    grid-template-areas:
      "reader"
      "editor"
      "nav";
  }
  /* Handy quer mit offener Tastatur: der Rest reicht nur für Bibeltext
     und Textzeilen — Kopfzeile, Werkzeugleiste und Navigation weichen, bis die
     Stelle oder die Tastatur geschlossen wird. Die Werkzeugleiste läge sonst
     über der Zeile mit dem Cursor. */
  @media (max-height: 300px) {
    .app-shell.mobile.reader-top[data-compact-view="editor"] :global(.editor-top),
    .app-shell.mobile.reader-top[data-compact-view="editor"] :global(.editor-toolbar),
    .app-shell.mobile.reader-top[data-compact-view="editor"]
      :global([data-testid="bottom-nav"]) {
      display: none;
    }
  }
  /* Offene Soft-Tastatur (Nutzer-Wunsch Dez 2026): die untere Leiste sitzt
     dann direkt über der Tastatur und wird ausgeblendet; mit der Tastatur
     kommt sie über das `resize`-Signal wieder. */
  .app-shell.mobile.keyboard-open :global([data-testid="bottom-nav"]) {
    display: none;
  }
</style>