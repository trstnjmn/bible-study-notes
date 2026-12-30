import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import AppShell from "./AppShell.svelte";
import appShellSrc from "./AppShell.svelte?raw";
import bottomNavSrc from "./BottomNav.svelte?raw";
import noteEditorSrc from "./NoteEditorPane.svelte?raw";
import explorerSrc from "./ExplorerPane.svelte?raw";
import sidebarNavSrc from "./SidebarNav.svelte?raw";
import tabStripSrc from "./TabStrip.svelte?raw";
import { platformKind } from "../lib/api";
import { initPlatform } from "../lib/platform.svelte";
import {
  backend,
  cancelAutosave,
  clearTagsState,
  closeCompactEditor,
  drafts,
  notes,
  refreshNotes,
  refreshTags,
  selectNote,
  setActiveArea,
  setSearchQuery,
  tagsState,
  ui,
} from "../lib/state.svelte";
import { resetExplorer } from "../lib/explorer.svelte";
import {
  initSettings,
  resetSettings,
  setBool,
  setSetting,
} from "../lib/settings.svelte";
import { closeReader, openReference, reading } from "../lib/reading.svelte";
import { appStatus, resetAppStatus } from "../lib/status.svelte";

// Plattform-Befehl mocken, damit die Mobil-Navigations-Tests „android"
// deterministisch setzen können (Muster: ExplorerPane.test.ts); alle
// übrigen api-Funktionen bleiben Original.
vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, platformKind: vi.fn() };
});

const platformKindMock = vi.mocked(platformKind);

/** Setzt die Viewport-Breite und stößt ein Resize-Anlassung aus. */
function setViewport(width: number): void {
  Object.defineProperty(window, "innerWidth", {
    value: width,
    configurable: true,
    writable: true,
  });
  window.dispatchEvent(new Event("resize"));
}

// app.css und editor.css werden per fs gelesen: Vites CSS-Modul-Handling
// stummt ?raw-Importe von CSS-Dateien im Test-Bundle auf leere Module ab.
// Vitest läuft stets vom Projektroot aus, daher ist process.cwd() hier
// deterministisch.
const appCss = readFileSync(resolve(process.cwd(), "src/app.css"), "utf-8");
const editorCss = readFileSync(resolve(process.cwd(), "src/editor.css"), "utf-8");

/** Liest den Deklarationsblock einer CSS-Regel aus einem Komponenten-Quelltext. */
function cssRule(src: string, selector: string): string {
  const start = src.indexOf(selector);
  if (start === -1) return "";
  const open = src.indexOf("{", start);
  const close = src.indexOf("}", open);
  return src.slice(open + 1, close);
}

/** Prüft, dass eine CSS-Regel die genannten Deklarationen enthält. */
function expectDeclarations(src: string, selector: string, decls: string[]): void {
  const block = cssRule(src, selector);
  expect(block, `CSS-Regel "${selector}" gefunden`).not.toBe("");
  for (const decl of decls) {
    expect(block, `"${selector}" enthält "${decl}"`).toContain(decl);
  }
}

/** Prüft eine Regel innerhalb eines @media-Blocks (Touch-Ziele < 1024 px). */
function expectMediaDeclarations(src: string, selector: string, decls: string[]): void {
  const mediaBlocks = src.match(/@media \(max-width: 1023px\)\s*\{[\s\S]*?\n  \}/g) ?? [];
  const combined = mediaBlocks.join("\n");
  expect(combined, `Media-Query für "${selector}" gefunden`).toContain(selector);
  const block = cssRule(combined, selector);
  for (const decl of decls) {
    expect(block, `"${selector}" enthält im Touch-Layout "${decl}"`).toContain(decl);
  }
}

async function seedNote(title: string, body: string): Promise<string> {
  const note = await backend.createNote({
    title,
    bodyText: body,
  });
  await refreshNotes();
  return note.id;
}

beforeEach(async () => {
  // Modul-State zwischen Tests zurücksetzen.
  setActiveArea("notizen");
  setSearchQuery("");
  ui.listScrollTop = 0;
  ui.activeTagId = null;
  ui.tagManagerOpen = false;
  clearTagsState();
  selectNote(null); // selectedNoteId = null, isNewNote = false
  closeCompactEditor(); // compactEditorOpen = false, isNewNote = false
  for (const key of Object.keys(drafts)) delete drafts[key];
  notes.splice(0, notes.length);
  // Backend-Speicher (In-Memory-Stub) ebenfalls leeren, sonst sammeln sich
  // über das File hinweg Notizen an (Zähl-Assertionen).
  await backend.resetAll();
  // Einstellungen frisch (Defaults), damit Tests den Autosave-Schalter
  // gefahrlos umschalten können.
  resetSettings();
  localStorage.clear();
  await initSettings();
  // Explorer-Zustand frisch (Views-Modus + Auswahl); Storage ist gerade
  // geleert.
  resetExplorer();
  ui.activeFolderId = null;
  // Lesefläche geschlossen zurücksetzen (modulglobaler Zustand).
  closeReader();
  reading.reference = null;
  reading.body = null;
  reading.noteRefs = [];
  reading.noteRefIndex = -1;
  // Bibel-Stand zurücksetzen (einzelne Tests setzen hasBible für den
  // Bibel-Bereich; der Standard ist „ohne Import“).
  resetAppStatus();
});

afterEach(() => {
  cleanup();
  cancelAutosave();
  setViewport(1440);
});

