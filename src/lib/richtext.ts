/**
 * Rich-Text-Dokumentmodell für Notizen (Task-Gruppe 6, Erweiterungen 4.1).
 *
 * ProseMirror-Schema mit den für Notizen nötigen Knoten (Absatz, Überschrift,
 * Zitat, Aufzählungen) plus eigenen Erweiterungen:
 *
 * - `bibleQuote`: strukturierter Zitatblock mit Bibelstelle, Übersetzung
 *   (fester Standard „NWT“) und Stil. Die Beschriftung (Caption) wird aus den
 *   Attributen gerendert und ist damit nicht als Text editierbar — sie kann
 *   beim Bearbeiten des Zitattexts nicht zerfallen (Task 6.4).
 * - `underline`: Unterstreichung als Mark (Basic-Schema kennt nur stark/kursiv).
 * - `link`: Internet-Link als Mark (aus dem Basic-Schema).
 * - `textColor`/`textBackground`/`textSize`: Farbe, Hintergrund und Größe als
 *   Inline-Style-Marks (Task 4.1) — additive Erweiterung, alte `body_json`
 *   bleiben ohne attrs/marks gültig (Defaults).
 * - Absatz/Überschrift tragen `align` (Standard „left") und `indent`
 *   (Standard 0) als Attribute; gerendert als Inline-Style, geparst aus dem
 *   Inline-Style (Einfügen/Import).
 *
 * `bodyTextFromDocJSON` flacht Dokumente deterministisch zu Klartext für den
 * Suchindex ab — 1:1 compatible zur Rust-Extraktion in `src-tauri/src/notes.rs`
 * (`extract_body_text`), damit In-Memory-Backend und Tauri-Kern gleich suchen.
 * Marks und Block-Attribute ändern die Extraktion nicht (Spiegel bleibt gültig).
 */
import {
  Schema,
  type NodeSpec,
  type MarkSpec,
  type Mark,
  type MarkType,
  type Node as PMNode,
  type DOMOutputSpec,
} from "prosemirror-model";
import { schema as basicSchema } from "prosemirror-schema-basic";
import { addListNodes, wrapRangeInList } from "prosemirror-schema-list";
import { liftTarget } from "prosemirror-transform";
import {
  TextSelection,
  type EditorState,
  type Command,
} from "prosemirror-state";

/** Minimalistische DOC-JSON-Form (ProseMirror `doc.toJSON()`). */
export interface DocJSON {
  type: "doc";
  content?: unknown[];
}

/** Unterstreichung als Mark (das Basic-Schema kennt nur strong/em/link). */
const underlineMark: MarkSpec = {
  parseDOM: [
    { tag: "u" },
    { style: "text-decoration=underline" },
    { style: "text-decoration-line=underline" },
  ],
  toDOM() {
    return ["u", 0];
  },
};

// ---------------------------------------------------------------------------
// Block-Attribute `align`/`indent` und Style-Marks (Task 4.1)
// ---------------------------------------------------------------------------

/** Erlaubte Ausrichtungen für das `align`-Attribut (Absatz/Überschrift). */
export const BLOCK_ALIGNS = ["left", "center", "right", "justify"] as const;
export type BlockAlign = (typeof BLOCK_ALIGNS)[number];

/** Ein Einrückungslevel in px (`margin-left`) — Level 1…9. */
export const INDENT_PX = 24;
/** Obergrenze für `indent` (Clamp in `indentCommand` und im Parsing). */
export const MAX_INDENT = 9;

/** Attr-Spec mit Validierung (wirft, damit PM `ValidationError` meldet). */
const alignAttr = {
  default: "left",
  validate: (value: unknown) => {
    if (!(BLOCK_ALIGNS as readonly string[]).includes(value as string)) {
      throw new RangeError(`Unbekannte Ausrichtung: ${String(value)}`);
    }
  },
};
const indentAttr = {
  default: 0,
  validate: (value: unknown) => {
    if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > MAX_INDENT) {
      throw new RangeError(`Ungültige Einrückung: ${String(value)}`);
    }
  },
};

/**
 * Liest `align`/`indent` aus dem Inline-Style eines DOM-Blocks (Einfügen/
 * Import). Unbekannte oder unpassende Werte fehlen im Ergebnis — das Schema
 * füllt dann die Defaults. Nur px-Zahlen werden als Einrückung anerkannt.
 */
