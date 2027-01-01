/**
 * Einfüge-Service (Task 7.5): Referentext + optionale bibleQuote-Knoten,
 * Zitat-Entscheidung (Checkbox > „Jedes Mal fragen“ > Standard), NWT-Fehlen
 * als Import-Prompt. NWT-Texte sind synthetisch (Content-Regel).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "prosemirror-state";
import type { Transaction } from "prosemirror-state";
import { insertReference, verseCountOf } from "./insertion";
import { noteSchema } from "./richtext";
import { resetSettings, setSetting } from "./settings.svelte";
import { resetAppStatus } from "./status.svelte";

/** Editor-State mit optionalem Textinhalt (leerer Absatz als Cursor-Ziel). */
function makeState(text?: string): EditorState {
  const doc = noteSchema.nodeFromJSON(
    text === undefined
      ? { type: "doc", content: [{ type: "paragraph" }] }
      : {
          type: "doc",
          content: [
            { type: "paragraph", content: [{ type: "text", text }] },
          ],
        },
  );
  return EditorState.create({ doc, schema: noteSchema });
}

/** dispatch-Mitschnitt: genau eine Transaction erwartet. */
function makeDispatch(): { dispatch: (tr: Transaction) => void; trs: Transaction[] } {
  const trs: Transaction[] = [];
  return { dispatch: (tr) => trs.push(tr), trs };
}

const PSALM_37_10_12 = {
  book: 19,
  body: { chapter: 37, chapterEnd: 37, verseSegments: [[10, 12]] as [number, number][] },
};

beforeEach(() => {
  resetSettings();
  resetAppStatus();
});

describe("insertReference: Referenztext", () => {
  it("fügt die Kurz-Referenz an der Selektion ein (eine Transaction)", async () => {
    const state = makeState();
    const { dispatch, trs } = makeDispatch();
    const result = await insertReference(state, dispatch, PSALM_37_10_12, {
      hasNwt: async () => false,
    });
    expect(result.ok).toBe(true);
    expect(result.quoteIncluded).toBe(false);
    expect(result.formatted).toBe("Ps 37:10–12");
    expect(trs.length).toBe(1);
    expect(trs[0].doc.textContent).toContain("Ps 37:10–12");
  });

  it("hängt das Standard-Leerzeichen an und liefert insertedText", async () => {
    const state = makeState();
    const { dispatch, trs } = makeDispatch();
    const result = await insertReference(state, dispatch, PSALM_37_10_12, {
      hasNwt: async () => false,
    });
    expect(result.insertedText).toBe("Ps 37:10–12 ");
    expect(trs[0].doc.textContent).toBe("Ps 37:10–12 ");
  });

  it("hängt ein konfiguriertes Trennzeichen an (auch bei Trigger-Ersetzung)", async () => {
    setSetting("insertSuffix", "; ");
    const state = makeState("Siehe Johaness 3,16");
    const { dispatch, trs } = makeDispatch();
    const result = await insertReference(state, dispatch, PSALM_37_10_12, {
      trigger: { from: 7, to: 20 },
      hasNwt: async () => false,
    });
    expect(result.formatted).toBe("Ps 37:10–12");
    expect(result.insertedText).toBe("Ps 37:10–12; ");
    expect(trs[0].doc.textContent).toBe("Siehe Ps 37:10–12; ");
  });

  it("verdoppelt das Standard-Leerzeichen nicht vor vorhandenem Whitespace", async () => {
    const state = makeState("A Ende");
    const { dispatch, trs } = makeDispatch();
    // Auswahl über „A“ (Position 1..2), danach folgt ein Leerzeichen.
    const { TextSelection } = await import("prosemirror-state");
    const selState = state.apply(
      state.tr.setSelection(TextSelection.create(state.doc, 1, 2)),
    );
    const result = await insertReference(selState, dispatch, PSALM_37_10_12, {
      hasNwt: async () => false,
    });
    expect(result.insertedText).toBe("Ps 37:10–12");
    expect(trs[0].doc.textContent).toBe("Ps 37:10–12 Ende");
  });

  it("hält die Zitat-Referenz ohne Suffix und setzt den Cursor in den Folgeabsatz", async () => {
    setSetting("insertDefault", "reference_quote");
    const state = makeState();
    const { dispatch, trs } = makeDispatch();
    const result = await insertReference(state, dispatch, PSALM_37_10_12, {
      hasNwt: async () => true,
      loadVerseText: async () => "Synthetischer Vers.",
    });
    expect(result.quoteIncluded).toBe(true);
    expect(result.insertedText).toBe("Ps 37:10–12 ");
    const json = trs[0].doc.toJSON() as {
      content: { type: string; attrs?: Record<string, unknown> }[];
    };
    expect(json.content.map((n) => n.type)).toEqual([
      "paragraph",
      "bibleQuote",
      "paragraph",
    ]);
    expect(json.content[1].attrs?.reference).toBe("Ps 37:10–12");
    const sel = trs[0].selection;
    expect(sel.$from.parent.type.name).toBe("paragraph");
    expect(sel.$from.node(1).type.name).toBe("paragraph");
  });

  it("respektiert das Lang-Format", async () => {
    setSetting("referenceFormat", "lang");
    const state = makeState();
    const { dispatch } = makeDispatch();
    const result = await insertReference(state, dispatch, PSALM_37_10_12, {
      hasNwt: async () => false,
    });
    expect(result.formatted).toBe("Psalm 37:10–12");
  });

  it("ersetzt nur das Trigger-Fragment, nicht den umgebenden Text", async () => {
    // „Siehe Johaness 3,16 Ende“ — J beginnt an Position 7 (nach „Siehe “).
    const state = makeState("Siehe Johaness 3,16 Ende");
    const { dispatch, trs } = makeDispatch();
    const result = await insertReference(state, dispatch, PSALM_37_10_12, {
      trigger: { from: 7, to: 20 },
      hasNwt: async () => false,
    });
    expect(result.ok).toBe(true);
    expect(trs.length).toBe(1);
    expect(trs[0].doc.textContent).toBe("Siehe Ps 37:10–12 Ende");
  });

  it("lehnt unbekannte Bücher ab", async () => {
    const state = makeState();
    const { dispatch, trs } = makeDispatch();
    const result = await insertReference(state, dispatch, {
      book: 999,
      body: { chapter: 1, chapterEnd: 1, verseSegments: null },
    });
    expect(result.ok).toBe(false);
    expect(trs.length).toBe(0);
  });
});

