/**
 * Geteilter App-Zustand (Svelte-5-Runes-Modul).
 *
 * Bewusst modul-global: Notizen-Auswahl, Entwurf und aktiver Bereich
 * überleben Pane-Remounts beim Layoutwechsel (Task 3.5).
 * Die Datenquellen sind austauschbar: `backend` ruft im Betrieb Tauri-IPC,
 * Tests injizieren einen In-Memory-Stub.
 *
 * Task-Gruppe 6 ergänzt:
 * - Entwurf mit Rich-Text-Dokument (`bodyJson`) neben `bodyText` und
 *   `dirty`/`loaded`-Flaggen; `saveDraft` sichert Entwurf oder Erstentwurf.
 * - Autosave mit Debounce (`markDraftChanged` plant, `flushAutosave`
 *   erzwingt) — der Timer lebt hier, damit Navigations-Guards ihn leeren.
 * - Navigations-Guard (`ui.pendingNav` + `request*`-Wrapper): bei ungespei-
 *   cherten Änderungen und Autosave aus fragt die App Speichern/Verwerfen/
 *   Abbrechen; rohe `selectNote`/`startNewNote`/`setActiveArea` bleiben für
 *   Tests ungeschützt.
 * - Lösch-Bestätigung (`ui.deleteConfirmId`).
 *
 * Runes-Regeln: Exportierter `$state`-Wert darf nie neu zugewiesen werden
 * (Compiler: state_invalid_export). Die UI-Skalare liegen deshalb in einem
 * `$state`-Objekt, dessen Eigenschaften mutiert werden; `notes` und
 * `drafts` werden per splice/delete verändert, nie neu gebunden. `backend`
 * ist kein reaktiver Zustand und bleibt ein normales `export let`.
 */
import type {
  Folder,
  FolderDeleteResult,
  FolderNode,
  FolderTreeResponse,
  Note,
  NoteSummary,
  SourceKind,
  Tag,
} from "./api";
import { settings } from "./settings.svelte";
import { reading, closeReader } from "./reading.svelte";
import { clearSelection } from "./explorer.svelte";
import {
  bodyTextFromDocJSON,
  docJSONFromText,
  isRichDocJSON,
  type DocJSON,
} from "./richtext";

// Für Komponenten: Tag aus dem zentralen State-Modul beziehen.
export type { Tag };

export type Area = "notizen" | "bibel" | "import" | "einstellungen";

export interface NoteDraft {
  title: string;
  /** Klartext-Spiegel (Suchindex-Kompatibilität, Import-Pfade). */
  bodyText: string;
  /** ProseMirror-Dokument des Richten-Texts; null bis geladen/geschrieben. */
  bodyJson: DocJSON | null;
  /** Zugordnete Tag-Kennungen (Merge: Editor speichert bei Notizanlage mit). */
  tagIds: string[];
  /** Ungespeicherte Änderungen seit dem letzten Speichern. */
  dirty: boolean;
  /** Vollständiger Inhalt wurde aus dem Backend geladen. */
  loaded: boolean;
}

/** Ausstehende Navigation, die auf die Guard-Entscheidung wartet. */
export interface PendingNav {
  area: Area;
  noteId: string | null;
  newNote: boolean;
  /** Einzelpane-Editor schließen (Zurück-Button), Auswahl behalten. */
  closeEditor: boolean;
}

export interface Backend {
  listNotes(filter: {
    query: string | null;
    /** Tag-Kennung; nur Notizen mit diesem Tag (einziger Klassen-Filter). */
    tag?: string | null;
    /** Ordner-Kennung; nur Notizen DIREKT in diesem Ordner (Explorer
     *  Drill-down, keine Unterordner — Spec: note-folders). */
    folder?: string | null;
  }): Promise<NoteSummary[]>;
  getNote(id: string): Promise<Note>;
  createNote(input: {
    title: string;
    bodyText: string;
    bodyJson?: unknown;
    /** Quellen-Kennzeichnung (Paste-Import); Standard: „manual". */
    sourceKind?: SourceKind;
    /** Zugordnete Tag-Kennungen; unbekannte IDs lehnt das Backend ab. */
    tagIds?: string[];
    /** Zielordner beim Anlegen (Spec: note-folders); unbekannt = Fehler. */
    folderId?: string | null;
  }): Promise<Note>;
  updateNote(
    id: string,
    input: { title?: string; bodyText?: string; bodyJson?: unknown },
  ): Promise<Note>;
  deleteNote(id: string): Promise<void>;
  /** Alle nutzerdefinierten Tags, alphabetisch (Spec: notes — Tags). */
  listTags(): Promise<Tag[]>;
  createTag(name: string): Promise<Tag>;
  renameTag(id: string, name: string): Promise<Tag>;
  /** Löscht den Tag und löst alle Zuordnungen auf. */
  deleteTag(id: string): Promise<void>;
  /** Setzt die Tag-Zuordnung einer Notiz komplett; liefert die neuen Tags. */
  setNoteTags(noteId: string, tagIds: string[]): Promise<Tag[]>;
  /** Verschiebt eine Notiz in einen Ordner (`null` = Wurzel). */
  setNoteFolder(noteId: string, folderId: string | null): Promise<Note>;
  /** Kopiert eine Notiz in einen Ordner (`null` = Wurzel); neue UUID,
   *  Titel/Inhalt/Formatierung/Tags 1:1, Original unverändert. */
  duplicateNote(noteId: string, folderId: string | null): Promise<Note>;
  /** Verschiebt mehrere Notizen in einen Ordner (`null` = Wurzel); liefert
   *  die Anzahl geänderter Notizen. Alles oder nichts. */
  bulkMoveNotes(ids: string[], folderId: string | null): Promise<number>;
  /** Kopiert mehrere Notizen 1:1 in einen Ordner (`null` = Wurzel); liefert
   *  die neuen Kopien. Eine Transaktion über alle Kopien. */
  bulkCopyNotes(ids: string[], folderId: string | null): Promise<Note[]>;
  /** Löscht mehrere Notizen; liefert die Anzahl gelöschter Notizen. Alles
   *  oder nichts. */
  bulkDeleteNotes(ids: string[]): Promise<number>;
  /** Notiz-Zähler pro Tag-Kennung; optional mit demselben Suchfilter. */
  tagCounts(query: string | null): Promise<Record<string, number>>;
  /** Löscht sämtliche lokalen Daten (Notizen, Tags, Entwürfe, Lesestatus).
   *  `includeBible` steuert, ob die importierte Bibel-Datenbank mit gelöscht
   *  wird; ohne Angabe bleibt sie erhalten. */
  resetAll(includeBible?: boolean): Promise<void>;
  /** Löscht ausschließlich die Notizen eines Tags; liefert die Anzahl. */
  deleteNotesByTag(tagId: string): Promise<number>;
  /** Ordner-CRUD (Spec: note-folders). */
  folders: {
    /** Geflachter Baum (Vororder, Eltern vor Kindern) mit Tiefe und Zählern,
     *  plus die Anzahl der Notizen OHNE Ordner für den Wurzel-Zähler. */
    list(): Promise<FolderTreeResponse>;
    /** Legt einen Ordner an (optional unter einem Parent). */
    create(name: string, parentId?: string | null): Promise<Folder>;
    /** Benennt einen Ordner um; ID bleibt gleich. */
    rename(id: string, name: string): Promise<Folder>;
    /** Setzt (oder entfernt, `null`) die Ordner-Farbe (`#rrggbb`). */
    setColor(id: string, color: string | null): Promise<Folder>;
    /** Löscht einen Ordner; `deleteContents` = „Inhalt auch löschen"
     *  (rekursiv, endgültig) vs. „Inhalt behalten". */
    remove(id: string, deleteContents: boolean): Promise<FolderDeleteResult>;
    /** Löscht mehrere Ordner; alles oder nichts (Spec: note-folders —
     *  Multi-selection and bulk actions). */
    bulkRemove(
      ids: string[],
      deleteContents: boolean,
    ): Promise<FolderDeleteResult>;
    /** Verschiebt mehrere Ordner unter einen neuen Parent (`null` = Wurzel);
     *  Zyklus-Ziel wird abgelehnt. */
    bulkMove(ids: string[], newParentId: string | null): Promise<void>;
  };
}

