import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Backend } from "./state.svelte";
import {
  BOOKS,
  booksByPrefix,
  formatReference,
  parseReferences,
  type BookInfo,
  type FormatStyle,
  type ParseResult,
  type ReferenceBody,
} from "./referenceEngine";

/**
 * Dünne, typisierte Wrapper um die Tauri-IPC-Befehle.
 * Rust validiert alle Eingaben; diese Typen spiegeln die IPC-JSON-Form
 * (Feldnamen in camelCase, wie von serde serialisiert).
 */

export type SourceKind = "manual" | "paste" | "workbook";

/** Ein nutzerdefinierter Tag (spiegelt Rust `tags::Tag`). In der App als
 *  „Kategorie" bezeichnet — technisch bleiben alle Namen tag-basiert. */
export interface Tag {
  id: string;
  name: string;
}

export interface NoteSummary {
  id: string;
  title: string;
  snippet: string;
  /** Zugordner (Kennung); null = Wurzel („Ohne Ordner“). */
  folderId: string | null;
  createdAt: string;
  updatedAt: string;
  /** Zugordnete Tags (Reihenfolge: Name). */
  tags: Tag[];
}

export interface Note {
  id: string;
  title: string;
  bodyJson: unknown;
  bodyText: string;
  sourceKind: string;
  /** Zugordner (Kennung); null = Wurzel („Ohne Ordner“). */
  folderId: string | null;
  createdAt: string;
  updatedAt: string;
  /** Zugordnete Tags (Reihenfolge: Name). */
  tags: Tag[];
}

export interface NoteCreateInput {
  title: string;
  bodyJson: unknown;
  sourceKind?: SourceKind;
  /** Optionale Tag-Kennungen (IDs) beim Anlegen; unbekannte IDs sind ein Fehler. */
  tags?: string[];
  /** Zielordner beim Anlegen (NULL/fehlend = Wurzel); unbekannte IDs sind
   *  ein Fehler. Importe tragen die im Dialog gewählte Auswahl hier ein
   *  (Spec: note-folders Task 5.1). */
  folderId?: string | null;
}

export interface NoteUpdateInput {
  title?: string;
  bodyJson?: unknown;
}

/** Filter für die Notizliste: Ordner, Tags und Suchtext. */
export interface NotesListParams {
  query?: string | null;
  /** Optional: nur Notizen mit diesem Tag (Tag-Kennung/ID). */
  tag?: string | null;
  /** Optional: nur Notizen DIREKT in diesem Ordner (Explorer Drill-down,
   *  keine Unterordner — Spec: note-folders). */
  folder?: string | null;
}

// ----- Ordner (Spiegelung der Rust-Befehle aus folders.rs) ------------------

/** Ein Ordner (Ergebnis von Anlegen/Umbenennen/Färben). */
export interface Folder {
  id: string;
  name: string;
  /** Elternordner (Kennung); null = Wurzelebene. */
  parentId: string | null;
  /** Ordner-Farbe aus der Fix-Palette (`#rrggbb`); null = keine Farbe
   *  (Spec: note-folders — Folder color). */
  color: string | null;
}

/** Ein Knoten des Ordner-Baums (geflacht, Vororder, mit Tiefe). */
export interface FolderNode {
  id: string;
  name: string;
  parentId: string | null;
  /** Baumtiefe: Wurzelebene = 0. */
  depth: number;
  /** Notizen direkt in diesem Ordner. */
  noteCount: number;
  /** Notizen direkt + in allen Unterordnern. */
  totalCount: number;
  /** Ordner-Farbe (`#rrggbb`) oder null (Spec: note-folders). */
  color: string | null;
}

/** Ergebnis des Ordner-Löschens (Zahlen für den Warntext und das
 *  Nach-Zustands-Protokoll). */
export interface FolderDeleteResult {
  /** Notizen, die an die Wurzel gerutscht sind („Inhalt behalten“). */
  movedNotes: number;
  /** Notizen in Unterordnern (rekursiv). */
  subfolderNotes: number;
  /** Direkte Unterordner, die eine Ebene hoch gehoben wurden. */
  liftedFolders: number;
  /** Notizen, die rekursiv endgültig gelöscht wurden („Inhalt auch
   *  löschen“; 0 bei „Inhalt behalten“). */
  deletedNotes: number;
}