describe("AppShell Layouts (Tasks 3.1–3.3)", () => {
  it("zeigt bei 390px compact: untere Leiste, ein Pane, keine Sidebar", () => {
    setViewport(390);
    render(AppShell);
    const shell = document.querySelector(".app-shell")!;
    expect(shell.getAttribute("data-layout")).toBe("compact");
    expect(screen.getByTestId("bottom-nav")).toBeTruthy();
    expect(screen.queryByTestId("sidebar-nav")).toBeNull();
    expect(screen.queryByTestId("tab-nav")).toBeNull();
    // Einzelpane: nur die Liste, kein Editor gleichzeitig.
    expect(screen.getByTestId("note-list")).toBeTruthy();
    expect(screen.queryByTestId("note-editor")).toBeNull();
  });

  it("zeigt bei 768px medium: obere Leiste, Explorer füllt die Fläche", () => {
    setViewport(768);
    render(AppShell);
    const shell = document.querySelector(".app-shell")!;
    expect(shell.getAttribute("data-layout")).toBe("medium");
    expect(screen.getByTestId("tab-nav")).toBeTruthy();
    expect(screen.queryByTestId("bottom-nav")).toBeNull();
    // Explorer statt Liste + Editor (redesign-note-explorer D1).
    expect(screen.getByTestId("note-list")).toBeTruthy();
    expect(screen.queryByTestId("note-editor")).toBeNull();
  });

  it("zeigt bei 1440px expanded: Sidebar, Explorer füllt die Fläche", () => {
    setViewport(1440);
    render(AppShell);
    const shell = document.querySelector(".app-shell")!;
    expect(shell.getAttribute("data-layout")).toBe("expanded");
    expect(screen.getByTestId("sidebar-nav")).toBeTruthy();
    expect(screen.getByTestId("note-list")).toBeTruthy();
    expect(screen.queryByTestId("note-editor")).toBeNull();
  });

  it("klappt die linke Navigation ein und wieder aus", async () => {
    setViewport(1440);
    localStorage.clear();
    render(AppShell);
    const shell = document.querySelector(".app-shell")!;
    const nav = screen.getByTestId("sidebar-nav");
    const toggle = screen.getByTestId("sidebar-toggle");
    expect(nav.getAttribute("data-collapsed")).toBe("false");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    await fireEvent.click(toggle);
    expect(nav.getAttribute("data-collapsed")).toBe("true");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(shell.classList.contains("nav-collapsed")).toBe(true);
    expect(localStorage.getItem("bnotes.sidebar.collapsed.v1")).toBe("1");
    // Navigationsziele bleiben per aria-label/title erreichbar.
    expect(screen.getByLabelText("Bibel").getAttribute("title")).toBe("Bibel");

    await fireEvent.click(toggle);
    expect(nav.getAttribute("data-collapsed")).toBe("false");
    expect(shell.classList.contains("nav-collapsed")).toBe(false);
    localStorage.clear();
  });

  it("schaltet Bereiche über die Navigation und markiert das aktive Element (Task 3.2)", async () => {
    setViewport(1440);
    render(AppShell);
    const einstellungen = screen.getByLabelText("Einstellungen");
    await fireEvent.click(einstellungen);
    expect(ui.activeArea).toBe("einstellungen");
    expect(einstellungen.getAttribute("aria-current")).toBe("page");
    // Notiz-Pane weichen dem Darstellungsbereich (Task 4).
    expect(screen.queryByTestId("note-list")).toBeNull();
    expect(screen.getByTestId("appearance-section")).toBeTruthy();
  });

  it("öffnet im compact-Layout den Editor mit Zurück-Steuerung (Task 3.3)", async () => {
    setViewport(390);
    const id = await seedNote("Testnotiz", "Inhalt");
    render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-card-${id}`));
    // Editor ist jetzt sichtbar, Liste verdeckt.
    expect(screen.getByTestId("note-editor").getAttribute("data-note-id")).toBe(id);
    expect(screen.queryByTestId("note-list")).toBeNull();
    const back = screen.getByTestId("editor-back");
    await fireEvent.click(back);
    expect(screen.getByTestId("note-list")).toBeTruthy();
    expect(screen.queryByTestId("note-editor")).toBeNull();
  });

  it("öffnet im compact-Layout einen neuen Notizen-Entwurf (Task 3.3)", async () => {
    setViewport(390);
    render(AppShell);
    await fireEvent.click(screen.getByTestId("new-note"));
    // Der Editor übernimmt den Einzelpane, die Liste weicht.
    expect(screen.getByTestId("note-editor")).toBeTruthy();
    expect(screen.queryByTestId("note-list")).toBeNull();
    expect(screen.queryByTestId("editor-empty")).toBeNull();
    expect(screen.getByLabelText("Zurück zur Liste")).toBeTruthy();
  });

  it("legt eine neue Notiz an und migriert den Entwurf nach dem Speichern (Task 3.3)", async () => {
    setBool("autosave", false);
    setViewport(1440);
    render(AppShell);
    await fireEvent.click(screen.getByTestId("new-note"));
    expect(ui.isNewNote).toBe(true);
    expect(screen.queryByTestId("editor-empty")).toBeNull();

    const title = screen.getByTestId("editor-title") as HTMLInputElement;
    title.value = "Erstentwurf";
    await fireEvent.input(title);
    // Inhalt über die Toolbar: der Referenz-Picker (Task 7.8) öffnet sich.
    // Buch wählen und das ganze Kapitel einfügen — funktioniert auch ohne
    // importierte Bibel-DB (nur Referenz, kein Zitat).
    await fireEvent.click(screen.getByTestId("insert-bible-quote"));
    await fireEvent.click(await screen.findByTestId("picker-book-19"));
    await fireEvent.click(await screen.findByTestId("picker-confirm-chapter"));
    // Referenz-Format steht standardmäßig auf „Kurz“ → Abkürzung „Ps“.
    expect(screen.getByTestId("editor-body").textContent).toContain("Ps 1");
    await fireEvent.click(screen.getByTestId("editor-save"));

    // save() ist async: auf das Anlegen warten. Die Brocken-
    // krume (`<b>` im Editor-Header) zeigen denselben Titel deshalb nicht per
    // Textabfrage, sondern die Listenkarte anhand der frisch vergebenen ID.
    await vi.waitFor(() => {
      expect(ui.isNewNote).toBe(false);
      expect(ui.selectedNoteId).toBeTruthy();
    });
    // Der Vollfenster-Editor bleibt offen; per Zurück-Knopf in den Explorer,
    // dort steht die neue Notiz jetzt in der Liste.
    await fireEvent.click(screen.getByTestId("editor-back"));
    await vi.waitFor(() => {
      expect(screen.getByTestId(`note-card-${ui.selectedNoteId}`)).toBeTruthy();
    });
    const id = ui.selectedNoteId;
    expect(id).toBeTruthy();
    expect(drafts[id!]).toMatchObject({
      title: "Erstentwurf",
      // Ohne importierte NWT-DB entsteht kein bibleQuote-Knoten, sondern nur
      // der Referentext („Kurz“-Format → „Ps 1“) als gewöhnlicher Text.
      bodyText: "Ps 1",
      dirty: false,
      loaded: true,
    });
    expect(drafts["neu"]).toBeUndefined();
  });
});

describe("Mobile Navigation (mobile-layout Task 2.1, Issues #27/#28)", () => {
  beforeEach(async () => {
    platformKindMock.mockReset();
    platformKindMock.mockResolvedValue("desktop");
    await initPlatform();
  });

  afterEach(async () => {
    // Plattform zurücksetzen: der Modul-State überlebt das File hinweg,
    // nachfolgende Tests erwarten „desktop“.
    platformKindMock.mockResolvedValue("desktop");
    await initPlatform();
  });

  it("zeigt auf Android im Hochformat (390px) die untere Leiste", async () => {
    platformKindMock.mockResolvedValue("android");
    await initPlatform();
    setViewport(390);
    render(AppShell);
    const shell = document.querySelector(".app-shell")!;
    expect(shell.classList.contains("mobile")).toBe(true);
    expect(screen.getByTestId("bottom-nav")).toBeTruthy();
    expect(screen.queryByTestId("sidebar-nav")).toBeNull();
    expect(screen.queryByTestId("tab-nav")).toBeNull();
  });

  it("zeigt auf Android im Querformat (768px, medium) die untere Leiste statt der oberen", async () => {
    platformKindMock.mockResolvedValue("android");
    await initPlatform();
    setViewport(768);
    render(AppShell);
    const shell = document.querySelector(".app-shell")!;
    expect(shell.classList.contains("mobile")).toBe(true);
    expect(screen.getByTestId("bottom-nav")).toBeTruthy();
    expect(screen.queryByTestId("tab-nav")).toBeNull();
    expect(screen.queryByTestId("sidebar-nav")).toBeNull();
  });

  it("zeigt auf Android im Tablet-Querformat (1440px, expanded) die untere Leiste", async () => {
    platformKindMock.mockResolvedValue("android");
    await initPlatform();
    setViewport(1440);
    render(AppShell);
    expect(screen.getByTestId("bottom-nav")).toBeTruthy();
    expect(screen.queryByTestId("sidebar-nav")).toBeNull();
    expect(screen.queryByTestId("tab-nav")).toBeNull();
  });

  it("lässt Desktop unverändert: 768px obere Leiste, 1440px Sidebar", () => {
    setViewport(768);
    render(AppShell);
    expect(screen.getByTestId("tab-nav")).toBeTruthy();
    expect(screen.queryByTestId("bottom-nav")).toBeNull();
    cleanup();
    setViewport(1440);
    render(AppShell);
    expect(screen.getByTestId("sidebar-nav")).toBeTruthy();
    expect(screen.queryByTestId("bottom-nav")).toBeNull();
  });

  it("blendet die untere Leiste bei offener Tastatur aus und holt sie zurück", async () => {
    // Tastatur offen = Viewport schrumpft deutlich unter die Displayhöhe
    // (`isKeyboardOpen`); jsdom: screen.height bleibt 768.
    platformKindMock.mockResolvedValue("android");
    await initPlatform();
    setViewport(390);
    Object.defineProperty(window, "innerHeight", {
      value: 400,
      configurable: true,
      writable: true,
    });
    // Notiz mit Inline-Stelle antippen: die Stelle aus der Notiz öffnet
    // das Popup (Nutzer-Entscheidung Dez 2026) — die Shell markiert den
    // Top-Sheet-Kontext (`reader-top`) nur noch für den Einschub aus dem
    // Bibel-Bereich.
    const id = await seedNote("Stelle", "Vergleiche Ps 37:10 mit Ps 119:105.");
    render(AppShell);
    window.dispatchEvent(new Event("resize"));
    const shell = document.querySelector(".app-shell")!;
    await vi.waitFor(() => expect(shell.classList.contains("keyboard-open")).toBe(true));
    // Ausgeblendet wird per CSS-Regel (jsdom wendet Styles nicht an).
    expectDeclarations(
      appShellSrc,
      '.app-shell.mobile.keyboard-open :global([data-testid="bottom-nav"])',
      ["display: none"],
    );
    await fireEvent.click(screen.getByTestId(`note-card-${id}`));
    await vi.waitFor(() => {
      expect(
        screen.getByTestId("editor-body").querySelectorAll(".bible-ref").length,
      ).toBeGreaterThan(0);
    });
    await fireEvent.click(
      screen.getByTestId("editor-body").querySelector<HTMLElement>(".bible-ref")!,
    );
    const surface = await screen.findByTestId("reader-surface");
    expect(surface.getAttribute("data-surface")).toBe("popup");
    expect(shell.classList.contains("reader-top")).toBe(false);
    // Top-Sheet-Kontext (3.3): der Einschub aus dem Bibel-Bereich — die
    // Shell markiert den Kontext mit `reader-top`.
    openReference({ book: 19, chapter: 37, from: 10, to: 10 }, { source: "area" });
    await vi.waitFor(() => expect(shell.classList.contains("reader-top")).toBe(true));
    // Querformat-Entflechtung (Design D4): bei offener Tastatur im Querformat
    // weichen Kopfzeile und Werkzeugleiste zurück. Quelle-Check (jsdom wendet
    // keine Media Queries); die untere Leiste deckt die Regel oben ab.
    expect(appShellSrc).toContain("@media (orientation: landscape)");
    expectDeclarations(
      appShellSrc,
      ".app-shell.mobile.keyboard-open.reader-top",
      ["display: none"],
    );
    // Tastatur zu: Leiste kommt zurück.
    Object.defineProperty(window, "innerHeight", {
      value: 768,
      configurable: true,
      writable: true,
    });
    window.dispatchEvent(new Event("resize"));
    await vi.waitFor(() => expect(shell.classList.contains("keyboard-open")).toBe(false));
  });

  it("setzt die Mobil-Gitter-CSS die Leiste unten an (beide Ausrichtungen)", () => {
    // jsdom kann keine Platzierung prüfen; die Deklarationsblöcke werden
    // Quelle-nah geprüft (Muster der CSS-Tests oben in diesem File).
    // Alle Bereiche (Notizen, Bibel, Import, Einstellungen): eine
    // inhaltliche Spalte über der Leiste — keine Pane-Spalten auf Mobil
    // (D2/D3). Explorer und Editor teilen sich das Gebiet „main"
    // (redesign-note-explorer D1), deshalb genügt eine Regel für alle.
    expectDeclarations(
      appShellSrc,
      ".mobile.layout-medium,",
      [
        "grid-template-columns: 1fr",
        "grid-template-rows: 1fr auto",
        '"main"',
        '"nav"',
      ],
    );
    // Leseflächen-Seitenleiste: inhaltliche Spalte + Leseflächen-Spalte,
    // Leiste bleibt unten (die Fläche gibt es nur in den Notizen).
    expectDeclarations(
      appShellSrc,
      '.mobile.layout-medium.reader-right[data-area="notizen"]',
      ['"main reader"', '"nav nav"'],
    );
    expectDeclarations(
      appShellSrc,
      '.mobile.layout-medium.reader-left[data-area="notizen"]',
      ['"reader main"', '"nav nav"'],
    );
  });

  it("blendet auf Android (768px) mit gewählter Notiz die Liste aus und zeigt den Editor vollbreit", async () => {
    platformKindMock.mockResolvedValue("android");
    await initPlatform();
    setViewport(768); // Tablet-Querformat: Desktop-Layout „medium"
    const id = await seedNote("Breite", "x");
    render(AppShell);
    const shell = () => document.querySelector(".app-shell")!;
    // Ohne Auswahl: Liste vollbreit, kein Editor-Pane.
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="note-list"]')).not.toBeNull(),
    );
    expect(document.querySelector('[data-testid="note-editor"]')).toBeNull();
    // Notiz wählen: Liste verschwindet, Editor vollbreit mit Zurück-Button.
    selectNote(id);
    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="note-list"]')).toBeNull();
      expect(document.querySelector('[data-testid="note-editor"]')).not.toBeNull();
      expect(document.querySelector('[data-testid="editor-back"]')).not.toBeNull();
    });
    expect(shell().getAttribute("data-compact-view")).toBe("editor");
    // Zurück: Liste wieder vollbreit, Editor fort.
    await fireEvent.click(screen.getByTestId("editor-back"));
    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="note-list"]')).not.toBeNull();
      expect(document.querySelector('[data-testid="note-editor"]')).toBeNull();
    });
    expect(shell().getAttribute("data-compact-view")).toBe("list");
  });
});

describe("Zustandserhalt über Layoutwechsel (Task 3.5)", () => {
  it("behält ausgewählte Notiz und Entwurf beim Wechsel von expanded nach compact", async () => {
    setBool("autosave", false);
    const id = await seedNote("Behalt mich", "Erster Inhalt");
    setViewport(1440);
    const { unmount } = render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-card-${id}`));
    await vi.waitFor(() => {
      expect(screen.getByTestId("editor-body").textContent).toContain("Erster Inhalt");
    });

    // Entwurf tippen (Titel).
    const title = screen.getByTestId("editor-title") as HTMLInputElement;
    title.value = "Behalt mich — Entwurf";
    await fireEvent.input(title);
    expect(drafts[id].dirty).toBe(true);

    // Auf Phone-Breite verkleinern — Komponente bleibt gemountet.
    setViewport(390);
    const shell = document.querySelector(".app-shell")!;
    // Der Layout-Wechsel wird asynchron (Mikrotask) ins DOM gespiegelt.
    await vi.waitFor(() => {
      expect(shell.getAttribute("data-layout")).toBe("compact");
    });
    // compactEditorOpen wurde durch die Auswahl gesetzt → Editor bleibt offen.
    const editor = screen.getByTestId("note-editor");
    expect(editor.getAttribute("data-note-id")).toBe(id);
    const titleAfter = screen.getByTestId("editor-title") as HTMLInputElement;
    expect(titleAfter.value).toBe("Behalt mich — Entwurf");
    // Der ungespeicherte Entwurf überlebt den Layoutwechsel.
    expect(drafts[id].dirty).toBe(true);

    unmount();
  });

  it("behält aktive Kategorie beim Wechsel der Pane-Anordnung", async () => {
    await backend.createTag("Kongress");
    await refreshTags();
    setViewport(1440);
    render(AppShell);
    const trigger = screen.getByTestId("tag-filter");
    await fireEvent.click(trigger);
    const kongress = screen.getByRole("option", { name: /Kongress/ });
    await fireEvent.click(kongress);
    setViewport(768);
    expect(screen.getByTestId("tag-filter").textContent).toContain("Kongress");
  });

  it("merkt und stellt die Listen-Scrollposition beim Pane-Wechsel wieder her", async () => {
    setViewport(390);
    const id = await seedNote("Scroll", "Inhalt");
    render(AppShell);
    const scroller = screen.getByTestId("list-scroll") as HTMLDivElement;
    scroller.scrollTop = 120;
    await fireEvent.scroll(scroller);
    expect(ui.listScrollTop).toBe(120);

    // Im Einzelpane ersetzt der Editor die Liste — sie wird abgebaut.
    await fireEvent.click(screen.getByTestId(`note-card-${id}`));
    expect(screen.queryByTestId("note-list")).toBeNull();

    // Zurück zur Liste: frisches DOM, aber gemerkte Position.
    await fireEvent.click(screen.getByLabelText("Zurück zur Liste"));
    await vi.waitFor(() => {
      const after = screen.getByTestId("list-scroll") as HTMLDivElement;
      expect(after.scrollTop).toBe(120);
    });
  });
});

