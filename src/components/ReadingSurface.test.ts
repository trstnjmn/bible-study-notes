/**
 * Leseflächen (OpenSpec bible-reader: „Reading surface placement" und
 * „Reading surface content"): Geräte-Placement-Matrix (Option
 * auto/sidebar/popup/topsheet × Plattform Handy/Tablet/Desktop,
 * mobile-polish-einschub Task 2.1), Schließen über Steuerelement/Escape/
 * Outside-Tap mit Fokus-Rückgabe, kompakter Inhalt (Referenz im Kopf,
 * Vers-Text mit Vers-Nummer, Notiz-Chips, „Vers-Text als Zitat einfügen",
 * Import-Aufforderung ohne NWT, keine Kopier-/Teil-/Nav-/Positions-
 * Steuerung) sowie Resize (nur Placement, kein Verlust).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { tick } from "svelte";
import ReadingSurface from "./ReadingSurface.svelte";
import readingSurfaceSrc from "./ReadingSurface.svelte?raw";
import { ui, setActiveArea, setSearchQuery } from "../lib/state.svelte";
import { watchLayout } from "../lib/layout.svelte";
import { initSettings, resetSettings, setSetting } from "../lib/settings.svelte";
import { appStatus, resetAppStatus } from "../lib/status.svelte";
import {
  closeReader,
  openReference,
  readerSurfaceFor,
  reading,
  type NoteRefEntry,
} from "../lib/reading.svelte";
import { insertBibleReference } from "../lib/noteEditor.svelte";
import { bibleVerseText } from "../lib/api";

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    bibleVerseText: vi.fn(async () => "Synthetischer Versentext."),
  };
});

vi.mock("../lib/noteEditor.svelte", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/noteEditor.svelte")>();
  return {
    ...actual,
    insertBibleReference: vi.fn(async () => ({
      ok: true,
      quoteIncluded: false,
      missingNwt: false,
    })),
  };
});

const platformState = vi.hoisted(() => ({
  kind: "desktop" as "desktop" | "android",
}));

vi.mock("../lib/platform.svelte", () => ({
  platform: () => platformState.kind,
}));

const verseTextMock = vi.mocked(bibleVerseText);
const insertMock = vi.mocked(insertBibleReference);

/** Setzt die Viewport-Breite und stößt ein Resize-Anlassung aus. */
function setViewport(width: number): void {
  Object.defineProperty(window, "innerWidth", {
    value: width,
    configurable: true,
    writable: true,
  });
  window.dispatchEvent(new Event("resize"));
  // Ohne gemountetes AppShell lauscht kein Resize-Listener: die
  // Neuberechnung hier erzwingen (idempotent).
  watchLayout();
}

/** Zwei Notiz-Referenzen für den Chip-Test (Psalm 37:10 / Psalm 119:105). */
const TWO_REFS: NoteRefEntry[] = [
  { book: 19, body: { chapter: 37, chapterEnd: 37, verseSegments: [[10, 10]] } },
  { book: 19, body: { chapter: 119, chapterEnd: 119, verseSegments: [[105, 105]] } },
];

/** Öffnet Psalm 37:10 aus der Notiz und wartet auf die Fläche. */
async function openPsalm37(): Promise<void> {
  openReference(
    { book: 19, chapter: 37, from: 10, to: 10 },
    { source: "note", noteRefs: TWO_REFS, noteRefIndex: 0 },
  );
  // Svelte 5 flutet DOM-Updates in einem Microtask.
  await screen.findByTestId("reader-surface");
}

/** Wie `openPsalm37`, aber aus dem Bibel-Bereich (`source: "area"`). */
async function openPsalm37FromArea(): Promise<void> {
  openReference({ book: 19, chapter: 37, from: 10, to: 10 }, { source: "area" });
  await screen.findByTestId("reader-surface");
}

function surfaceKind(): string | null {
  const el = screen.queryByTestId("reader-surface");
  return el?.getAttribute("data-surface") ?? null;
}

beforeEach(async () => {
  setActiveArea("notizen");
  platformState.kind = "desktop";
  ui.activeTagId = null;
  setSearchQuery("");
  resetSettings();
  resetAppStatus();
  appStatus.hasBible = true;
  localStorage.clear();
  await initSettings();
  closeReader();
  reading.reference = null;
  reading.body = null;
  reading.noteRefs = [];
  reading.noteRefIndex = -1;
  reading.source = "note";
  setViewport(1440);
  verseTextMock.mockResolvedValue("Synthetischer Versentext.");
  insertMock.mockResolvedValue({ ok: true, quoteIncluded: false, missingNwt: false });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setViewport(1440);
});