function blockStyleAttrs(dom: HTMLElement): Record<string, unknown> {
  const attrs: Record<string, unknown> = {};
  const style = dom?.style;
  if (!style) return attrs;
  const align = style.textAlign;
  if (align === "center" || align === "right" || align === "justify") {
    attrs.align = align;
  }
  const margin = /^(\d+(?:\.\d+)?)px$/.exec((style.marginLeft || "").trim());
  if (margin) {
    const level = Math.min(Math.round(Number(margin[1]) / INDENT_PX), MAX_INDENT);
    if (level > 0) attrs.indent = level;
  }
  return attrs;
}

/** Inline-Style für Absatz/Überschrift — nur bei Abweichung vom Standard. */
function blockStyleAttr(node: PMNode): string | undefined {
  const parts: string[] = [];
  const align = node.attrs.align as string;
  if (align && align !== "left") parts.push(`text-align: ${align}`);
  const indent = node.attrs.indent as number;
  if (indent > 0) parts.push(`margin-left: ${indent * INDENT_PX}px`);
  return parts.length > 0 ? parts.join("; ") : undefined;
}

/** DOM-Spec für einen Textblock mit optionalem Inline-Style. */
function blockDOM(node: PMNode, tag: string): DOMOutputSpec {
  const style = blockStyleAttr(node);
  return style ? [tag, { style }, 0] : [tag, 0];
}

/** Absatz mit Ausrichtung/Einrückung als Attribute (Standard: links, 0). */
const paragraphNode: NodeSpec = {
  content: "inline*",
  group: "block",
  attrs: { align: alignAttr, indent: indentAttr },
  parseDOM: [{ tag: "p", getAttrs: (dom: HTMLElement) => blockStyleAttrs(dom) }],
  toDOM: (node) => blockDOM(node, "p"),
};

/** Überschrift (Stufe 1–6) mit denselben Block-Attributen wie der Absatz. */
const headingNode: NodeSpec = {
  content: "inline*",
  group: "block",
  attrs: { level: { default: 1 }, align: alignAttr, indent: indentAttr },
  parseDOM: [
    { tag: "h1", getAttrs: (dom: HTMLElement) => ({ level: 1, ...blockStyleAttrs(dom) }) },
    { tag: "h2", getAttrs: (dom: HTMLElement) => ({ level: 2, ...blockStyleAttrs(dom) }) },
    { tag: "h3", getAttrs: (dom: HTMLElement) => ({ level: 3, ...blockStyleAttrs(dom) }) },
    { tag: "h4", getAttrs: (dom: HTMLElement) => ({ level: 4, ...blockStyleAttrs(dom) }) },
    { tag: "h5", getAttrs: (dom: HTMLElement) => ({ level: 5, ...blockStyleAttrs(dom) }) },
    { tag: "h6", getAttrs: (dom: HTMLElement) => ({ level: 6, ...blockStyleAttrs(dom) }) },
  ],
  toDOM: (node) => blockDOM(node, `h${node.attrs.level as number}`),
};

/**
 * Konservative CSS-Farbwerte: Hex (#rgb…#rrggbbaa), rgb()/rgba() oder ein
 * benannter Farbname. Alles andere (inkl. `;`/`url()`-Mischformen) wird beim
 * Parsing verworfen — die Toolbar setzt ohnehin nur Hex-Werte.
 */
const COLOR_RE = /^#(?:[0-9a-fA-F]{3,8})$|^rgba?\(\s*[\d\s.,%]+\s*\)$|^[a-zA-Z]{3,32}$/;

