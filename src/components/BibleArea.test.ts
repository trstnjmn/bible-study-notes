/**
 * Bibel-Bereich (Task-Gruppe 8.5–8.9): Import-Aufforderung ohne NWT,
 * Übersicht mit Bücher-Raster (Altes/Neues Testament) und „Weiterlesen“-
 * Karte, Kapitel-Ebene, Kapitel-Leser mit Vers-Grenzen (Psalm 1/119/150),
 * Tap- und Zieh-Versauswahl mit Aktionsleiste, Einfügen in die Notiz
 * sowie lokale Suche (Referenz-Sprung, Stichwort-Treffer mit Snippet-
 * Highlights, Leerzustand).
 *
 * Bibel-Inhalte sind synthetisch (Content-Regel: keine echten
 * Publications-Texte im Test); die api-Funktionen werden gemockt.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import BibleArea from "./BibleArea.svelte";
import bibleAreaSrc from "./BibleArea.svelte?raw";
import {
  backend,
  closeCompactEditor,
  drafts,
  notes,
  selectNote,
  setActiveArea,
  setSearchQuery,
  ui,
} from "../lib/state.svelte";
import { initSettings, resetSettings } from "../lib/settings.svelte";
import { appStatus, resetAppStatus } from "../lib/status.svelte";
import { closeReader, reading } from "../lib/reading.svelte";
import { insertBibleReference } from "../lib/noteEditor.svelte";
import {
  bibleChapterVerses,
  bibleSearch,
  readingStateGet,
  readingStateSet,
  type BibleSearchResult,
  type ChapterVerse,
} from "../lib/api";

// Task 8.x: Bibel-DB und Such-Service simulieren (synthetische Verse).
vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    bibleChapterVerses: vi.fn(async () => [] as ChapterVerse[] | null),
    bibleSearch: vi.fn(async () => ({
      kind: "none",
      book: null,
      bookName: null,
      chapter: null,
      from: null,
      to: null,
      hits: [],
    } satisfies BibleSearchResult)),
    readingStateGet: vi.fn(async () => null),
    readingStateSet: vi.fn(async () => {}),
  };
});

// Einfüge-Brücke abkoppeln: der Test prüft den Aufruf, nicht ProseMirror.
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

const versesMock = vi.mocked(bibleChapterVerses);
const searchMock = vi.mocked(bibleSearch);
const posGetMock = vi.mocked(readingStateGet);
const posSetMock = vi.mocked(readingStateSet);
const insertMock = vi.mocked(insertBibleReference);

/** Synthetische Verse 1..count (keine echten Bibeltexte). */
function syntheticVerses(count: number): ChapterVerse[] {
  return Array.from({ length: count }, (_, i) => ({
    verse: i + 1,
    text: `Synthetischer Versentext ${i + 1}.`,
  }));
}

/** jsdom kennt kein document.elementFromPoint — Test-Doppel setzen. */
function mockElementFromPoint(el: Element | null): void {
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    writable: true,
    value: () => el,
  });
}

/** Übersicht → Buch → Kapitel öffnen und auf den Leser warten. */
async function openChapter(bookTile: string, chapterTile: string): Promise<void> {
  await fireEvent.click(await screen.findByTestId(bookTile));
  await fireEvent.click(await screen.findByTestId(chapterTile));
  await screen.findByTestId("verse-list");
}

beforeEach(async () => {
  setActiveArea("notizen");
  ui.activeTagId = null;
  setSearchQuery("");
  selectNote(null);
  closeCompactEditor();
  for (const key of Object.keys(drafts)) delete drafts[key];
  notes.splice(0, notes.length);
  await backend.resetAll();
  resetSettings();
  resetAppStatus();
  localStorage.clear();
  await initSettings();
  // Lese-Store zurücksetzen (modul-globaler Zustand).
  closeReader();
  reading.reference = null;
  reading.body = null;
  reading.noteRefs = [];
  reading.noteRefIndex = -1;
  // Mock-Standards: Psalm 37 mit 31 synthetischen Versen.
  versesMock.mockImplementation(async (b: number, ch: number) =>
    b === 19 && ch === 37 ? syntheticVerses(31) : b === 19 && ch === 119 ? syntheticVerses(176) : [],
  );
  posGetMock.mockResolvedValue(null);
  posSetMock.mockResolvedValue(undefined);
  insertMock.mockResolvedValue({ ok: true, quoteIncluded: false, missingNwt: false });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (document as unknown as Record<string, unknown>)["elementFromPoint"];
});