describe("Touch- und Typografie-Regeln (Task 3.4)", () => {
  it("beschriftet Icon-Only-Steuerungen auf Deutsch", async () => {
    setViewport(390);
    const id = await seedNote("Ziel", "Inhalt");
    render(AppShell);
    expect(screen.getByLabelText("Neue Notiz")).toBeTruthy();
    expect(screen.getByLabelText("Notizen durchsuchen")).toBeTruthy();
    for (const label of ["Notizen", "Bibel", "Import", "Einstellungen"]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    await fireEvent.click(screen.getByTestId(`note-card-${id}`));
    expect(screen.getByLabelText("Zurück zur Liste")).toBeTruthy();
  });

  it("deklariert kompakte Desktop-Buttons, 44×44-Touchziele und Typografie-Regeln in der CSS-Quelle", () => {
    // jsdom wertet Svelte-Scoped-Styles nicht aus (Probe: kein einziger
    // <style>-Tag im Dokument), die Größenangaben werden deshalb direkt an
    // der CSS-Quelle geprüft — deterministisch und ohne Layout-Engine.
    // Desktop: einheitlich kompakte Skala (28–30 px, Radio-Button-Größe);
    // die Hauptnavigation behält ihre 44 px (Wunsch: Größe unverändert).
    expectDeclarations(explorerSrc, ".icon-btn", ["width: 30px", "height: 30px"]);
    expectDeclarations(explorerSrc, ".cat-trigger", ["width: 100%", "height: 44px"]);
    // Dez 2026: Der Verwaltungs-Button neben dem Filter-Dropdown ist dem
    // ⋯-Menü gewichen; seine Einträge bleiben 44 px hoch (Touch-Ziel).
    expectDeclarations(explorerSrc, ".more-item", ["min-height: 44px"]);
    expectDeclarations(explorerSrc, ".cat-option", ["height: 44px"]);
    // Task 5.1: Hover-Zustand der Notizkarten im Button-Stil (hell + dunkel).
    expectDeclarations(explorerSrc, ".note-card:hover", [
      "background: var(--panel-3)",
      "border-color: var(--line)",
    ]);
    expectDeclarations(explorerSrc, ".note-card.active:hover", [
      "background: var(--accent-soft)",
      "border-color: var(--line-strong)",
    ]);
    expectDeclarations(noteEditorSrc, ".icon-btn", ["width: 30px", "height: 30px"]);
    expectDeclarations(noteEditorSrc, ".btn-save", ["height: 28px"]);
    expectDeclarations(sidebarNavSrc, ".nav-item", ["height: 44px"]);
    // Compact/medium: Touch-Ziele ≥ 44×44 px (Task 3.4).
    expectDeclarations(explorerSrc, ".search-box", ["height: 44px"]);
    expectDeclarations(bottomNavSrc, ".nav-item", ["min-width: 44px", "min-height: 44px"]);
    // Untere Leiste zeigt nur Icons (Nutzer-Feedback Dez 2026); die
    // Beschriftung bleibt als aria-label/title erhalten.
    expectDeclarations(bottomNavSrc, ".nav-label", ["display: none"]);
    expectDeclarations(tabStripSrc, ".nav-item", ["min-width: 44px"]);
    expectMediaDeclarations(explorerSrc, ".icon-btn", ["width: 44px", "height: 44px"]);
    expectMediaDeclarations(noteEditorSrc, ".icon-btn", ["width: 44px", "height: 44px"]);
    expectMediaDeclarations(noteEditorSrc, ".btn-save", ["height: 44px"]);
    // Typografie (Task 3.4): Basistext ≥ 16px, saubere Umbruchregeln,
    // sichtbare Fokus-Ringe für Tastaturbedienung.
    expect(appCss).toContain("--font-size: 16px");
    expect(appCss).toContain("overflow-wrap: anywhere");
    expect(appCss).toMatch(/:focus-visible\s*\{[^}]*outline/);
    // Tap-Feedback auf Touch-Geräten: abgeschwächte Akzentfarbe statt des
    // blauen WebView-Standard-Highlights (Nutzer-Feedback Dez 2026).
    expectDeclarations(appCss, "* {", [
      "-webkit-tap-highlight-color: transparent;",
      "color-mix(in srgb, var(--accent) 20%, transparent)",
    ]);
    // Task 4.4: Im Kompaktmodus bleibt der Notiztext niemals unter 16px
    // (Regel liegt in editor.css, weil ProseMirror außerhalb des
    // Svelte-Scopings rendert).
    expect(editorCss).toContain("max(16px, var(--content-font-size))");
    expect(editorCss).toMatch(/\.editor-pane\.compact\s+\.ProseMirror/);
  });
});

describe("Löschen mit Bestätigung (Task 6.2)", () => {
  it("erst nach Bestätigung löschen; Abbrechen behält die Notiz", async () => {
    setViewport(1440);
    const id = await seedNote("Löschkandidat", "Inhalt");
    render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-card-${id}`));
    await vi.waitFor(() => {
      expect(screen.getByTestId("editor-body").textContent).toContain("Inhalt");
    });

    // Löschen-Klick öffnet nur die Bestätigung — nichts verschwindet.
    await fireEvent.click(screen.getByTestId("editor-delete"));
    expect(screen.getByTestId("delete-dialog")).toBeTruthy();
    expect(screen.getByTestId("delete-dialog-sub").textContent).toContain("Löschkandidat");
    expect(notes.length).toBe(1);
    expect(screen.getByTestId("note-editor")).toBeTruthy();

    // Abbrechen: Dialog zu, Notiz bleibt, Editor bleibt offen.
    await fireEvent.click(screen.getByTestId("delete-cancel"));
    expect(screen.queryByTestId("delete-dialog")).toBeNull();
    expect(ui.deleteConfirmId).toBeNull();
    expect(notes.length).toBe(1);
    expect(screen.getByTestId("note-editor")).toBeTruthy();

    // Erneut öffnen und bestätigen: Notiz verschwindet. Der Vollfenster-
    // Editor schließt sich mit der Notiz und der Explorer zeigt die Liste.
    await fireEvent.click(screen.getByTestId("editor-delete"));
    await fireEvent.click(screen.getByTestId("delete-confirm"));
    await vi.waitFor(() => {
      expect(notes.length).toBe(0);
    });
    expect(screen.queryByTestId("delete-dialog")).toBeNull();
    expect(ui.selectedNoteId).toBeNull();
    expect(drafts[id]).toBeUndefined();
    expect(screen.queryByTestId("note-editor")).toBeNull();
    expect(screen.getByTestId("note-list")).toBeTruthy();
  });

  it("der Lösch-Klick in der Liste öffnet denselben Dialog", async () => {
    setViewport(1440);
    const id = await seedNote("Listen-Löschen", "Inhalt");
    render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-delete-${id}`));
    expect(ui.deleteConfirmId).toBe(id);
    expect(screen.getByTestId("delete-dialog")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("delete-cancel"));
    expect(notes.length).toBe(1);
  });
});