/** Nur ganzzahlige px-Werte im Bereich 8–96 px als Schriftgröße akzeptieren. */
function parseSizePx(value: string): number | null {
  const m = /^(\d{1,3})px$/.exec(value.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 8 && n <= 96 ? n : null;
}

/** Textfarbe als Inline-Style-Mark (Task 4.1). */
const textColorMark: MarkSpec = {
  attrs: { color: {} },
  parseDOM: [
    {
      style: "color",
      getAttrs: (value: string) => {
        const color = value.trim();
        return COLOR_RE.test(color) ? { color } : false;
      },
    },
  ],
  toDOM: (node) => ["span", { style: `color: ${node.attrs.color as string}` }, 0],
};

/** Text-Hintergrundfarbe als Inline-Style-Mark (Task 4.1). */
const textBackgroundMark: MarkSpec = {
  attrs: { color: {} },
  parseDOM: [
    {
      // `background` (Shorthand) setzt im Browser/jsdom `background-color`
      // mit derselben Normalisierung — eine Regel genügt.
      style: "background-color",
      getAttrs: (value: string) => {
        const color = value.trim();
        return COLOR_RE.test(color) ? { color } : false;
      },
    },
  ],
  toDOM: (node) => ["span", { style: `background-color: ${node.attrs.color as string}` }, 0],
};

/** Schriftgröße (px) als Inline-Style-Mark (Task 4.1). */
const textSizeMark: MarkSpec = {
  attrs: { size: {} },
  parseDOM: [
    {
      style: "font-size",
      getAttrs: (value: string) => {
        const size = parseSizePx(value);
        return size === null ? false : { size };
      },
    },
  ],
  toDOM: (node) => ["span", { style: `font-size: ${node.attrs.size as number}px` }, 0],
};

/**
 * Structured `bibleQuote`-Knoten: Caption (Bibelstelle · Übersetzung) wird aus
 * den Attributen gerendert, der Inhalt ist ein editierbarer Absatz.
 * `parseDOM` verlangt `data-quote-reference`, damit ein normales Zitat-
 * blockquote (Aufgaben-Toolbar „„ ““) nicht verwechselt wird.
 */
const bibleQuoteNode: NodeSpec = {
  group: "block",
  attrs: {
    reference: { default: "" },
    translation: { default: "NWT" },
    style: { default: "block" },
  },
  content: "paragraph+",
  parseDOM: [
    {
      tag: "blockquote[data-quote-reference]",
      contentElement: ".quote-content",
      getAttrs(dom) {
        const el = dom as HTMLElement;
        return {
          reference: el.getAttribute("data-quote-reference") ?? "",
          translation: el.getAttribute("data-quote-translation") || "NWT",
          style: el.getAttribute("data-quote-style") || "block",
        };
      },
    },
  ],
  toDOM(node) {
    const reference = (node.attrs.reference as string) || "Neue Bibelstelle";
    // Zitat-Stil (Task 7.5): „Zitatblock“ (Standard), „Kursiv“, „Eigener
    // Absatz“ —Caption (Referenz · Übersetzung) bleibt in allen Stilen
    // erhalten, damit der Zitattext immer mit seiner Referenz verknüpft ist.
    const style = (node.attrs.style as string) || "block";
    const styleClass =
      style === "italic" ? "quote-italic" : style === "paragraph" ? "quote-paragraph" : "quote-block";
    return [
      "blockquote",
      {
        class: styleClass,
        "data-quote-reference": reference,
        "data-quote-translation": node.attrs.translation as string,
        "data-quote-style": style,
      },
      // Caption + Content-Loch (0): der editierbare Zitattext folgt darunter.
      // Das Loch muss Einzelkind seines Parent-Knotens sein (renderSpec),
      // deshalb liegt es im eigenen .quote-content-Wrapper.
      [
        "div",
        { class: "quote-ref" },
        `${reference} · ${node.attrs.translation}`,
        [
          "button",
          {
            type: "button",
            class: "quote-remove",
            "data-quote-remove": "",
            "contenteditable": "false",
            "aria-label": "Zitat entfernen",
            "title": "Zitat entfernen",
          },
          "Zitat entfernen",
        ],
      ],
      ["div", { class: "quote-content" }, 0],
    ];
  },
};

/**
 * Notiz-Schema: Basic-Knoten (Absatz, Überschrift, Zitat, hr …) + Listen +
 * `bibleQuote` (direkt vor `blockquote`, damit dessen `parseDOM`-Regel mit
 * `data-quote-reference` Vorrang hat) + `underline`-Mark. Absatz/Überschrift
 * tragen `align`/`indent` (Task 4.1); dazu die Style-Marks `textColor`,
 * `textBackground` und `textSize`.
 */
function buildSchema(): Schema {
  // Listen-Knoten mit itemContent "paragraph block*" und Gruppe "block" —
  // passt zur doc-Content-Expression "block+" des Basic-Schemas.
  const withLists = addListNodes(basicSchema.spec.nodes, "paragraph block*", "block");
  const source = withLists.toObject();
  const nodes: Record<string, NodeSpec> = {};
  for (const name of Object.keys(source)) {
    // `bibleQuote` muss VOR `blockquote` stehen: seine parseDOM-Regel
    // (mit `data-quote-reference`) wird sonst von der generischen
    // blockquote-Regel überstimmt und die Caption-Attribute gingen verloren.
    if (name === "blockquote") nodes.bibleQuote = bibleQuoteNode;
    nodes[name] = source[name];
  }
  // Block-Attribute `align`/`indent` (Task 4.1): paragraph/heading-Specs
  // ersetzen die Basic-Versionen (Listen verweisen nur auf den Typ-Namen).
  nodes.paragraph = paragraphNode;
  nodes.heading = headingNode;
  const marks: Record<string, MarkSpec> = basicSchema.spec.marks.toObject();
  marks.underline = underlineMark;
  marks.textColor = textColorMark;
  marks.textBackground = textBackgroundMark;
  marks.textSize = textSizeMark;
  return new Schema({ nodes, marks });
}

export const noteSchema: Schema = buildSchema();

/** Leeres Dokument (ein leerer Absatz — wie `EditorState.create` ohne Doc). */
export function emptyDocJSON(): DocJSON {
  return { type: "doc", content: [{ type: "paragraph" }] };
}

/**
 * Klartext → Dokument-JSON: eine Zeile wird ein Absatz. Wird für imported/
 * eingefügte Textinhalte und für Entwürfe ohne Rich-Text-Historie genutzt.
 */
export function docJSONFromText(text: string): DocJSON {
  if (!text) return emptyDocJSON();
  const content = text.split("\n").map((line) =>
    line
      ? { type: "paragraph", content: [{ type: "text", text: line }] }
      : { type: "paragraph" },
  );
  return { type: "doc", content };
}

/** Wahr, wenn `v` eine ProseMirror-Doc-JSON ist (nicht Klartext-Fallback). */
export function isRichDocJSON(v: unknown): v is DocJSON {
  return typeof v === "object" && v !== null && (v as { type?: unknown }).type === "doc";
}

/**
 * Dokument-JSON → Klartext für den Suchindex. Spiegelt die Rust-Extraktion
 * (`extract_body_text`/`walk_text` in src-tauri/src/notes.rs): Absatz-,
 * Überschrift- und bibleQuote-Knoten erzeugen trennende Zeilenumbrüche,
 * Textknoten liefern ihren Text; unbekannte Knoten liefern keinen Text.
 */
export function bodyTextFromDocJSON(json: unknown): string {
  const out: string[] = [];
  walk(json);
  return out.join("");

  function lastChar(): string {
    return out.length > 0 ? out[out.length - 1] : "";
  }

  function walk(node: unknown): void {
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    const map = node as Record<string, unknown>;
    const type = typeof map.type === "string" ? map.type : "";
    if (type === "bibleQuote" || type === "paragraph" || type === "heading") {
      if (out.length > 0 && lastChar() !== "\n") out.push("\n");
    }
    if (Array.isArray(map.content)) walk(map.content);
    if ((type === "text" || type === "bibleQuote") && typeof map.text === "string") {
      out.push(map.text);
    }
  }
}

/** Zitat-Stile des `bibleQuote`-Knotens (Einstellung „Zitat-Stil"). */
export type BibleQuoteStyle = "block" | "italic" | "paragraph";

/**
 * Command: fügt an der Selektion einen `bibleQuote`-Knoten ein (Task 6.4).
 * Der Cursor landet im Zitatabsatz; umliegenden Text ersetzt die Einfüge-
 * logik von `replaceSelectionWith` (Splits bleiben intakt).
 */
export function insertBibleQuote(
  reference: string,
  text = "",
  style: BibleQuoteStyle = "block",
): Command {
  return (state, dispatch) => {
    const quoteType = state.schema.nodes.bibleQuote;
    const paraType = state.schema.nodes.paragraph;
    if (!quoteType || !paraType) return false;
    const quote = quoteType.create(
      { reference, translation: "NWT", style },
      [paraType.create(null, text ? [state.schema.text(text)] : null)],
    );
    if (dispatch) {
      const { $to } = state.selection;
      const tr = state.tr.replaceSelectionWith(quote);
      const afterQuote = tr.mapping.map($to.pos, 1);
      // Leerer Folgeabsatz, Cursor steht darin (Issue #32).
      tr.insert(afterQuote, paraType.create());
      tr.setSelection(TextSelection.create(tr.doc, afterQuote + 1));
      dispatch(tr);
    }
    return true;
  };
}

/**
 * Command: wechselt die Listenart der Selektion (Kugel/Nummer). Befindet
 * sich die Selektion bereits in der Zielliste, wird herausgehoben.
 */
export function toggleListCommand(
  listName: "bullet_list" | "ordered_list",
): Command {
  return (state: EditorState, dispatch) => {
    const listType = state.schema.nodes[listName];
    const listItem = state.schema.nodes.list_item;
    if (!listType || !listItem) return false;
    const { $from, $to } = state.selection;
    const range = $from.blockRange($to);
    if (!range) return false;

    // In der Zielliste? Dann bis auf Doc-Ebene herausheben.
    let depth = -1;
    for (let d = $from.depth; d > 0; d--) {
      if ($from.node(d).type === listType) {
        depth = d;
        break;
      }
    }
    if (depth > 0) {
      const target = liftTarget(range);
      if (target === null || target >= depth) return false;
      if (dispatch) dispatch(state.tr.lift(range, target));
      return true;
    }
    // Nicht in einer Liste: als Liste einhängen (wrapRangeInList baut die
    // list_item-Struktur inkl. ggf. nötiger Splits korrekt auf).
    if (dispatch) {
      const tr = state.tr;
      if (!wrapRangeInList(tr, range, listType, null)) return false;
      dispatch(tr);
    }
    return true;
  };
}

/** Wahr, wenn die Selektion in einem Knoten vom Given-Typ steht. */
export function isNodeActive(state: EditorState, name: string): boolean {
  const type = state.schema.nodes[name];
  if (!type) return false;
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type === type) return true;
  }
  return false;
}

