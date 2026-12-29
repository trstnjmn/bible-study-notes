/**
 * Geführter Referenz-Picker (Tasks 7.8/7.9): Buchliste mit Filter und
 * Mehrdeutigkeit („Joh“), direkter Sprung bei eindeutigem Treffer,
 * Kapitel- und Vers-Raster, Tap- und Zeiger-Zieh-Bereiche (beide
 * Richtungen), Live-Zusammenfassung, Zitat-Checkbox, „Jedes Mal fragen“,
 * Import-Aufforderung ohne NWT sowie Zurück/Abbrechen.
 *
 * Die Versanzahl wird per `verseCountLoader` injiziert (keine echte
 * Bibel-DB im Test; Content-Regel).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import ReferencePicker from "./ReferencePicker.svelte";
import { dismissMobileKeyboard } from "../lib/mobileKeyboard";
import type { PickerSelection } from "../lib/insertion";
import { resetSettings, setSetting } from "../lib/settings.svelte";

// Tastatur-Zuklappen kontrollierbar machen (topdrop lässt es offen).
vi.mock("../lib/mobileKeyboard", () => ({
  dismissMobileKeyboard: vi.fn(),
}));

interface PickerProps {
  query?: string;
  verseCountLoader?: (book: number, chapter: number) => Promise<number | null>;
  onInsert?: (sel: PickerSelection) => void;
  onClose?: () => void;
  onImport?: () => void;
  compact?: boolean;
  topdrop?: boolean;
}

function renderPicker(props: PickerProps = {}) {
  return render(ReferencePicker, {
    props: {
      query: "",
      verseCountLoader: async () => null,
      onClose: () => {},
      ...props,
    },
  });
}

/** Öffnet Psalm → Kapitel 37 und wartet auf das Vers-Raster. */
async function openPsalm37(loader: (b: number, c: number) => Promise<number | null> = async () => 31) {
  renderPicker({ query: "ps", verseCountLoader: loader });
  // „ps“ ist eindeutig + Direkt-sprung → sofort Kapitel-Raster.
  await screen.findByTestId("picker-chapter-37");
  await fireEvent.click(screen.getByTestId("picker-chapter-37"));
  await screen.findByTestId("picker-verse-10");
}

/** jsdom kennt kein document.elementFromPoint — Test-Doppel setzen. */
function mockElementFromPoint(el: Element | null): void {
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    writable: true,
    value: () => el,
  });
}

function summaryText(): string {
  return screen.getByTestId("picker-summary").textContent ?? "";
}

beforeEach(() => {
  resetSettings();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (document as unknown as Record<string, unknown>)["elementFromPoint"];
});

describe("Buchliste (Toolbar- und Trigger-Modus)", () => {
  it("ohne Query listet alle 66 Bücher", async () => {
    renderPicker();
    const books = await screen.findAllByTestId(/^picker-book-/);
    expect(books.length).toBe(66);
    expect(screen.getByTestId("picker-filter")).toBeTruthy();
  });

  it("der Filter schränkt die Liste ein („joh“ → 4 Johannes-Bücher)", async () => {
    renderPicker();
    const filter = (await screen.findByTestId("picker-filter")) as HTMLInputElement;
    await fireEvent.input(filter, { target: { value: "joh" } });
    expect(screen.getByTestId("picker-book-43")).toBeTruthy(); // Johannes
    expect(screen.getByTestId("picker-book-62")).toBeTruthy(); // 1. Johannes
    expect(screen.getByTestId("picker-book-63")).toBeTruthy(); // 2. Johannes
    expect(screen.getByTestId("picker-book-64")).toBeTruthy(); // 3. Johannes
    expect(screen.queryByTestId("picker-book-19")).toBeNull();
  });

  it("zeigt bei Unsinns-Präfix den Leerzustand", async () => {
    renderPicker({ query: "zzz" });
    await screen.findByTestId("picker-no-matches");
    expect(screen.queryByTestId(/^picker-book-/)).toBeNull();
  });

  it("Book-Klick öffnet das Kapitel-Raster mit 1..N", async () => {
    renderPicker();
    await fireEvent.click(await screen.findByTestId("picker-book-19"));
    const chapters = await screen.findAllByTestId(/^picker-chapter-/);
    expect(chapters.length).toBe(150); // Psalm
    expect(screen.getByTestId("picker-chapter-150")).toBeTruthy();
    expect(screen.queryByTestId("picker-chapter-151")).toBeNull();
  });
});

