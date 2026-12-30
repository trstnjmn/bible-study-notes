/**
 * Globaler Lese-Zustand (Task 8.1/8.4, OpenSpec bible-reader).
 *
 * Ein einziger Store für die aktive Bibelstelle — genutzt vom Inline-
 * Klick im Editor („Quelle: Notiz") und aus dem Bibel-Bereich
 („Quelle: Area"). Die Lesefläche (Seitenleiste/Popup) rendert aus
 * diesem Zustand; Layout-Wechsel berechnen nur die Platzierung neu,
 * schließen die Fläche nie und verlieren keinen Editor-Zustand.
 *
 * Modul-Pattern wie state.svelte.ts: ein `$state`-Objekt, dessen
 * Eigenschaften mutiert werden (exportierte Runes dürfen nie neu
 * zugewiesen werden).
 */
import type { ReferenceBody } from "./referenceEngine";
import { book as bookInfo, formatReference } from "./referenceEngine";
import { settings } from "./settings.svelte";
import { currentLayout, isMobile, type Layout } from "./layout.svelte";

/** Aktive Bibelstelle: Buch + Kapitel + Vers-Spanne (null = Kapitel-only). */
export interface ReadingRef {
  book: number;
  chapter: number;
  from: number | null;
  to: number | null;
}

/** Woher die geöffnete Stelle kommt (beeinflusst Kicker/Chips). */
export type ReadingSource = "note" | "area";

/** Eine Referenzliste der offenen Notiz (Chips „1 von 2 Bibelstellen"). */
export interface NoteRefEntry {
  book: number;
  body: ReferenceBody;
}

/**
 * Lesefläche-Arten. `topsheet` (mobile-polish-einschub Decision 1): der
 * Einschub von oben, auf dem Handy erzwungen und auf dem Tablet der
 * Geräte-Default. `sidesheet` bleibt als Rendering-Art erhalten, wird von
 * der Matrix aber nicht mehr gewählt (Handy → topsheet, Desktop-Compact →
 * eingebettete Seitenleiste).
 */
export type ReaderSurfaceKind = "sidebar" | "popup" | "sidesheet" | "topsheet";

export const reading = $state({
  /** Flach offen (Surface sichtbar). */
  open: false,
  source: "note" as ReadingSource,
  reference: null as ReadingRef | null,
  /** Kompletter Körper der aktiven Stelle (für „Vers-Text als Zitat"). */
  body: null as ReferenceBody | null,
  /** Referenzen der offenen Notiz, in Text-Reihenfolge. */
  noteRefs: [] as NoteRefEntry[],
  /** Index der aktiven Stelle in noteRefs (-1 = aus dem Bibel-Bereich). */
  noteRefIndex: -1,
  /**
   * Gemessene Höhe des offenen Top-Sheets (mobile-polish-einschub 2.2):
   * der Notizbereich schiebt sich daruber nach unten, statt vom Sheet
   * verdeckt zu werden. 0, solange kein Top-Sheet misst.
   */
  topsheetHeight: 0,
});

/** Die formatierte Aktiv-Referenz (Kurz/Lang nach Einstellung). */
export function activeRefLabel(): string {
  const ref = reading.reference;
  if (!ref) return "";
  const body: ReferenceBody = {
    chapter: ref.chapter,
    chapterEnd: ref.chapter,
    verseSegments:
      ref.from !== null && ref.to !== null ? [[ref.from, ref.to]] : null,
  };
  return formatReference(ref.book, body, settings.referenceFormat) ?? "";
}

/** Notiz-Referenz-Position als Text („1 von 2 Bibelstellen"). */
export function noteRefPositionLabel(): string | null {
  if (reading.noteRefIndex < 0 || reading.noteRefs.length === 0) return null;
  const n = reading.noteRefs.length;
  const i = reading.noteRefIndex + 1;
  return n === 1 ? "1 Bibelstelle" : `${i} von ${n} Bibelstellen`;
}

/** Referenz öffnen (erschafft oder ersetzt den Zustand). */
export function openReference(
  ref: ReadingRef,
  opts: {
    source: ReadingSource;
    body?: ReferenceBody | null;
    noteRefs?: NoteRefEntry[];
    noteRefIndex?: number;
  },
): void {
  reading.open = true;
  reading.source = opts.source;
  reading.reference = ref;
  reading.body = opts.body ?? null;
  reading.noteRefs = opts.noteRefs ?? [];
  reading.noteRefIndex = opts.noteRefIndex ?? -1;
}