describe("Placement-Matrix (Option × Plattform, mobile-polish-einschub 2.1)", () => {
  /** Alle gültigen `readerOpenIn`-Werte inkl. Legacy-`auto`. */
  const OPTIONS = ["auto", "sidebar", "popup", "topsheet"] as const;

  it("Handy (Android + Einzelpane): Notiz-Stelle → Popup, Area-Stelle → Einschub, unabhängig von der gespeicherten Wahl", () => {
    // Nutzer-Entscheidung Dez 2026: der erzwungene Einschub gilt nur noch
    // dem Bibel-Bereich; aus der Notiz geöffnet (Inline-Klick, Chip) zeigt
    // das Phone das ursprüngliche Popup (Bottom-Sheet).
    platformState.kind = "android";
    setViewport(390);
    for (const value of OPTIONS) {
      setSetting("readerOpenIn", value);
      reading.source = "note";
      expect(readerSurfaceFor()).toBe("popup");
      reading.source = "area";
      expect(readerSurfaceFor()).toBe("topsheet");
    }
  });

  it("Tablet (Android, nicht Einzelpane): auto/topsheet → Einschub oben, sidebar/popup wie gespeichert", () => {
    platformState.kind = "android";
    setViewport(800);
    setSetting("readerOpenIn", "auto");
    expect(readerSurfaceFor()).toBe("topsheet");
    setSetting("readerOpenIn", "topsheet");
    expect(readerSurfaceFor()).toBe("topsheet");
    setSetting("readerOpenIn", "sidebar");
    expect(readerSurfaceFor()).toBe("sidebar");
    setSetting("readerOpenIn", "popup");
    expect(readerSurfaceFor()).toBe("popup");
  });

  it("Desktop: auto/topsheet/sidebar → Seitenleiste, popup → Popup", () => {
    platformState.kind = "desktop";
    setViewport(1440);
    setSetting("readerOpenIn", "auto");
    expect(readerSurfaceFor()).toBe("sidebar");
    setSetting("readerOpenIn", "topsheet");
    expect(readerSurfaceFor()).toBe("sidebar");
    setSetting("readerOpenIn", "sidebar");
    expect(readerSurfaceFor()).toBe("sidebar");
    setSetting("readerOpenIn", "popup");
    expect(readerSurfaceFor()).toBe("popup");
  });

  it("Desktop bleibt im schmalen Fenster Seitenleiste-Default (kein Popup mehr)", () => {
    platformState.kind = "desktop";
    setViewport(390);
    setSetting("readerOpenIn", "auto");
    expect(readerSurfaceFor()).toBe("sidebar");
  });
});

describe("Leseflächen-Rendering", () => {
  it("Desktop-Default rendert die Seitenleiste im Layout", async () => {
    render(ReadingSurface);
    await openPsalm37();
    expect(screen.getByTestId("reader-surface").getAttribute("data-surface")).toBe("sidebar");
    expect(screen.getByTestId("reader-surface").getAttribute("data-side")).toBe("right");
  });

  it("Desktop-Option Seitenleiste rendert die Seitenleiste", async () => {
    setSetting("readerOpenIn", "sidebar");
    render(ReadingSurface);
    await openPsalm37();
    expect(surfaceKind()).toBe("sidebar");
  });

  it("Tablet mit gespeicherter Seitenleiste rendert sie im Layout", async () => {
    platformState.kind = "android";
    setViewport(800);
    setSetting("readerOpenIn", "sidebar");
    render(ReadingSurface);
    await openPsalm37();
    expect(surfaceKind()).toBe("sidebar");
  });

  it("Popup erzwingen bleibt auf dem Desktop eine schwebende Karte ohne Scrim", async () => {
    setSetting("readerOpenIn", "popup");
    render(ReadingSurface);
    await openPsalm37();
    expect(surfaceKind()).toBe("popup");
    expect(screen.queryByTestId("reader-scrim")).toBeNull();
  });

  it("die Seitenleiste bleibt auch mit Alt-Wert left rechts", async () => {
    // @ts-expect-error Alt-Wert aus früheren Versionen
    setSetting("readerSidebarSide", "left");
    render(ReadingSurface);
    await openPsalm37();
    expect(screen.getByTestId("reader-surface").getAttribute("data-side")).toBe("right");
  });

  it("geschlossen rendert keine Fläche", async () => {
    render(ReadingSurface);
    expect(screen.queryByTestId("reader-surface")).toBeNull();
  });
});

