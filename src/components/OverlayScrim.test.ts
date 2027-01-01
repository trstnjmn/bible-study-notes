/**
 * Außenklick schließt Overlays (Design D8, Task 6.1): Jeder Scrim ruft
 * dieselbe Abbruchfunktion wie Escape/Abbrechen — nur bei Klick auf den
 * Scrim selbst und nicht, solange eine Aktion läuft.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import DeleteNoteDialog from "./DeleteNoteDialog.svelte";
import DeleteFolderDialog from "./DeleteFolderDialog.svelte";
import SaveGuardDialog from "./SaveGuardDialog.svelte";
import ExternalSearchDialog from "./ExternalSearchDialog.svelte";
import TagManagerDialog from "./TagManagerDialog.svelte";
import NwtImportDialog from "./NwtImportDialog.svelte";
import MwbImportDialog from "./MwbImportDialog.svelte";
import GenericImportDialog from "./GenericImportDialog.svelte";
import PasteNoteDialog from "./PasteNoteDialog.svelte";
import {
  backend,
  foldersState,
  notes,
  refreshFolders,
  refreshNotes,
  requestDeleteFolder,
  requestDeleteNote,
  tagsState,
  ui,
} from "../lib/state.svelte";
import { importFlow, resetImportFlow } from "../lib/importFlow.svelte";

function innerDialog(scrim: HTMLElement): HTMLElement {
  const el = scrim.querySelector<HTMLElement>("[role=dialog]");
  expect(el).toBeTruthy();
  return el!;
}

beforeEach(async () => {
  await backend.resetAll();
  notes.splice(0, notes.length);
  foldersState.list.splice(0, foldersState.list.length);
  tagsState.list.splice(0, tagsState.list.length);
  ui.deleteConfirmId = null;
  ui.folderDeleteIds = [];
  ui.pendingNav = null;
  ui.savingDraft = false;
  ui.tagManagerOpen = false;
  resetImportFlow();
});

afterEach(() => {
  cleanup();
  resetImportFlow();
  ui.deleteConfirmId = null;
  ui.folderDeleteIds = [];
  ui.pendingNav = null;
  ui.savingDraft = false;
  ui.tagManagerOpen = false;
  vi.restoreAllMocks();
});

describe("Außenklick schließt Dialoge (Task 6.1)", () => {
  it("DeleteNoteDialog: Scrim schließt, Inhalt nicht, Escape weiterhin", async () => {
    const n = await backend.createNote({ title: "A", bodyText: "x" });
    await refreshNotes();
    requestDeleteNote(n.id);
    render(DeleteNoteDialog);
    const scrim = screen.getByTestId("delete-dialog");
    await fireEvent.click(innerDialog(scrim));
    expect(screen.getByTestId("delete-dialog")).toBeTruthy();
    await fireEvent.click(scrim);
    expect(screen.queryByTestId("delete-dialog")).toBeNull();
    expect(ui.deleteConfirmId).toBeNull();

    requestDeleteNote(n.id);
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("delete-dialog")).toBeNull();
  });

  it("DeleteFolderDialog: Scrim schließt, Inhalt nicht", async () => {
    const f = await backend.folders.create("Ordner");
    await refreshFolders();
    requestDeleteFolder(f.id);
    render(DeleteFolderDialog);
    const scrim = screen.getByTestId("delete-folder-dialog");
    await fireEvent.click(innerDialog(scrim));
    expect(ui.folderDeleteIds).toEqual([f.id]);
    await fireEvent.click(scrim);
    expect(screen.queryByTestId("delete-folder-dialog")).toBeNull();
    expect(ui.folderDeleteIds).toEqual([]);
  });

  it("SaveGuardDialog: Scrim schließt wie Escape, während des Speicherns nicht", async () => {
    ui.pendingNav = {
      area: "notizen",
      noteId: null,
      newNote: true,
      closeEditor: false,
    };
    render(SaveGuardDialog);
    const scrim = screen.getByTestId("save-guard");
    await fireEvent.click(innerDialog(scrim));
    expect(ui.pendingNav).not.toBeNull();

    ui.savingDraft = true;
    await fireEvent.click(scrim);
    expect(ui.pendingNav).not.toBeNull();
    ui.savingDraft = false;

    await fireEvent.click(scrim);
    expect(ui.pendingNav).toBeNull();
    expect(screen.queryByTestId("save-guard")).toBeNull();
  });

  it("ExternalSearchDialog: Scrim ruft onCancel, busy sperrt", async () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(ExternalSearchDialog, {
      props: { text: "Text", onCancel, onConfirm },
    });
    const scrim = screen.getByTestId("external-search-dialog");
    await fireEvent.click(innerDialog(scrim));
    expect(onCancel).not.toHaveBeenCalled();

    cleanup();
    render(ExternalSearchDialog, {
      props: { text: "Text", busy: true, onCancel, onConfirm },
    });
    const busyScrim = screen.getByTestId("external-search-dialog");
    await fireEvent.click(busyScrim);
    expect(onCancel).not.toHaveBeenCalled();

    cleanup();
    render(ExternalSearchDialog, {
      props: { text: "Text", onCancel, onConfirm },
    });
    await fireEvent.click(screen.getByTestId("external-search-dialog"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("TagManagerDialog: Scrim schließt, Inhalt nicht, busy sperrt", async () => {
    ui.tagManagerOpen = true;
    let resolveCreate: ((t: { id: string; name: string }) => void) | null = null;
    const pending = new Promise<{ id: string; name: string }>((res) => {
      resolveCreate = res;
    });
    vi.spyOn(backend, "createTag").mockReturnValue(pending);
    render(TagManagerDialog);
    const scrim = screen.getByTestId("tag-manager-dialog");
    await fireEvent.click(innerDialog(scrim));
    expect(ui.tagManagerOpen).toBe(true);

    const input = screen.getByTestId("tag-new-input") as HTMLInputElement;
    input.value = "Neu";
    await fireEvent.input(input);
    await fireEvent.click(screen.getByTestId("tag-create"));
    await fireEvent.click(scrim);
    expect(ui.tagManagerOpen).toBe(true);
    resolveCreate!({ id: "t-x", name: "Neu" });
    await vi.waitFor(() => expect(input.value).toBe(""));

    await fireEvent.click(scrim);
    expect(ui.tagManagerOpen).toBe(false);
    expect(screen.queryByTestId("tag-manager-dialog")).toBeNull();
  });

  it("NwtImportDialog: Scrim schließt unless busy", async () => {
    importFlow.dialog = "nwt-preview";
    importFlow.nwtPreview = {
      previewId: "p",
      title: "Test",
      language: "Deutsch",
      year: "2026",
      bookCount: 66,
      chapterCount: 1189,
      verseCount: 31078,
      existingBible: false,
      existingImportedAt: null,
    };
    render(NwtImportDialog);
    const scrim = screen.getByTestId("nwt-dialog");
    await fireEvent.click(innerDialog(scrim));
    expect(importFlow.dialog).toBe("nwt-preview");
    importFlow.busy = true;
    await fireEvent.click(scrim);
    expect(importFlow.dialog).toBe("nwt-preview");
    importFlow.busy = false;
    await fireEvent.click(scrim);
    expect(importFlow.dialog).toBeNull();
  });

  it("MwbImportDialog: Scrim schließt unless busy", async () => {
    importFlow.dialog = "mwb-preview";
    importFlow.mwbPreview = {
      previewId: "p",
      weekCount: 1,
      weeks: [{ weekId: 1, title: "Woche", exists: false }],
    };
    importFlow.mwbWeeks = [
      { weekId: 1, title: "Woche", importedTitle: "Woche", exists: false, checked: true },
    ];
    render(MwbImportDialog);
    const scrim = screen.getByTestId("mwb-dialog");
    await fireEvent.click(innerDialog(scrim));
    expect(importFlow.dialog).toBe("mwb-preview");
    importFlow.busy = true;
    await fireEvent.click(scrim);
    expect(importFlow.dialog).toBe("mwb-preview");
    importFlow.busy = false;
    await fireEvent.click(scrim);
    expect(importFlow.dialog).toBeNull();
  });

  it("GenericImportDialog: Scrim schließt unless busy", async () => {
    importFlow.dialog = "generic-preview";
    importFlow.genericPreview = {
      previewId: "p",
      docCount: 1,
      docs: [{ docId: 1, title: "Dok" }],
    };
    importFlow.genericDocs = [{ docId: 1, title: "Dok", checked: true }];
    render(GenericImportDialog);
    const scrim = screen.getByTestId("generic-dialog");
    await fireEvent.click(innerDialog(scrim));
    expect(importFlow.dialog).toBe("generic-preview");
    importFlow.busy = true;
    await fireEvent.click(scrim);
    expect(importFlow.dialog).toBe("generic-preview");
    importFlow.busy = false;
    await fireEvent.click(scrim);
    expect(importFlow.dialog).toBeNull();
  });

  it("PasteNoteDialog: Scrim schließt unless busy", async () => {
    importFlow.dialog = "paste";
    render(PasteNoteDialog);
    const scrim = screen.getByTestId("paste-dialog");
    await fireEvent.click(innerDialog(scrim));
    expect(importFlow.dialog).toBe("paste");
    importFlow.busy = true;
    await fireEvent.click(scrim);
    expect(importFlow.dialog).toBe("paste");
    importFlow.busy = false;
    await fireEvent.click(scrim);
    expect(importFlow.dialog).toBeNull();
  });
});