describe("Navigations-Guard (Task 6.3)", () => {
  beforeEach(() => {
    // Guard greift nur ohne Automatik-Speichern (sonst wird geflusht).
    setBool("autosave", false);
  });

  it("fragt bei ungespeicherten Änderungen; Abbrechen bleibt stehen", async () => {
    const a = await seedNote("Notiz A", "Inhalt A");
    setViewport(1440);
    render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-card-${a}`));
    await vi.waitFor(() => {
      expect(screen.getByTestId("editor-body").textContent).toContain("Inhalt A");
    });
    const title = screen.getByTestId("editor-title") as HTMLInputElement;
    title.value = "Notiz A — geändert";
    await fireEvent.input(title);

    // Der Zurück-Knopf löst den Guard aus — Auswahl bleibt auf A und der
    // Vollfenster-Editor bleibt offen.
    await fireEvent.click(screen.getByTestId("editor-back"));
    expect(screen.getByTestId("save-guard")).toBeTruthy();
    expect(ui.selectedNoteId).toBe(a);
    await fireEvent.click(screen.getByTestId("guard-cancel"));
    expect(screen.queryByTestId("save-guard")).toBeNull();
    expect(ui.selectedNoteId).toBe(a);
    expect(drafts[a].dirty).toBe(true);
    expect(screen.getByTestId("note-editor")).toBeTruthy();
  });

  it("Verwerfen schließt den Editor ohne zu speichern", async () => {
    const a = await seedNote("Notiz A", "Inhalt A");
    setViewport(1440);
    render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-card-${a}`));
    await vi.waitFor(() => {
      expect(screen.getByTestId("editor-body").textContent).toContain("Inhalt A");
    });
    const title = screen.getByTestId("editor-title") as HTMLInputElement;
    title.value = "Notiz A — verworfen";
    await fireEvent.input(title);

    await fireEvent.click(screen.getByTestId("editor-back"));
    await fireEvent.click(screen.getByTestId("guard-discard"));
    // Guard angewendet: Editor zu, Explorer zeigt die Liste.
    expect(screen.queryByTestId("save-guard")).toBeNull();
    expect(screen.queryByTestId("note-editor")).toBeNull();
    expect(screen.getByTestId("note-list")).toBeTruthy();
    // Backend unverändert, Entwurf bleibt ungespeichert in memory.
    const full = await backend.getNote(a);
    expect(full.title).toBe("Notiz A");
    expect(drafts[a].dirty).toBe(true);
  });

  it("Speichern sichert und schließt erst danach", async () => {
    const a = await seedNote("Notiz A", "Inhalt A");
    setViewport(1440);
    render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-card-${a}`));
    await vi.waitFor(() => {
      expect(screen.getByTestId("editor-body").textContent).toContain("Inhalt A");
    });
    const title = screen.getByTestId("editor-title") as HTMLInputElement;
    title.value = "Notiz A — gesichert";
    await fireEvent.input(title);

    await fireEvent.click(screen.getByTestId("editor-back"));
    expect(screen.getByTestId("save-guard")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("guard-save"));
    // `dirty=false` fällt früher als das Schließen (refreshNotes läuft
    // dazwischen) — auf das Verschwinden des Guards warten.
    await vi.waitFor(() => {
      expect(screen.queryByTestId("save-guard")).toBeNull();
    });
    const full = await backend.getNote(a);
    expect(full.title).toBe("Notiz A — gesichert");
    expect(drafts[a].dirty).toBe(false);
    // Gespeichert und zurück im Explorer.
    expect(screen.queryByTestId("note-editor")).toBeNull();
    expect(screen.getByTestId("note-list")).toBeTruthy();
  });

  it("schützt den Zurück-Button im Einzelpane und speichert vorher", async () => {
    setViewport(390);
    const id = await seedNote("Einzelpane", "Inhalt");
    render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-card-${id}`));
    await vi.waitFor(() => {
      expect(screen.getByTestId("editor-body").textContent).toContain("Inhalt");
    });
    const title = screen.getByTestId("editor-title") as HTMLInputElement;
    title.value = "Einzelpane — geändert";
    await fireEvent.input(title);

    await fireEvent.click(screen.getByTestId("editor-back"));
    expect(screen.getByTestId("save-guard")).toBeTruthy();
    expect(screen.getByTestId("note-editor")).toBeTruthy(); // bleibt offen
    await fireEvent.click(screen.getByTestId("guard-save"));
    await vi.waitFor(() => {
      expect(screen.getByTestId("note-list")).toBeTruthy();
    });
    expect(screen.queryByTestId("note-editor")).toBeNull();
    const full = await backend.getNote(id);
    expect(full.title).toBe("Einzelpane — geändert");
  });

  it("ohne Änderungen kehrt der Zurück-Knopf sofort in den Explorer zurück", async () => {
    const a = await seedNote("Notiz A", "Inhalt A");
    const b = await seedNote("Notiz B", "Inhalt B");
    setViewport(1440);
    render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-card-${a}`));
    await vi.waitFor(() => {
      expect(screen.getByTestId("editor-body").textContent).toContain("Inhalt A");
    });
    await fireEvent.click(screen.getByTestId("editor-back"));
    expect(screen.queryByTestId("save-guard")).toBeNull();
    expect(screen.getByTestId("note-list")).toBeTruthy();
    // Von dort der nächste Wechsel — auch ohne Guard.
    await fireEvent.click(screen.getByTestId(`note-card-${b}`));
    expect(screen.queryByTestId("save-guard")).toBeNull();
    expect(ui.selectedNoteId).toBe(b);
  });
});

describe("Tags (address-user-feedback Tasks 2.1–2.3)", () => {
  /** Legt einen Tag an und liefert seine Kennung. */
  async function seedTag(name: string): Promise<string> {
    const tag = await backend.createTag(name);
    return tag.id;
  }

  /** Legt eine Notiz mit einem Tag an. */
  async function seedTaggedNote(title: string, tagId: string): Promise<string> {
    const note = await backend.createNote({
      title,
      bodyText: `Inhalt von ${title}`,
      tagIds: [tagId],
    });
    await refreshNotes();
    return note.id;
  }

  it("legt im Verwaltungs-Dialog einen Tag an und listet ihn", async () => {
    setViewport(1440);
    render(AppShell);
    await fireEvent.click(screen.getByTestId("explorer-more"));
    await fireEvent.click(screen.getByTestId("tag-manage"));
    expect(screen.getByTestId("tag-manager-dialog")).toBeTruthy();

    const input = screen.getByTestId("tag-new-input") as HTMLInputElement;
    input.value = "Studium";
    await fireEvent.input(input);
    await fireEvent.click(screen.getByTestId("tag-create"));
    await vi.waitFor(() => {
      expect(screen.getByTestId("tag-manager-list").textContent).toContain("Studium");
      // Leere Tags zählen 0 Notizen; das Eingabefeld ist wieder leer.
      const tag = tagsState.list.find((t) => t.name === "Studium");
      expect(tag).toBeTruthy();
      expect(screen.getByTestId(`tag-count-${tag!.id}`).textContent).toContain("0");
      expect(input.value).toBe("");
    });
  });

  it("weigert doppelte Kategorie-Namen mit deutscher Fehlermeldung", async () => {
    await seedTag("Studium");
    setViewport(1440);
    render(AppShell);
    await fireEvent.click(screen.getByTestId("explorer-more"));
    await fireEvent.click(screen.getByTestId("tag-manage"));
    const input = screen.getByTestId("tag-new-input") as HTMLInputElement;
    input.value = "studium"; // Faltung macht den Namen doppelt.
    await fireEvent.input(input);
    await fireEvent.click(screen.getByTestId("tag-create"));
    await vi.waitFor(() => {
      expect(screen.getByTestId("tag-manager-error").textContent).toBe(
        "Eine Kategorie mit diesem Namen existiert bereits.",
      );
    });
    // Nur der ursprüngliche Tag bleibt.
    expect(tagsState.list.filter((t) => t.name.toLowerCase() === "studium").length).toBe(1);
  });

  it("benennt einen Tag um", async () => {
    const id = await seedTag("Studium");
    setViewport(1440);
    render(AppShell);
    await fireEvent.click(screen.getByTestId("explorer-more"));
    await fireEvent.click(screen.getByTestId("tag-manage"));
    await vi.waitFor(() => expect(screen.getByTestId("tag-manager-list")).toBeTruthy());

    await fireEvent.click(screen.getByTestId(`tag-rename-${id}`));
    const input = screen.getByTestId(`tag-rename-input-${id}`) as HTMLInputElement;
    input.value = "Vortrag";
    await fireEvent.input(input);
    await fireEvent.click(screen.getByTestId(`tag-rename-save-${id}`));
    await vi.waitFor(() => {
      expect(screen.getByTestId("tag-manager-list").textContent).toContain("Vortrag");
      expect(screen.getByTestId("tag-manager-list").textContent).not.toContain("Studium");
    });
  });

  it("löscht eine Kategorie nach Bestätigung mit Anzahl betroffener Notizen", async () => {
    const tagId = await seedTag("Studium");
    const noteId = await seedTaggedNote("Notiz A", tagId);
    setViewport(1440);
    render(AppShell);
    await fireEvent.click(screen.getByTestId("explorer-more"));
    await fireEvent.click(screen.getByTestId("tag-manage"));
    await vi.waitFor(() => expect(screen.getByTestId("tag-manager-list")).toBeTruthy());

    await fireEvent.click(screen.getByTestId(`tag-delete-${tagId}`));
    const confirm = screen.getByTestId("tag-delete-confirm");
    expect(confirm.textContent).toContain("Studium");
    expect(confirm.textContent).toContain("1 Notiz");
    expect(confirm.textContent).toContain("verliert diese Kategorie");

    await fireEvent.click(screen.getByTestId("tag-delete-confirm-btn"));
    await vi.waitFor(() => {
      expect(screen.queryByTestId("tag-delete-confirm")).toBeNull();
      expect(screen.queryByTestId(`tag-row-${tagId}`)).toBeNull();
    });
    // Zuordnung ist gelöst.
    const full = await backend.getNote(noteId);
    expect(full.tags).toHaveLength(0);
  });

  it("zeigt Kategorie-Chips auf der Notizkarte", async () => {
    const tagId = await seedTag("Studium");
    const noteId = await seedTaggedNote("Notiz A", tagId);
    setViewport(1440);
    render(AppShell);
    await vi.waitFor(() => {
      const chips = screen.getByTestId(`note-tags-${noteId}`);
      expect(chips.textContent).toContain("Studium");
    });
  });

  it("filtert die Liste nach Tag und zeigt den Leerzustand", async () => {
    const tagId = await seedTag("Studium");
    await seedTag("Vortrag");
    const tagged = await seedTaggedNote("Notiz A", tagId);
    const plain = await seedNote("Notiz B", "Inhalt B");
    setViewport(1440);
    render(AppShell);
    await vi.waitFor(() => expect(screen.getByTestId(`note-card-${tagged}`)).toBeTruthy());

    await fireEvent.click(screen.getByTestId("tag-filter"));
    await vi.waitFor(() =>
      expect(screen.getByRole("option", { name: /Studium/ })).toBeTruthy(),
    );
    await fireEvent.click(screen.getByRole("option", { name: /Studium/ }));
    await vi.waitFor(() => {
      expect(screen.getByTestId(`note-card-${tagged}`)).toBeTruthy();
      expect(screen.queryByTestId(`note-card-${plain}`)).toBeNull();
    });

    // Tag ohne Notizen: eigener Leerzustand.
    await fireEvent.click(screen.getByTestId("tag-filter"));
    await vi.waitFor(() =>
      expect(screen.getByRole("option", { name: /Vortrag/ })).toBeTruthy(),
    );
    await fireEvent.click(screen.getByRole("option", { name: /Vortrag/ }));
    await vi.waitFor(() => {
      expect(screen.getByTestId("list-empty-tag")).toBeTruthy();
      expect(screen.queryByTestId(`note-card-${tagged}`)).toBeNull();
    });
  });

  it("weist im Editor einen Tag zu und spiegelt ihn auf der Karte", async () => {
    const tagId = await seedTag("Studium");
    const noteId = await seedNote("Notiz A", "Inhalt A");
    setViewport(1440);
    render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-card-${noteId}`));
    await vi.waitFor(() => {
      expect(screen.getByTestId("editor-body").textContent).toContain("Inhalt A");
    });
    // Tag-Auswahl erst, wenn tagsState.list geladen ist.
    await vi.waitFor(() =>
      expect(screen.getByTestId(`editor-tag-${tagId}`)).toBeTruthy(),
    );

    const pick = screen.getByTestId(`editor-tag-${tagId}`);
    expect(pick.getAttribute("aria-pressed")).toBe("false");
    await fireEvent.click(pick);
    await vi.waitFor(() => {
      expect(
        screen.getByTestId(`editor-tag-${tagId}`).getAttribute("aria-pressed"),
      ).toBe("true");
    });
    // Die Kategorie spiegelt sich auf der Karte, sobald der Explorer
    // sichtbar ist — der Editor füllt das Fenster (Redesign-Task 4).
    await fireEvent.click(screen.getByTestId("editor-back"));
    await vi.waitFor(() => {
      expect(screen.getByTestId(`note-tags-${noteId}`).textContent).toContain("Studium");
    });
    const full = await backend.getNote(noteId);
    expect(full.tags.map((t) => t.id)).toEqual([tagId]);
  });
});

