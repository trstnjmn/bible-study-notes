/**
 * Unit-Tests für das Rich-Text-Dokumentmodell (Task-Gruppe 6.1/6.4,
 * Erweiterungen 4.1): Schema-Aufbau, Helfer (emptyDocJSON/docJSONFromText/
 * isRichDocJSON/bodyTextFromDocJSON), Befehle (insertBibleQuote/
 * toggleListCommand/isNodeActive/headingLevelAt/setBlockAlignCommand/
 * indentCommand), Active-Helfer und DOM-Round-Trip (Serializer → Parser).
 * Befehle laufen auf reinem EditorState — kein EditorView nötig.
 */
import { describe, expect, it } from "vitest";
import { EditorState, TextSelection, type Command } from "prosemirror-state";
import { DOMParser, DOMSerializer, type Node as PMNode } from "prosemirror-model";
import {
  noteSchema,
  emptyDocJSON,
  docJSONFromText,
  isRichDocJSON,
  bodyTextFromDocJSON,
  insertBibleQuote,
  toggleListCommand,
  isNodeActive,
  headingLevelAt,
  setBlockAlignCommand,
  indentCommand,
  removeMarkCommand,
  blockAlignAt,
  blockIndentAt,
  isMarkAttrActive,
  BLOCK_ALIGNS,
  INDENT_PX,
  MAX_INDENT,
  type BlockAlign,
} from "./richtext";

/** EditorState aus Dokument-JSON (Selektion am Anfang). */
function stateFromJSON(json: unknown): EditorState {
  return EditorState.create({
    doc: noteSchema.nodeFromJSON(json),
    schema: noteSchema,
  });
}

/** Führt einen Command aus und liefert den Folge-Zustand (ohne Dispatch). */
function applyCommand(state: EditorState, cmd: Command): EditorState {
  let next = state;
  const ok = cmd(state, (tr) => {
    next = state.applyTransaction(tr).state;
  });
  expect(ok, "Command muss ausgeführt werden").toBe(true);
  return next;
}

/** Wie `applyCommand`, aber ohne Assertion — für No-op-Fälle (ok=false). */
function tryCommand(state: EditorState, cmd: Command): { ok: boolean; state: EditorState } {
  let next = state;
  const ok = cmd(state, (tr) => {
    next = state.applyTransaction(tr).state;
  });
  return { ok, state: next };
}

/** Selektion auf einen Textbereich [from, to] setzen. */
function selectRange(state: EditorState, from: number, to: number): EditorState {
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
}

describe("Schema (noteSchema)", () => {
  it("kennt die Notiz-Knoten und den underline-Mark", () => {
    for (const name of [
      "doc",
      "paragraph",
      "heading",
      "blockquote",
      "bullet_list",
      "ordered_list",
      "list_item",
      "bibleQuote",
    ]) {
      expect(noteSchema.nodes[name], `Knoten ${name}`).toBeTruthy();
    }
    for (const name of ["strong", "em", "underline"]) {
      expect(noteSchema.marks[name], `Mark ${name}`).toBeTruthy();
    }
  });

  it("bibleQuote verlangt paragraph+ als Inhalt", () => {
    const spec = noteSchema.nodes.bibleQuote.spec;
    expect(spec.content).toBe("paragraph+");
    expect(spec.attrs?.translation?.default).toBe("NWT");
    expect(spec.attrs?.reference?.default).toBe("");
    expect(spec.attrs?.style?.default).toBe("block");
  });
});