/** Antwort von `folders_list`: Baum plus Zähler für „Alle Notizen“. */
export interface FolderTreeResponse {
  nodes: FolderNode[];
  /** Anzahl der Notizen OHNE Ordner — Badge der Wurzel („was beim
   *  Öffnen sichtbar ist“, Spec: note-folders). */
  rootCount: number;
}

export interface Settings {
  themeMode: "system" | "light" | "dark";
  colorScheme:
    | "klassisch_gruen"
    | "klassisch_blau"
    | "klassisch_rot"
    | "klassisch_gold"
    | "klassisch_violett"
    | "klassisch_anthrazit"
    | "custom";
  customAccent: string | null;
  fontSize: number;
  fontFamily: "system" | "sans" | "serif";
  lineSpacing: "eng" | "normal" | "weit";
  readerOpenIn: "auto" | "sidebar" | "popup" | "topsheet";
  readerSidebarWidth: number;
  highlightReferences: boolean;
  directOnUniqueMatch: boolean;
  insertDefault: "reference" | "reference_quote" | "ask";
  quoteStyle: "block" | "italic" | "paragraph";
  referenceFormat: "kurz" | "lang";
  typoSuggestions: boolean;
  suggestionTriggerLength: number;
  wholeWordsOnly: boolean;
  selectionToolbar: boolean;
  externalSearchEnabled: boolean;
  externalSearchDirectOpen: boolean;
  autosave: boolean;
  importPreview: boolean;
  autoUpdateCheck: boolean;
  insertSuffix: string;
}

export function settingsGet(): Promise<Settings> {
  return invoke("settings_get");
}

export function settingsSet(
  key: string,
  value: string | boolean | number | null,
): Promise<Settings> {
  return invoke("settings_set", { key, value });
}

/** Plattform-Kennung aus dem Rust-Kern (add-android-build Task 2.2). */
export type PlatformKind = "desktop" | "android";

export function platformKind(): Promise<PlatformKind> {
  return invoke("platform_kind");
}

/** Schließt die mobile Soft-Tastatur (Issue #21); Desktop: No-op. */
export function hideMobileKeyboard(): Promise<void> {
  return invoke("hide_mobile_keyboard");
}

export function notesList(params: NotesListParams): Promise<NoteSummary[]> {
  return invoke("notes_list", {
    query: params.query ?? null,
    tag: params.tag ?? null,
    folder: params.folder ?? null,
  });
}

export function notesGet(id: string): Promise<Note> {
  return invoke("notes_get", { id });
}

export function notesCreate(input: NoteCreateInput): Promise<Note> {
  return invoke("notes_create", { input });
}

export function notesUpdate(id: string, input: NoteUpdateInput): Promise<Note> {
  return invoke("notes_update", { id, input });
}

export function notesDelete(id: string): Promise<void> {
  return invoke("notes_delete", { id });
}

// ----- Tags (Spiegelung der Rust-Befehle aus tags.rs) ----------------------

/** Alle Tags der Datenbank (Reihenfolge: Name). */
export function tagsList(): Promise<Tag[]> {
  return invoke("tags_list");
}

/** Legt einen Tag an; liefert den neuen Tag. */
export function tagsCreate(name: string): Promise<Tag> {
  return invoke("tags_create", { name });
}

/** Benennt einen Tag um; ID und Zuordnungen bleiben. */
export function tagsRename(id: string, name: string): Promise<Tag> {
  return invoke("tags_rename", { id, name });
}

/** Löscht einen Tag und entfernt ihn von allen Notizen. */
export function tagsDelete(id: string): Promise<void> {
  return invoke("tags_delete", { id });
}

/** Setzt die Tags einer Notiz (ersetzt bestehende Zuordnungen). */
export function notesSetTags(noteId: string, tagIds: string[]): Promise<Tag[]> {
  return invoke("notes_set_tags", { noteId, tagIds });
}

/** Löscht alle Notizen mit einem Tag; liefert die Anzahl gelöschter Notizen. */
export function notesDeleteByTag(tagId: string): Promise<number> {
  return invoke("notes_delete_by_tag", { tagId });
}

/** Notiz-Zähler pro Tag-Kennung für den Kategorien-Filter (optional mit
 *  Suchfilter). */
export function notesTagCounts(
  query: string | null,
): Promise<Record<string, number>> {
  return invoke("notes_tag_counts", { query });
}

/** Verschiebt eine Notiz in einen Ordner (`null` = Wurzel). */
export function notesSetFolder(
  noteId: string,
  folderId: string | null,
): Promise<Note> {
  return invoke("notes_set_folder", { noteId, folderId });
}