// --- Zustand ---------------------------------------------------------------

/**
 * Reaktiver UI-Grundzustand. Einzelne Eigenschaften werden mutiert
 * (Setter unten), das Objekt selbst wird nie neu zugewiesen — nur so darf
 * `$state` hier exportiert werden.
 */
export const ui = $state({
  activeArea: "notizen" as Area,
  selectedNoteId: null as string | null,
  searchQuery: "",
  notesLoaded: false,
  /** Nur der kompakte Einzelpane-Zustand: Editor über Listenseite gelegt. */
  compactEditorOpen: false,
  /** Wahr, während ein neuer (noch nicht gespeicherter) Notizen-Entwurf offen ist. */
  isNewNote: false,
  /** Scrollposition der Notizliste; überlebt Pane-Remounts (Task 3.5). */
  listScrollTop: 0,
  /** Navigation, die auf Speichern/Verwerfen/Abbrechen wartet (Task 6.3). */
  pendingNav: null as PendingNav | null,
  /** Notiz-ID, deren Löschung gerade bestätigt werden soll (Task 6.2). */
  deleteConfirmId: null as string | null,
  /** Wahr, während ein Entwurf im Backend gespeichert wird (Indikator). */
  savingDraft: false,
  /** Aktiver Tag-Filter (Tag-Kennung); null = alle Tags. */
  activeTagId: null as string | null,
  /** Wahr, während der Tag-Verwaltungs-Dialog offen ist (Task 2.1). */
  tagManagerOpen: false,
  /** Aktiver Ordner-Filter (Ordner-Kennung); null = „Alle Notizen" (Wurzel).
   *  Drill-down: zeigt nur die Direkt-Inhalte des Ordners (Spec:
   *  note-folders — Navigate into folders). */
  activeFolderId: null as string | null,
  /** IDs der Ordner, deren Löschung gerade bestätigt werden soll
   *  (add-note-folders Task 6.1; Mehrfachauswahl in redesign-note-explorer
   *  Task 5.2); Muster: `deleteConfirmId`. */
  folderDeleteIds: [] as string[],
  /** IDs der Notizen, deren Sammel-Löschung gerade bestätigt werden soll
   *  (redesign-note-explorer Task 5.1, Action-Bar der Mehrfachauswahl);
   *  Muster: `folderDeleteIds`. */
  noteDeleteIds: [] as string[],
});

export const notes = $state<NoteSummary[]>([]);
/** Entwürfe pro Notiz-ID; überleben Pane-Remounts (Task 3.5). */
export const drafts = $state<Record<string, NoteDraft>>({});

/**
 * Alle nutzerdefinierten Tags plus Zähler pro Tag-Kennung (Tag-Filter).
 * Objekt wird mutiert, nie neu zugewiesen (Runes-Export-Regel).
 */
export const tagsState = $state<{
  list: Tag[];
  counts: Record<string, number>;
}>({ list: [], counts: {} });

/**
 * Ordner-Baum als geflachte Liste (Vororder: Eltern vor Kindern,
 * Geschwister alphabetisch) mit Tiefe und Zählern. Objekt wird mutiert,
 * nie neu zugewiesen (Runes-Export-Regel). `rootCount` zählt die Notizen
 * OHNE Ordner (Badge-Regel „was beim Öffnen sichtbar ist").
 */
export const foldersState = $state<{ list: FolderNode[]; rootCount: number }>({
  list: [],
  rootCount: 0,
});

export let backend: Backend = memoryBackend();

export function setBackend(b: Backend): void {
  backend = b;
}

// --- Aktionen --------------------------------------------------------------

export function setActiveArea(a: Area): void {
  ui.activeArea = a;
}

export function setSearchQuery(q: string): void {
  ui.searchQuery = q;
}

export function setSelectedNoteId(id: string | null): void {
  ui.selectedNoteId = id;
}

export function setIsNewNote(v: boolean): void {
  ui.isNewNote = v;
}

/** Tag-Filter umschalten (Spec: notes — Tag-Filter). `null` zeigt alle
 * Notizen; eine Kennung listet nur Notizen mit diesem Tag. */
export async function setActiveTag(id: string | null): Promise<void> {
  ui.activeTagId = id;
  await refreshNotes();
}

/** Tag-Verwaltungs-Dialog öffnen/schließen (Task 2.1). */
export function setTagManagerOpen(open: boolean): void {
  ui.tagManagerOpen = open;
}

/** Ordner-Filter umschalten (Spec: note-folders — Navigate into folders).
 *  `null` zeigt die Wurzel-Ebene („Alle Notizen": nur notizenlose Notizen
 *  plus alle Ordner); eine Kennung listet nur die Notizen DIREKT in diesem
 *  Ordner (Drill-down, keine Unterordner). Die Navigation leert die
 *  Explorer-Auswahl (Design D2). */
export async function setActiveFolder(id: string | null): Promise<void> {
  ui.activeFolderId = id;
  clearSelection();
  await refreshNotes();
}

/** Lädt den Ordner-Baum (geflacht, mit Zählern). Nach jeder Ordner- oder
 *  Notiz-Mutation neu laden, damit Tree und Zähler stimmen. Ein nicht mehr
 *  vorhandener aktiver Filter fällt auf die Wurzel zurück. */
export async function refreshFolders(): Promise<void> {
  try {
    const { nodes, rootCount } = await backend.folders.list();
    foldersState.list.splice(0, foldersState.list.length, ...nodes);
    foldersState.rootCount = rootCount;
    if (
      ui.activeFolderId !== null &&
      !nodes.some((f) => f.id === ui.activeFolderId)
    ) {
      ui.activeFolderId = null;
    }
  } catch {
    // Backend fehlt (Browser ohne Tauri): Baum bleibt leer.
  }
}

/** Legt einen Ordner an und lädt den Baum neu; liefert den neuen Ordner. */
export async function createFolder(
  name: string,
  parentId?: string | null,
): Promise<Folder> {
  const folder = await backend.folders.create(name, parentId);
  await refreshFolders();
  return folder;
}