describe("Dokument-Helfer", () => {
  it("emptyDocJSON ist ein leerer Absatz", () => {
    expect(emptyDocJSON()).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
  });

  it("docJSONFromText macht aus jeder Zeile einen Absatz", () => {
    expect(docJSONFromText("")).toEqual(emptyDocJSON());
    const json = docJSONFromText("Zeile eins\n\nZeile drei");
    expect(json.content).toHaveLength(3);
    expect((json.content?.[0] as { content?: { text: string }[] }).content?.[0].text).toBe(
      "Zeile eins",
    );
    // Leerzeile → Absatz ohne Inhalt.
    expect((json.content?.[1] as { content?: unknown }).content).toBeUndefined();
  });

  it("isRichDocJSON erkennt nur doc-JSON", () => {
    expect(isRichDocJSON(emptyDocJSON())).toBe(true);
    expect(isRichDocJSON({ type: "paragraph" })).toBe(false);
    expect(isRichDocJSON("Klartext")).toBe(false);
    expect(isRichDocJSON(null)).toBe(false);
    expect(isRichDocJSON(undefined)).toBe(false);
  });

  it("docJSONFromText → Schema → JSON ist verlustfrei (Round-Trip)", () => {
    const json = docJSONFromText("A\nB");
    const doc = noteSchema.nodeFromJSON(json);
    expect(isRichDocJSON(doc.toJSON())).toBe(true);
    // Absatz/Überschrift tragen seit 4.1 immer align/indent — JSON enthält
    // die Defaults; der Text bleibt identisch.
    const out = doc.toJSON() as { content: { attrs?: unknown; content?: unknown[] }[] };
    for (const block of out.content) {
      expect(block.attrs).toEqual({ align: "left", indent: 0 });
    }
    expect(bodyTextFromDocJSON(out)).toBe("A\nB");
  });

  it("alte body_json ohne attrs parst mit Defaults (Abwärtskompatibilität)", () => {
    const old = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Alt" }] },
        {
          type: "heading",
          attrs: { level: 3 },
          content: [{ type: "text", text: "Ü" }],
        },
      ],
    };
    const doc = noteSchema.nodeFromJSON(old);
    expect(doc.child(0).attrs).toEqual({ align: "left", indent: 0 });
    expect(doc.child(1).attrs).toEqual({ level: 3, align: "left", indent: 0 });
    expect(bodyTextFromDocJSON(doc.toJSON())).toBe("Alt\nÜ");
  });
});

describe("bodyTextFromDocJSON (Suchindex-Spiegel)", () => {
  it("flacht Absätze zu Zeilenumbruch-getrenntem Text", () => {
    const json = noteSchema.nodeFromJSON(docJSONFromText("Zeile eins\nZeile zwei")).toJSON();
    expect(bodyTextFromDocJSON(json)).toBe("Zeile eins\nZeile zwei");
  });

  it("lässt unbekannte Inhalte ohne Text durch", () => {
    expect(bodyTextFromDocJSON({ type: "doc", content: [] })).toBe("");
    expect(bodyTextFromDocJSON(null)).toBe("");
    expect(bodyTextFromDocJSON({ type: "hr" })).toBe("");
  });

  it("bibleQuote erzeugt einen umbruch-getrennten Block inkl. Zitatabsatz", () => {
    const quote = {
      type: "bibleQuote",
      attrs: { reference: "Ps 23", translation: "NWT", style: "block" },
      content: [{ type: "paragraph", content: [{ type: "text", text: " Jehova ist mein Hirte." }] }],
    };
    const json = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Danke" }] },
        quote,
        { type: "paragraph", content: [{ type: "text", text: "Amen" }] },
      ],
    };
    expect(bodyTextFromDocJSON(json)).toBe("Danke\n Jehova ist mein Hirte.\nAmen");
  });
});

describe("insertBibleQuote", () => {
  it("fügt einen bibleQuote-Knoten mit Referenz-Attributen ein", () => {
    const state = stateFromJSON(emptyDocJSON());
    const next = applyCommand(state, insertBibleQuote("Rö 8,28"));
    const json = next.doc.toJSON() as {
      content: { type: string; attrs?: Record<string, unknown> }[];
    };
    const quote = json.content.find((n) => n.type === "bibleQuote");
    expect(quote).toBeTruthy();
    expect(quote!.attrs?.reference).toBe("Rö 8,28");
    expect(quote!.attrs?.translation).toBe("NWT");
  });

  it("fügt einen leeren Folgeabsatz ein und setzt den Cursor hinein", () => {
    const state = stateFromJSON(emptyDocJSON());
    const next = applyCommand(state, insertBibleQuote("Spr 3,5", "Verlass dich auf Jehova"));
    const json = next.doc.toJSON() as { content: { type: string }[] };
    expect(json.content.map((n) => n.type)).toEqual(["bibleQuote", "paragraph"]);
    expect(next.selection.$from.parent.type.name).toBe("paragraph");
    expect(next.selection.$from.node(1).type.name).toBe("paragraph");
    expect(next.selection.from).toBe(next.doc.content.size - 1);
    expect(next.doc.textContent).toContain("Verlass dich auf Jehova");
  });
});