/** Kopiert eine Notiz in einen Ordner (`null` = Wurzel); neue UUID,
 *  Original bleibt unverändert. */
export function notesDuplicate(
  noteId: string,
  folderId: string | null,
): Promise<Note> {
  return invoke("notes_duplicate", { noteId, folderId });
}

/** Verschiebt mehrere Notizen in einen Ordner (`null` = Wurzel); liefert
 *  die Anzahl geänderter Notizen. Alles oder nichts. */
export function notesBulkMove(
  ids: string[],
  folderId: string | null,
): Promise<number> {
  return invoke("notes_bulk_move", { ids, folderId });
}

/** Kopiert mehrere Notizen 1:1 in einen Ordner (`null` = Wurzel); liefert
 *  die neuen Kopien. Eine Transaktion über alle Kopien. */
export function notesBulkCopy(
  ids: string[],
  folderId: string | null,
): Promise<Note[]> {
  return invoke("notes_bulk_copy", { ids, folderId });
}

/** Löscht mehrere Notizen; liefert die Anzahl gelöschter Notizen. Alles
 *  oder nichts. */
export function notesBulkDelete(ids: string[]): Promise<number> {
  return invoke("notes_bulk_delete", { ids });
}

/** Ordner-Baum (geflacht, Vororder, mit Tiefe und Zählern) plus die
 *  Gesamtzahl aller Notizen für den Wurzel-Zähler „Alle Notizen“. */
export function foldersList(): Promise<FolderTreeResponse> {
  return invoke("folders_list");
}

/** Legt einen Ordner an (optional unter einem Parent); liefert den Ordner. */
export function folderCreate(
  name: string,
  parentId: string | null,
): Promise<Folder> {
  return invoke("folder_create", { name, parentId });
}

/** Benennt einen Ordner um; ID bleibt gleich. */
export function folderRename(id: string, name: string): Promise<Folder> {
  return invoke("folder_rename", { id, name });
}

/** Setzt (oder entfernt, `null`) die Farbe eines Ordners aus der Fix-
 *  Palette (`#rrggbb`); liefert den Ordner (Spec: note-folders —
 *  Folder color). */
export function folderSetColor(
  id: string,
  color: string | null,
): Promise<Folder> {
  return invoke("folder_set_color", { id, color });
}

/** Löscht einen Ordner; `deleteContents` entscheidet „Inhalt auch löschen"
 *  (rekursiv, endgültig) vs. „Inhalt behalten" (Notizen an die Wurzel,
 *  Unterordner eine Ebene hoch); liefert die Zahlen für den Warntext bzw.
 *  das Nach-Zustands-Protokoll. */
export function folderDelete(
  id: string,
  deleteContents: boolean,
): Promise<FolderDeleteResult> {
  return invoke("folder_delete", { id, deleteContents });
}

/** Löscht mehrere Ordner auf einmal; `deleteContents` wie bei
 *  `folderDelete`. Alles oder nichts: fehlt ein Ordner, ändert sich
 *  nichts. */
export function foldersBulkDelete(
  ids: string[],
  deleteContents: boolean,
): Promise<FolderDeleteResult> {
  return invoke("folders_bulk_delete", { ids, deleteContents });
}

/** Verschiebt mehrere Ordner unter einen neuen Eltern-Ordner (`null` =
 *  Wurzel). Zyklus-Check: Ziel darf nicht selbst oder Nachfahre eines
 *  gezogenen Ordners sein (Spec: note-folders — Multi-selection and bulk
 *  actions). */
export function foldersBulkMove(
  ids: string[],
  newParentId: string | null,
): Promise<void> {
  return invoke("folders_bulk_move", { ids, newParentId });
}

/** Löscht alle lokalen Daten; `includeBible` gibt an, ob die importierte
 *  Bibel-Datenbank mit entfernt wird (Spec: settings — Rückfrage). */
export function dataResetAll(includeBible: boolean): Promise<void> {
  return invoke("data_reset_all", { includeBible });
}

/** Lokaler Speicherstand (Task 5.5): Notizen, Bibel-Datenbank, Import-Daten. */
export interface AppStatusInfo {
  noteCount: number;
  hasBible: boolean;
  bibleImportedAt: string | null;
  lastWorkbookImportAt: string | null;
  appVersion: string;
}

export function appStatus(): Promise<AppStatusInfo> {
  return invoke("app_status");
}