describe("Top-Sheet-Presentation (mobile-polish-einschub 2.2)", () => {
  it("Handy (Area-Stelle): offene Fläche ist der Einschub oben mit Scrim", async () => {
    // Der erzwungene Einschub bleibt dem Bibel-Bereich vorbehalten
    // (Nutzer-Entscheidung Dez 2026); Notiz-Stellen zeigen das Popup.
    platformState.kind = "android";
    setViewport(390);
    render(ReadingSurface);
    await openPsalm37FromArea();
    expect(surfaceKind()).toBe("topsheet");
    const sheet = screen.getByTestId("reader-surface");
    expect(sheet.classList.contains("rs-topsheet")).toBe(true);
    expect(screen.getByTestId("reader-scrim")).toBeTruthy();
  });

  it("Handy (Notiz-Stelle): das Popup erscheint als Bottom-Sheet", async () => {
    platformState.kind = "android";
    setViewport(390);
    render(ReadingSurface);
    await openPsalm37();
    expect(surfaceKind()).toBe("popup");
    const sheet = screen.getByTestId("reader-surface");
    expect(sheet.classList.contains("rs-popup-sheet")).toBe(true);
    expect(screen.getByTestId("reader-scrim")).toBeTruthy();
  });

  it("Tablet-Default (auto): ebenfalls der Einschub oben", async () => {
    platformState.kind = "android";
    setViewport(800);
    render(ReadingSurface);
    await openPsalm37();
    expect(surfaceKind()).toBe("topsheet");
    expect(screen.getByTestId("reader-surface").classList.contains("rs-topsheet")).toBe(true);
  });

  it("der Einschub trägt Kopf, Inhalt und Zitat-Aktion", async () => {
    platformState.kind = "android";
    setViewport(390);
    render(ReadingSurface);
    await openPsalm37FromArea();
    expect(screen.getByTestId("reader-head")).toBeTruthy();
    expect(screen.getByTestId("reader-close")).toBeTruthy();
    expect(screen.getByTestId("reader-insert-quote")).toBeTruthy();
    // Verschlankung slim-reader-surface: kein Kopieren/Teilen mehr.
    expect(screen.queryByTestId("reader-copy")).toBeNull();
    expect(screen.queryByTestId("reader-share")).toBeNull();
  });

  it("ein Tap auf den Scrim schließt den Einschub", async () => {
    platformState.kind = "android";
    setViewport(390);
    render(ReadingSurface);
    await openPsalm37FromArea();
    fireEvent.click(screen.getByTestId("reader-scrim"));
    expect(reading.open).toBe(false);
  });

  it("full-width oben verankert, max. 45 % Höhe, Slide-in mit Reduced-Motion-Ausnahme (CSS-Quelle)", () => {
    // jsdom wendet Scoped-Styles nicht an — die Verankerung wird über die
    // CSS-Quelle geprüft (Muster der Projekt-Tests).
    const block = readingSurfaceSrc.slice(
      readingSurfaceSrc.indexOf(".rs-topsheet {"),
      readingSurfaceSrc.indexOf("@keyframes rs-topsheet-in"),
    );
    expect(block).toContain("position: fixed");
    expect(block).toContain("top: 0");
    expect(block).toContain("left: 0");
    expect(block).toContain("right: 0");
    expect(block).toContain("max-height: 45vh");
    expect(readingSurfaceSrc).toContain("translateY(-100%)");
    expect(readingSurfaceSrc).toContain("prefers-reduced-motion");
  });
});

