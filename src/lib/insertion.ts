/**
 * Gemeinsamer Einfüge-Service für Bibelstellen (Task 7.5).
 *
 * Einziger Einstieg, um Referenzen in Notizen einzufügen — genutzt vom
 * Referenz-Picker (7.8/7.9), der Toolbar-Schaltfläche „Bibelstelle einfügen"
 * und ab Task 8.2 von Lesefläche und Bibel-Bereich. Verhalten gemäß Spec
 * bible-lookup:
 *
 * - Die formatierte Referenz (Kurz/Lang nach `Referenz-Format`) wird immer
 *   eingefügt; beim Picker ersetzt sie nur das getippte Trigger-Fragment.
 * - Ein `bibleQuote`-Knoten entsteht nur, wenn `Standard beim Einfügen`
 *   (`Stelle + Zitat`) oder die Picker-Checkbox „Vers-Text als Zitat einfügen"
 *   es verlangen; `Jedes Mal fragen` fragt über `askQuote`.
 * - Der Zitattext kommt ausschließlich aus der lokal importierten NWT; fehlt
 *   sie, wird nur die Referenz eingefügt und `missingNwt` gesetzt (die UI
 *   zeigt dann die Import-Aufforderung).
 * - Der Zitat-Stil (`Zitat-Stil`: Zitatblock/Kursiv/Eigener Absatz) landet
 *   als `style`-Attribut am Knoten.
 */
import type { EditorState, Transaction } from "prosemirror-state";
import { TextSelection } from "prosemirror-state";
import { bibleVerseText, referencesFormat } from "./api";
import type { ReferenceBody } from "./referenceEngine";
import { settings } from "./settings.svelte";
import { appStatus } from "./status.svelte";

/** Zu einfügende Referenz (Buchnummer + Körper aus dem Picker/Parser). */
export interface ReferenceTarget {
  book: number;
  body: ReferenceBody;
}

/** Auswahl, die der Referenz-Picker bei Bestätigung meldet (7.8/7.9). */
export interface PickerSelection extends ReferenceTarget {
  /** Picker-Checkbox: true = Zitat erzwingen, false = verhindern,
   * null = `Standard beim Einfügen` (/„Jedes Mal fragen") anwenden. */
  quoteOverride: boolean | null;
}

/** Optionale Abhängigkeiten (Tests injizieren Stubs). */
export interface InsertionDeps {
  /** NWT importiert? Standard: `appStatus.hasBible`. */
  hasNwt?: () => Promise<boolean>;
  /** Vers-Text einer Spanne. Standard: Tauri `bible_verse_text` (Browser: null). */
  loadVerseText?: (
    book: number,
    chapter: number,
    from: number,
    to: number,
  ) => Promise<string | null>;
}

export interface InsertionOptions extends InsertionDeps {
  /**
   * Zu ersetzendes Trigger-Fragment (ProseMirror-Positionen, z. B. das
   * getippte „Johaness 3"). Ausgelassen/null: an der Selektion einfügen.
   */
  trigger?: { from: number; to: number } | null;
  /**
   * Picker-Checkbox „Vers-Text als Zitat einfügen": `true` erzwingt den
   * Zitat, `false` verhindert ihn; `undefined`/`null` folgt
   * `Standard beim Einfügen`.
   */
  quoteOverride?: boolean | null;
  /** „Jedes Mal fragen": Rückfrage der UI (true = Zitat gewünscht). */
  askQuote?: () => Promise<boolean>;
}

export interface InsertionResult {
  /** True, wenn die Referenz eingefügt wurde. */
  ok: boolean;
  /** True, wenn tatsächlich ein `bibleQuote`-Knoten eingefügt wurde. */
  quoteIncluded: boolean;
  /** True, wenn ein Zitat gewünscht war, die NWT aber fehlt (Import-Prompt). */
  missingNwt: boolean;
  /** True, wenn „Jedes Mal fragen" abgebrochen wurde (nur Referenz). */
  askedAndDeclined?: boolean;
  /** Die eingefügte, formatierte Referenz ohne Trennzeichen. */
  formatted?: string;
  /** Tatsächlich eingefügter Text inklusive konfiguriertem Trennzeichen. */
  insertedText?: string;
}

/** Formatiert eine Referenz nach `Referenz-Format` (Kurz/Lang). */
export async function formatReferenceText(
  target: ReferenceTarget,
): Promise<string> {
  const [text] = await referencesFormat([target], settings.referenceFormat);
  return text ?? "";
}

/** Anzahl Verse eines Körpers (0 bei Kapitel-only — Platzhalter wie Rust). */
export function verseCountOf(body: ReferenceBody): number {
  if (!body.verseSegments) return 0;
  let n = 0;
  for (const [a, b] of body.verseSegments) n += b - a + 1;
  return n;
}

/**
 * Sammelt den Zitattext über alle erfassten Kapitel/Bereiche.
 * Kapitel-only (keine Vers-Segmente) = ganzer Kapitel-Text (Spec:
 * „recognizes the whole chapter"). Reihenfolge: Lesereihenfolge.
 */