/** Löscht ausschließlich Bibelverse und -metadaten (Issue #35). */
export async function bibleDelete(): Promise<void> {
  if (!(await isTauri())) return;
  await invoke("bible_delete");
}

/**
 * Backend-Adapter für den geteilten App-State (state.svelte.ts).
 * Nutzt die echten Tauri-Befehle; im Browser ohne Tauri wirft der
 * Aufrufer und fällt auf das In-Memory-Backend zurück.
 */
export const tauriBackend: Backend = {
  async listNotes({ query, tag, folder }) {
    return notesList({ query, tag, folder });
  },
  async getNote(id) {
    return notesGet(id);
  },
  async createNote({ title, bodyText, bodyJson, sourceKind, tagIds, folderId }) {
    // Rich-Text-Editor (Task 6) liefert bodyJson direkt; der Klartext-
    // Fallback (Import/Paste) wird in eine Doc-Hülle gewickelt.
    return notesCreate({
      title,
      bodyJson: bodyJson ?? docShell(bodyText),
      sourceKind,
      tags: tagIds,
      folderId,
    });
  },
  async updateNote(id, input) {
    const bodyJson =
      input.bodyJson ??
      (input.bodyText === undefined ? undefined : docShell(input.bodyText));
    return notesUpdate(id, {
      title: input.title,
      bodyJson,
    });
  },
  async deleteNote(id) {
    return notesDelete(id);
  },
  async listTags() {
    return tagsList();
  },
  async createTag(name) {
    return tagsCreate(name);
  },
  async renameTag(id, name) {
    return tagsRename(id, name);
  },
  async deleteTag(id) {
    return tagsDelete(id);
  },
  async setNoteTags(noteId, tagIds) {
    return notesSetTags(noteId, tagIds);
  },
  async setNoteFolder(noteId, folderId) {
    return notesSetFolder(noteId, folderId);
  },
  async duplicateNote(noteId, folderId) {
    return notesDuplicate(noteId, folderId);
  },
  async bulkMoveNotes(ids, folderId) {
    return notesBulkMove(ids, folderId);
  },
  async bulkCopyNotes(ids, folderId) {
    return notesBulkCopy(ids, folderId);
  },
  async bulkDeleteNotes(ids) {
    return notesBulkDelete(ids);
  },
  async tagCounts(query) {
    return notesTagCounts(query);
  },
  async resetAll(includeBible) {
    return dataResetAll(includeBible ?? false);
  },
  async deleteNotesByTag(tagId) {
    return notesDeleteByTag(tagId);
  },
  folders: {
    async list() {
      return foldersList();
    },
    async create(name, parentId) {
      return folderCreate(name, parentId ?? null);
    },
    async rename(id, name) {
      return folderRename(id, name);
    },
    async setColor(id, color) {
      return folderSetColor(id, color);
    },
    async remove(id, deleteContents) {
      return folderDelete(id, deleteContents);
    },
    async bulkRemove(ids, deleteContents) {
      return foldersBulkDelete(ids, deleteContents);
    },
    async bulkMove(ids, newParentId) {
      return foldersBulkMove(ids, newParentId);
    },
  },
};

/** Klartext → minimale ProseMirror-Doc-JSON (Ein-Paragraph-Hülle). */
function docShell(bodyText: string): unknown {
  return {
    type: "doc",
    content: bodyText
      ? [{ type: "paragraph", content: [{ type: "text", text: bodyText }] }]
      : [],
  };
}

// ---------------------------------------------------------------------------
// Bibel-Referenzen (Task-Gruppe 7)
// ---------------------------------------------------------------------------

export type { BookInfo, ReferenceBody, ParseResult } from "./referenceEngine";
export type { FormatStyle } from "./referenceEngine";

/** Ein zum Formatierender Eintrag (spiegelt Rust `FormatItem`). */
export interface FormatItem {
  book: number;
  body: ReferenceBody;
}

/** Kompletter Buchkatalog (66 Bücher) für Picker und Offline-Nutzung. */
export async function booksCatalog(): Promise<BookInfo[]> {
  if (!(await isTauri())) return [...BOOKS];
  return invoke("books_catalog");
}

/** Präfix-Suche im Buchkatalog („Vorschläge ab"-Auslöser des Pickers). */
export async function booksPrefix(
  prefix: string,
  limit = 30,
): Promise<BookInfo[]> {
  if (!(await isTauri())) return booksByPrefix(prefix, limit);
  return invoke("books_prefix", { prefix, limit });
}