describe("Desktop-Popup-Größe ändern (Issue #14)", () => {
  function pointer(
    el: HTMLElement,
    type: string,
    clientX: number,
    clientY: number,
  ): void {
    const ev = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX,
      clientY,
    });
    Object.defineProperty(ev, "pointerId", { value: 1 });
    fireEvent(el, ev);
  }

  it("zieht den Griff, begrenzt die Größe und persistiert sie", async () => {
    setSetting("readerOpenIn", "popup");
    render(ReadingSurface);
    await openPsalm37();
    const card = screen.getByTestId("reader-surface");
    card.getBoundingClientRect = () =>
      ({
        left: 100,
        top: 100,
        right: 460,
        bottom: 580,
        width: 360,
        height: 480,
        x: 100,
        y: 100,
        toJSON: () => ({}),
      }) as DOMRect;
    const handle = screen.getByTestId("reader-resize-handle");

    pointer(handle, "pointerdown", 460, 580);
    pointer(handle, "pointermove", 540, 640);
    pointer(handle, "pointerup", 540, 640);
    await tick();

    expect(card.style.width).toBe("440px");
    expect(card.style.height).toBe("540px");
    expect(JSON.parse(localStorage.getItem("bible-notes.readerPopupSize") ?? "{}")).toEqual({
      width: 440,
      height: 540,
    });
  });

  it("auf dem Tablet gibt es keinen Größengriff (Popup-Karte)", async () => {
    platformState.kind = "android";
    setViewport(800);
    setSetting("readerOpenIn", "popup");
    render(ReadingSurface);
    await openPsalm37();
    expect(surfaceKind()).toBe("popup");
    expect(screen.queryByTestId("reader-resize-handle")).toBeNull();
  });
});

describe("Resize berechnet nur das Placement neu", () => {
  it("Layout-Wechsel bei offener Fläche verliert weder Zustand noch Referenz", async () => {
    // Desktop-Popup wechselt mit der Breite die Presentation (Karte ↔
    // Bottom-Sheet); die Surface bleibt offen und behält ihre Referenz.
    setSetting("readerOpenIn", "popup");
    render(ReadingSurface);
    await openPsalm37();
    expect(surfaceKind()).toBe("popup");
    expect(
      screen.getByTestId("reader-surface").classList.contains("rs-popup-card"),
    ).toBe(true);
    setViewport(390);
    await vi.waitFor(() => {
      expect(
        screen.getByTestId("reader-surface").classList.contains("rs-popup-sheet"),
      ).toBe(true);
    });
    expect(reading.open).toBe(true);
    expect(reading.reference).toMatchObject({ book: 19, chapter: 37, from: 10, to: 10 });
  });
});

describe("Schließen und Fokus-Rückgabe", () => {
  it("die Schließen-Kontrolle schließt die Fläche", async () => {
    render(ReadingSurface);
    await openPsalm37();
    fireEvent.click(screen.getByTestId("reader-close"));
    expect(reading.open).toBe(false);
    await vi.waitFor(() => {
      expect(screen.queryByTestId("reader-surface")).toBeNull();
    });
  });

  it("Escape schließt die Fläche", async () => {
    render(ReadingSurface);
    await openPsalm37();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(reading.open).toBe(false);
  });

  it("ein Tap außerhalb (Scrim) schließt das Overlay", async () => {
    // Desktop im schmalen Fenster mit Popup → Bottom-Sheet mit Scrim.
    setSetting("readerOpenIn", "popup");
    setViewport(390);
    render(ReadingSurface);
    await openPsalm37();
    expect(surfaceKind()).toBe("popup");
    fireEvent.click(screen.getByTestId("reader-scrim"));
    expect(reading.open).toBe(false);
  });

  it("der Fokus kehrt zum Auslöser zurück", async () => {
    const trigger = document.createElement("button");
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);
    render(ReadingSurface);
    await openPsalm37();
    await screen.findByTestId("reader-surface");
    closeReader();
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(trigger);
    });
    trigger.remove();
  });
});