describe("insertReference: Zitat-Entscheidung", () => {
  const stubQuote = {
    hasNwt: async () => true,
    loadVerseText: vi.fn(async () => "Synthetischer Vers-Text."),
  };

  it("fügt den Zitat-Knoten bei „Stelle + Zitat“ ein", async () => {
    setSetting("insertDefault", "reference_quote");
    const state = makeState();
    const { dispatch, trs } = makeDispatch();
    const result = await insertReference(state, dispatch, PSALM_37_10_12, stubQuote);
    expect(result.quoteIncluded).toBe(true);
    expect(trs.length).toBe(1);
    let found = false;
    trs[0].doc.descendants((node) => {
      if (node.type.name === "bibleQuote") found = true;
      return true;
    });
    expect(found).toBe(true);
    expect(trs[0].doc.textContent).toContain("Synthetischer Vers-Text.");
    expect(stubQuote.loadVerseText).toHaveBeenCalledWith(19, 37, 10, 12);
  });

  it("lässt den Zitat weg bei „Nur Referenz“", async () => {
    setSetting("insertDefault", "reference");
    const state = makeState();
    const { dispatch } = makeDispatch();
    const result = await insertReference(state, dispatch, PSALM_37_10_12, stubQuote);
    expect(result.quoteIncluded).toBe(false);
    expect(stubQuote.loadVerseText).not.toHaveBeenCalled();
  });

  it("Picker-Checkbox true erzwingt den Zitat trotz „Nur Referenz“", async () => {
    setSetting("insertDefault", "reference");
    const state = makeState();
    const { dispatch } = makeDispatch();
    // Der Editor reicht die Picker-Auswahl als options.quoteOverride weiter.
    const result = await insertReference(state, dispatch, PSALM_37_10_12, {
      ...stubQuote,
      quoteOverride: true,
    });
    expect(result.quoteIncluded).toBe(true);
  });

  it("Picker-Checkbox false verhindert den Zitat trotz „Stelle + Zitat“", async () => {
    setSetting("insertDefault", "reference_quote");
    const state = makeState();
    const { dispatch } = makeDispatch();
    const result = await insertReference(state, dispatch, PSALM_37_10_12, {
      ...stubQuote,
      quoteOverride: false,
    });
    expect(result.quoteIncluded).toBe(false);
  });

  it("„Jedes Mal fragen“: Ja fügt ein, Nein meldet askedAndDeclined", async () => {
    setSetting("insertDefault", "ask");
    const state = makeState();
    const { dispatch } = makeDispatch();
    const yes = await insertReference(state, dispatch, PSALM_37_10_12, {
      ...stubQuote,
      askQuote: async () => true,
    });
    expect(yes.quoteIncluded).toBe(true);
    expect(yes.askedAndDeclined).toBe(false);

    const state2 = makeState();
    const { dispatch: dispatch2 } = makeDispatch();
    const no = await insertReference(state2, dispatch2, PSALM_37_10_12, {
      ...stubQuote,
      askQuote: async () => false,
    });
    expect(no.quoteIncluded).toBe(false);
    expect(no.askedAndDeclined).toBe(true);
    expect(no.missingNwt).toBe(false);
  });

  it("„Jedes Mal fragen“ ohne Rückfrage-Callback zählt als Ablehnung", async () => {
    setSetting("insertDefault", "ask");
    const state = makeState();
    const { dispatch } = makeDispatch();
    const result = await insertReference(state, dispatch, PSALM_37_10_12, stubQuote);
    expect(result.quoteIncluded).toBe(false);
    expect(result.askedAndDeclined).toBe(true);
  });

  it("Checkbox schlägt „Jedes Mal fragen“", async () => {
    setSetting("insertDefault", "ask");
    const state = makeState();
    const { dispatch } = makeDispatch();
    const result = await insertReference(state, dispatch, PSALM_37_10_12, {
      ...stubQuote,
      askQuote: async () => false,
      quoteOverride: true,
    });
    expect(result.quoteIncluded).toBe(true);
  });
});