/**
 * Parst Referenzen aus Text. Rust prüft Vers-Grenzen gegen die importierte
 * NWT; der Browser-Fallback kennt nur Kapitel-Grenzen aus dem Katalog.
 * Achtung: Rust liefert Byte-Spans, der Fallback UTF-16-Spans.
 */
export async function referencesParse(text: string): Promise<ParseResult> {
  if (!(await isTauri())) return parseReferences(text);
  return invoke("references_parse", { text });
}

/** Formatiert Referenzen Liste-Weise (Kurz/Lang) — Canonical für Einfügen. */
export async function referencesFormat(
  items: FormatItem[],
  style: FormatStyle,
): Promise<string[]> {
  if (!(await isTauri())) {
    return items.map((item) => formatReference(item.book, item.body, style) ?? "");
  }
  return invoke("references_format", { items, style });
}

/**
 * Vers-Text einer Spanne aus der importierten NWT. `null` = NWT fehlt oder
 * Spanne leer (Einfüge-Service zeigt dann die Import-Aufforderung und
 * fügt nur die Referenz ein).
 */
export async function bibleVerseText(
  book: number,
  chapter: number,
  from: number,
  to: number,
): Promise<string | null> {
  if (!(await isTauri())) return null;
  return invoke("bible_verse_text", { book, chapter, from, to });
}

/** Vers-Anzahl eines Kapitels (Vers-Raster im Picker). `null` = NWT fehlt. */
export async function bibleChapterVerseCount(
  book: number,
  chapter: number,
): Promise<number | null> {
  if (!(await isTauri())) return null;
  return invoke("bible_chapter_verse_count", { book, chapter });
}

// ---------------------------------------------------------------------------
// Bibel-Leser und lokale Suche (Task-Gruppe 8)
// ---------------------------------------------------------------------------

/** Ein Vers eines Kapitels (spiegelt Rust `ChapterVerse`). */
export interface ChapterVerse {
  verse: number;
  text: string;
}

/** Alle Verse eines Kapitels in Vers-Reihenfolge. `null` = NWT fehlt. */
export async function bibleChapterVerses(
  book: number,
  chapter: number,
): Promise<ChapterVerse[] | null> {
  if (!(await isTauri())) return null;
  return invoke("bible_chapter_verses", { book, chapter });
}

/** Suchtreffer der Schlüsselwort-Suche (spiegelt Rust `SearchHit`). */
export interface SearchHit {
  book: number;
  bookName: string;
  chapter: number;
  verse: number;
  snippet: string;
  /** [von, bis) Zeichen-Spannen im Snippet (Hervorhebung). */
  highlights: [number, number][];
}

/** Ergebnis der lokalen Bibel-Suche (spiegelt Rust `SearchResult`). */
export interface BibleSearchResult {
  kind: "reference" | "keyword" | "none";
  /** kind="reference": Ziel-Kapitel + erstes Vers-Segment (Fokus). */
  book: number | null;
  bookName: string | null;
  chapter: number | null;
  from: number | null;
  to: number | null;
  /** kind="keyword": Treffer in kanonischer Reihenfolge. */
  hits: SearchHit[];
}

/** Lokale Suche in der importierten NWT — niemals Netzwerk. */
export async function bibleSearch(query: string): Promise<BibleSearchResult> {
  if (!(await isTauri())) {
    return {
      kind: "none",
      book: null,
      bookName: null,
      chapter: null,
      from: null,
      to: null,
      hits: [],
    };
  }
  return invoke("bible_search", { query });
}

/** Persistierte Lese-Position („Weiterlesen"-Karte). */
export interface ReadingPosition {
  book: number;
  chapter: number;
  verse: number;
}

/** Lese-Position laden. `null` = nichts gespeichert oder nach
 * NWT-Austausch ungültig (Karte dann versteckt). */
export async function readingStateGet(): Promise<ReadingPosition | null> {
  if (!(await isTauri())) return null;
  return invoke("reading_state_get");
}

/** Lese-Position speichern (beim Kapitel-Wechsel im Leser). */
export async function readingStateSet(
  book: number,
  chapter: number,
  verse: number,
): Promise<void> {
  if (!(await isTauri())) return;
  await invoke("reading_state_set", { book, chapter, verse });
}

// ---------------------------------------------------------------------------
// Externe Suche (Task-Gruppe 9, OpenSpec external-search)
// ---------------------------------------------------------------------------