/** Benennt einen Ordner um und lädt den Baum neu; ID bleibt gleich. */
export async function renameFolder(
  id: string,
  name: string,
): Promise<Folder> {
  const folder = await backend.folders.rename(id, name);
  await refreshFolders();
  return folder;
}

/** Löscht einen Ordner und lädt Liste + Baum neu. `deleteContents` =
 *  „Inhalt auch löschen" (rekursiv, endgültig); sonst rutschen die Notizen
 *  an die Wurzel und Unterordner eine Ebene hoch. */
export async function deleteFolder(
  id: string,
  deleteContents = false,
): Promise<FolderDeleteResult> {
  const result = await backend.folders.remove(id, deleteContents);
  await refreshFolders();
  await refreshNotes();
  return result;
}

// --- Ordner-Löschung mit Bestätigung (add-note-folders Task 6.1) -------------

/** Öffnet den Lösch-Bestätigungs-Dialog für den Ordner `id`
 *  (Einzellöschung über das ⋯-Menü). */
export function requestDeleteFolder(id: string): void {
  ui.folderDeleteIds = [id];
}

/** Öffnet den Lösch-Bestätigungs-Dialog für mehrere Ordner (Action-Bar der
 *  Mehrfachauswahl, Task 5.1); ersetzt eine vorherige Auswahl. */
export function requestDeleteFolders(ids: string[]): void {
  ui.folderDeleteIds = [...ids];
}

export function cancelDeleteFolder(): void {
  ui.folderDeleteIds = [];
}

/**
 * Löscht die bestätigten Ordner. Eine ID → `deleteFolder`, mehrere IDs →
 * atomarer Sammel-Löschlauf (`bulkDeleteFolders`). `deleteContents` =
 * „Inhalt auch löschen" (rekursiv, endgültig); ohne Angabe gilt „Inhalt
 * behalten" (Direkt-Notizen rutschen in die Wurzel, Unterordner eine Ebene
 * hoch). Gibt false zurück, wenn das Backend ablehnt (Dialog bleibt offen).
 */
export async function confirmDeleteFolder(
  deleteContents = false,
): Promise<boolean> {
  const ids = ui.folderDeleteIds;
  if (ids.length === 0) return true;
  try {
    if (ids.length === 1) {
      await deleteFolder(ids[0], deleteContents);
    } else {
      await bulkDeleteFolders([...ids], deleteContents);
    }
  } catch {
    return false;
  }
  ui.folderDeleteIds = [];
  // Die Lösch-Aktion beendet die Mehrfachauswahl (Design D8: „nach der
  // Aktion Auswahl leeren"); bei einer Einzel-Löschung ist das ein No-op.
  clearSelection();
  return true;
}

/** Öffnet den Sammel-Lösch-Dialog für mehrere Notizen (Action-Bar der
 *  Mehrfachauswahl, Task 5.1); ersetzt eine vorherige Auswahl. */
export function requestDeleteNotes(ids: string[]): void {
  ui.noteDeleteIds = [...ids];
}

export function cancelDeleteNotes(): void {
  ui.noteDeleteIds = [];
}

/**
 * Löscht die bestätigten Notizen in einem atomaren Sammel-Lauf. Gibt false
 * zurück, wenn das Backend ablehnt (der Dialog bleibt dann offen).
 */
export async function confirmDeleteNotes(): Promise<boolean> {
  const ids = ui.noteDeleteIds;
  if (ids.length === 0) return true;
  try {
    await bulkDeleteNotes([...ids]);
  } catch {
    return false;
  }
  ui.noteDeleteIds = [];
  clearSelection();
  return true;
}

/** Verschiebt eine Notiz in einen Ordner (`null` = Wurzel). */
export async function moveNoteToFolder(
  noteId: string,
  folderId: string | null,
): Promise<void> {
  await backend.setNoteFolder(noteId, folderId);
  await refreshFolders();
  await refreshNotes();
}

/** Kopiert eine Notiz in einen Ordner (`null` = Wurzel); liefert die Kopie. */
export async function copyNoteToFolder(
  noteId: string,
  folderId: string | null,
): Promise<Note> {
  const copy = await backend.duplicateNote(noteId, folderId);
  await refreshFolders();
  await refreshNotes();
  return copy;
}

// --- Sammel-Aktionen (redesign-note-explorer Task 5) ------------------------

/** Setzt (oder entfernt, `null`) die Farbe eines Ordners und lädt den Baum
 *  neu (Spec: note-folders — Folder color). */
export async function setFolderColor(
  id: string,
  color: string | null,
): Promise<Folder> {
  const folder = await backend.folders.setColor(id, color);
  await refreshFolders();
  return folder;
}

/** Löscht mehrere Ordner (Variante wie bei `deleteFolder`) und lädt Liste
 *  + Baum neu; alles oder nichts. */
export async function bulkDeleteFolders(
  ids: string[],
  deleteContents: boolean,
): Promise<FolderDeleteResult> {
  const result = await backend.folders.bulkRemove(ids, deleteContents);
  await refreshFolders();
  await refreshNotes();
  return result;
}

/** Verschiebt mehrere Ordner unter einen neuen Parent (`null` = Wurzel)
 *  und lädt den Baum neu; ein Zyklus-Ziel wird vom Backend abgelehnt. */
export async function bulkMoveFolders(
  ids: string[],
  newParentId: string | null,
): Promise<void> {
  await backend.folders.bulkMove(ids, newParentId);
  await refreshFolders();
}

/** Verschiebt mehrere Notizen in einen Ordner (`null` = Wurzel) und lädt
 *  Liste + Baum neu; alles oder nichts. */
export async function bulkMoveNotes(
  ids: string[],
  folderId: string | null,
): Promise<number> {
  const changed = await backend.bulkMoveNotes(ids, folderId);
  await refreshFolders();
  await refreshNotes();
  return changed;
}

/** Kopiert mehrere Notizen in einen Ordner (`null` = Wurzel) und lädt
 *  Liste + Baum neu; eine Transaktion über alle Kopien. */
export async function bulkCopyNotes(
  ids: string[],
  folderId: string | null,
): Promise<Note[]> {
  const copies = await backend.bulkCopyNotes(ids, folderId);
  await refreshFolders();
  await refreshNotes();
  return copies;
}

/** Löscht mehrere Notizen und lädt Liste + Baum neu; alles oder nichts. */
export async function bulkDeleteNotes(ids: string[]): Promise<number> {
  const removed = await backend.bulkDeleteNotes(ids);
  await refreshFolders();
  await refreshNotes();
  return removed;
}

export async function refreshNotes(): Promise<void> {
  const query = ui.searchQuery.trim() || null;
  try {
    notes.splice(
      0,
      notes.length,
      ...(await backend.listNotes({
        query,
        tag: ui.activeTagId,
        // Suche über alle Ordner (flach, Spec: note-folders — Suche); nur
        // ohne Query gilt der Ordner-Filter (Direkt-Notizen des Ordners).
        folder: query ? null : ui.activeFolderId,
      })),
    );
    ui.notesLoaded = true;
  } catch {
    // Backend fehlt (Browser ohne Tauri): Liste bleibt leer, UI meldet es.
    ui.notesLoaded = false;
  }
  try {
    const tagCounts = await backend.tagCounts(query);
    tagsState.counts = tagCounts;
  } catch {
    // Zähler dürfen die Liste nie bremsen.
  }
}