/** Surface schließen (Escape, Klick außen, Close-Kontrolle). */
export function closeReader(): void {
  reading.open = false;
  // Top-Sheet-Offset sofort zurücknehmen — auch wenn die Surface durch einen
  // Area-Wechsel clean unmountet, ohne den Mess-Effekt laufen zu lassen.
  reading.topsheetHeight = 0;
}

/** Referenzliste der Notiz aktualisieren (ohne offenes Surface). */
export function setNoteRefs(
  refs: NoteRefEntry[],
  activeIndex = -1,
): void {
  reading.noteRefs = refs;
  if (reading.open) reading.noteRefIndex = activeIndex;
}

/** Zu einer Chip-Position der Notiz-Referenzen wechseln. */
export function goToNoteRef(index: number): void {
  const entry = reading.noteRefs[index];
  if (!entry) return;
  const seg = entry.body.verseSegments?.[0];
  openReference(
    {
      book: entry.book,
      chapter: entry.body.chapter,
      from: seg ? seg[0] : null,
      to: seg ? seg[1] : null,
    },
    {
      source: reading.source,
      body: entry.body,
      noteRefs: reading.noteRefs,
      noteRefIndex: index,
    },
  );
}

function chapterBounds(book: number): { min: number; max: number } {
  const info = bookInfo(book);
  return { min: 1, max: info?.chapters ?? 1 };
}

/**Vor/heriges/nächstes Kapitel; verschiebt auch Vers-Fokus auf Vers 1. */
export function goToChapter(chapter: number, verse?: number | null): void {
  const ref = reading.reference;
  if (!ref) return;
  const bounds = chapterBounds(ref.book);
  const clamped = Math.min(Math.max(chapter, bounds.min), bounds.max);
  const v = verse ?? 1;
  reading.reference = {
    book: ref.book,
    chapter: clamped,
    from: v,
    to: v,
  };
  // Kapitel-Wechsel beendet den Vers-Bereich der alten Stelle.
  reading.body = { chapter: clamped, chapterEnd: clamped, verseSegments: null };
}

export function nextChapter(): void {
  const ref = reading.reference;
  if (!ref) return;
  goToChapter(ref.chapter + 1);
}

export function prevChapter(): void {
  const ref = reading.reference;
  if (!ref) return;
  goToChapter(ref.chapter - 1);
}

/** Vorwärts-/Rückwärts-Flaggen für die Nav-Pfeile (Grenzen deaktiviert). */
export function chapterNavBounds(): {
  hasPrev: boolean;
  hasNext: boolean;
} {
  const ref = reading.reference;
  if (!ref) return { hasPrev: false, hasNext: false };
  const bounds = chapterBounds(ref.book);
  return {
    hasPrev: ref.chapter > bounds.min,
    hasNext: ref.chapter < bounds.max,
  };
}

/**
 * Welche Lesefläche gilt für `settings.readerOpenIn` auf diesem Gerät?
 * (mobile-polish-einschub Decision 1; die UI-Option „Automatisch“ entfällt,
 * `auto` bleibt als Legacy-Persistenzwert gültig.)
 *
 * - Desktop: `sidebar`/`popup` wie gespeichert; `auto` (Legacy) und ein
 *   gespeichertes `topsheet` fallen auf die Seitenleiste zurück — kein
 *   layoutabhängiges Popup mehr, auch nicht im schmalen Fenster.
 * - Android-Handy (`isMobile()` + Einzelpane-Breite): der Einschub oben ist
 *   erzwungen, jede gespeicherte Wahl wird ignoriert. Im Querformat ist ein
 *   Handy nicht von einem Tablet unterscheidbar; `auto` führt dort über den
 *   Tablet-Pfad ohnehin zum Einschub oben.
 * - Android-Tablet: `auto`/`topsheet` → Einschub oben (Geräte-Default),
 *   `sidebar`/`popup` wie gespeichert.
 */
export function readerSurfaceFor(layout: Layout = currentLayout()): ReaderSurfaceKind {
  const mode = settings.readerOpenIn;
  if (!isMobile()) {
    return mode === "popup" ? "popup" : "sidebar";
  }
  if (layout === "compact") return "topsheet";
  if (mode === "sidebar") return "sidebar";
  if (mode === "popup") return "popup";
  return "topsheet";
}

/** Breite der Seitenleiste in px — begrenzt, damit der Editor bleibt. */
export function readerSidebarWidthPx(): number {
  // Mindestens 240 px, höchstens 35 % des Viewports (Editor-Mindestbreite).
  const vw = typeof window !== "undefined" ? window.innerWidth : 1440;
  const cap = Math.max(240, Math.round(vw * 0.35));
  return Math.min(Math.max(settings.readerSidebarWidth, 240), cap);
}