/** Überschriftenstufe der Selektion (0 = keine Überschrift). */
export function headingLevelAt(state: EditorState): number {
  const heading = state.schema.nodes.heading;
  if (!heading) return 0;
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (node.type === heading) return node.attrs.level as number;
    if (d < $from.depth && node.isBlock) break;
  }
  return 0;
}

/**
 * Command: setzt die Ausrichtung (`align`) der Selektions-Blöcke (Task 4.1).
 * Leere Selektion: der aktuelle Absatz/die aktuelle Überschrift. Erfasst
 * werden alle Textblöcke im Selektionsbereich, die ein `align`-Attribut
 * haben; unveränderte Blöcke erzeugen keine Schritte.
 */
export function setBlockAlignCommand(align: BlockAlign): Command {
  return (state, dispatch) => {
    if (!(BLOCK_ALIGNS as readonly string[]).includes(align)) return false;
    const { $from, $to } = state.selection;
    const tr = state.tr;
    let applied = 0;
    state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (!node.isTextblock) return;
      const spec = node.type.spec.attrs;
      if (!spec || !("align" in spec)) return;
      if (node.attrs.align === align) return;
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, align });
      applied++;
    });
    if (applied === 0) return false;
    if (dispatch) dispatch(tr);
    return true;
  };
}