describe("toggleListCommand", () => {
  it("hängt eine Aufzählung ein und hebt sie wieder heraus", () => {
    let state = stateFromJSON(docJSONFromText("Punkt"));
    state = applyCommand(state, toggleListCommand("bullet_list"));
    expect(isNodeActive(state, "bullet_list")).toBe(true);
    expect(state.doc.textContent).toBe("Punkt");
    state = applyCommand(state, toggleListCommand("bullet_list"));
    expect(isNodeActive(state, "bullet_list")).toBe(false);
    expect(state.doc.textContent).toBe("Punkt");
  });

  it("nummerierte Liste erzeugt list_item-Struktur", () => {
    const state = applyCommand(
      stateFromJSON(docJSONFromText("Eins")),
      toggleListCommand("ordered_list"),
    );
    const json = state.doc.toJSON() as {
      content: { type: string; content?: { type: string }[] }[];
    };
    expect(json.content[0].type).toBe("ordered_list");
    expect(json.content[0].content?.[0].type).toBe("list_item");
  });
});

describe("isNodeActive / headingLevelAt", () => {
  it("isNodeActive ist im Fließtext false und im Zitat true", () => {
    const plain = stateFromJSON(docJSONFromText("Text"));
    expect(isNodeActive(plain, "blockquote")).toBe(false);
    const quoted = stateFromJSON({
      type: "doc",
      content: [
        { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "Wort" }] }] },
      ],
    });
    expect(isNodeActive(quoted, "blockquote")).toBe(true);
  });

  it("headingLevelAt meldet die Stufe der Selektion", () => {
    const plain = stateFromJSON(docJSONFromText("Text"));
    expect(headingLevelAt(plain)).toBe(0);
    const heading = stateFromJSON({
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: "Überschrift" }],
        },
      ],
    });
    expect(headingLevelAt(heading)).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Task 4.1: Block-Attribute (align/indent) und Style-Marks
// ---------------------------------------------------------------------------

describe("Schema-Erweiterungen (Task 4.1)", () => {
  it("kennt die Style-Marks plus link-Mark", () => {
    for (const name of ["link", "textColor", "textBackground", "textSize"]) {
      expect(noteSchema.marks[name], `Mark ${name}`).toBeTruthy();
    }
  });

  it("paragraph/heading kennen align/indent mit Defaults", () => {
    for (const name of ["paragraph", "heading"]) {
      const spec = noteSchema.nodes[name].spec;
      expect(spec.attrs?.align?.default, `${name}.align`).toBe("left");
      expect(spec.attrs?.indent?.default, `${name}.indent`).toBe(0);
    }
  });

  it("align/indent-Validierung wirft bei ungültigen Werten", () => {
    expect(() => noteSchema.nodes.paragraph.create({ align: "middle" })).toThrow();
    expect(() => noteSchema.nodes.paragraph.create({ indent: -1 })).toThrow();
    expect(() => noteSchema.nodes.paragraph.create({ indent: MAX_INDENT + 1 })).toThrow();
    expect(() =>
      noteSchema.nodes.paragraph.create({ align: "center", indent: MAX_INDENT }),
    ).not.toThrow();
  });
});

