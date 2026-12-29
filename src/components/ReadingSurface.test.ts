/**
 * Leseflächen (Task 8.7, OpenSpec bible-reader §7): Placement-Matrix
 * (Automatisch/Seitenleiste/Popup × compact/medium/expanded), Schließen
 * über Steuerelement/Escape/Outside-Tap mit Fokus-Rückgabe, Notiz-
 * Referenz-Position („1 von 2 Bibelstellen“) und Chips, Kapitel-
 * Navigation mit Grenzen, „Vers-Text als Zitat einfügen“, Import-
 * Aufforderung ohne NWT sowie Resize (nur Placement, kein Verlust).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { tick } from "svelte";
import ReadingSurface from "./ReadingSurface.svelte";
import { ui, setActiveArea, setSearchQuery } from "../lib/state.svelte";
import { watchLayout } from "../lib/layout.svelte";
import { initSettings, resetSettings, setSetting } from "../lib/settings.svelte";
import { appStatus, resetAppStatus } from "../lib/status.svelte";
import {
  closeReader,
  openReference,
  reading,
  type NoteRefEntry,
} from "../lib/reading.svelte";
import { insertBibleReference } from "../lib/noteEditor.svelte";
import { bibleVerseText, hideMobileKeyboard, readingStateSet } from "../lib/api";

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    bibleVerseText: vi.fn(async () => "Synthetischer Versentext."),
    readingStateSet: vi.fn(async () => {}),
    hideMobileKeyboard: vi.fn(async () => {}),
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
const posSetMock = vi.mocked(readingStateSet);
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
  posSetMock.mockResolvedValue(undefined);
  insertMock.mockResolvedValue({ ok: true, quoteIncluded: false, missingNwt: false });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setViewport(1440);
});

describe("Placement-Matrix (readerOpenIn × Layout)", () => {
  it("Automatisch im erweiterten Layout → Seitenleiste im Layout", async () => {
    render(ReadingSurface);
    await openPsalm37();
    expect(screen.getByTestId("reader-surface").getAttribute("data-surface")).toBe("sidebar");
    expect(screen.getByTestId("reader-surface").getAttribute("data-side")).toBe("right");
  });

  it("Automatisch im Einzelpane → Popup als Bottom-Sheet", async () => {
    setViewport(390);
    render(ReadingSurface);
    await openPsalm37();
    expect(surfaceKind()).toBe("popup");
    expect(screen.getByTestId("reader-scrim")).toBeTruthy();
  });

  it("Automatisch im mittleren Layout → Popup", async () => {
    setViewport(768);
    render(ReadingSurface);
    await openPsalm37();
    expect(surfaceKind()).toBe("popup");
  });

  it("Seitenleiste erzwingen im Einzelpane → Side-Sheet-Overlay", async () => {
    setSetting("readerOpenIn", "sidebar");
    setViewport(390);
    render(ReadingSurface);
    await openPsalm37();
    expect(surfaceKind()).toBe("sidesheet");
    expect(screen.getByTestId("reader-scrim")).toBeTruthy();
  });

  it("Seitenleiste erzwingen im erweiterten Layout → Seitenleiste", async () => {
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

  it("die Seitenleiste nimmt die konfigurierte Seite ein", async () => {
    setSetting("readerSidebarSide", "left");
    render(ReadingSurface);
    await openPsalm37();
    expect(screen.getByTestId("reader-surface").getAttribute("data-side")).toBe("left");
  });

  it("geschlossen rendert keine Fläche", async () => {
    render(ReadingSurface);
    expect(screen.queryByTestId("reader-surface")).toBeNull();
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

  it("auf Mobile gibt es keinen Größengriff", async () => {
    platformState.kind = "android";
    setViewport(390);
    setSetting("readerOpenIn", "popup");
    render(ReadingSurface);
    await openPsalm37();
    expect(screen.queryByTestId("reader-resize-handle")).toBeNull();
  });
});

describe("Resize berechnet nur das Placement neu", () => {
  it("Layout-Wechsel bei offener Fläche verliert weder Zustand noch Referenz", async () => {
    render(ReadingSurface);
    await openPsalm37();
    expect(surfaceKind()).toBe("sidebar");
    setViewport(390);
    await vi.waitFor(() => {
      expect(surfaceKind()).toBe("popup");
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
    setSetting("readerOpenIn", "sidebar");
    setViewport(390);
    render(ReadingSurface);
    await openPsalm37();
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

describe("Inhalt der Lesefläche", () => {
  it("zeigt Referenz, Vers-Text und Kapitel-Kontext", async () => {
    render(ReadingSurface);
    await openPsalm37();
    await vi.waitFor(() => {
      expect(screen.getByTestId("reader-verse").textContent).toContain(
        "Synthetischer Versentext.",
      );
    });
    expect(screen.getByTestId("reader-ref").textContent).toBe("Ps 37:10");
    expect(screen.getByTestId("reader-surface").textContent).toContain("NWT");
  });

  it("die Position in der Notiz-Referenzliste erscheint („1 von 2“)", async () => {
    render(ReadingSurface);
    await openPsalm37();
    expect(screen.getByTestId("reader-pos").textContent).toBe("1 von 2 Bibelstellen");
  });

  it("ein Chip wechselt die aktive Referenz innerhalb der Notiz", async () => {
    render(ReadingSurface);
    await openPsalm37();
    await fireEvent.click(await screen.findByTestId("note-ref-chip-1"));
    expect(reading.reference).toMatchObject({ book: 19, chapter: 119, from: 105, to: 105 });
    expect(screen.getByTestId("reader-pos").textContent).toBe("2 von 2 Bibelstellen");
  });
});

describe("Kapitel-Navigation", () => {
  it("vor/zurück ist an den Buch-Grenzen deaktiviert (Psalm 1 und 150)", async () => {
    render(ReadingSurface);
    openReference(
      { book: 19, chapter: 1, from: 1, to: 1 },
      { source: "area" },
    );
    expect((await screen.findByTestId("reader-prev")).hasAttribute("disabled")).toBe(true);
    expect(screen.getByTestId("reader-next").hasAttribute("disabled")).toBe(false);
    closeReader();
    openReference(
      { book: 19, chapter: 150, from: 1, to: 1 },
      { source: "area" },
    );
    await vi.waitFor(() => {
      expect(screen.getByTestId("reader-next").hasAttribute("disabled")).toBe(true);
    });
  });

  it("nächstes Kapitel wechselt die Referenz und persistiert die Position", async () => {
    render(ReadingSurface);
    await openPsalm37();
    await fireEvent.click(await screen.findByTestId("reader-next"));
    expect(reading.reference).toMatchObject({ book: 19, chapter: 38 });
    expect(posSetMock).toHaveBeenCalledWith(19, 38, 1);
  });
});

describe("„Vers-Text als Zitat einfügen“", () => {
  it("fügt den Vers-Text als Zitat über die Einfüge-Brücke ein", async () => {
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
    });
    expect((await screen.findByTestId("reader-quote-feedback")).textContent).toContain(
      "Zitat in Notiz eingefügt.",
    );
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

/** Displaygröße in CSS-Pixeln (unterscheidet Handy und Tablet). */
function setScreen(width: number, height: number): void {
  Object.defineProperty(window.screen, "width", { value: width, configurable: true });
  Object.defineProperty(window.screen, "height", { value: height, configurable: true });
  window.dispatchEvent(new Event("resize"));
  watchLayout();
}