export function selectNote(id: string | null): void {
  ui.selectedNoteId = id;
  ui.isNewNote = false;
  if (id !== null) ui.compactEditorOpen = true;
}

/** Neuen (leeren) Entwurf öffnen — in allen Layouts. */
export function startNewNote(): void {
  ui.selectedNoteId = null;
  ui.isNewNote = true;
  ui.compactEditorOpen = true;
}

export function closeCompactEditor(): void {
  ui.compactEditorOpen = false;
  ui.isNewNote = false;
}

// --- Entwürfe (Task 6.2/6.3) ------------------------------------------------

export function draftFor(id: string): NoteDraft {
  if (!drafts[id]) {
    drafts[id] = {
      title: "",
      bodyText: "",
      bodyJson: null,
      tagIds: [],
      dirty: false,
      loaded: false,
    };
  }
  return drafts[id];
}

/** Entwurfsschlüssel der offenen Notiz: echte ID oder „neu“. */
export function currentDraftKey(): string | null {
  return ui.selectedNoteId ?? (ui.isNewNote ? "neu" : null);
}

/**
 * Vollständigen Inhalt einer Notiz in den Entwurf laden (beim Erstbetreten).
 * `loaded` verhindert Mehrfachabrufe; zwischenzeitlich_editierte Entwürfe
 * (dirty) werden nicht überschrieben.
 */
export async function loadNoteIntoDraft(id: string): Promise<void> {
  const draft = draftFor(id);
  if (draft.loaded || draft.dirty) return;
  const full = await backend.getNote(id);
  if (draft.dirty) return; // Race: Nutzer hat schon getippt.
  draft.title = full.title;
  draft.bodyText = full.bodyText;
  draft.tagIds = full.tags.map((t) => t.id);
  draft.bodyJson = isRichDocJSON(full.bodyJson)
    ? full.bodyJson
    : docJSONFromText(full.bodyText);
  draft.loaded = true;
}

/** Verwirft alle Entwürfe (nach „Alle Daten löschen“). */
export function clearAllDrafts(): void {
  for (const key of Object.keys(drafts)) delete drafts[key];
}

/**
 * Speichert den Entwurf `key` (Bestandsnotiz oder Erstentwurf „neu“).
 * Wirft bei Backend-Fehlern; `dirty` bleibt dann true.
 */
export async function saveDraft(key: string): Promise<void> {
  const draft = drafts[key];
  if (!draft) return;
  ui.savingDraft = true;
  try {
    await saveDraftInner(key, draft);
  } finally {
    ui.savingDraft = false;
  }
}

async function saveDraftInner(key: string, draft: NoteDraft): Promise<void> {
  const bodyJson = draft.bodyJson ?? docJSONFromText(draft.bodyText);
  const bodyText = bodyTextFromDocJSON(bodyJson);
  // Nur der Platzhalter-Entwurf „neu" wird angelegt; echte IDs werden
  // immer aktualisiert — auch wenn die Notiz durch einen aktiven
  // Kategorien- oder Suchfilter gerade nicht in der Liste steht.
  if (key === "neu") {
    // Erstentwurf anlegen und Entwurf auf die echte ID umziehen.
    const created = await backend.createNote({
      // Rust validiert leere Titel; der Editor zeigt „Ohne Titel“ als
      // Platzhalter, gespeichert wird ein ausfüllbarer Titel.
      title: draft.title.trim() || "Ohne Titel",
      bodyText,
      bodyJson,
      tagIds: draft.tagIds,
    });
    const fresh = draftFor(created.id);
    fresh.title = created.title;
    fresh.bodyText = created.bodyText;
    fresh.tagIds = created.tags.map((t) => t.id);
    fresh.bodyJson = isRichDocJSON(created.bodyJson)
      ? created.bodyJson
      : bodyJson;
    fresh.dirty = false;
    fresh.loaded = true;
    delete drafts["neu"];
    if (autosaveKey === "neu") autosaveKey = null;
    ui.selectedNoteId = created.id;
    ui.isNewNote = false;
  } else {
    const updated = await backend.updateNote(key, {
      title: draft.title.trim() || "Ohne Titel",
      bodyText,
      bodyJson,
    });
    draft.bodyText = updated.bodyText;
    draft.bodyJson = isRichDocJSON(updated.bodyJson)
      ? updated.bodyJson
      : bodyJson;
    draft.dirty = false;
  }
  await refreshNotes();
}

// --- Tags (Spec: notes — user-defined tags) --------------------------------

/** Lädt die Tag-Liste (und Zähler) aus dem Backend. Ein aktive Filter-Tag,
 * das nicht mehr existiert (z. B. nach Backup-Ersatz), wird aufgehoben. */
export async function refreshTags(): Promise<void> {
  try {
    const list = await backend.listTags();
    tagsState.list = list;
    if (ui.activeTagId && !list.some((t) => t.id === ui.activeTagId)) {
      ui.activeTagId = null;
    }
    tagsState.counts = await backend.tagCounts(ui.searchQuery.trim() || null);
  } catch {
    // Backend fehlt: Tag-Filter bleibt leer.
  }
}

/** Tag anlegen; wirft bei leerem/zu langem/dupliziertem Namen. */
export async function createTag(name: string): Promise<Tag> {
  const tag = await backend.createTag(name);
  await refreshTags();
  return tag;
}

/** Tag umbenennen; wirft bei ungültigem/dupliziertem Namen. */
export async function renameTag(id: string, name: string): Promise<Tag> {
  const tag = await backend.renameTag(id, name);
  await refreshTags();
  return tag;
}

/**
 * Tag löschen (Zuordnungen verschwinden mit). War der gelöschte Tag der
 * aktive Filter, wechselt die Liste zurück auf „alle Tags“.
 */
export async function deleteTag(id: string): Promise<void> {
  await backend.deleteTag(id);
  if (ui.activeTagId === id) ui.activeTagId = null;
  await refreshTags();
  await refreshNotes();
}

/**
 * Tag-Zuordnung einer Notiz umschalten (Editor-Chips). Beim Erstentwurf
 * („neu") gilt die Wahl erst beim Anlegen; bei Bestandsnotizen wird sofort
 * gespeichert und Liste + Zähler aktualisiert. Ausgangsbasis ist die
 * geladene Listen-Zeile — der Entwurf kann noch nicht geladen sein.
 */
export async function toggleNoteTag(key: string, tagId: string): Promise<void> {
  if (key === "neu") {
    const draft = draftFor(key);
    draft.tagIds = draft.tagIds.includes(tagId)
      ? draft.tagIds.filter((id) => id !== tagId)
      : [...draft.tagIds, tagId];
    return;
  }
  const row = notes.find((n) => n.id === key);
  const currentIds = row ? row.tags.map((t) => t.id) : [];
  const nextIds = currentIds.includes(tagId)
    ? currentIds.filter((id) => id !== tagId)
    : [...currentIds, tagId];
  const newTags = await backend.setNoteTags(key, nextIds);
  if (row) row.tags = newTags;
  const draft = drafts[key];
  if (draft) draft.tagIds = newTags.map((t) => t.id);
  await refreshNotes();
}