/** Übergibt die Suche an den Standardbrowser (Rust `external_open_search`).
 *
 * Der Rust-Kern bereinigt den Text (`site:jw.org <Text>`, UTF-8-
 * Prozentcodierung) und öffnet ausschließlich die Google-Such-URL im
 * Systembrowser. Die App lädt dabei keine Inhalte und speichert nichts.
 *
 * Außerhalb Tauri (Browser-Entwicklung) gibt es keinen Systembrowser-
 * Übergabe-Kanal — dann ein klarer Fehler statt eines stillen Scheiterns.
 */
export async function externalOpenSearch(text: string): Promise<void> {
  if (!(await isTauri())) {
    throw new Error("Die externe Suche ist nur in der Desktop-App verfügbar.");
  }
  await invoke("external_open_search", { text });
}

// ---------------------------------------------------------------------------
// Inhalts-Import (Task-Gruppe 10, OpenSpec content-import)
// ---------------------------------------------------------------------------

/**
 * Vorschau des NWT-Imports (spiegelt Rust `NwtPreview`). Rust liest die
 * Datei selbst (`path`), parst und validiert sie und legt die Verse
 * zwischenablegen — geschrieben wird erst bei `nwtImportCommit`.
 */
export interface NwtPreview {
  previewId: string;
  title: string | null;
  language: string | null;
  /** Ausgabe/Jahr der Publication; null = in der Datei nicht gefunden. */
  year: string | null;
  bookCount: number;
  chapterCount: number;
  /** Aus der Datei abgeleitete Vers-Anzahl (Plausibilitätsprüfung). */
  verseCount: number;
  /** Wahr, wenn schon eine Bibel-Datenbank existiert (Ersetzungswarnung). */
  existingBible: boolean;
  existingImportedAt: string | null;
}

/** Ergebnis des NWT-Commits (spiegelt Rust `NwtCommitResult`). */
export interface NwtCommitResult {
  previewId: string;
  verseCount: number;
}

/** Eine Woche der MWB-Vorschau (spiegelt Rust `MwbWeekPreview`). */
export interface MwbWeekPreview {
  weekId: number;
  title: string;
  /** Wahr, wenn zu diesem Titel schon eine Arbeitsheft-Notiz existiert
   * (Issue #13): Hinweis im Dialog, Kontrollfeld abgewählt + deaktiviert. */
  exists: boolean;
}

/** Vorschau des MWB-Imports (spiegelt Rust `MwbPreview`). */
export interface MwbPreview {
  previewId: string;
  weekCount: number;
  weeks: MwbWeekPreview[];
}

/**
 * Eine beim Commit übermittelte Woche (spiegelt Rust `MwbWeekCommit`):
 * ID + (ggf. editierter) Titel.
 */
export interface MwbWeekSelection {
  weekId: number;
  title: string;
}

/** Ergebnis des MWB-Commits (spiegelt Rust `MwbCommitResult`). */
export interface MwbCommitResult {
  noteCount: number;
}

const DESKTOP_ONLY_NWT = "Der NWT-Import ist nur in der Desktop-App verfügbar.";
const DESKTOP_ONLY_MWB =
  "Der Arbeitsheft-Import ist nur in der Desktop-App verfügbar.";

/** Parst und validiert die gewählte NWT-EPUB-Datei (ohne Schreibvorgänge). */
export async function nwtImportPreview(path: string): Promise<NwtPreview> {
  if (!(await isTauri())) throw new Error(DESKTOP_ONLY_NWT);
  return invoke("nwt_import_preview", { path });
}

/** Committet die zwischengelegte NWT transaktional (ersetzt vorhandene). */
export async function nwtImportCommit(previewId: string): Promise<NwtCommitResult> {
  if (!(await isTauri())) throw new Error(DESKTOP_ONLY_NWT);
  return invoke("nwt_import_commit", { previewId });
}

/** Erkennt die Wochen der gewählten MWB-EPUB-Datei (ohne Schreibvorgänge). */
export async function mwbImportPreview(path: string): Promise<MwbPreview> {
  if (!(await isTauri())) throw new Error(DESKTOP_ONLY_MWB);
  return invoke("mwb_import_preview", { path });
}

/**
 * Legt für die übergebenen Wochen Arbeitsheft-Notizen an (ein Transakt).
 * Rust `MwbWeekCommit` nutzt snake_case-Felder (kein `rename_all`) —
 * die Umstellung passiert hier, damit Komponenten camelCase behalten.
 */