describe("Einschub von oben (Handy immer, Tablet wählbar)", () => {
  const hideMock = vi.mocked(hideMobileKeyboard);
  let input: HTMLTextAreaElement;

  /** Fensterhöhe setzen: die App schrumpft über der offenen Tastatur. */
  function setHeight(value: number): void {
    Object.defineProperty(window, "innerHeight", { value, configurable: true, writable: true });
  }

  beforeEach(() => {
    platformState.kind = "android";
    setScreen(390, 844);
    setHeight(520);
    setViewport(390);
    hideMock.mockClear();
    hideMock.mockResolvedValue(undefined);
    input = document.createElement("textarea");
    document.body.append(input);
  });
  afterEach(() => {
    input.remove();
    setHeight(768);
  });

  it("nach der Zurück-Geste (Cursor noch im Text) bleibt die Tastatur zu", async () => {
    setHeight(844);
    render(ReadingSurface);
    input.focus();
    await fireEvent.pointerDown(input);
    await openPsalm37();
    expect(hideMock).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(input);
  });

  it("Handy: jede gespeicherte Wahl führt zum Einschub, hoch und quer", async () => {
    render(ReadingSurface);
    await openPsalm37();
    for (const mode of ["auto", "sidebar", "popup", "top"] as const) {
      setSetting("readerOpenIn", mode);
      for (const width of [390, 844, 1100]) {
        setViewport(width);
        await tick();
        expect(surfaceKind()).toBe("topsheet");
      }
    }
    expect(screen.queryByTestId("reader-scrim")).toBeNull();
  });

  it("Tablet: Seitenleiste und Popup bleiben, der Einschub ist wählbar", async () => {
    setScreen(1280, 800);
    setViewport(1280);
    render(ReadingSurface);
    await openPsalm37();
    expect(surfaceKind()).toBe("sidebar");
    setSetting("readerOpenIn", "popup");
    await tick();
    expect(surfaceKind()).toBe("popup");
    setSetting("readerOpenIn", "top");
    await tick();
    expect(surfaceKind()).toBe("topsheet");
  });

  it("Desktop: „top“ verhält sich wie Automatisch", async () => {
    platformState.kind = "desktop";
    setViewport(1440);
    setSetting("readerOpenIn", "top");
    render(ReadingSurface);
    await openPsalm37();
    expect(surfaceKind()).toBe("sidebar");
  });

  it("beim Schreiben bleiben Fokus und Tastatur erhalten", async () => {
    render(ReadingSurface);
    input.focus();
    await fireEvent.pointerDown(input);
    await openPsalm37();
    expect(document.activeElement).toBe(input);
    expect(hideMock).not.toHaveBeenCalled();
    // Antippen im Einschub: Fokuswechsel unterbunden, Klick wirkt trotzdem.
    const next = screen.getByTestId("reader-next");
    expect(await fireEvent.mouseDown(next)).toBe(false);
    await fireEvent.click(next);
    expect(reading.reference).toMatchObject({ chapter: 38 });
    await fireEvent.click(screen.getByTestId("reader-close"));
    expect(document.activeElement).toBe(input);
  });

  it("war die Tastatur zu, klappt der Tap auf die Stelle sie nicht auf", async () => {
    render(ReadingSurface);
    await fireEvent.pointerDown(input); // noch kein Fokus
    input.focus(); // der Tap selbst fokussiert den Editor
    await openPsalm37();
    expect(hideMock).toHaveBeenCalledTimes(1);
    expect(document.activeElement).not.toBe(input);
    closeReader();
    await tick();
    await tick();
    expect(document.activeElement).not.toBe(input);
  });

  it("Schließen holt den Fokus nicht aus einem anderen Feld zurück", async () => {
    const title = document.createElement("input");
    document.body.append(title);
    render(ReadingSurface);
    input.focus();
    await fireEvent.pointerDown(input);
    await openPsalm37();
    title.focus();
    closeReader();
    await tick();
    await tick();
    expect(document.activeElement).toBe(title);
    title.remove();
  });

  it("das Popup auf Tablets schließt die Tastatur wie bisher", async () => {
    setScreen(800, 1280);
    setViewport(800);
    render(ReadingSurface);
    input.focus();
    await fireEvent.pointerDown(input);
    await openPsalm37();
    expect(surfaceKind()).toBe("popup");
    expect(hideMock).toHaveBeenCalledTimes(1);
  });
});