describe("Inhalt der Lesefläche (Reading surface content)", () => {
  it("zeigt Referenz, Vers-Text mit Vers-Nummer und keinen Übersetzungs-Tag", async () => {
    render(ReadingSurface);
    await openPsalm37();
    await vi.waitFor(() => {
      expect(screen.getByTestId("reader-verse").textContent).toContain(
        "Synthetischer Versentext.",
      );
    });
    expect(screen.getByTestId("reader-ref").textContent).toBe("Ps 37:10");
    // Vers-Nummer steht vor dem Text (Spec: „Verse text with verse number").
    expect(
      screen.getByTestId("reader-verse").querySelector(".verse-num")?.textContent,
    ).toBe("10");
    // Der Übersetzungs-Tag („NWT") wurde entfernt (slim-reader-surface).
    expect(screen.getByTestId("reader-surface").textContent).not.toContain("NWT");
  });

  it("die Lesefläche zeigt keine Positions-Anzeige", async () => {
    render(ReadingSurface);
    await openPsalm37();
    expect(screen.queryByTestId("reader-pos")).toBeNull();
    expect(screen.getByTestId("reader-surface").textContent).not.toContain("Bibelstellen");
  });

  it("ein Chip wechselt die aktive Referenz und wird aktiv", async () => {
    render(ReadingSurface);
    await openPsalm37();
    await fireEvent.click(await screen.findByTestId("note-ref-chip-1"));
    expect(reading.reference).toMatchObject({ book: 19, chapter: 119, from: 105, to: 105 });
    expect(reading.noteRefIndex).toBe(1);
    // Der getappte Chip ist der aktive, der vorherige nicht mehr.
    expect(screen.getByTestId("note-ref-chip-1").classList.contains("active")).toBe(true);
    expect(screen.getByTestId("note-ref-chip-0").classList.contains("active")).toBe(false);
  });

  it("keine Kopier-, Teil-, Navigations- oder Positions-Steuerung", async () => {
    render(ReadingSurface);
    await openPsalm37();
    // Verschlankung slim-reader-surface: Kopieren/Teilen, Positions-
    // Anzeige und Kapitel-Navigation gibt es nicht mehr.
    expect(screen.queryByTestId("reader-copy")).toBeNull();
    expect(screen.queryByTestId("reader-share")).toBeNull();
    expect(screen.queryByTestId("reader-pos")).toBeNull();
    expect(screen.queryByTestId("reader-prev")).toBeNull();
    expect(screen.queryByTestId("reader-next")).toBeNull();
  });
});

describe("„Vers-Text als Zitat einfügen“", () => {
  it("fügt den Vers-Text als Zitat ein und schließt die Lesefläche (Issue #45)", async () => {
    render(ReadingSurface);
    await openPsalm37();
    await fireEvent.click(await screen.findByTestId("reader-insert-quote"));
    await vi.waitFor(() => {
      expect(insertMock).toHaveBeenCalledWith(
        {
          book: 19,
          body: { chapter: 37, chapterEnd: 37, verseSegments: [[10, 10]] },
        },
        { quoteOverride: true },
      );
      // Nach dem Einfügen ist die Lesefläche zu — das eingefügte Zitat
      // in der Notiz ist die Rückmeldung, kein Toast mehr.
      expect(screen.queryByTestId("reader-surface")).toBeNull();
    });
  });
});

describe("Ohne NWT", () => {
  it("zeigt die Import-Aufforderung und führt dorthin", async () => {
    appStatus.hasBible = false;
    verseTextMock.mockResolvedValue(null);
    render(ReadingSurface);
    await openPsalm37();
    expect(await screen.findByTestId("reader-import-prompt")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("reader-import-btn"));
    expect(ui.activeArea).toBe("import");
    expect(reading.open).toBe(false);
  });
});