describe("Eindeutiger Treffer", () => {
  it("springt bei „Direkt weiter“ sofort ins Kapitel-Raster", async () => {
    setSetting("directOnUniqueMatch", true);
    renderPicker({ query: "ps" });
    await screen.findByTestId("picker-chapter-1");
    // Keine Buchliste mehr sichtbar.
    expect(screen.queryByTestId("picker-books")).toBeNull();
    expect(screen.queryByTestId("picker-filter")).toBeNull();
  });

  it("ohne Direkt-springt bleibt die Buchliste mit einem Eintrag stehen", async () => {
    setSetting("directOnUniqueMatch", false);
    renderPicker({ query: "ps" });
    const books = await screen.findAllByTestId(/^picker-book-/);
    expect(books.length).toBe(1);
    await fireEvent.click(screen.getByTestId("picker-book-19"));
    await screen.findByTestId("picker-chapter-1");
  });
});

describe("Vers-Raster und Zusammenfassung", () => {
  it("lädt die Versanzahl pro Buch/Kapitel und zeigt 1..N", async () => {
    // Verzögerter Loader: Ladezustand deterministisch prüfen.
    let resolveLoader!: (n: number | null) => void;
    const loader = vi.fn(
      () =>
        new Promise<number | null>((resolve) => {
          resolveLoader = resolve;
        }),
    );
    renderPicker({ query: "ps", verseCountLoader: loader });
    await fireEvent.click(await screen.findByTestId("picker-chapter-37"));
    expect(loader).toHaveBeenCalledWith(19, 37);
    expect(screen.getByTestId("picker-loading")).toBeTruthy();
    resolveLoader(31);
    await screen.findByTestId("picker-verse-31");
    expect(screen.queryByTestId("picker-verse-32")).toBeNull();
  });

  it("Kapitel-only: Zusammenfassung „ganzes Kapitel“, Einfügen geht ohne NWT", async () => {
    // Override-Weitergabe unter „Stelle + Zitat" prüfen; Default ist seit
    // Dez 2026 „Nur Bibelstelle", hier explizit gesetzt.
    setSetting("insertDefault", "reference_quote");
    const onInsert = vi.fn();
    renderPicker({ query: "ps", verseCountLoader: async () => null, onInsert });
    // Direkt im Kapitel-Raster (ohne Vers-Raster/NWT) ist „Kapitel einfügen"
    // immer verfügbar.
    await screen.findByTestId("picker-chapter-37");
    expect(summaryText()).toBe("Psalm 1 · ganzes Kapitel");
    await fireEvent.click(screen.getByTestId("picker-confirm-chapter"));
    expect(onInsert).toHaveBeenCalledWith({
      book: 19,
      body: { chapter: 1, chapterEnd: 1, verseSegments: null },
      quoteOverride: true, // „Stelle + Zitat", Checkbox unberührt.
    });
  });

  it("Tap wählt einen einzelnen Vers („1 Vers“)", async () => {
    await openPsalm37();
    await fireEvent.click(screen.getByTestId("picker-verse-10"));
    await vi.waitFor(() => expect(summaryText()).toBe("Psalm 37:10 · 1 Vers"));
    expect(
      screen.getByTestId("picker-verse-10").className,
    ).toContain("selected");
  });

  it("Bestätigung liefert Buch, Vers-Segment und Override", async () => {
    // Override-Weitergabe unter „Stelle + Zitat" prüfen; Default ist seit
    // Dez 2026 „Nur Bibelstelle", hier explizit gesetzt.
    setSetting("insertDefault", "reference_quote");
    const onInsert = vi.fn();
    renderPicker({ query: "ps", verseCountLoader: async () => 31, onInsert });
    await fireEvent.click(await screen.findByTestId("picker-chapter-37"));
    await screen.findByTestId("picker-verse-10");
    await fireEvent.click(screen.getByTestId("picker-verse-10"));
    await vi.waitFor(() => expect(summaryText()).toBe("Psalm 37:10 · 1 Vers"));
    await fireEvent.click(screen.getByTestId("picker-confirm"));
    expect(onInsert).toHaveBeenCalledWith({
      book: 19,
      body: { chapter: 37, chapterEnd: 37, verseSegments: [[10, 10]] },
      quoteOverride: true,
    });
  });

  it("Einfügen ist erst mit Verswahl aktiv", async () => {
    renderPicker({ query: "ps", verseCountLoader: async () => 31 });
    await fireEvent.click(await screen.findByTestId("picker-chapter-37"));
    await screen.findByTestId("picker-verse-10");
    const confirm = screen.getByTestId("picker-confirm") as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
  });
});