describe("setBlockAlignCommand / indentCommand (Task 4.1)", () => {
  it("setzt align auf alle Blöcke der Selektion", () => {
    const state = stateFromJSON(docJSONFromText("Eins\nZwei\nDrei"));
    const next = applyCommand(selectRange(state, 1, 14), setBlockAlignCommand("right"));
    const json = next.doc.toJSON() as { content: { attrs?: { align?: string } }[] };
    expect(json.content).toHaveLength(3);
    for (const block of json.content) expect(block.attrs?.align).toBe("right");
  });

  it("leere Selektion wirkt nur auf den aktuellen Absatz", () => {
    const state = stateFromJSON(docJSONFromText("Eins\nZwei"));
    const next = applyCommand(state, setBlockAlignCommand("center"));
    const json = next.doc.toJSON() as { content: { attrs?: { align?: string } }[] };
    expect(json.content[0].attrs?.align).toBe("center");
    expect(json.content[1].attrs?.align).toBe("left");
  });

  it("align wirkt auch im Listen-Absatz", () => {
    let state = stateFromJSON(docJSONFromText("Punkt"));
    state = applyCommand(state, toggleListCommand("bullet_list"));
    state = applyCommand(state, setBlockAlignCommand("justify"));
    expect(blockAlignAt(state)).toBe("justify");
    const json = state.doc.toJSON() as {
      content: { content: { content: { attrs?: { align?: string } }[] }[] }[];
    };
    expect(json.content[0].content[0].content[0].attrs?.align).toBe("justify");
  });

  it("No-op wenn schon ausgerichtet; lehnt unbekannte Werte ab", () => {
    let state = stateFromJSON(docJSONFromText("Text"));
    state = applyCommand(state, setBlockAlignCommand("center"));
    expect(tryCommand(state, setBlockAlignCommand("center")).ok).toBe(false);
    expect(tryCommand(state, setBlockAlignCommand("middle" as BlockAlign)).ok).toBe(false);
  });

  it("indent hoch/runter auf Selektion", () => {
    let state = stateFromJSON(docJSONFromText("Text"));
    state = applyCommand(state, indentCommand(1));
    expect(blockIndentAt(state)).toBe(1);
    state = applyCommand(state, indentCommand(1));
    expect(blockIndentAt(state)).toBe(2);
    state = applyCommand(state, indentCommand(-1));
    expect(blockIndentAt(state)).toBe(1);
  });

  it("indent clamped bei 0 und MAX_INDENT", () => {
    const state = stateFromJSON(docJSONFromText("Text"));
    expect(tryCommand(state, indentCommand(-1)).ok).toBe(false);
    let up = state;
    for (let i = 0; i < MAX_INDENT; i++) up = applyCommand(up, indentCommand(1));
    expect(blockIndentAt(up)).toBe(MAX_INDENT);
    // Weiteres Höherzählen bleibt am Clamp hängen (No-op).
    for (let i = 0; i < 3; i++) expect(tryCommand(up, indentCommand(1)).ok).toBe(false);
  });

  it("indent wirkt auf alle Blöcke der Selektion", () => {
    const state = stateFromJSON(docJSONFromText("Eins\nZwei"));
    const next = applyCommand(selectRange(state, 1, 9), indentCommand(2));
    const json = next.doc.toJSON() as { content: { attrs?: { indent?: number } }[] };
    expect(json.content[0].attrs?.indent).toBe(2);
    expect(json.content[1].attrs?.indent).toBe(2);
  });
});

describe("Active-Helfer (Task 4.1)", () => {
  it("blockAlignAt/blockIndentAt melden den binnensten Block der Selektion", () => {
    // p("Text") [0,6) + bullet_list [6,17) mit Listen-Absatz "Punkt" [8,15)
    const state = stateFromJSON({
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { align: "center", indent: 2 },
          content: [{ type: "text", text: "Text" }],
        },
        {
          type: "bullet_list",
          content: [
            {
              type: "list_item",
              content: [{ type: "paragraph", content: [{ type: "text", text: "Punkt" }] }],
            },
          ],
        },
      ],
    });
    expect(blockAlignAt(state)).toBe("center");
    expect(blockIndentAt(state)).toBe(2);
    const inList = selectRange(state, 10, 10);
    expect(blockAlignAt(inList)).toBe("left");
    expect(blockIndentAt(inList)).toBe(0);
  });

  it("isMarkAttrActive erkennt Farbe/Größe in Auswahl und am Cursor", () => {
    const state = stateFromJSON({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Farbig",
              marks: [
                { type: "textColor", attrs: { color: "#ff0000" } },
                { type: "textSize", attrs: { size: 18 } },
              ],
            },
            { type: "text", text: " normal" },
          ],
        },
      ],
    });
    const colored = selectRange(state, 1, 7);
    expect(isMarkAttrActive(colored, "textColor", "color", "#ff0000")).toBe(true);
    expect(isMarkAttrActive(colored, "textColor", "color", "#00ff00")).toBe(false);
    expect(isMarkAttrActive(colored, "textSize", "size", 18)).toBe(true);
    expect(isMarkAttrActive(colored, "textBackground", "color", "#ff0000")).toBe(false);
    // Cursor mitten im farbigen Text (storedMarks-Pfad über $from.marks()):
    const cursor = selectRange(state, 3, 3);
    expect(isMarkAttrActive(cursor, "textColor", "color", "#ff0000")).toBe(true);
    // Cursor im unformatierten Text:
    const plain = selectRange(state, 9, 9);
    expect(isMarkAttrActive(plain, "textColor", "color", "#ff0000")).toBe(false);
  });
});

