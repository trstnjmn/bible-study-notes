import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import AppShell from "./AppShell.svelte";
import appShellSrc from "./AppShell.svelte?raw";
import bottomNavSrc from "./BottomNav.svelte?raw";
import noteEditorSrc from "./NoteEditorPane.svelte?raw";
import noteListSrc from "./NoteListPane.svelte?raw";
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
  initNotesCollapsed,
  notes,
  refreshNotes,
  refreshTags,
  resetNotesCollapsed,
  selectNote,
  setActiveArea,
  setSearchQuery,
  tagsState,
  toggleNotesCollapsed,
  ui,
  unloadNotesCollapsed,
} from "../lib/state.svelte";
import {
  initSettings,
  resetSettings,
  setBool,
  setSetting,
  settings,
  SIDEBAR_WIDTH_MIN,
  SIDEBAR_WIDTH_MAX,
} from "../lib/settings.svelte";
import { closeReader, openReference, reading } from "../lib/reading.svelte";
import { appStatus, resetAppStatus } from "../lib/status.svelte";
import {
  initPanes,
  listWidthPx,
  resetPanes,
  unloadPanes,
  LIST_WIDTH_DEFAULT,
  LIST_WIDTH_MIN,
  LIST_WIDTH_MAX,
} from "../lib/panes.svelte";