describe("Zeiger-Ziehen über Verse", () => {
  /** Zieht vom „von“- zum „bis“-Vers (elementFromPoint gemockt). */
  async function dragVerses(from: number, to: number): Promise<void> {
    const target = screen.getByTestId(`picker-verse-${to}`);
    mockElementFromPoint(target);
    await fireEvent.pointerDown(screen.getByTestId(`picker-verse-${from}`));
    await fireEvent.pointerMove(screen.getByTestId("picker-verses"), {
      clientX: 1,
      clientY: 1,
    });
    await fireEvent.pointerUp(screen.getByTestId("picker-verses"));
  }

  it("aufwärts: 10 → 12 ergibt „10–12 · 3 Verse“", async () => {
    await openPsalm37();
    await dragVerses(10, 12);
    await vi.waitFor(() => expect(summaryText()).toBe("Psalm 37:10–12 · 3 Verse"));
    expect(screen.getByTestId("picker-verse-11").className).toContain("selected");
  });

  it("abwärts: 12 → 10 normiert auf „10–12“", async () => {
    await openPsalm37();
    await dragVerses(12, 10);
    await vi.waitFor(() => expect(summaryText()).toBe("Psalm 37:10–12 · 3 Verse"));
  });

  it("ein echter Zieher unterdrückt den nächsten Klick", async () => {
    await openPsalm37();
    await dragVerses(10, 12);
    await vi.waitFor(() => expect(summaryText()).toBe("Psalm 37:10–12 · 3 Verse"));
    // Klick auf 10 nach dem Ziehen darf die Range nicht kollabieren.
    await fireEvent.click(screen.getByTestId("picker-verse-10"));
    expect(summaryText()).toBe("Psalm 37:10–12 · 3 Verse");
    // Erst der nächste Klick wählt neu.
    await fireEvent.click(screen.getByTestId("picker-verse-10"));
    await vi.waitFor(() => expect(summaryText()).toBe("Psalm 37:10 · 1 Vers"));
  });
});

describe("Zitat-Checkbox „Vers-Text als Zitat einfügen“", () => {
  it("erzwingt den Zitat trotz „Nur Referenz“", async () => {
    setSetting("insertDefault", "reference");
    const onInsert = vi.fn();
    renderPicker({ query: "ps", verseCountLoader: async () => 31, onInsert });
    await fireEvent.click(await screen.findByTestId("picker-chapter-37"));
    await screen.findByTestId("picker-verse-10");
    await fireEvent.click(screen.getByTestId("picker-verse-10"));
    await fireEvent.click(screen.getByTestId("picker-quote-checkbox"));
    await fireEvent.click(screen.getByTestId("picker-confirm"));
    expect(onInsert.mock.calls[0][0].quoteOverride).toBe(true);
  });

  it("verhindert den Zitat trotz „Stelle + Zitat“ (an-/abwählen)", async () => {
    const onInsert = vi.fn();
    renderPicker({ query: "ps", verseCountLoader: async () => 31, onInsert });
    await fireEvent.click(await screen.findByTestId("picker-chapter-37"));
    await screen.findByTestId("picker-verse-10");
    await fireEvent.click(screen.getByTestId("picker-verse-10"));
    const checkbox = screen.getByTestId("picker-quote-checkbox") as HTMLInputElement;
    await fireEvent.click(checkbox); // an → true
    await fireEvent.click(checkbox); // aus → false (expliziter Override)
    await fireEvent.click(screen.getByTestId("picker-confirm"));
    expect(onInsert.mock.calls[0][0].quoteOverride).toBe(false);
  });
});

