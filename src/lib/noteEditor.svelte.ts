/**
 * Brücke zwischen Leseflächen/Bibel-Bereich und dem Notiz-Editor
 * (Task 8.7, OpenSpec bible-reader: „In Notiz einfügen").
 *
 * Der Einfüge-Service (`insertReference`) braucht einen lebenden
 * ProseMirror-Editor-Zustand. Sind die Leseflächen (Seitenleiste/Popup)
 * offen, ist der Editor nicht zwingend gemountet (z. B. Bibel-Bereich
 * aktiv) — dann wird der Entwurf lose verarbeitet und zurückgeschrieben.
 *
 * Reihenfolge gemäß Spec:
 * 1. Editor gemountet und registriert  → an der Cursor-Position einfügen
 *    (ohne Fokus am Dokumentende, wenn der Cursor nie gesetzt wurde).
 * 2. Entwurf vorhanden (ausgewählte Notiz oder Erstentwurf „neu")
 *    → getrennt einfügen, Entwurf aktualisieren (Auszug bleibt erhalten).
 * 3. Keine Notiz ausgewählt             → neue Notiz in der Standard-
 *    Kategorie anlegen und dort einfügen.
 */
import { EditorState, type Transaction } from "prosemirror-state";
import type { Node } from "prosemirror-model";
import {
  insertReference,
  type InsertionOptions,
  type InsertionResult,
  type ReferenceTarget,
} from "./insertion";
import { emptyDocJSON, noteSchema, docJSONFromText, type DocJSON } from "./richtext";
import {
  backend,
  currentDraftKey,
  draftFor,
  markDraftChanged,
  refreshNotes,
  selectNote,
} from "./state.svelte";

/** Minimal-API, das der gemountete Editor bereitstellt. */
export interface NoteEditorApi {
  insert(target: ReferenceTarget, opts?: InsertionOptions): Promise<InsertionResult>;
  /**
   * Öffnet den Referenz-Picker (Buch → Kapitel → Vers) an der Cursor-
   * Position. Optional: nicht jeder Aufrufer braucht ihn — die Phone-
   * Werkzeugleiste („+ Bibelstelle" oben in der Kategorienerihe) nutzt ihn.
   */
  openPicker?(): void;
}

/** Registry — nur ein Editor kann „der Notiz-Editor" sein. */
export const noteEditor = $state<{ api: NoteEditorApi | null }>({ api: null });

export function setNoteEditorApi(api: NoteEditorApi | null): void {
  noteEditor.api = api;
}

/** Baut einen Dokument-Knoten aus JSON (mit Klartext-Fallback). */
function buildDoc(json: DocJSON | null, bodyText: string): Node {
  try {
    return noteSchema.nodeFromJSON(json ?? docJSONFromText(bodyText));
  } catch {
    return noteSchema.nodeFromJSON(emptyDocJSON());
  }
}

/** Löst eine Referenz in einer losen EditorState auf (Entwurfs-Pfad). */
async function insertIntoJson(
  json: DocJSON | null,
  bodyText: string,
  target: ReferenceTarget,
  opts: InsertionOptions,
): Promise<{ result: InsertionResult; json: DocJSON }> {
  const state = EditorState.create({ doc: buildDoc(json, bodyText), schema: noteSchema });
  const trs: Transaction[] = [];
  const result = await insertReference(state, (tr) => trs.push(tr), target, opts);
  const nextJson =
    trs.length > 0 ? (state.apply(trs[0]).doc.toJSON() as DocJSON) : (json ?? emptyDocJSON());
  return { result, json: nextJson };
}

/**
 * Fügt eine Bibelstelle in die aktuelle Notiz ein (Spec-Regeln oben).
 * `createdNoteId` ist gesetzt, wenn keine Notiz offen war und eine neue
 * Standard-Kategorie-Notiz angelegt wurde.
 */
export async function insertBibleReference(
  target: ReferenceTarget,
  opts: InsertionOptions = {},
): Promise<InsertionResult & { createdNoteId?: string }> {
  // 1) Gemounteter Editor: direkt einfügen (Cursor-Position).
  const api = noteEditor.api;
  if (api) return api.insert(target, opts);

  // 2) Entwurf vorhanden — lose einfügen und zurückschreiben.
  const key = currentDraftKey();
  if (key) {
    const draft = draftFor(key);
    const { result, json } = await insertIntoJson(
      draft.bodyJson,
      draft.bodyText,
      target,
      opts,
    );
    draft.bodyJson = json;
    markDraftChanged(key);
    return result;
  }

  // 3) Keine Notiz ausgewählt: neue, noch nicht kategorisierte Notiz.
  const { result, json } = await insertIntoJson(null, "", target, opts);
  const note = await backend.createNote({
    title: "",
    bodyText: "",
    bodyJson: json,
  });
  await refreshNotes();
  selectNote(note.id);
  return { ...result, createdNoteId: note.id };
}