export async function mwbImportCommit(
  previewId: string,
  weeks: MwbWeekSelection[],
  folderId?: string | null,
): Promise<MwbCommitResult> {
  if (!(await isTauri())) throw new Error(DESKTOP_ONLY_MWB);
  return invoke("mwb_import_commit", {
    previewId,
    weeks: weeks.map((w) => ({ week_id: w.weekId, title: w.title })),
    folderId: folderId ?? null,
  });
}

/**
 * Legt die ausgewählten Wochen als EINE gesamte Arbeitsheft-Notiz an
 * (Issue #17). Rust `mwb_import_commit_single`; das Duplikat-Sicherheitsnetz
 * zu Issue #13 gilt weiterhin (noteCount 0 = Titel schon vorhanden).
 */
export async function mwbImportCommitSingle(
  previewId: string,
  title: string,
  weekIds: number[],
  folderId?: string | null,
): Promise<MwbCommitResult> {
  if (!(await isTauri())) throw new Error(DESKTOP_ONLY_MWB);
  return invoke("mwb_import_commit_single", {
    previewId,
    title,
    weekIds,
    folderId: folderId ?? null,
  });
}

// ---------------------------------------------------------------------------
// Generischer EPUB-Import (Task 6.2/6.3, OpenSpec content-import): beliebige
// eigene EPUBs, ein Dokument je Inhaltsdokument, Formatierung erhalten.
// ---------------------------------------------------------------------------

/** Ein Dokument der generischen Vorschau (spiegelt Rust `GenericDocPreview`). */
export interface GenericDocPreview {
  docId: number;
  title: string;
}

/** Vorschau des generischen EPUB-Imports (spiegelt Rust `GenericPreview`). */
export interface GenericPreview {
  previewId: string;
  docCount: number;
  docs: GenericDocPreview[];
}

/** Ergebnis des generischen Commits (spiegelt Rust `GenericCommitResult`). */
export interface GenericCommitResult {
  noteCount: number;
}

const DESKTOP_ONLY_GENERIC =
  "Der Datei-Import (EPUB oder RTF) ist nur in der Desktop-App verfügbar.";

/**
 * Formaterkennung vor dem Import-Dialog (Issue #17): „mwb" = Arbeitsheft
 * mit Wochen-Struktur, „generic" = generischer Datei-Import (RTF: eine
 * Notiz je Datei). Spiegelt Rust `ImportKind`.
 */
export type ImportKind = "mwb" | "generic";

/** Prüft, ob die gewählte Datei ein Arbeitsheft ist. Rein lesend; schlägt
 * die Erkennung fehl, weicht der Aufrufer auf den generischen Pfad aus,
 * der die Datei dann mit einer eigenen Meldung ablehnt. */
export async function detectImportKind(path: string): Promise<ImportKind> {
  if (!(await isTauri())) throw new Error(DESKTOP_ONLY_GENERIC);
  return invoke("detect_import_kind", { path });
}

/** Parst ein beliebiges EPUB oder eine RTF-Datei und erkennt die Inhalte
 * (ohne Schreibvorgänge). */
export async function genericImportPreview(path: string): Promise<GenericPreview> {
  if (!(await isTauri())) throw new Error(DESKTOP_ONLY_GENERIC);
  return invoke("generic_import_preview", { path });
}

/**
 * Legt für die ausgewählten Dokumente je eine Notiz an (ein Transakt) und
 * wendet die gewählten Tags an. Rust `GenericDocCommit` nutzt snake_case-
 * Felder (kein `rename_all`) — die Umstellung passiert hier.
 */
export async function genericImportCommit(
  previewId: string,
  docs: GenericDocPreview[],
  tagIds: string[],
  folderId?: string | null,
): Promise<GenericCommitResult> {
  if (!(await isTauri())) throw new Error(DESKTOP_ONLY_GENERIC);
  return invoke("generic_import_commit", {
    previewId,
    docs: docs.map((d) => ({ doc_id: d.docId, title: d.title })),
    tagIds,
    folderId: folderId ?? null,
  });
}

/**
 * Legt die ausgewählten Dokumente als EINE Notiz an (Issue #17; Reihenfolge
 * = Lesereihenfolge der Dokumente) und wendet die gewählten Tags an.
 */
export async function genericImportCommitSingle(
  previewId: string,
  title: string,
  docIds: number[],
  tagIds: string[],
  folderId?: string | null,
): Promise<GenericCommitResult> {
  if (!(await isTauri())) throw new Error(DESKTOP_ONLY_GENERIC);
  return invoke("generic_import_commit_single", {
    previewId,
    title,
    docIds,
    tagIds,
    folderId: folderId ?? null,
  });
}