/**
 * Command: ändert die Einrückung (`indent`) der Selektions-Blöcke um `delta`
 * Level (Task 4.1). Werte werden auf 0…`MAX_INDENT` geklemmt; bleibt alles
 * unverändert (Grenzbereich), gibt der Command false zurück.
 */
export function indentCommand(delta: number): Command {
  return (state, dispatch) => {
    if (!Number.isFinite(delta) || delta === 0) return false;
    const { $from, $to } = state.selection;
    const tr = state.tr;
    let applied = 0;
    state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (!node.isTextblock) return;
      const spec = node.type.spec.attrs;
      if (!spec || !("indent" in spec)) return;
      const current = node.attrs.indent as number;
      const next = Math.min(Math.max(current + delta, 0), MAX_INDENT);
      if (next === current) return;
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: next });
      applied++;
    });
    if (applied === 0) return false;
    if (dispatch) dispatch(tr);
    return true;
  };
}

/**
 * Ausrichtung des binnensten Blocks mit `align`-Attribut (Cursorposition).
 * Bei gemischter Selektion zählt der linke Block — wie bei den anderen
 * Toolbar-Active-Prüfungen.
 */
export function blockAlignAt(state: EditorState): BlockAlign | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    const spec = node.type.spec.attrs;
    if (spec && "align" in spec) return node.attrs.align as BlockAlign;
  }
  return null;
}