// Plattform-Befehl mocken, damit die Mobil-Navigations-Tests „android“
// deterministisch setzen können (Muster: NoteListPane.test.ts); alle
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
  // Panenbreiten frisch (Default), Storage ist gerade geleert.
  resetPanes();
  // Notizspalten-Einklappung frisch (Default); Storage ist gerade geleert.
  resetNotesCollapsed();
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

  it("zeigt bei 768px medium: obere Leiste, zwei Pane", () => {
    setViewport(768);
    render(AppShell);
    const shell = document.querySelector(".app-shell")!;
    expect(shell.getAttribute("data-layout")).toBe("medium");
    expect(screen.getByTestId("tab-nav")).toBeTruthy();
    expect(screen.queryByTestId("bottom-nav")).toBeNull();
    expect(screen.getByTestId("note-list")).toBeTruthy();
    expect(screen.getByTestId("note-editor")).toBeTruthy();
  });

  it("zeigt bei 1440px expanded: Sidebar, drei Pane", () => {
    setViewport(1440);
    render(AppShell);
    const shell = document.querySelector(".app-shell")!;
    expect(shell.getAttribute("data-layout")).toBe("expanded");
    expect(screen.getByTestId("sidebar-nav")).toBeTruthy();
    expect(screen.getByTestId("note-list")).toBeTruthy();
    expect(screen.getByTestId("note-editor")).toBeTruthy();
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

    // save() ist async: auf das Erscheinen in der Liste warten. Die Brocken-
    // krume (`<b>` im Editor-Header) zeigen denselben Titel deshalb nicht per
    // Textabfrage, sondern die Listenkarte anhand der frisch vergebenen ID.
    await vi.waitFor(() => {
      expect(ui.isNewNote).toBe(false);
      expect(ui.selectedNoteId).toBeTruthy();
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
    // Notiz mit Inline-Stelle: die Tastatur-Entflechtung soll auch im
    // Top-Sheet-Kontext greifen (3.3), der Einschub oben wird mit geöffnet.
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
    // Top-Sheet-Kontext (3.3): Editor öffnen und Inline-Stelle antippen →
    // Einschub oben; die Shell markiert den Kontext mit `reader-top`.
    await fireEvent.click(screen.getByTestId(`note-card-${id}`));
    await vi.waitFor(() => {
      expect(
        screen.getByTestId("editor-body").querySelectorAll(".bible-ref").length,
      ).toBeGreaterThan(0);
    });
    await fireEvent.click(
      screen.getByTestId("editor-body").querySelector<HTMLElement>(".bible-ref")!,
    );
    await screen.findByTestId("reader-surface");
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
    // Notizen: eine inhaltliche Spalte (Liste ODER Editor, s. data-compact-
    // view) über der Leiste — keine Pane-Spalten auf Mobil (D3).
    expectDeclarations(
      appShellSrc,
      '.mobile.layout-medium[data-area="notizen"]',
      ["grid-template-columns: 1fr", "grid-template-rows: 1fr auto", '"list"', '"nav"'],
    );
    expectDeclarations(
      appShellSrc,
      '.mobile.layout-expanded[data-area="notizen"]',
      ["grid-template-columns: 1fr", "grid-template-rows: 1fr auto", '"list"', '"nav"'],
    );
    // Ausgewählte Notiz: Editor-Gebiet statt Listen-Gebiet (D3).
    expectDeclarations(
      appShellSrc,
      '.mobile.layout-medium[data-area="notizen"][data-compact-view="editor"]',
      ['"editor"'],
    );
    // Bereiche ohne Notiz-Pane: vollbreit über der Leiste.
    expectDeclarations(
      appShellSrc,
      '.mobile.layout-medium[data-area]:not([data-area="notizen"])',
      ['"main"', '"nav"'],
    );
    // Leseflächen-Seitenleiste: Pane-Spalte folgt data-compact-view,
    // Leiste bleibt unten.
    expectDeclarations(
      appShellSrc,
      '.mobile.layout-medium.reader-right[data-area="notizen"][data-compact-view="editor"]',
      ['"editor reader"', '"nav nav"'],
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

describe("Desktop-Toggle für die Notizspalte (mobile-layout 4.1, D4)", () => {
  it("klappt die Spalte im Header-Toggle ein und zeigt die Rail", async () => {
    setViewport(1440); // expanded (Desktop)
    render(AppShell);
    const shell = () => document.querySelector(".app-shell")!;
    // Ausgang: Liste sichtbar, Toggle im Header, keine Rail, Trenner da.
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="note-list"]')).not.toBeNull(),
    );
    expect(document.querySelector('[data-testid="collapse-notes"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="notes-rail-open"]')).toBeNull();
    expect(document.querySelector('[data-testid="pane-divider-list"]')).not.toBeNull();
    // Einklappen: Liste fort, Rail da, Klasse gesetzt, Editor bleibt,
    // Listen-Trenner entfällt.
    await fireEvent.click(screen.getByTestId("collapse-notes"));
    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="note-list"]')).toBeNull();
      expect(document.querySelector('[data-testid="notes-rail-open"]')).not.toBeNull();
    });
    expect(shell().classList.contains("notes-collapsed")).toBe(true);
    expect(document.querySelector('[data-testid="note-editor"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="pane-divider-list"]')).toBeNull();
  });

  it("öffnet die Spalte über die Rail wieder", async () => {
    setViewport(1440);
    render(AppShell);
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="note-list"]')).not.toBeNull(),
    );
    await fireEvent.click(screen.getByTestId("collapse-notes"));
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="notes-rail-open"]')).not.toBeNull(),
    );
    // Wieder-Öffnen über die Rail.
    await fireEvent.click(screen.getByTestId("notes-rail-open"));
    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="note-list"]')).not.toBeNull();
      expect(document.querySelector('[data-testid="notes-rail-open"]')).toBeNull();
    });
    expect(
      document.querySelector(".app-shell")!.classList.contains("notes-collapsed"),
    ).toBe(false);
  });

  it("speichert den Zustand und überlebt den Neustart (localStorage)", () => {
    resetNotesCollapsed();
    initNotesCollapsed();
    expect(ui.notesCollapsed).toBe(false);
    toggleNotesCollapsed(); // → true
    expect(ui.notesCollapsed).toBe(true);
    expect(localStorage.getItem("bnotes.notes.collapsed.v1")).toBe("1");
    // Neustart: In-Memory-Zustand verwerfen, Storage bleibt.
    unloadNotesCollapsed();
    initNotesCollapsed();
    expect(ui.notesCollapsed).toBe(true);
  });

  it("liest den gespeicherten Zustand beim Start", async () => {
    // Als aus einer früheren Session: Storage gesetzt, In-Memory zurück.
    localStorage.setItem("bnotes.notes.collapsed.v1", "1");
    unloadNotesCollapsed();
    setViewport(1440);
    render(AppShell); // onMount → initNotesCollapsed liest „1" → eingeklappt
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="notes-rail-open"]')).not.toBeNull(),
    );
    expect(document.querySelector('[data-testid="note-list"]')).toBeNull();
  });

  it("zeigt den Toggle nur im expanded; in medium/compact unsichtbar", async () => {
    // medium (800px): kein Toggle.
    setViewport(800);
    render(AppShell);
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="note-list"]')).not.toBeNull(),
    );
    expect(document.querySelector('[data-testid="collapse-notes"]')).toBeNull();
    cleanup();
    // compact (390px): kein Toggle.
    setViewport(390);
    render(AppShell);
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="note-list"]')).not.toBeNull(),
    );
    expect(document.querySelector('[data-testid="collapse-notes"]')).toBeNull();
    cleanup();
    // expanded (1440px): Toggle sichtbar.
    setViewport(1440);
    render(AppShell);
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="collapse-notes"]')).not.toBeNull(),
    );
  });

  it("ignoriert den gespeicherten Einklapp-Zustand in medium", async () => {
    ui.notesCollapsed = true; // persistiert, aber medium blendet ihn aus
    setViewport(800);
    render(AppShell);
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="note-list"]')).not.toBeNull(),
    );
    // Zwei Pane wie gewohnt, keine Rail.
    expect(document.querySelector('[data-testid="note-editor"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="notes-rail-open"]')).toBeNull();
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
    expectDeclarations(noteListSrc, ".icon-btn", ["width: 30px", "height: 30px"]);
    expectDeclarations(noteListSrc, ".cat-trigger", ["width: 100%", "height: 44px"]);
    // Issue #12: Verwaltungs-Button neben dem Filter-Dropdown auf die
    // gleiche Höhe (44 px) gebracht — beide Buttons gleich hoch.
    expectDeclarations(noteListSrc, ".tag-manage", [
      "width: 44px",
      "height: 44px",
    ]);
    expectDeclarations(noteListSrc, ".cat-option", ["height: 44px"]);
    // Task 5.1: Hover-Zustand der Notizkarten im Button-Stil (hell + dunkel).
    expectDeclarations(noteListSrc, ".note-card:hover", [
      "background: var(--panel-3)",
      "border-color: var(--line)",
    ]);
    expectDeclarations(noteListSrc, ".note-card.active:hover", [
      "background: var(--accent-soft)",
      "border-color: var(--line-strong)",
    ]);
    expectDeclarations(noteEditorSrc, ".icon-btn", ["width: 30px", "height: 30px"]);
    expectDeclarations(noteEditorSrc, ".btn-save", ["height: 28px"]);
    expectDeclarations(sidebarNavSrc, ".nav-item", ["height: 44px"]);
    // Compact/medium: Touch-Ziele ≥ 44×44 px (Task 3.4).
    expectDeclarations(noteListSrc, ".search-box", ["height: 44px"]);
    expectDeclarations(bottomNavSrc, ".nav-item", ["min-width: 44px", "min-height: 44px"]);
    // Untere Leiste zeigt nur Icons (Nutzer-Feedback Dez 2026); die
    // Beschriftung bleibt als aria-label/title erhalten.
    expectDeclarations(bottomNavSrc, ".nav-label", ["display: none"]);
    expectDeclarations(tabStripSrc, ".nav-item", ["min-width: 44px"]);
    expectMediaDeclarations(noteListSrc, ".icon-btn", ["width: 44px", "height: 44px"]);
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
    expect(screen.getByTestId(`note-card-${id}`)).toBeTruthy();

    // Abbrechen: Dialog zu, Notiz bleibt.
    await fireEvent.click(screen.getByTestId("delete-cancel"));
    expect(screen.queryByTestId("delete-dialog")).toBeNull();
    expect(ui.deleteConfirmId).toBeNull();
    expect(notes.length).toBe(1);

    // Erneut öffnen und bestätigen: Notiz verschwindet, Editor wird leer.
    await fireEvent.click(screen.getByTestId("editor-delete"));
    await fireEvent.click(screen.getByTestId("delete-confirm"));
    await vi.waitFor(() => {
      expect(notes.length).toBe(0);
    });
    expect(screen.queryByTestId("delete-dialog")).toBeNull();
    expect(ui.selectedNoteId).toBeNull();
    expect(drafts[id]).toBeUndefined();
    expect(screen.getByTestId("editor-empty")).toBeTruthy();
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
    const b = await seedNote("Notiz B", "Inhalt B");
    setViewport(1440);
    render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-card-${a}`));
    await vi.waitFor(() => {
      expect(screen.getByTestId("editor-body").textContent).toContain("Inhalt A");
    });
    const title = screen.getByTestId("editor-title") as HTMLInputElement;
    title.value = "Notiz A — geändert";
    await fireEvent.input(title);

    // Wechsel zu B löst den Guard aus — Auswahl bleibt auf A.
    await fireEvent.click(screen.getByTestId(`note-card-${b}`));
    expect(screen.getByTestId("save-guard")).toBeTruthy();
    expect(ui.selectedNoteId).toBe(a);
    await fireEvent.click(screen.getByTestId("guard-cancel"));
    expect(screen.queryByTestId("save-guard")).toBeNull();
    expect(ui.selectedNoteId).toBe(a);
    expect(drafts[a].dirty).toBe(true);
  });

  it("Verwerfen wechselt ohne zu speichern", async () => {
    const a = await seedNote("Notiz A", "Inhalt A");
    const b = await seedNote("Notiz B", "Inhalt B");
    setViewport(1440);
    render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-card-${a}`));
    await vi.waitFor(() => {
      expect(screen.getByTestId("editor-body").textContent).toContain("Inhalt A");
    });
    const title = screen.getByTestId("editor-title") as HTMLInputElement;
    title.value = "Notiz A — verworfen";
    await fireEvent.input(title);

    await fireEvent.click(screen.getByTestId(`note-card-${b}`));
    await fireEvent.click(screen.getByTestId("guard-discard"));
    expect(ui.selectedNoteId).toBe(b);
    // Backend unverändert, Entwurf bleibt ungespeichert in memory.
    const full = await backend.getNote(a);
    expect(full.title).toBe("Notiz A");
    expect(drafts[a].dirty).toBe(true);
  });

  it("Speichern sichert und wechselt erst danach", async () => {
    const a = await seedNote("Notiz A", "Inhalt A");
    const b = await seedNote("Notiz B", "Inhalt B");
    setViewport(1440);
    render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-card-${a}`));
    await vi.waitFor(() => {
      expect(screen.getByTestId("editor-body").textContent).toContain("Inhalt A");
    });
    const title = screen.getByTestId("editor-title") as HTMLInputElement;
    title.value = "Notiz A — gesichert";
    await fireEvent.input(title);

    await fireEvent.click(screen.getByTestId(`note-card-${b}`));
    await fireEvent.click(screen.getByTestId("guard-save"));
    await vi.waitFor(() => {
      expect(ui.selectedNoteId).toBe(b);
    });
    const full = await backend.getNote(a);
    expect(full.title).toBe("Notiz A — gesichert");
    expect(drafts[a].dirty).toBe(false);
    expect(screen.queryByTestId("save-guard")).toBeNull();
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

  it("ohne Änderungen wird sofort navigiert (kein Dialog)", async () => {
    const a = await seedNote("Notiz A", "Inhalt A");
    const b = await seedNote("Notiz B", "Inhalt B");
    setViewport(1440);
    render(AppShell);
    await fireEvent.click(screen.getByTestId(`note-card-${a}`));
    await vi.waitFor(() => {
      expect(screen.getByTestId("editor-body").textContent).toContain("Inhalt A");
    });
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

  it("Handy: Tap auf eine Inline-Bibelstelle öffnet den Einschub oben", async () => {
    platformKindMock.mockResolvedValue("android");
    await initPlatform();
    setViewport(390);
    const ref = await openNoteAndFirstRef();
    await fireEvent.click(ref);
    const surface = await screen.findByTestId("reader-surface");
    expect(surface.getAttribute("data-surface")).toBe("topsheet");
  });

  it("Handy: Einschub bleibt Nachkomme des .app-shell.mobile-Roots (5.6)", async () => {
    platformKindMock.mockResolvedValue("android");
    await initPlatform();
    setViewport(390);
    const ref = await openNoteAndFirstRef();
    await fireEvent.click(ref);
    const surface = await screen.findByTestId("reader-surface");
    expect(surface.getAttribute("data-surface")).toBe("topsheet");
    // Die m-swap-Regeln sind Ahnen-Selektoren; ohne Portal ist der
    // Einschub automatisch im .app-shell-Baum und erbt die `mobile`-
    // Klasse — Icon statt Text wirkt also auch in der offenen Fläche.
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

describe("Resize-Trenner und Vollbreiten-Editor (Tasks 8.1/8.2, Issue #10)", () => {
  const SHELL_SELECTOR = ".app-shell";

  function shellEl(): HTMLElement {
    return document.querySelector(SHELL_SELECTOR) as HTMLElement;
  }

  function listVar(): string {
    return shellEl().style.getPropertyValue("--list-w");
  }

  beforeEach(() => {
    setViewport(1440);
  });

  it("zeigt im Desktop-Layout beide Trenner, in Bibel keinen (8.1)", async () => {
    render(AppShell);
    expect(screen.getByTestId("pane-divider-list")).toBeTruthy();
    // Ohne offene Lesefläche gibt es keinen rechten Trenner.
    expect(screen.queryByTestId("pane-divider-reader")).toBeNull();
    await fireEvent.click(screen.getByLabelText("Bibel"));
    expect(ui.activeArea).toBe("bibel");
    expect(screen.queryByTestId("pane-divider-list")).toBeNull();
  });

  it("zieht die Listenbreite am Trenner und begrenzt sie (8.1)", async () => {
    render(AppShell);
    // Default-Breite steht als CSS-Variable im Gitter.
    expect(listVar()).toBe(`${LIST_WIDTH_DEFAULT}px`);
    const divider = screen.getByTestId("pane-divider-list");
    const x0 = 568; // grieffläche ≙ rechte Kante der Liste (Nav 236 + 332)
    await fireEvent.pointerDown(divider, { button: 0, pointerId: 1, clientX: x0 });
    await fireEvent.pointerMove(divider, { pointerId: 1, clientX: x0 + 60 });
    expect(listWidthPx()).toBe(LIST_WIDTH_DEFAULT + 60);
    expect(listVar()).toBe(`${LIST_WIDTH_DEFAULT + 60}px`);
    await fireEvent.pointerUp(divider, { pointerId: 1, clientX: x0 + 60 });
    // Sofort persistiert (Storage, wie bei der Sidebar-Einklappung).
    expect(localStorage.getItem("bnotes.panes.listWidth.v1")).toBe(
      String(LIST_WIDTH_DEFAULT + 60),
    );
  });

  it("hält die Listenbreite an Min- und Max-Grenzen (8.1)", async () => {
    render(AppShell);
    const divider = screen.getByTestId("pane-divider-list");
    const x0 = 568;
    await fireEvent.pointerDown(divider, { button: 0, pointerId: 1, clientX: x0 });
    // Weit nach links → untere Grenze.
    await fireEvent.pointerMove(divider, { pointerId: 1, clientX: x0 - 500 });
    expect(listWidthPx()).toBe(LIST_WIDTH_MIN);
    // Weit nach rechts → obere Grenze.
    await fireEvent.pointerMove(divider, { pointerId: 1, clientX: x0 + 900 });
    expect(listWidthPx()).toBe(LIST_WIDTH_MAX);
    await fireEvent.pointerUp(divider, { pointerId: 1, clientX: x0 + 900 });
  });

  it("ändert die Listenbreite per Pfeiltaste (8.1)", async () => {
    render(AppShell);
    const divider = screen.getByTestId("pane-divider-list");
    await fireEvent.keyDown(divider, { key: "ArrowRight" });
    expect(listWidthPx()).toBe(LIST_WIDTH_DEFAULT + 16);
    await fireEvent.keyDown(divider, { key: "ArrowLeft" });
    expect(listWidthPx()).toBe(LIST_WIDTH_DEFAULT);
  });

  it("übergibt die gezogene Breite in den nächsten Lauf (8.1)", async () => {
    render(AppShell);
    const divider = screen.getByTestId("pane-divider-list");
    await fireEvent.pointerDown(divider, { button: 0, pointerId: 1, clientX: 568 });
    await fireEvent.pointerMove(divider, { pointerId: 1, clientX: 668 });
    await fireEvent.pointerUp(divider, { pointerId: 1, clientX: 668 });
    expect(listWidthPx()).toBe(432);
    // „Neustart“ simulieren: In-Memory verwerfen, Storage bleibt.
    unloadPanes();
    initPanes();
    expect(listWidthPx()).toBe(432);
  });

  it("zieht die Lese-Seitenleiste am rechten Trenner und persistiert (8.1)", async () => {
    render(AppShell);
    openReference(
      { book: 19, chapter: 37, from: 10, to: 10 },
      { source: "note" },
    );
    // Bei 1440 px steht die Lesefläche als Seitenleiste rechts.
    await screen.findByTestId("reader-surface");
    expect(screen.getByTestId("pane-divider-reader")).toBeTruthy();
    // Default der Einstellung: 312 px.
    expect(settings.readerSidebarWidth).toBe(312);
    const divider = screen.getByTestId("pane-divider-reader");
    const x0 = 1100;
    await fireEvent.pointerDown(divider, { button: 0, pointerId: 1, clientX: x0 });
    // Rechts liegt die Lesefläche: 50 px nach links → 50 px breiter.
    await fireEvent.pointerMove(divider, { pointerId: 1, clientX: x0 - 50 });
    expect(settings.readerSidebarWidth).toBe(362);
    await fireEvent.pointerUp(divider, { pointerId: 1, clientX: x0 - 50 });
    // Beim Loslassen persistiert (Endwert bleibt erhalten).
    expect(settings.readerSidebarWidth).toBe(362);
  });

  it("begrenzt die Seitenleistenbreite auf 240–480 px (8.1)", async () => {
    render(AppShell);
    openReference(
      { book: 19, chapter: 37, from: 10, to: 10 },
      { source: "note" },
    );
    await screen.findByTestId("reader-surface");
    const divider = screen.getByTestId("pane-divider-reader");
    const x0 = 1100;
    await fireEvent.pointerDown(divider, { button: 0, pointerId: 1, clientX: x0 });
    // Weit nach rechts → schmaler → Untergrenze.
    await fireEvent.pointerMove(divider, { pointerId: 1, clientX: x0 + 600 });
    expect(settings.readerSidebarWidth).toBe(SIDEBAR_WIDTH_MIN);
    // Weit nach links → breiter → Obergrenze.
    await fireEvent.pointerMove(divider, { pointerId: 1, clientX: x0 - 900 });
    expect(settings.readerSidebarWidth).toBe(SIDEBAR_WIDTH_MAX);
    await fireEvent.pointerUp(divider, { pointerId: 1, clientX: x0 - 900 });
  });

  it("setzt das Desktop-Gitter auf variable Breiten mit 1fr-Editor (8.1/8.2)", () => {
    // Liste + Trennerspalte + restlicher Editor.
    expectDeclarations(appShellSrc, ".layout-expanded", [
      "var(--nav-w) var(--list-w) 8px 1fr",
      '"nav list div editor"',
    ]);
    // Mit geöffneter Lesefläche: zweite Trennerspalte + Seitenleiste.
    expectDeclarations(appShellSrc, ".layout-expanded.reader-right", [
      "var(--list-w)",
      "var(--reader-w)",
      '"nav list div editor div2 reader"',
    ]);
    expectDeclarations(appShellSrc, ".layout-expanded.reader-left", [
      "var(--reader-w)",
      '"reader div2 nav list div editor"',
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