describe("Lesefläche nur in den Notizen (Tasks 7.2/7.3)", () => {
  it("zeigt die Lesefläche in Notizen, nicht aber in Bibel (7.2)", async () => {
    setViewport(1440);
    render(AppShell);
    openReference(
      { book: 19, chapter: 37, from: 10, to: 10 },
      { source: "note" },
    );
    // Notizen: die Seitenleiste steht im Raster.
    const surface = await screen.findByTestId("reader-surface");
    expect(surface.getAttribute("data-surface")).toBe("sidebar");
    // Bibel: die Fläche entfällt komplett — kein Overlay über dem
    // Bibel-Bereich.
    await fireEvent.click(screen.getByLabelText("Bibel"));
    expect(ui.activeArea).toBe("bibel");
    expect(screen.queryByTestId("reader-surface")).toBeNull();
    // Zurück in den Notizen: der Lese-Zustand ist global geblieben, die
    // Fläche taucht wieder auf.
    await fireEvent.click(screen.getByLabelText("Notizen"));
    const back = await screen.findByTestId("reader-surface");
    expect(back.getAttribute("data-surface")).toBe("sidebar");
  });

  it("das Einstellungen-Icon in der Lesefläche öffnet Einstellungen; „Zurück zu den Notizen“ kehrt zurück (7.3)", async () => {
    setViewport(1440);
    render(AppShell);
    openReference(
      { book: 19, chapter: 37, from: 10, to: 10 },
      { source: "note" },
    );
    await screen.findByTestId("reader-surface");
    await fireEvent.click(screen.getByTestId("reader-settings"));
    expect(ui.activeArea).toBe("einstellungen");
    // Das Overlay verlässt den Bildschirm: der Nutzer steht in den
    // Einstellungen, nicht hinter einer fremden Fläche.
    expect(screen.queryByTestId("reader-surface")).toBeNull();
    expect(screen.getByTestId("settings-section")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("settings-back-label"));
    expect(ui.activeArea).toBe("notizen");
    expect(
      (await screen.findByTestId("reader-surface")).getAttribute("data-surface"),
    ).toBe("sidebar");
  });
});