async function collectQuoteText(
  target: ReferenceTarget,
  load: NonNullable<InsertionDeps["loadVerseText"]>,
): Promise<string | null> {
  const { book, body } = target;
  const parts: string[] = [];
  for (let ch = body.chapter; ch <= body.chapterEnd; ch++) {
    if (body.verseSegments) {
      // Vers-Segmente gehören zum ersten Kapitel (Parser-Semantik).
      if (ch !== body.chapter) continue;
      for (const [a, b] of body.verseSegments) {
        const t = await load(book, ch, a, b);
        if (t) parts.push(t);
      }
    } else {
      const t = await load(book, ch, 1, 65535);
      if (t) parts.push(t);
    }
  }
  return parts.length > 0 ? parts.join(" ") : null;
}

/**
 * Fügt die Referenz ein (und optional den Zitat-Knoten) in einem einzigen
 * Transaction-Schritt ein. `dispatch` erhält genau eine Transaction.
 */
export async function insertReference(
  state: EditorState,
  dispatch: (tr: Transaction) => void,
  target: ReferenceTarget,
  options: InsertionOptions = {},
): Promise<InsertionResult> {
  const schema = state.schema;
  const quoteType = schema.nodes.bibleQuote;
  const paraType = schema.nodes.paragraph;
  const formatted = await formatReferenceText(target);
  if (!formatted) {
    return { ok: false, quoteIncluded: false, missingNwt: false };
  }

  // 1) Zitat-Entscheidung: Checkbox > „Jedes Mal fragen" > Standard.
  let wantQuote: boolean;
  let askedAndDeclined = false;
  if (options.quoteOverride === true || options.quoteOverride === false) {
    wantQuote = options.quoteOverride;
  } else if (settings.insertDefault === "ask") {
    wantQuote = options.askQuote ? await options.askQuote() : false;
    askedAndDeclined = !wantQuote;
  } else {
    wantQuote = settings.insertDefault === "reference_quote";
  }

  // 2) Zitattext nur aus der lokalen NWT.
  let quoteText: string | null = null;
  let missingNwt = false;
  const hasNwt = options.hasNwt ?? (async () => appStatus.hasBible);
  const load = options.loadVerseText ?? bibleVerseText;
  if (wantQuote) {
    if (await hasNwt()) {
      quoteText = await collectQuoteText(target, load);
    }
    if (!quoteText) missingNwt = true;
  }

  // 3) Transaction: Referentext + konfiguriertes Trennzeichen an die
  //    Selektion/das Trigger-Fragment. Nur beim Standard-Leerzeichen wird
  //    ein bereits folgendes Whitespace nicht verdoppelt.
  const rawSuffix = settings.insertSuffix;
  const suffix =
    typeof rawSuffix === "string" && rawSuffix.length >= 1 && rawSuffix.length <= 8
      ? rawSuffix
      : " ";
  const insertionPos = options.trigger
    ? options.trigger.to
    : state.selection.to;
  let nextChar = "";
  try {
    nextChar = state.doc.textBetween(
      Math.min(insertionPos, state.doc.content.size),
      Math.min(insertionPos + 1, state.doc.content.size),
      "",
      "\ufffc",
    );
  } catch {
    nextChar = "";
  }
  const skipSpace =
    suffix === " " && nextChar.length > 0 && /\s/.test(nextChar);
  const insertedText = formatted + (skipSpace ? "" : suffix);
  let tr: Transaction = state.tr;
  let afterPos: number;
  if (options.trigger) {
    tr = tr.replaceRangeWith(
      options.trigger.from,
      options.trigger.to,
      schema.text(insertedText),
    );
    afterPos = tr.mapping.map(options.trigger.to);
  } else if (!state.selection.empty) {
    tr = tr.replaceSelectionWith(schema.text(insertedText));
    afterPos = tr.mapping.map(state.selection.to);
  } else {
    tr = tr.insertText(insertedText);
    afterPos = tr.selection.from;
  }

  // 4) Optional: bibleQuote-Knoten + leerer Folgeabsatz (Cursor darin).
  let quoteIncluded = false;
  if (quoteText && quoteType && paraType) {
    const quote = quoteType.create(
      {
        reference: formatted,
        translation: "NWT",
        style: settings.quoteStyle,
      },
      [paraType.create(null, [schema.text(quoteText)])],
    );
    tr.replaceRangeWith(afterPos, afterPos, quote);
    let quotePos = -1;
    tr.doc.descendants((node, pos) => {
      if (node === quote) {
        quotePos = pos;
        return false;
      }
      return true;
    });
    if (quotePos >= 0) {
      const afterQuote = quotePos + quote.nodeSize;
      tr.insert(afterQuote, paraType.create());
      tr.setSelection(TextSelection.create(tr.doc, afterQuote + 1));
    }
    quoteIncluded = true;
  }

  dispatch(tr);
  return {
    ok: true,
    quoteIncluded,
    missingNwt,
    askedAndDeclined,
    formatted,
    insertedText,
  };
}