/** Setzt den Tag-Zustand zurück (nach „Alle Daten löschen"). */
export function clearTagsState(): void {
  tagsState.list = [];
  tagsState.counts = {};
  ui.activeTagId = null;
}

// --- Autosave (Task 6.3) ----------------------------------------------------

const AUTOSAVE_DEBOUNCE_MS = 800;
let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
let autosaveKey: string | null = null;

/**
 * Vom Editor bei jeder Änderung aufzurufen: markiert den Entwurf als
 * ungespeichert und plant bei aktivem Autosave das Debounce-Speichern.
 */
export function markDraftChanged(key: string): void {
  const draft = draftFor(key);
  draft.dirty = true;
  if (settings.autosave) scheduleAutosave(key);
}

function scheduleAutosave(key: string): void {
  if (autosaveTimer !== null) clearTimeout(autosaveTimer);
  autosaveKey = key;
  autosaveTimer = setTimeout(() => {
    autosaveTimer = null;
    const k = autosaveKey;
    autosaveKey = null;
    if (k && drafts[k]?.dirty && settings.autosave) {
      saveDraft(k).catch(() => {
        // Fehler bleiben im Entwurf (dirty); explizites Speichern kann es
        // erneut versuchen.
      });
    }
  }, AUTOSAVE_DEBOUNCE_MS);
}

/** Bricht ein geplantes (noch nicht fälliges) Autosave ab. */
export function cancelAutosave(): void {
  if (autosaveTimer !== null) {
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
  }
  autosaveKey = null;
}

/**
 * Fälliges/geplantes Autosave sofort ausführen (z. B. vor der Navigation).
 * Wartet bis zum Abschluss, damit keine Änderung verloren geht.
 */
export async function flushAutosave(): Promise<void> {
  if (autosaveTimer === null) return;
  const k = autosaveKey;
  cancelAutosave();
  if (k && drafts[k]?.dirty) {
    await saveDraft(k).catch(() => {});
  }
}

// --- Navigations-Guard (Task 6.3) -------------------------------------------

/**
 * Darf sofort navigiert werden? Ohne offene Änderung immer; mit Änderung
 * nur bei aktivem Autosave (dann wird der Timer geflusst).
 */
function canLeaveNow(): boolean {
  const key = currentDraftKey();
  const draft = key ? drafts[key] : undefined;
  if (!draft || !draft.dirty) return true;
  if (settings.autosave) {
    void flushAutosave();
    return true;
  }
  return false;
}

/** Geschützte Variante von `selectNote` (Notizwechsel). */
export function requestSelectNote(id: string | null): void {
  if (canLeaveNow()) {
    selectNote(id);
    return;
  }
  ui.pendingNav = { area: "notizen", noteId: id, newNote: false, closeEditor: false };
}

/** Geschützte Variante von `startNewNote`. */
export function requestNewNote(): void {
  if (canLeaveNow()) {
    startNewNote();
    return;
  }
  ui.pendingNav = { area: "notizen", noteId: null, newNote: true, closeEditor: false };
}

/** Geschützte Variante von `setActiveArea` (Bereichswechsel). */
export function requestSetArea(a: Area): void {
  if (a === ui.activeArea) return;
  if (canLeaveNow()) {
    setActiveArea(a);
    return;
  }
  ui.pendingNav = {
    area: a,
    noteId: ui.selectedNoteId,
    newNote: ui.isNewNote,
    closeEditor: false,
  };
}

/** Geschützte Variante von `closeCompactEditor` (Zurück-Button). */
export function requestCloseCompactEditor(): void {
  if (canLeaveNow()) {
    closeCompactEditor();
    return;
  }
  ui.pendingNav = {
    area: ui.activeArea,
    noteId: ui.selectedNoteId,
    newNote: ui.isNewNote,
    closeEditor: true,
  };
}

/** Wendet die ausstehende Navigation an und räumt den Guard ab. */
function finishPendingNav(): void {
  const nav = ui.pendingNav;
  ui.pendingNav = null;
  if (!nav) return;
  ui.activeArea = nav.area;
  if (nav.closeEditor) {
    ui.compactEditorOpen = false;
    return;
  }
  if (nav.newNote) startNewNote();
  else selectNote(nav.noteId);
}

/** Guard abbrechen: Nutzer bleibt stehen, Entwurf bleibt ungespeichert. */
export function cancelPendingNav(): void {
  ui.pendingNav = null;
}

/**
 * Guard-Entscheidung „Speichern“: sichert den offenen Entwurf und
 * navigiert erst danach. Gibt false zurück, wenn das Speichern fehlschlug
 * (Dialog bleibt offen, Nutzer kann erneut versuchen oder verwerfen).
 */
export async function savePendingNav(): Promise<boolean> {
  const key = currentDraftKey();
  if (key && drafts[key]?.dirty) {
    try {
      await saveDraft(key);
    } catch {
      return false;
    }
  }
  finishPendingNav();
  return true;
}

/** Guard-Entscheidung „Verwerfen“: navigiert ohne zu speichern. */
export function discardPendingNav(): void {
  finishPendingNav();
}

// --- Navigation „eine Ebene höher“ (Nav-Knopf im aktiven Bereich) ----------

/**
 * Komponenteneigener Handler für den Nav-Knopf im eigenen Bereich. Der
 * Einstellungsbereich registriert sein Kompakt-Untermenü (Kartenliste ↔
 * Gruppenseite) hier, weil dieser Zustand in der Komponente lebt; die
 * übrigen Ebenen bedient `requestNavUp` direkt aus dem Store. Der Handler
 * liefert `true`, wenn er den Druck verbraucht hat; die Rückgabe-Funktion
 * meldet wieder ab (Muster wie `registerBackHandler` in androidBack).
 */
const navUpHandlers: Partial<Record<Area, () => boolean>> = {};

export function registerNavUpHandler(
  area: Area,
  handler: () => boolean,
): () => void {
  navUpHandlers[area] = handler;
  return () => {
    if (navUpHandlers[area] === handler) delete navUpHandlers[area];
  };
}

/**
 * Der Nav-Knopf des bereits aktiven Bereichs wechselt nicht den Bereich,
 * sondern führt eine Ebene nach oben (Nutzer-Feedback Dez 2026):
 *
 * - Notizen: Lesefläche (oberste Ebene), dann Kompakt-Editor →
 *   Listenübersicht; ungespeicherte Änderungen öffnen den Guard, wie der
 *   Zurück-Knopf des Editors. Steht die Übersicht an, ist der Knopf ohne
 *   Wirkung.
 * - Bibel: der registrierte Handler (Nutzer-Feedback Dez 2026) führt den
 *   Druck von Kapitel-Leser/Kapitel-Raster/Suche zurück auf die Übersicht
 *   mit dem Bücher-Raster; steht die Übersicht an, ist der Knopf ohne
 *   Wirkung.
 * - Einstellungen: der registrierte Handler schließt das Kompakt-
 *   Untermenü (Gruppenseite/Suche → Kartenliste); steht die Kartenliste
 *   an, ist der Knopf ohne Wirkung.
 * - Import: keine Ebenen — ohne Wirkung.
 *
 * Der Bereichswechsel über einen anderen Knopf bleibt unberührt: der
 * Zustand (offener Editor, Entwurf) überlebt den Wechsel, die aktuelle
 * Notiz kommt beim Zurückwechseln wieder.
 */