describe("„Jedes Mal fragen“", () => {
  beforeEach(() => {
    setSetting("insertDefault", "ask");
  });

  it("fragt vor dem Einfügen und wartet die Antwort ab", async () => {
    const onInsert = vi.fn();
    renderPicker({ query: "ps", verseCountLoader: async () => 31, onInsert });
    await fireEvent.click(await screen.findByTestId("picker-chapter-37"));
    await screen.findByTestId("picker-verse-10");
    await fireEvent.click(screen.getByTestId("picker-verse-10"));
    await fireEvent.click(screen.getByTestId("picker-confirm"));
    // Rückfrage statt sofortiger Einfügung.
    expect(onInsert).not.toHaveBeenCalled();
    await screen.findByTestId("picker-ask");
    await fireEvent.click(screen.getByTestId("picker-ask-quote"));
    expect(onInsert).toHaveBeenCalledWith({
      book: 19,
      body: { chapter: 37, chapterEnd: 37, verseSegments: [[10, 10]] },
      quoteOverride: true,
    });
  });

  it("„Nur Bibelstelle“ antwortet mit false", async () => {
    const onInsert = vi.fn();
    renderPicker({ query: "ps", verseCountLoader: async () => 31, onInsert });
    await fireEvent.click(await screen.findByTestId("picker-chapter-37"));
    await screen.findByTestId("picker-verse-10");
    await fireEvent.click(screen.getByTestId("picker-verse-10"));
    await fireEvent.click(screen.getByTestId("picker-confirm"));
    await screen.findByTestId("picker-ask");
    await fireEvent.click(screen.getByTestId("picker-ask-reference"));
    expect(onInsert.mock.calls[0][0].quoteOverride).toBe(false);
  });

  it("Kapitel-only fragt ebenfalls und kann chapter-Only senden", async () => {
    const onInsert = vi.fn();
    renderPicker({ query: "ps", verseCountLoader: async () => null, onInsert });
    // Im Kapitel-Raster (ohne NWT) „Kapitel einfügen“ → Rückfrage.
    await screen.findByTestId("picker-chapter-37");
    await fireEvent.click(screen.getByTestId("picker-confirm-chapter"));
    await screen.findByTestId("picker-ask");
    await fireEvent.click(screen.getByTestId("picker-ask-reference"));
    expect(onInsert).toHaveBeenCalledWith({
      book: 19,
      body: { chapter: 1, chapterEnd: 1, verseSegments: null },
      quoteOverride: false,
    });
  });

  it("Zurück aus der Rückfrage kehrt ins Vers-Raster zurück", async () => {
    renderPicker({ query: "ps", verseCountLoader: async () => 31 });
    await fireEvent.click(await screen.findByTestId("picker-chapter-37"));
    await screen.findByTestId("picker-verse-10");
    await fireEvent.click(screen.getByTestId("picker-verse-10"));
    await fireEvent.click(screen.getByTestId("picker-confirm"));
    await screen.findByTestId("picker-ask");
    await fireEvent.click(screen.getByTestId("picker-back"));
    await screen.findByTestId("picker-verses");
  });
});