describe("DOM-Round-Trip (Task 4.1)", () => {
  /** Dokument → DOM (Serializer) → Dokument (Parser), wie beim Einfügen. */
  function domRoundTrip(doc: PMNode): PMNode {
    const fragment = DOMSerializer.fromSchema(noteSchema).serializeFragment(doc.content, {
      document,
    });
    const wrapper = document.createElement("div");
    wrapper.appendChild(fragment);
    return DOMParser.fromSchema(noteSchema).parse(wrapper);
  }

  it("align/indent und Style-Marks überleben den Round-Trip", () => {
    const json = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { align: "center", indent: 2 },
          content: [
            {
              type: "text",
              text: "Zentriert",
              marks: [
                { type: "textColor", attrs: { color: "red" } },
                { type: "textSize", attrs: { size: 18 } },
              ],
            },
          ],
        },
        {
          type: "heading",
          attrs: { level: 2, align: "right", indent: 1 },
          content: [
            {
              type: "text",
              text: "Überschrift",
              marks: [{ type: "textBackground", attrs: { color: "yellow" } }],
            },
          ],
        },
        { type: "paragraph", content: [{ type: "text", text: "Standard" }] },
      ],
    };
    const doc = noteSchema.nodeFromJSON(json);
    expect(domRoundTrip(doc).toJSON()).toEqual(doc.toJSON());
  });

  it("parst Inline-Styles aus eingefügtem HTML (Hex wird zu rgb normalisiert)", () => {
    const wrapper = document.createElement("div");
    wrapper.innerHTML =
      '<p style="text-align: center; margin-left: ' +
      2 * INDENT_PX +
      'px"><span style="color: #ff0000; background-color: yellow; font-size: 14px">Hi</span></p>';
    const doc = DOMParser.fromSchema(noteSchema).parse(wrapper);
    const para = doc.child(0);
    expect(para.attrs).toEqual({ align: "center", indent: 2 });
    const text = para.child(0);
    expect(text.marks.map((m) => m.type.name).sort()).toEqual([
      "textBackground",
      "textColor",
      "textSize",
    ]);
    expect(text.marks.find((m) => m.type.name === "textColor")?.attrs.color).toBe(
      "rgb(255, 0, 0)",
    );
    expect(text.marks.find((m) => m.type.name === "textBackground")?.attrs.color).toBe("yellow");
    expect(text.marks.find((m) => m.type.name === "textSize")?.attrs.size).toBe(14);
  });

  it("bibleQuote serialisiert den Entfernen-Knopf und parst ohne Caption-Text", () => {
    const doc = noteSchema.nodeFromJSON({
      type: "doc",
      content: [
        {
          type: "bibleQuote",
          attrs: { reference: "Ps 37:10", translation: "NWT", style: "block" },
          content: [
            { type: "paragraph", content: [{ type: "text", text: "Synthetischer Vers." }] },
          ],
        },
      ],
    });
    const fragment = DOMSerializer.fromSchema(noteSchema).serializeFragment(doc.content, {
      document,
    });
    const wrapper = document.createElement("div");
    wrapper.appendChild(fragment);
    const btn = wrapper.querySelector("button.quote-remove");
    expect(btn).toBeTruthy();
    expect(btn!.getAttribute("data-quote-remove")).toBe("");
    expect(btn!.getAttribute("contenteditable")).toBe("false");
    expect(btn!.getAttribute("aria-label")).toBe("Zitat entfernen");
    const parsed = DOMParser.fromSchema(noteSchema).parse(wrapper);
    expect(parsed.toJSON()).toEqual(doc.toJSON());
  });

  it("verwirft unplausible Style-Werte (em, url(), text-align: start)", () => {
    const wrapper = document.createElement("div");
    wrapper.innerHTML =
      '<p style="text-align: start; margin-left: 3em"><span style="color: url(bad); font-size: 2em">X</span></p>';
    const doc = DOMParser.fromSchema(noteSchema).parse(wrapper);
    const para = doc.child(0);
    expect(para.attrs).toEqual({ align: "left", indent: 0 });
    expect(para.child(0).marks).toHaveLength(0);
  });
});

describe("bodyTextFromDocJSON mit Marks/Attrs (Suchindex-Spiegel, Task 4.1)", () => {
  it("ignoriert Marks und Block-Attribute", () => {
    const json = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { align: "center", indent: 3 },
          content: [
            {
              type: "text",
              text: "Wort",
              marks: [{ type: "textColor", attrs: { color: "red" } }],
            },
          ],
        },
        {
          type: "heading",
          attrs: { level: 1, align: "right" },
          content: [{ type: "text", text: "Titel" }],
        },
      ],
    };
    expect(bodyTextFromDocJSON(json)).toBe("Wort\nTitel");
  });

  it("BLOCK_ALIGNS deckt die vier Ausrichtungen der Toolbar ab", () => {
    expect([...BLOCK_ALIGNS]).toEqual(["left", "center", "right", "justify"]);
  });
});