export function requestNavUp(): void {
  const area = ui.activeArea;
  if (area === "notizen") {
    if (reading.open) {
      closeReader();
      return;
    }
    if (ui.compactEditorOpen) {
      requestCloseCompactEditor();
    }
    return;
  }
  navUpHandlers[area]?.();
}

// --- Löschen mit Bestätigung (Task 6.2) -------------------------------------

/** Öffnet das Lösch-Bestätigungs-Dialog für die Notiz `id`. */
export function requestDeleteNote(id: string): void {
  ui.deleteConfirmId = id;
}

export function cancelDeleteNote(): void {
  ui.deleteConfirmId = null;
}

/**
 * Löscht die bestätigte Notiz. Gibt false zurück, wenn das Backend
 * ablehnt (Dialog bleibt offen).
 */
export async function confirmDeleteNote(): Promise<boolean> {
  const id = ui.deleteConfirmId;
  if (!id) return true;
  try {
    await backend.deleteNote(id);
  } catch {
    return false;
  }
  ui.deleteConfirmId = null;
  delete drafts[id];
  if (autosaveKey === id) cancelAutosave();
  if (ui.selectedNoteId === id) {
    ui.selectedNoteId = null;
    ui.isNewNote = false;
    ui.compactEditorOpen = false;
  }
  await refreshNotes();
  return true;
}

/** Direkter Löschpfad ohne UI (Tests); nutzt denselben Backend-Pfad. */
export async function deleteSelectedNote(): Promise<void> {
  const id = ui.selectedNoteId;
  if (!id) return;
  await backend.deleteNote(id);
  delete drafts[id];
  selectNote(null);
  await refreshNotes();
}

// --- In-Memory-Backend (Tests und Browser ohne Tauri) ----------------------