describe("Zurück, Abbrechen und Import-Aufforderung", () => {
  it("Zurück aus Kapiteln löscht die Buchauswahl", async () => {
    renderPicker({ query: "ps" });
    await screen.findByTestId("picker-chapter-1");
    await fireEvent.click(screen.getByTestId("picker-back"));
    await screen.findByTestId("picker-books");
    expect(screen.queryByTestId("picker-summary")).toBeNull();
  });

  it("Zurück aus Versen löscht die Verswahl", async () => {
    await openPsalm37();
    await fireEvent.click(screen.getByTestId("picker-verse-10"));
    await fireEvent.click(screen.getByTestId("picker-back"));
    await screen.findByTestId("picker-chapter-37");
    await vi.waitFor(() => expect(summaryText()).toBe("Psalm 37 · ganzes Kapitel"));
  });

  it("Abbrechen und Escape rufen onClose auf", async () => {
    const onClose = vi.fn();
    renderPicker({ query: "ps", onClose });
    await screen.findByTestId("picker-chapter-1");
    await fireEvent.click(screen.getByTestId("picker-dismiss"));
    expect(onClose).toHaveBeenCalledTimes(1);
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("Klick auf den Scrim schließt", async () => {
    const onClose = vi.fn();
    renderPicker({ query: "ps", onClose });
    await screen.findByTestId("picker-chapter-1");
    const scrim = document.querySelector(".picker-scrim") as HTMLElement;
    await fireEvent.click(scrim);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ohne NWT zeigt der Vers-Bereich die Import-Aufforderung", async () => {
    const onImport = vi.fn();
    renderPicker({ query: "ps", verseCountLoader: async () => null, onImport });
    await fireEvent.click(await screen.findByTestId("picker-chapter-37"));
    await screen.findByTestId("picker-import-prompt");
    await fireEvent.click(screen.getByTestId("picker-import-btn"));
    expect(onImport).toHaveBeenCalledTimes(1);
  });

  it("ohne onImport bleibt die Import-Aufforderung ohne Knopf", async () => {
    renderPicker({ query: "ps", verseCountLoader: async () => null });
    await fireEvent.click(await screen.findByTestId("picker-chapter-37"));
    await screen.findByTestId("picker-import-prompt");
    expect(screen.queryByTestId("picker-import-btn")).toBeNull();
  });

  it("compact-Variante: Bottom Sheet auf Touch-Layouts, Funktion unverändert", async () => {
    const onInsert = vi.fn();
    renderPicker({ query: "ps", compact: true, onInsert });
    // Touch-Optik: Scrim als Bottom Sheet, Karte mit compact-Klasse
    // (Desktop-Tests unten ohne compact prüfen die schwebende Karte).
    const scrim = document.querySelector(".picker-scrim") as HTMLElement;
    const card = document.querySelector(".picker-card") as HTMLElement;
    expect(scrim.classList.contains("bottom-sheet")).toBe(true);
    expect(card.classList.contains("compact")).toBe(true);
    // Ablauf unverändert: eindeutiger Treffer → Kapitel-Raster → Einfügen.
    await screen.findByTestId("picker-chapter-37");
    await fireEvent.click(screen.getByTestId("picker-confirm-chapter"));
    expect(onInsert).toHaveBeenCalledTimes(1);
    expect(onInsert.mock.calls[0][0]).toMatchObject({
      book: 19,
      body: { chapter: 1, chapterEnd: 1, verseSegments: null },
    });
  });

  it("topdrop-Variante: Drop-down von oben, Tastatur bleibt offen", async () => {
    const dismiss = vi.mocked(dismissMobileKeyboard);
    const onInsert = vi.fn();
    renderPicker({ query: "ps", topdrop: true, onInsert });
    const scrim = document.querySelector(".picker-scrim") as HTMLElement;
    const card = document.querySelector(".picker-card") as HTMLElement;
    expect(scrim.classList.contains("top-drop")).toBe(true);
    expect(card.classList.contains("topdrop")).toBe(true);
    expect(card.classList.contains("compact")).toBe(false);
    // Dez 2026: die Soft-Tastatur darf NICHT zuklappen.
    expect(dismiss).not.toHaveBeenCalled();
    // Ablauf unverändert: eindeutiger Treffer → Kapitel-Raster → Einfügen.
    await screen.findByTestId("picker-chapter-37");
    await fireEvent.click(screen.getByTestId("picker-confirm-chapter"));
    expect(onInsert).toHaveBeenCalledTimes(1);
  });

  it("Standard-Variante (nicht topdrop) schließt die Mobile-Tastatur", () => {
    const dismiss = vi.mocked(dismissMobileKeyboard);
    renderPicker();
    expect(dismiss).toHaveBeenCalledTimes(1);
  });
});