describe("Ohne NWT-Import", () => {
  it("zeigt die Import-Aufforderung statt Inhalte", async () => {
    appStatus.hasBible = false;
    render(BibleArea);
    expect(await screen.findByTestId("bible-import-prompt")).toBeTruthy();
    expect(screen.queryByTestId("book-grid")).toBeNull();
    expect(screen.queryByTestId("bible-search")).toBeNull();
  });

  it("der Import-Knopf führt in den Import-Bereich", async () => {
    appStatus.hasBible = false;
    render(BibleArea);
    await fireEvent.click(await screen.findByTestId("bible-import-btn"));
    expect(ui.activeArea).toBe("import");
  });
});

describe("Übersicht (Bücher-Raster)", () => {
  beforeEach(() => {
    appStatus.hasBible = true;
  });

  it("listet im Default die 39 Bücher des Alten Testaments", async () => {
    render(BibleArea);
    const books = await screen.findAllByTestId(/^book-\d+$/);
    expect(books.length).toBe(39);
    expect(screen.getByTestId("book-1")).toBeTruthy(); // 1. Mose
    expect(screen.getByTestId("book-39")).toBeTruthy();
    expect(screen.queryByTestId("book-40")).toBeNull();
  });

  it("der Tab „Neues Testament“ zeigt 27 Bücher", async () => {
    render(BibleArea);
    await fireEvent.click(await screen.findByTestId("tab-nt"));
    const books = await screen.findAllByTestId(/^book-\d+$/);
    expect(books.length).toBe(27);
    expect(screen.getByTestId("book-40")).toBeTruthy(); // Matthäus
    expect(screen.getByTestId("book-66")).toBeTruthy();
    expect(screen.queryByTestId("book-19")).toBeNull();
  });

  it("ohne gespeicherte Position erscheint keine „Weiterlesen“-Karte", async () => {
    render(BibleArea);
    await screen.findByTestId("book-grid");
    expect(screen.queryByTestId("continue-card")).toBeNull();
  });

  it("die „Weiterlesen“-Karte öffnet das gespeicherte Kapitel", async () => {
    posGetMock.mockResolvedValue({ book: 19, chapter: 37, verse: 10 });
    render(BibleArea);
    const card = await screen.findByTestId("continue-card");
    expect(screen.getByTestId("continue-book").textContent).toBe("Psalm");
    expect(card.textContent).toContain("Kapitel 37");
    // Mobile-Polish (5.4): der „›"-Glyph ist ein Pfeil-Icon aus der Map
    // (rechts); die Karten-Labels bleiben auf allen Geräten.
    expect(card.querySelector('.cc-go svg[data-icon="arrow"]')).toBeTruthy();
    await fireEvent.click(card);
    await screen.findByTestId("verse-list");
    expect(screen.getByTestId("reader-title").textContent).toBe("Psalm 37");
    // Lese-Position wird beim Öffnen persistiert (erster Vers).
    expect(posSetMock).toHaveBeenCalledWith(19, 37, 1);
  });
});

describe("Kapitel-Ebene", () => {
  beforeEach(() => {
    appStatus.hasBible = true;
  });

  it("Psalm zeigt 150 Kapitel-Kacheln", async () => {
    render(BibleArea);
    await fireEvent.click(await screen.findByTestId("book-19"));
    const chapters = await screen.findAllByTestId(/^chapter-\d+$/);
    expect(chapters.length).toBe(150);
    expect(screen.getByTestId("chapter-150")).toBeTruthy();
    expect(screen.queryByTestId("chapter-151")).toBeNull();
    expect(screen.getByTestId("chapters-title").textContent).toBe("Psalm");
  });
});

describe("Kapitel-Leser", () => {
  beforeEach(() => {
    appStatus.hasBible = true;
  });

  it("zeigt die Verse des Kapitels mit Versnummern", async () => {
    render(BibleArea);
    await openChapter("book-19", "chapter-37");
    expect(screen.getByTestId("reader-title").textContent).toBe("Psalm 37");
    expect(screen.getByTestId("bible-verse-1").textContent).toContain("Synthetischer Versentext 1");
    expect(screen.getByTestId("bible-verse-31")).toBeTruthy();
    expect(screen.queryByTestId("bible-verse-32")).toBeNull();
  });

  it("vor/zurück ist an den Kapitel-Grenzen deaktiviert (Psalm 1 und 150)", async () => {
    render(BibleArea);
    await openChapter("book-19", "chapter-1");
    expect(screen.getByTestId("chapter-prev").hasAttribute("disabled")).toBe(true);
    expect(screen.getByTestId("chapter-next").hasAttribute("disabled")).toBe(false);
    // Sprung über den Kapitel-Auswahler auf das letzte Kapitel.
    const select = screen.getByTestId("chapter-select") as HTMLSelectElement;
    select.value = "150";
    await fireEvent.change(select);
    await vi.waitFor(() => {
      expect(screen.getByTestId("reader-title").textContent).toBe("Psalm 150");
    });
    expect(screen.getByTestId("chapter-next").hasAttribute("disabled")).toBe(true);
    expect(screen.getByTestId("chapter-prev").hasAttribute("disabled")).toBe(false);
  });

  it("ein langes Kapitel (Psalm 119) rendert alle 176 Verse", async () => {
    render(BibleArea);
    await openChapter("book-19", "chapter-119");
    const verses = screen.getByTestId("verse-list").querySelectorAll("[data-verse]");
    expect(verses.length).toBe(176);
  });
});