describe("Inline-Referenz-Tap folgt der Surface-Matrix (mobile-polish-einschub 2.3)", () => {
  /**
   * Legt eine Notiz mit einer Bibelstelle an, öffnet sie im Editor und
   * wartet, bis die Stelle als dekorierte Inline-Marke im Rich-Text liegt
   * (Muster: NoteEditorPane.test.ts, Klick auf eine Inline-Bibelstelle).
   */
  async function openNoteAndFirstRef(): Promise<HTMLElement> {
    const id = await seedNote("Stelle", "Vergleiche Ps 37:10 mit Ps 119:105.");
    render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-card-${id}`));
    await vi.waitFor(() => {
      expect(
        screen.getByTestId("editor-body").querySelectorAll(".bible-ref").length,
      ).toBeGreaterThan(0);
    });
    return screen
      .getByTestId("editor-body")
      .querySelector<HTMLElement>(".bible-ref")!;
  }

  it("Handy: Tap auf eine Inline-Bibelstelle öffnet das Popup (Nutzer-Entscheidung Dez 2026)", async () => {
    // Aus der Notiz geöffnet (source "note") zeigt das Phone das
    // ursprüngliche Popup als Bottom-Sheet — der erzwungene Einschub
    // bleibt dem Bibel-Bereich vorbehalten.
    platformKindMock.mockResolvedValue("android");
    await initPlatform();
    setViewport(390);
    const ref = await openNoteAndFirstRef();
    await fireEvent.click(ref);
    const surface = await screen.findByTestId("reader-surface");
    expect(surface.getAttribute("data-surface")).toBe("popup");
    expect(surface.classList.contains("rs-popup-sheet")).toBe(true);
  });

  it("Handy: Popup bleibt Nachkomme des .app-shell.mobile-Roots (5.6)", async () => {
    platformKindMock.mockResolvedValue("android");
    await initPlatform();
    setViewport(390);
    const ref = await openNoteAndFirstRef();
    await fireEvent.click(ref);
    const surface = await screen.findByTestId("reader-surface");
    expect(surface.getAttribute("data-surface")).toBe("popup");
    // Die m-swap-Regeln sind Ahnen-Selektoren; ohne Portal ist die
    // offene Fläche automatisch im .app-shell-Baum und erbt die
    // `mobile`-Klasse — Icon statt Text wirkt also auch dort.
    expect(surface.closest(".app-shell.mobile")).toBeTruthy();
  });

  it("Desktop: Tap öffnet wie gespeichert Seitenleiste oder Popup, nie den Einschub", async () => {
    platformKindMock.mockResolvedValue("desktop");
    await initPlatform();
    setViewport(1440);
    const ref = await openNoteAndFirstRef();
    await fireEvent.click(ref);
    // Default (auto): In-Layout-Seitenleiste — auf Desktop kein Einschub.
    await screen.findByTestId("reader-surface");
    expect(
      screen.getByTestId("reader-surface").getAttribute("data-surface"),
    ).toBe("sidebar");
    // Gespeicherte Wahl Popup: dieselbe offene Fläche wird zur Karte.
    setSetting("readerOpenIn", "popup");
    await vi.waitFor(() => {
      expect(
        screen.getByTestId("reader-surface").getAttribute("data-surface"),
      ).toBe("popup");
    });
  });
});

describe("Nav-Knopf im aktiven Bereich: eine Ebene höher (Nutzer-Feedback Dez 2026)", () => {
  it("compact: „Notizen“ im offenen Editor führt zurück zur Listenübersicht", async () => {
    setViewport(390);
    const id = await seedNote("Testnotiz", "Inhalt");
    render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-card-${id}`));
    expect(screen.getByTestId("note-editor")).toBeTruthy();
    // Nav-Knopf des aktiven Bereichs: eine Ebene höher → Übersicht.
    await fireEvent.click(screen.getByLabelText("Notizen"));
    expect(screen.queryByTestId("note-editor")).toBeNull();
    expect(screen.getByTestId("note-list")).toBeTruthy();
    // Übersicht ist die oberste Ebene: der Knopf bleibt ohne Wirkung.
    await fireEvent.click(screen.getByLabelText("Notizen"));
    expect(screen.getByTestId("note-list")).toBeTruthy();
  });

  it("compact: der Knopf schließt nacheinander Lesefläche und Editor", async () => {
    setViewport(390);
    const id = await seedNote("Testnotiz", "Inhalt");
    render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-card-${id}`));
    openReference({ book: 19, chapter: 37, from: 10, to: 10 }, { source: "note" });
    await screen.findByTestId("reader-surface");
    // Erster Druck: Lesefläche zu, Editor bleibt offen.
    await fireEvent.click(screen.getByLabelText("Notizen"));
    expect(screen.queryByTestId("reader-surface")).toBeNull();
    expect(screen.getByTestId("note-editor")).toBeTruthy();
    // Zweiter Druck: Editor zu, Übersicht bleibt stehen.
    await fireEvent.click(screen.getByLabelText("Notizen"));
    expect(screen.queryByTestId("note-editor")).toBeNull();
    expect(screen.getByTestId("note-list")).toBeTruthy();
  });

  it("Bereichswechsel behält den offenen Editor: die aktuelle Notiz kommt zurück", async () => {
    setViewport(390);
    const id = await seedNote("Testnotiz", "Inhalt");
    render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-card-${id}`));
    // Anderer Bereichs-Knopf: wechselt den Bereich, ohne den Zustand zu
    // löschen (Nutzer-Feedback Dez 2026).
    await fireEvent.click(screen.getByLabelText("Bibel"));
    expect(ui.activeArea).toBe("bibel");
    expect(screen.queryByTestId("note-editor")).toBeNull();
    await fireEvent.click(screen.getByLabelText("Notizen"));
    expect(screen.getByTestId("note-editor").getAttribute("data-note-id")).toBe(id);
    expect(screen.queryByTestId("note-list")).toBeNull();
  });

  it("compact: „Einstellungen“ im Untermenü führt zurück zur Kartenliste", async () => {
    setViewport(390);
    render(AppShell);
    await fireEvent.click(screen.getByLabelText("Einstellungen"));
    expect(screen.getByTestId("settings-section")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("phone-head-bibelstellen"));
    expect(screen.getByTestId("group-bibelstellen")).toBeTruthy();
    // Nav-Knopf im aktiven Bereich: eine Ebene höher → Kartenliste.
    await fireEvent.click(screen.getByLabelText("Einstellungen"));
    expect(screen.getByTestId("phone-card-bibelstellen")).toBeTruthy();
    expect(screen.queryByTestId("group-bibelstellen")).toBeNull();
  });

  it("compact: „Bibel“ im geöffneten Kapitel führt zurück zur Übersicht", async () => {
    setViewport(390);
    // Ohne NWT-Import zeigt der Leser die Import-Aufforderung; die
    // Navigationsebenen (Übersicht/Kapitel/Leser) funktionieren trotzdem.
    appStatus.hasBible = true;
    render(AppShell);
    await fireEvent.click(screen.getByLabelText("Bibel"));
    await fireEvent.click(await screen.findByTestId("book-1"));
    expect(screen.getByTestId("bible-chapters")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("chapter-1"));
    expect(screen.getByTestId("bible-reader")).toBeTruthy();
    // Nav-Knopf im aktiven Bereich: eine Ebene höher → Übersicht.
    await fireEvent.click(screen.getByLabelText("Bibel"));
    expect(screen.getByTestId("bible-overview")).toBeTruthy();
    expect(screen.queryByTestId("bible-reader")).toBeNull();
    // Übersicht ist die oberste Ebene: der Knopf bleibt ohne Wirkung.
    await fireEvent.click(screen.getByLabelText("Bibel"));
    expect(screen.getByTestId("bible-overview")).toBeTruthy();
  });
});