/** Einrückungslevel des binnensten Blocks mit `indent`-Attribut (0…9). */
export function blockIndentAt(state: EditorState): number | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    const spec = node.type.spec.attrs;
    if (spec && "indent" in spec) return node.attrs.indent as number;
  }
  return null;
}

/**
 * Wahr, wenn die Selektion den Mark-Typ mit dem Attribut-Wert trägt: bei
 * leerer Selektion die Marker an der Cursorposition (`storedMarks`), sonst
 * beliebige Textknoten im Bereich (wie `isMarkActive` aus prosemirror-
 * commands, aber attributgenau — für Farbe/Hintergrund/Größe).
 */
export function isMarkAttrActive(
  state: EditorState,
  markName: string,
  attrName: string,
  value: unknown,
): boolean {
  const type = state.schema.marks[markName];
  if (!type) return false;
  const { empty, $from, $to } = state.selection;
  if (empty) {
    for (const mark of $from.marks()) {
      if (mark.type === type && mark.attrs[attrName] === value) return true;
    }
    return false;
  }
  let found = false;
  state.doc.nodesBetween($from.pos, $to.pos, (node) => {
    if (found || !node.isText) return;
    for (const mark of node.marks) {
      if (mark.type === type && mark.attrs[attrName] === value) {
        found = true;
        return;
      }
    }
  });
  return found;
}

/**
 * Command: entfernt einen Mark aus dem Inhalt der Selektion (Task 4.2).
 *
 * prosemirror-commands (1.7.x) stellt kein `removeMark` bereit, daher hier
 * als eigener Command:
 * - Nichtleere Selektion: jeder Textknoten im Bereich verliert den Mark —
 *   Teilauswahlen werden dabei korrekt in gefärbte/ungefärbte Abschnitte
 *   zerlegt; andere Mark-Typen bleiben unberührt.
 * - Kollabierte Selektion: der Mark wird nur aus den `storedMarks` entfernt
 *   (betrifft die weitere Eingabe; bestehender Text bleibt unverändert).
 * Gibt es nichts zu entfernen (Mark im Bereich/-set nicht vorhanden), liefert
 * der Command `false` zurück und ändert das Dokument nicht.
 */
export function removeMarkCommand(type: MarkType): Command {
  return (state, dispatch) => {
    const { empty, $from, $to } = state.selection;
    if (empty) {
      if (!state.storedMarks?.some((m) => m.type === type)) return false;
      if (dispatch) dispatch(state.tr.removeStoredMark(type));
      return true;
    }
    const edits: Array<{ from: number; to: number; text: string; marks: Mark[] }> = [];
    state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (!node.isText || !node.marks.some((m) => m.type === type)) return;
      const text = node.text ?? "";
      const from = Math.max($from.pos, pos);
      const to = Math.min($to.pos, pos + text.length);
      if (from >= to) return;
      edits.push({
        from,
        to,
        text: text.slice(from - pos, to - pos),
        marks: node.marks.filter((m) => m.type !== type),
      });
    });
    if (edits.length === 0) return false;
    if (dispatch) {
      const tr = state.tr;
      // Rückwärts anwenden: jeder `replaceWith` verschiebt nur Positionen ab
      // seinem `from`, die Positionen der früheren Schnitte bleiben gültig.
      for (let i = edits.length - 1; i >= 0; i--) {
        const e = edits[i];
        if (!e) continue;
        tr.replaceWith(e.from, e.to, state.schema.text(e.text, e.marks));
      }
      dispatch(tr);
    }
    return true;
  };
}