describe("insertReference: fehlende NWT", () => {
  it("setzt missingNwt und fügt nur die Referenz ein", async () => {
    setSetting("insertDefault", "reference_quote");
    const state = makeState();
    const { dispatch, trs } = makeDispatch();
    const result = await insertReference(state, dispatch, PSALM_37_10_12, {
      hasNwt: async () => false,
    });
    expect(result.missingNwt).toBe(true);
    expect(result.quoteIncluded).toBe(false);
    expect(result.ok).toBe(true);
    expect(trs[0].doc.textContent).toContain("Ps 37:10–12");
  });

  it("leer gelieferter Vers-Text zählt wie fehlende NWT", async () => {
    setSetting("insertDefault", "reference_quote");
    const state = makeState();
    const { dispatch } = makeDispatch();
    const result = await insertReference(state, dispatch, PSALM_37_10_12, {
      hasNwt: async () => true,
      loadVerseText: async () => null,
    });
    expect(result.missingNwt).toBe(true);
    expect(result.quoteIncluded).toBe(false);
  });

  it("nutzt appStatus.hasBible als Standard", async () => {
    setSetting("insertDefault", "reference_quote");
    const state = makeState();
    const { dispatch } = makeDispatch();
    // appStatus.hasBible ist nach resetAppStatus() false.
    const result = await insertReference(state, dispatch, PSALM_37_10_12);
    expect(result.missingNwt).toBe(true);
  });
});

describe("insertReference: Zitat-Textsammlung", () => {
  const calls: [number, number, number, number][] = [];
  const loader = {
    hasNwt: async () => true,
    loadVerseText: vi.fn(
      async (book: number, chapter: number, from: number, to: number) => {
        calls.push([book, chapter, from, to]);
        return `Text ${chapter}:${from}-${to}`;
      },
    ),
  };

  beforeEach(() => {
    calls.length = 0;
    loader.loadVerseText.mockClear();
  });

  it("Kapitel-only lädt den ganzen Kapitel-Text (1–65535)", async () => {
    setSetting("insertDefault", "reference_quote");
    const state = makeState();
    const { dispatch } = makeDispatch();
    await insertReference(
      state,
      dispatch,
      { book: 19, body: { chapter: 23, chapterEnd: 23, verseSegments: null } },
      loader,
    );
    expect(calls).toEqual([[19, 23, 1, 65535]]);
  });

  it("Vers-Segmente gehören zum ersten Kapitel", async () => {
    setSetting("insertDefault", "reference_quote");
    const state = makeState();
    const { dispatch } = makeDispatch();
    await insertReference(
      state,
      dispatch,
      {
        book: 19,
        body: { chapter: 37, chapterEnd: 38, verseSegments: [[10, 12]] },
      },
      loader,
    );
    expect(calls).toEqual([[19, 37, 10, 12]]);
  });

  it("Zitat-Stil landet als style-Attribut am Knoten", async () => {
    setSetting("insertDefault", "reference_quote");
    setSetting("quoteStyle", "italic");
    const state = makeState();
    const { dispatch, trs } = makeDispatch();
    await insertReference(state, dispatch, PSALM_37_10_12, loader);
    let style: unknown = null;
    trs[0].doc.descendants((node) => {
      if (node.type.name === "bibleQuote") style = node.attrs.style;
      return true;
    });
    expect(style).toBe("italic");
  });
});

describe("verseCountOf", () => {
  it("zählt Segmente, Kapitel-only 0", () => {
    expect(verseCountOf({ chapter: 1, chapterEnd: 1, verseSegments: [[10, 12]] })).toBe(3);
    expect(
      verseCountOf({ chapter: 1, chapterEnd: 1, verseSegments: [[1, 1], [4, 7]] }),
    ).toBe(5);
    expect(verseCountOf({ chapter: 23, chapterEnd: 23, verseSegments: null })).toBe(0);
  });
});