describe("Popup-Karte verschiebbar (Task 7.1)", () => {
  beforeEach(() => {
    setViewport(1024);
    setSetting("readerOpenIn", "popup");
  });

  it("zieht die Karte am Header und begrenzt sie auf den Viewport", async () => {
    render(ReadingSurface);
    await openPsalm37();
    expect(surfaceKind()).toBe("popup");
    const card = screen.getByTestId("reader-surface");
    const head = screen.getByTestId("reader-head");
    // jsdom meldet für getBoundingClientRect 0×0 an Position (0,0);
    // der Viewport ist 1024×768.
    await fireEvent.pointerDown(head, {
      button: 0,
      pointerId: 1,
      clientX: 300,
      clientY: 50,
    });
    expect(card.classList.contains("dragging")).toBe(true);
    await fireEvent.pointerMove(head, {
      pointerId: 1,
      clientX: 400,
      clientY: 900,
    });
    await fireEvent.pointerUp(head, {
      pointerId: 1,
      clientX: 400,
      clientY: 900,
    });
    // 400−300 = 100 links; 900−50 = 850 → auf 768−8 = 760 begrenzt.
    expect(card.style.left).toBe("100px");
    expect(card.style.top).toBe("760px");
    expect(card.classList.contains("dragging")).toBe(false);
  });

  it("hält die Karte beim Ziehen über den Rand im Fenster (Clamping)", async () => {
    render(ReadingSurface);
    await openPsalm37();
    const card = screen.getByTestId("reader-surface");
    const head = screen.getByTestId("reader-head");
    await fireEvent.pointerDown(head, {
      button: 0,
      pointerId: 1,
      clientX: 0,
      clientY: 0,
    });
    await fireEvent.pointerMove(head, {
      pointerId: 1,
      clientX: -500,
      clientY: -500,
    });
    await fireEvent.pointerUp(head, {
      pointerId: 1,
      clientX: -500,
      clientY: -500,
    });
    expect(card.style.left).toBe("8px");
    expect(card.style.top).toBe("8px");
  });

  it("startet am Schalter keinen Drag — Schließen bleibt klickbar", async () => {
    render(ReadingSurface);
    await openPsalm37();
    const card = screen.getByTestId("reader-surface");
    const close = screen.getByTestId("reader-close");
    await fireEvent.pointerDown(close, {
      button: 0,
      pointerId: 1,
      clientX: 500,
      clientY: 30,
    });
    await fireEvent.pointerMove(close, {
      pointerId: 1,
      clientX: 900,
      clientY: 400,
    });
    await fireEvent.pointerUp(close, {
      pointerId: 1,
      clientX: 900,
      clientY: 400,
    });
    expect(card.style.left).toBe("");
    expect(reading.open).toBe(true);
    await fireEvent.click(close);
    expect(reading.open).toBe(false);
  });

  it("wirft die gezogene Position beim Schließen verworfen", async () => {
    render(ReadingSurface);
    await openPsalm37();
    const card = screen.getByTestId("reader-surface");
    const head = screen.getByTestId("reader-head");
    await fireEvent.pointerDown(head, {
      button: 0,
      pointerId: 1,
      clientX: 300,
      clientY: 50,
    });
    await fireEvent.pointerMove(head, {
      pointerId: 1,
      clientX: 400,
      clientY: 300,
    });
    await fireEvent.pointerUp(head, {
      pointerId: 1,
      clientX: 400,
      clientY: 300,
    });
    expect(card.style.left).toBe("100px");
    await fireEvent.click(screen.getByTestId("reader-close"));
    expect(screen.queryByTestId("reader-surface")).toBeNull();
    // Erneut öffnen: die Karte steht wieder an ihrer Standardstelle.
    openReference(
      { book: 19, chapter: 37, from: 10, to: 10 },
      { source: "note", noteRefs: TWO_REFS, noteRefIndex: 0 },
    );
    const reopened = await screen.findByTestId("reader-surface");
    expect(reopened.getAttribute("style") ?? "").not.toContain("left:");
  });
});

describe("Mehrfachverse mit Komma (Issue #41)", () => {
  /** „Ps 37:10, 12“ — Komma zählt als „und“, nicht als Spanne. */
  const MULTI: NoteRefEntry = {
    book: 19,
    body: { chapter: 37, chapterEnd: 37, verseSegments: [[10, 10], [12, 12]] },
  };

  function openMulti(): void {
    openReference(
      { book: 19, chapter: 37, from: 10, to: 10 },
      { source: "note", body: MULTI.body, noteRefs: [MULTI], noteRefIndex: 0 },
    );
  }

  it("zeigt jeden Vers der Referenz als eigenen Block", async () => {
    verseTextMock.mockImplementation(async (_b, _c, from) =>
      from === 10 ? "Vers zehn." : "Vers zwölf.",
    );
    render(ReadingSurface);
    openMulti();
    await screen.findByTestId("reader-surface");
    const blocks = await screen.findAllByTestId("reader-verse-block");
    expect(blocks).toHaveLength(2);
    expect(blocks[0].textContent).toContain("Vers zehn.");
    expect(blocks[1].textContent).toContain("Vers zwölf.");
    // Jeder Block trägt seine eigene Vers-Nummer.
    expect(blocks[0].querySelector(".verse-num")?.textContent).toBe("10");
    expect(blocks[1].querySelector(".verse-num")?.textContent).toBe("12");
  });

  it("zeigt den Kopf mit allen Segmenten („37:10, 12“)", async () => {
    render(ReadingSurface);
    openMulti();
    await screen.findByTestId("reader-surface");
    expect(screen.getByTestId("reader-ref").textContent).toContain("37:10, 12");
  });

  it("fügt „Als Zitat einfügen“ mit dem kompletten Körper ein", async () => {
    render(ReadingSurface);
    openMulti();
    await screen.findByTestId("reader-surface");
    await fireEvent.click(await screen.findByTestId("reader-insert-quote"));
    await vi.waitFor(() => {
      expect(insertMock).toHaveBeenCalledWith(
        { book: 19, body: MULTI.body },
        { quoteOverride: true },
      );
    });
  });
});