describe("Versauswahl und Einfügen", () => {
  beforeEach(() => {
    appStatus.hasBible = true;
  });

  it("Tap wählt einen einzelnen Vers (Aktionsleiste „Ps 37:10 · 1 Vers“)", async () => {
    render(BibleArea);
    await openChapter("book-19", "chapter-37");
    await fireEvent.pointerDown(screen.getByTestId("bible-verse-10"));
    const bar = await screen.findByTestId("verse-actionbar");
    expect(screen.getByTestId("va-label").textContent).toBe("Ps 37:10 · 1 Vers");
    expect(bar.textContent).toContain("Neue Notiz erstellen");
    // Mobile-Polish (5.2): m-swap — Desktop-Text, Mobil Plus-Icon.
    const insert = screen.getByTestId("va-insert");
    expect(insert.classList.contains("m-swap")).toBe(true);
    expect(insert.querySelector('svg[data-icon="plus"]')).toBeTruthy();
    expect(insert.querySelector(".btn-text")?.textContent).toBe(
      "Neue Notiz erstellen",
    );
    expect(insert.getAttribute("aria-label")).toBe("Neue Notiz erstellen");
  });

  it("Ziehen wählt einen zusammenhängenden Bereich (vorwärts)", async () => {
    render(BibleArea);
    await openChapter("book-19", "chapter-37");
    mockElementFromPoint(screen.getByTestId("bible-verse-12"));
    await fireEvent.pointerDown(screen.getByTestId("bible-verse-10"));
    await fireEvent.pointerMove(screen.getByTestId("verse-list"));
    await fireEvent.pointerUp(screen.getByTestId("verse-list"));
    await vi.waitFor(() => {
      expect(screen.getByTestId("va-label").textContent).toBe("Ps 37:10–12 · 3 Verse");
    });
  });

  it("Ziehen rückwärts wählt denselben Bereich", async () => {
    render(BibleArea);
    await openChapter("book-19", "chapter-37");
    mockElementFromPoint(screen.getByTestId("bible-verse-10"));
    await fireEvent.pointerDown(screen.getByTestId("bible-verse-12"));
    await fireEvent.pointerMove(screen.getByTestId("verse-list"));
    await fireEvent.pointerUp(screen.getByTestId("verse-list"));
    await vi.waitFor(() => {
      expect(screen.getByTestId("va-label").textContent).toBe("Ps 37:10–12 · 3 Verse");
    });
  });

  it("„Neue Notiz erstellen“ legt eine Notiz mit Bibeltext-Zitat an und öffnet sie (Issue #19)", async () => {
    versesMock.mockResolvedValue([
      { verse: 10, text: "Synthetischer Zehnterrvers." },
      { verse: 11, text: "Synthetischer Elftervers." },
    ]);
    render(BibleArea);
    await openChapter("book-19", "chapter-37");
    await fireEvent.pointerDown(screen.getByTestId("bible-verse-10"));
    await fireEvent.click(await screen.findByTestId("va-insert"));
    await vi.waitFor(() => expect(notes).toHaveLength(1));

    const created = notes[0];
    const full = await backend.getNote(created.id);
    expect(created.title).toBe("Ps 37:10");
    expect(full.bodyText).toBe("Synthetischer Zehnterrvers.");
    expect(full.bodyJson).toMatchObject({
      type: "doc",
      content: [
        {
          type: "bibleQuote",
          attrs: { reference: "Ps 37:10", translation: "NWT" },
          content: [
            { type: "paragraph", content: [{ type: "text", text: "Synthetischer Zehnterrvers." }] },
          ],
        },
        { type: "paragraph" },
      ],
    });
    await vi.waitFor(() => expect(ui.selectedNoteId).toBe(created.id));
    expect(ui.activeArea).toBe("notizen");
    expect(ui.compactEditorOpen).toBe(true);
  });
});