describe("removeMarkCommand (Task 4.2)", () => {
  /** Dokument mit einem Wort „Farbe", das den textColor-Mark trägt. */
  function coloredState(): EditorState {
    return stateFromJSON({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Farbe",
              marks: [{ type: "textColor", attrs: { color: "#ff0000" } }],
            },
          ],
        },
      ],
    });
  }

  it("entfernt den Mark aus der gesamten Selektion, erhält den Text", () => {
    const state = selectRange(coloredState(), 1, 6);
    const next = applyCommand(state, removeMarkCommand(noteSchema.marks.textColor));
    const json = next.doc.toJSON() as {
      content: { content: { text?: string; marks?: unknown[] }[] }[];
    };
    const para = json.content[0].content[0];
    expect(para.text).toBe("Farbe");
    expect(para.marks ?? []).toHaveLength(0);
  });

  it("Teilauswahl: nur der gewählte Abschnitt verliert den Mark", () => {
    // „Farbe": die letzten beiden Zeichen („be") auswählen.
    const state = selectRange(coloredState(), 4, 6);
    const next = applyCommand(state, removeMarkCommand(noteSchema.marks.textColor));
    const json = next.doc.toJSON() as {
      content: { content: { text?: string; marks?: { type: string }[] }[] }[];
    };
    const nodes = json.content[0].content;
    expect(nodes).toHaveLength(2);
    expect(nodes[0].text).toBe("Far");
    expect(nodes[0].marks?.[0].type).toBe("textColor");
    expect(nodes[1].text).toBe("be");
    expect(nodes[1].marks ?? []).toHaveLength(0);
  });

  it("lässt andere Mark-Typen unberührt", () => {
    const state = stateFromJSON({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "X",
              marks: [
                { type: "strong" },
                { type: "textColor", attrs: { color: "red" } },
              ],
            },
          ],
        },
      ],
    });
    const next = applyCommand(
      selectRange(state, 1, 2),
      removeMarkCommand(noteSchema.marks.textColor),
    );
    const json = next.doc.toJSON() as {
      content: { content: { marks?: { type: string }[] }[] }[];
    };
    expect(json.content[0].content[0].marks?.map((m) => m.type)).toEqual(["strong"]);
  });

  it("wirkt über mehrere Absätze", () => {
    const link = (href: string) => ({ type: "link", attrs: { href, title: null } });
    const state = stateFromJSON({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Eins", marks: [link("https://a.de")] }] },
        { type: "paragraph", content: [{ type: "text", text: "Zwei", marks: [link("https://b.de")] }] },
      ],
    });
    // „Eins" liegt bei 1–5, „Zwei" bei 7–11; Selektion deckt beide Texte.
    const next = applyCommand(
      selectRange(state, 1, 11),
      removeMarkCommand(noteSchema.marks.link),
    );
    const json = next.doc.toJSON() as { content: { content: { marks?: unknown[] }[] }[] };
    for (const para of json.content) expect(para.content[0].marks ?? []).toHaveLength(0);
    expect(next.doc.textBetween(0, next.doc.content.size, "\n")).toBe("Eins\nZwei");
  });

  it("kollabierte Selektion: bereinigt nur die storedMarks", () => {
    const base = coloredState();
    // Ohne gespeicherte Marker: No-op.
    expect(tryCommand(base, removeMarkCommand(noteSchema.marks.textColor)).ok).toBe(false);
    const mark = noteSchema.marks.textColor.create({ color: "#ff0000" });
    const withStored = EditorState.create({
      doc: base.doc,
      schema: noteSchema,
      storedMarks: [mark],
    });
    const next = applyCommand(withStored, removeMarkCommand(noteSchema.marks.textColor));
    expect(next.storedMarks ?? []).toHaveLength(0);
    // Bestehender Text bleibt unverändert.
    expect(next.doc.eq(base.doc)).toBe(true);
  });

  it("ohne Mark im Bereich: No-op", () => {
    const state = stateFromJSON(docJSONFromText("Text"));
    const { ok, state: next } = tryCommand(
      selectRange(state, 1, 5),
      removeMarkCommand(noteSchema.marks.textColor),
    );
    expect(ok).toBe(false);
    expect(next.doc.eq(state.doc)).toBe(true);
  });
});