describe("Desktop-Gitter und Vollbreiten-Editor (redesign-note-explorer D1)", () => {
  beforeEach(() => {
    setViewport(1440);
  });

  it("setzt --reader-w aus der Leseflächen-Einstellung (Seitenleiste)", async () => {
    render(AppShell);
    openReference(
      { book: 19, chapter: 37, from: 10, to: 10 },
      { source: "note" },
    );
    // Bei 1440 px steht die Lesefläche als Seitenleiste rechts.
    await screen.findByTestId("reader-surface");
    const shell = document.querySelector(".app-shell") as HTMLElement;
    // Einstellung: Default 312 px; bei 1440 px liegt die Viewport-Kappe
    // (35 %) bei 504 px, der Einstellungswert geht also durch.
    expect(shell.style.getPropertyValue("--reader-w")).toBe("312px");
  });

  it("setzt das Desktop-Gitter auf Navigations- + Haupt-Gebiet (D1)", () => {
    // Explorer füllt das Haupt-Gebiet; der Editor übernimmt dasselbe
    // Gebiet — keine Pane-Spalten, keine Trennerspalten mehr.
    expectDeclarations(appShellSrc, ".layout-expanded", [
      "var(--nav-w) 1fr",
      '"nav main"',
    ]);
    // Mit geöffneter Lesefläche: Seitenleisten-Spalte rechts oder links.
    expectDeclarations(appShellSrc, ".layout-expanded.reader-right", [
      "var(--nav-w) 1fr var(--reader-w)",
      '"nav main reader"',
    ]);
    expectDeclarations(appShellSrc, ".layout-expanded.reader-left", [
      "var(--reader-w) var(--nav-w) 1fr",
      '"reader nav main"',
    ]);
  });

  it("lässt den Editor über die volle Pane-Breite fließen (8.2)", () => {
    const block = cssRule(noteEditorSrc, ".editor-inner");
    expect(block, "CSS-Regel \".editor-inner\" gefunden").not.toBe("");
    // Keine feste Maximalbreite, keine Mittelspalte mehr.
    expect(block).not.toContain("max-width");
    expect(block).not.toContain("margin: 0 auto");
    expect(block).toContain("width: 100%");
    expect(block).toContain("padding: 20px 24px");
    // Auf Desktop mehr Seitenluft.
    expect(noteEditorSrc).toContain("@media (min-width: 1024px)");
    expectDeclarations(noteEditorSrc, ".editor-pane.compact .editor-inner", [
      "padding: 12px 14px 0",
    ]);
  });
});