describe("Lokale Suche", () => {
  beforeEach(() => {
    appStatus.hasBible = true;
  });

  async function search(q: string): Promise<void> {
    const input = (await screen.findByTestId("bible-search-input")) as HTMLInputElement;
    await fireEvent.input(input, { target: { value: q } });
    await fireEvent.submit(screen.getByTestId("bible-search"));
  }

  it("ein Suchfehler wird als Meldung gezeigt statt die App abzubrechen (Issue #23)", async () => {
    searchMock.mockRejectedValueOnce(new Error("IPC-Fehler"));
    render(BibleArea);
    await fireEvent.input(await screen.findByTestId("bible-search-input"), {
      target: { value: "Gott" },
    });
    await fireEvent.submit(screen.getByTestId("bible-search"));
    expect((await screen.findByTestId("insert-feedback")).textContent).toContain(
      "Suche konnte nicht ausgeführt werden",
    );
  });

  it("eine gültige Referenz öffnet das Kapitel und fokussiert den Vers", async () => {
    searchMock.mockResolvedValue({
      kind: "reference",
      book: 19,
      bookName: "Psalm",
      chapter: 37,
      from: 10,
      to: 10,
      hits: [],
    });
    render(BibleArea);
    await search("Ps 37:10");
    await screen.findByTestId("verse-list");
    expect(screen.getByTestId("reader-title").textContent).toBe("Psalm 37");
    expect(screen.getByTestId("bible-verse-10").className).toContain("focused");
  });

  it("Stichwörter zeigen Treffer mit Snippet-Highlights (auch Umlaute)", async () => {
    searchMock.mockResolvedValue({
      kind: "keyword",
      book: null,
      bookName: null,
      chapter: null,
      from: null,
      to: null,
      hits: [
        {
          book: 19,
          bookName: "Psalm",
          chapter: 37,
          verse: 11,
          snippet: "Seine Gnade ist gewaltig und die Gerechtigkeit bleibt.",
          highlights: [[6, 11]],
        },
      ],
    });
    render(BibleArea);
    await search("gnade");
    const hit = await screen.findByTestId("search-hit-19-37-11");
    expect(hit.textContent).toContain("Psalm 37:11");
    const marks = hit.querySelectorAll("mark.hl");
    expect(marks.length).toBe(1);
    expect(marks[0].textContent).toBe("Gnade");
    // Treffer-Klick öffnet das Kapitel mit Fokus auf den Vers.
    await fireEvent.click(hit);
    await screen.findByTestId("verse-list");
    expect(screen.getByTestId("bible-verse-11").className).toContain("focused");
  });

  it("ohne Treffer erscheint der Leerzustand", async () => {
    searchMock.mockResolvedValue({
      kind: "none",
      book: null,
      bookName: null,
      chapter: null,
      from: null,
      to: null,
      hits: [],
    });
    render(BibleArea);
    await search("xyzqq");
    const empty = await screen.findByTestId("search-empty");
    expect(empty.textContent).toContain("xyzqq");
  });
});

describe("„Weiterlesen“-Karte nutzt Akzent-Tokens (Task 5.2)", () => {
  // jsdom wertet Svelte-Scoped-Styles nicht aus — die Regel wird an der
  // CSS-Quelle geprüft (Muster aus AppShell.test.ts).
  it("Verlauf, Schatten und Nebentexte leiten sich aus den Theme-Tokens ab", () => {
    const card = cssRule(bibleAreaSrc, ".continue-card {");
    expect(card, "Regel .continue-card gefunden").not.toBe("");
    expect(card).toContain("var(--accent)");
    expect(card).toContain("var(--accent-dark)");
    expect(card).toContain("color: var(--on-accent)");
    expect(card).toContain("var(--accent-shadow)");
    // Keine unge-theme-te Festfarben mehr (app.css-Regel).
    expect(card).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(card).not.toContain("rgba(");
    for (const sel of [".cc-kicker", ".cc-meta", ".cc-go"]) {
      const block = cssRule(bibleAreaSrc, `${sel} {`);
      expect(block, `Regel ${sel} gefunden`).not.toBe("");
      expect(block).toContain("color-mix(in srgb, var(--on-accent)");
      expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(block).not.toContain("rgba(");
    }
  });
});

/** Liest den Deklarationsblock einer CSS-Regel (Muster AppShell.test.ts). */
function cssRule(src: string, selector: string): string {
  const start = src.indexOf(selector);
  if (start === -1) return "";
  const open = src.indexOf("{", start);
  const close = src.indexOf("}", open);
  return src.slice(open + 1, close);
}