function memoryBackend(): Backend {
  let seq = 0;
  let tagSeq = 0;
  let folderSeq = 0;
  const store = new Map<string, Note>();
  const tags = new Map<string, Tag>();
  interface MemFolder {
    id: string;
    name: string;
    parentId: string | null;
    /** Ordner-Farbe (`#rrggbb`) oder null (Spiegel von Rust). */
    color: string | null;
  }
  const folders = new Map<string, MemFolder>();
  const now = () => new Date().toISOString();
  const fold = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replaceAll("ß", "ss")
      .replaceAll("ẞ", "ss")
      .toLowerCase();
  const matches = (n: Note, q: string) =>
    fold(n.title).includes(q) || fold(n.bodyText).includes(q);

  // Spiegel der Rust-Validierung (tags.rs): getrimmt, nicht leer, max.
  // 40 Zeichen; Eindeutigkeit über die gefaltete Namen. Die Meldung sagt
  // „Kategorie" (UI-Bezeichnung), intern bleibt es Tags.
  const validateTagName = (name: string): string => {
    const trimmed = name.trim();
    if (!trimmed) throw new Error("Der Kategorie-Name darf nicht leer sein.");
    if ([...trimmed].length > 40) {
      throw new Error("Der Kategorie-Name darf höchstens 40 Zeichen lang sein.");
    }
    return trimmed;
  };
  const ensureNameFree = (name: string, exceptId: string | null): void => {
    const f = fold(name);
    for (const t of tags.values()) {
      if (t.id !== exceptId && fold(t.name) === f) {
        throw new Error("Eine Kategorie mit diesem Namen existiert bereits.");
      }
    }
  };
  const tagsByIds = (ids: string[]): Tag[] => {
    const out: Tag[] = [];
    for (const id of ids) {
      const t = tags.get(id);
      if (!t) throw new Error(`Unbekannte Kategorie: ${id}`);
      out.push({ ...t });
    }
    out.sort((a, b) => a.name.localeCompare(b.name, "de"));
    return out;
  };

  // Spiegel der Rust-Validierung (folders.rs): getrimmt, nicht leer, max.
  // 60 Zeichen; Eindeutigkeit pro Parent über die gefalteten Namen.
  const validateFolderName = (name: string): string => {
    const trimmed = name.trim();
    if (!trimmed) throw new Error("Der Ordner-Name darf nicht leer sein.");
    if ([...trimmed].length > 60) {
      throw new Error("Der Ordner-Name darf höchstens 60 Zeichen lang sein.");
    }
    return trimmed;
  };
  const ensureFolderParent = (parentId: string | null): void => {
    if (parentId !== null && !folders.has(parentId)) {
      throw new Error(`Ordner ${parentId} nicht gefunden`);
    }
  };
  const ensureFolderNameFree = (
    name: string,
    parentId: string | null,
    exceptId: string | null,
  ): void => {
    const f = fold(name);
    for (const o of folders.values()) {
      if (
        o.id !== exceptId &&
        o.parentId === parentId &&
        fold(o.name) === f
      ) {
        throw new Error(
          "Ein Ordner mit diesem Namen existiert bereits unter diesem Elternordner.",
        );
      }
    }
  };
  // Spiegel der Rust-Validierung (folders.rs): #rrggbb (genau 7 Zeichen,
  // # vorangestellt, Rest ASCII-Hex); null = Farbe entfernen.
  const validateColor = (color: string): void => {
    if (
      color.length !== 7 ||
      color[0] !== "#" ||
      !/^#[0-9a-fA-F]{6}$/.test(color)
    ) {
      throw new Error("Ungültige Farbe: erwartet #rrggbb.");
    }
  };
  /** Notizen direkt in einem Ordner. */
  const notesInFolder = (folderId: string): Note[] =>
    [...store.values()].filter((n) => n.folderId === folderId);
  /** Direkte Unterordner (alphabetisch), für Tree und Löschen. */
  const childrenOf = (parentId: string | null): MemFolder[] =>
    [...folders.values()]
      .filter((f) => f.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name, "de"));
  /** Rekursive Notizenzahl eines Ordners (direkt + Unterordner). */
  const folderTotal = (folderId: string): number =>
    notesInFolder(folderId).length +
    childrenOf(folderId).reduce((sum, c) => sum + folderTotal(c.id), 0);
  /** Alle Ordner-Kennungen eines Subtrees (selbst + alle Nachfahren) —
   *  Spiegel von `collect_subtree_ids` in Rust. */
  const collectSubtreeIds = (rootIds: string[]): Set<string> => {
    const ids = new Set<string>(rootIds);
    let grew = true;
    while (grew) {
      grew = false;
      for (const f of folders.values()) {
        if (f.parentId !== null && ids.has(f.parentId) && !ids.has(f.id)) {
          ids.add(f.id);
          grew = true;
        }
      }
    }
    return ids;
  };
  /** Geflachter Baum (Vororder) mit Tiefe und Zählern — Spiegel von
   *  `folder_tree` in Rust. */
  const buildFolderTree = (): FolderNode[] => {
    const out: FolderNode[] = [];
    const walk = (parentId: string | null, depth: number): void => {
      for (const f of childrenOf(parentId)) {
        out.push({
          id: f.id,
          name: f.name,
          parentId: f.parentId,
          depth,
          noteCount: notesInFolder(f.id).length,
          totalCount: folderTotal(f.id),
          color: f.color,
        });
        walk(f.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  };

  return {
    async listNotes({ query, tag, folder }) {
      let rows = [...store.values()];
      if (folder) {
        // Direkter Filter (Explorer Drill-down): nur Notizen DIREKT im
        // Ordner, keine Unterordner (Spiegel von Rust, Spec: note-folders).
        if (!folders.has(folder)) throw new Error(`Ordner ${folder} nicht gefunden`);
        rows = rows.filter((n) => n.folderId === folder);
      }
      if (tag) rows = rows.filter((n) => n.tags.some((t) => t.id === tag));
      if (query) {
        const q = fold(query);
        rows = rows.filter((n) => matches(n, q));
      }
      rows.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
      return rows.map((n) => ({
        id: n.id,
        title: n.title,
        snippet: n.bodyText.slice(0, 96) + (n.bodyText.length > 96 ? "…" : ""),
        folderId: n.folderId,
        createdAt: n.createdAt,
        updatedAt: n.updatedAt,
        tags: n.tags,
      }));
    },
    async getNote(id) {
      const n = store.get(id);
      if (!n) throw new Error(`Eintrag nicht gefunden: ${id}`);
      return n;
    },
    async createNote({ title, bodyText, bodyJson, sourceKind, tagIds, folderId }) {
      const id = `mem-${++seq}`;
      const json = bodyJson ?? docJSONFromText(bodyText);
      // Zielordner prüfen wie das Rust-Backend (klare Meldung statt stumm).
      if (folderId != null && !folders.has(folderId)) {
        throw new Error(`Ordner nicht gefunden: ${folderId}`);
      }
      const n: Note = {
        id,
        title,
        bodyJson: json,
        bodyText: bodyText || bodyTextFromDocJSON(json),
        sourceKind: sourceKind ?? "manual",
        // Ohne Auswahl startet die Notiz ordnerlos (Spiegel von Rust).
        folderId: folderId ?? null,
        createdAt: now(),
        updatedAt: now(),
        tags: tagsByIds(tagIds ?? []),
      };
      store.set(id, n);
      return n;
    },
    async updateNote(id, { title, bodyText, bodyJson }) {
      const n = store.get(id);
      if (!n) throw new Error(`Eintrag nicht gefunden: ${id}`);
      if (title !== undefined) n.title = title;
      if (bodyJson !== undefined) {
        n.bodyJson = bodyJson;
        n.bodyText = bodyText ?? bodyTextFromDocJSON(bodyJson);
      } else if (bodyText !== undefined) {
        n.bodyText = bodyText;
        n.bodyJson = docJSONFromText(bodyText);
      }
      n.updatedAt = now();
      return n;
    },
    async deleteNote(id) {
      if (!store.delete(id)) throw new Error(`Eintrag nicht gefunden: ${id}`);
    },
    async listTags() {
      return [...tags.values()].sort((a, b) =>
        a.name.localeCompare(b.name, "de"),
      );
    },
    async createTag(name) {
      const trimmed = validateTagName(name);
      ensureNameFree(trimmed, null);
      const id = `tag-${++tagSeq}`;
      const tag: Tag = { id, name: trimmed };
      tags.set(id, tag);
      return { ...tag };
    },
    async renameTag(id, name) {
      const tag = tags.get(id);
      if (!tag) throw new Error(`Tag nicht gefunden: ${id}`);
      const trimmed = validateTagName(name);
      ensureNameFree(trimmed, id);
      tag.name = trimmed;
      // Zugordnete Notizen spiegeln den neuen Namen.
      for (const n of store.values()) {
        n.tags = n.tags.map((t) => (t.id === id ? { ...tag } : t));
      }
      return { ...tag };
    },
    async deleteTag(id) {
      if (!tags.delete(id)) throw new Error(`Tag nicht gefunden: ${id}`);
      for (const n of store.values()) {
        n.tags = n.tags.filter((t) => t.id !== id);
      }
    },
    async setNoteTags(noteId, tagIds) {
      const n = store.get(noteId);
      if (!n) throw new Error(`Eintrag nicht gefunden: ${noteId}`);
      n.tags = tagsByIds(tagIds);
      return n.tags.map((t) => ({ ...t }));
    },
    async setNoteFolder(noteId, folderId) {
      const n = store.get(noteId);
      if (!n) throw new Error(`Eintrag nicht gefunden: ${noteId}`);
      ensureFolderParent(folderId);
      n.folderId = folderId;
      // updated_at bleibt unverändert (Spiegel von Rust: Listenposition).
      return n;
    },
    async duplicateNote(noteId, folderId) {
      const src = store.get(noteId);
      if (!src) throw new Error(`Eintrag nicht gefunden: ${noteId}`);
      ensureFolderParent(folderId);
      const id = `mem-${++seq}`;
      const copy: Note = {
        id,
        title: src.title,
        bodyJson: src.bodyJson,
        bodyText: src.bodyText,
        sourceKind: src.sourceKind,
        folderId,
        createdAt: now(),
        updatedAt: now(),
        tags: src.tags.map((t) => ({ ...t })),
      };
      store.set(id, copy);
      return copy;
    },
    async bulkMoveNotes(ids, folderId) {
      // Alles oder nichts: erst alle Notizen prüfen, dann ändern.
      for (const id of ids) {
        if (!store.has(id)) throw new Error(`Eintrag nicht gefunden: ${id}`);
      }
      ensureFolderParent(folderId);
      for (const id of ids) {
        store.get(id)!.folderId = folderId;
      }
      return ids.length;
    },
    async bulkCopyNotes(ids, folderId) {
      // Alles oder nichts: erst alle prüfen, dann alle Kopien anlegen.
      for (const id of ids) {
        if (!store.has(id)) throw new Error(`Eintrag nicht gefunden: ${id}`);
      }
      ensureFolderParent(folderId);
      const copies: Note[] = [];
      for (const id of ids) {
        const src = store.get(id)!;
        const newId = `mem-${++seq}`;
        const copy: Note = {
          id: newId,
          title: src.title,
          bodyJson: src.bodyJson,
          bodyText: src.bodyText,
          sourceKind: src.sourceKind,
          folderId,
          createdAt: now(),
          updatedAt: now(),
          tags: src.tags.map((t) => ({ ...t })),
        };
        store.set(newId, copy);
        copies.push(copy);
      }
      return copies;
    },
    async bulkDeleteNotes(ids) {
      // Alles oder nichts: erst alle prüfen, dann löschen.
      for (const id of ids) {
        if (!store.has(id)) throw new Error(`Eintrag nicht gefunden: ${id}`);
      }
      for (const id of ids) store.delete(id);
      return ids.length;
    },
    async tagCounts(query) {
      const counts: Record<string, number> = {};
      let rows = [...store.values()];
      if (query) {
        const q = fold(query);
        rows = rows.filter((n) => matches(n, q));
      }
      for (const n of rows) {
        for (const t of n.tags) counts[t.id] = (counts[t.id] ?? 0) + 1;
      }
      return counts;
    },
    async deleteNotesByTag(tagId) {
      // Unbekannter Tag ist ein Fehler (Spiegel von Rust: kein „0 gelöscht“).
      if (!tags.has(tagId)) throw new Error(`Tag nicht gefunden: ${tagId}`);
      let removed = 0;
      for (const [id, n] of [...store]) {
        if (n.tags.some((t) => t.id === tagId)) {
          store.delete(id);
          removed += 1;
        }
      }
      return removed;
    },
    folders: {
      async list() {
        return {
          nodes: buildFolderTree(),
          // „Alle Notizen" zählt nur Notizen OHNE Ordner (Badge-Regel: was
          // beim Öffnen des Explorers auf der Wurzel-Ebene sichtbar ist).
          rootCount: [...store.values()].filter((n) => n.folderId === null)
            .length,
        };
      },
      async create(name, parentId) {
        const trimmed = validateFolderName(name);
        const pid = parentId ?? null;
        ensureFolderParent(pid);
        ensureFolderNameFree(trimmed, pid, null);
        const id = `folder-${++folderSeq}`;
        folders.set(id, { id, name: trimmed, parentId: pid, color: null });
        return { id, name: trimmed, parentId: pid, color: null };
      },
      async rename(id, name) {
        const f = folders.get(id);
        if (!f) throw new Error(`Ordner ${id} nicht gefunden`);
        const trimmed = validateFolderName(name);
        ensureFolderNameFree(trimmed, f.parentId, id);
        f.name = trimmed;
        return { id: f.id, name: f.name, parentId: f.parentId, color: f.color };
      },
      async setColor(id, color) {
        const f = folders.get(id);
        if (!f) throw new Error(`Ordner ${id} nicht gefunden`);
        if (color !== null) validateColor(color);
        f.color = color;
        return { id: f.id, name: f.name, parentId: f.parentId, color: f.color };
      },
      async remove(id, deleteContents) {
        const f = folders.get(id);
        if (!f) throw new Error(`Ordner ${id} nicht gefunden`);
        if (deleteContents) {
          // „Inhalt auch löschen": Subtree (Ordner + Unterordner + alle
          // Notizen daraus) rekursiv und endgültig entfernen.
          const direct = notesInFolder(id).length;
          const subtree = collectSubtreeIds([id]);
          let deletedNotes = 0;
          for (const fid of subtree) {
            deletedNotes += notesInFolder(fid).length;
          }
          for (const n of [...store.values()]) {
            if (n.folderId !== null && subtree.has(n.folderId)) {
              store.delete(n.id);
            }
          }
          for (const fid of subtree) folders.delete(fid);
          return {
            movedNotes: 0,
            subfolderNotes: deletedNotes - direct,
            liftedFolders: 0,
            deletedNotes,
          };
        }
        // „Inhalt behalten": Notizen an die Wurzel, direkte Unterordner
        // eine Ebene hoch (Spiegel von `delete_folder_keep`).
        const movedNotes = notesInFolder(id).length;
        let subfolderNotes = 0;
        const collect = (fid: string): void => {
          for (const child of childrenOf(fid)) {
            subfolderNotes += notesInFolder(child.id).length;
            collect(child.id);
          }
        };
        collect(id);
        const liftedFolders = childrenOf(id).length;
        for (const n of notesInFolder(id)) n.folderId = null;
        for (const child of folders.values()) {
          if (child.parentId === id) child.parentId = f.parentId;
        }
        folders.delete(id);
        return { movedNotes, subfolderNotes, liftedFolders, deletedNotes: 0 };
      },
      async bulkRemove(ids, deleteContents) {
        if (ids.length === 0) {
          return { movedNotes: 0, subfolderNotes: 0, liftedFolders: 0, deletedNotes: 0 };
        }
        // Alles oder nichts: alle Ordner müssen existieren.
        for (const id of ids) {
          if (!folders.has(id)) throw new Error(`Ordner ${id} nicht gefunden`);
        }
        if (deleteContents) {
          // Vereinigter Subtree über alle gewählten Ordner (Überlappungen
          // zusammengelegt, nicht doppelt gezählt).
          const subtree = collectSubtreeIds(ids);
          let direct = 0;
          for (const id of ids) direct += notesInFolder(id).length;
          let subtreeTotal = 0;
          for (const fid of subtree) subtreeTotal += notesInFolder(fid).length;
          for (const n of [...store.values()]) {
            if (n.folderId !== null && subtree.has(n.folderId)) {
              store.delete(n.id);
            }
          }
          for (const fid of subtree) folders.delete(fid);
          return {
            movedNotes: 0,
            subfolderNotes: subtreeTotal - direct,
            liftedFolders: 0,
            deletedNotes: subtreeTotal,
          };
        }
        // „Inhalt behalten": Blätter zuerst, damit überlappende Auswahl
        // (Ordner + Unterordner) angehobene Unterordner nicht doppelt zählt.
        const remaining = new Set(ids);
        let moved = 0;
        let sub = 0;
        let lifted = 0;
        while (remaining.size > 0) {
          const leaves = [...remaining].filter(
            (id) =>
              ![...folders.values()].some(
                (c) => c.parentId === id && remaining.has(c.id),
              ),
          );
          if (leaves.length === 0) {
            throw new Error("Ordner-Löschen abgebrochen: Unerwartete Ordner-Struktur.");
          }
          for (const leaf of leaves) {
            const r = await this.remove(leaf, false);
            moved += r.movedNotes;
            sub += r.subfolderNotes;
            lifted += r.liftedFolders;
            remaining.delete(leaf);
          }
        }
        return { movedNotes: moved, subfolderNotes: sub, liftedFolders: lifted, deletedNotes: 0 };
      },
      async bulkMove(ids, newParentId) {
        if (ids.length === 0) return;
        ensureFolderParent(newParentId);
        for (const id of ids) {
          if (!folders.has(id)) throw new Error(`Ordner ${id} nicht gefunden`);
        }
        // Zyklus-Check (Spiegel von Rust `move_folders`): vom Ziel die
        // Vorfahren-Kette hochwandern; trifft sie einen der gezogenen
        // Ordner (oder das Ziel selbst), würde einer unter seinen eigenen
        // Nachkommen landen → ablehnen, ohne Änderung.
        if (newParentId !== null) {
          const chosen = new Set(ids);
          let cursor: string | null = newParentId;
          let steps = 0;
          while (cursor !== null) {
            steps += 1;
            if (steps > 10_000) {
              throw new Error("Verschieben abgebrochen: Unerwartete Ordner-Struktur.");
            }
            if (chosen.has(cursor)) {
              throw new Error(
                `Verschieben abgelehnt: Ordner „${cursor}“ kann nicht unter einen eigenen Unterordner verschoben werden.`,
              );
            }
            const f = folders.get(cursor);
            cursor = f ? f.parentId : null;
          }
        }
        for (const id of ids) {
          folders.get(id)!.parentId = newParentId;
        }
      },
    },
    async resetAll(_includeBible) {
      // Im In-Memory-Backend gibt es keine Bibel-Datenbank; die Option ist
      // hier bewusst ohne Wirkung (Signatur gespiegelt).
      store.clear();
      tags.clear();
      folders.clear();
      seq = 0;
      tagSeq = 0;
      folderSeq = 0;
    },
  };
}