// ---------------------------------------------------------------------------
// Daten-Transfer: .bnotes-Sicherung und Markdown-Export (Task-Gruppe 11,
// OpenSpec data-transfer)
// ---------------------------------------------------------------------------

/** Ergebnis des Sicherungs-Exports (spiegelt Rust `BackupExportResult`). */
export interface BackupExportResult {
  noteCount: number;
  path: string;
}

/** Vorschau des Backup-Imports (spiegelt Rust `BackupImportPreview`).
 *
 * Rust liest und validiert die Datei selbst (`path`) und zählt gegen den
 * lokalen Stand — geschrieben wird erst bei `backupImportCommit`.
 */
export interface BackupImportPreview {
  previewId: string;
  /** Notizen im Backup. */
  noteCount: number;
  /** davon: unbekannte Kennungen (werden eingefügt). */
  newCount: number;
  /** davon: bekannte Kennungen. */
  existingCount: number;
  /** davon:-existing-Notizen mit neuerer Bearbeitung im Backup. */
  newerCount: number;
  appVersion: string;
  exportedAt: string | null;
}

/** Ergebnis des Backup-Commits (spiegelt Rust `BackupCommitResult`). */
export interface BackupCommitResult {
  inserted: number;
  updated: number;
  /** Beim Ersetzen übernommene Einstellungen; Zusammenführen: 0. */
  settingsRestored: number;
}

/** Ergebnis des Markdown-Exports (spiegelt Rust `MarkdownExportResult`). */
export interface MarkdownExportResult {
  fileCount: number;
  dir: string;
}

/** Format des Einzel-Notiz-Exports (spiegelt Rust `ExportFormat`). */
export type NoteExportFormat = "txt" | "md" | "doc" | "rtf" | "pdf";

/** Ergebnis des Einzel-Notiz-Exports (spiegelt Rust `NoteExportResult`). */
export interface NoteExportResult {
  /** Geschriebener Pfad bzw. `content://`-URI (Android). */
  path: string;
  format: string;
}

const DESKTOP_ONLY_BACKUP =
  "Sichern und Wiederherstellen ist nur in der Desktop-App verfügbar.";
const DESKTOP_ONLY_MARKDOWN =
  "Der Markdown-Export ist nur in der Desktop-App verfügbar.";

/** Exportiert alle Notizen und Einstellungen als `.bnotes`-ZIP. */
export async function backupExport(path: string): Promise<BackupExportResult> {
  if (!(await isTauri())) throw new Error(DESKTOP_ONLY_BACKUP);
  return invoke("backup_export", { path });
}

/** Parst und validiert die gewählte `.bnotes`-Datei (ohne Schreibvorgänge). */
export async function backupImportPreview(
  path: string,
): Promise<BackupImportPreview> {
  if (!(await isTauri())) throw new Error(DESKTOP_ONLY_BACKUP);
  return invoke("backup_import_preview", { path });
}

/** Committet das vorbereitetes Backup: „merge" oder „replace" (Transaktion). */
export async function backupImportCommit(
  previewId: string,
  mode: "merge" | "replace",
): Promise<BackupCommitResult> {
  if (!(await isTauri())) throw new Error(DESKTOP_ONLY_BACKUP);
  return invoke("backup_import_commit", { previewId, mode });
}

/** Exportiert eine oder alle Notizen als Markdown-Dateien in `dir`. */
export async function markdownExport(
  dir: string,
  noteId?: string | null,
): Promise<MarkdownExportResult> {
  if (!(await isTauri())) throw new Error(DESKTOP_ONLY_MARKDOWN);
  return invoke("markdown_export", { dir, noteId: noteId ?? null });
}

/** Exportiert eine einzelne Notiz in das gewählte Format an den gewählten
 *  Pfad (#18). Desktop: `path` ist ein Dateisystempfad; Android: der
 *  Speichern-Dialog liefert eine `content://`-URI, die Rust über die
 *  URI-Brücke überträgt. Beide Plattformen — kein Desktop-only-Schutz. */
export async function noteExport(
  noteId: string,
  format: NoteExportFormat,
  path: string,
): Promise<NoteExportResult> {
  if (!(await isTauri())) {
    throw new Error("Notiz-Export ist nur in der App verfügbar.");
  }
  return invoke("note_export", { noteId, format, path });
}
