/**
 * FolderPickerDialog (redesign-note-explorer Task 5.3): der Ziel-Ordner-
 * Picker in seinen Formen
 *
 * - Einzel-Modus (portiert aus NoteListPane-Zeiten): „… verschieben/kopieren“
 *   für eine Notiz; Bestätigung ruft `moveNoteToFolder`/`copyNoteToFolder`.
 * - Sammel-Modus (`ids` + `kind`): die Action-Bar der Mehrfachauswahl öffnet
 *   den Dialog für alle gewählten IDs; Bestätigung läuft atomar über
 *   `bulkMoveNotes`/`bulkCopyNotes`/`bulkMoveFolders`. Ein Zyklus-Ziel lehnt
 *   das Backend ab — der Fehler erscheint im Dialog, der bleibt offen.
 * - Abbrechen/Escape schließen nur (onDone) und ändern nichts.
 *
 * Alles gegen das In-Memory-Backend; die Plattform kommt aus dem gemockten
 * `platformKind`-Befehl (Muster: ExplorerPane.test.ts).
 *
 * Konvention: jedes `fireEvent.*` wird geawaitet; Bestätigungen sind async
 * (Backend + Refresh-Kette) — assertions laufen in `vi.waitFor`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import FolderPickerDialog from "./FolderPickerDialog.svelte";
import { platformKind } from "../lib/api";
import { initPlatform } from "../lib/platform.svelte";
import {
  backend,
  foldersState,
  notes,
  tagsState,
  ui,
  refreshFolders,
  refreshNotes,
} from "../lib/state.svelte";

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, platformKind: vi.fn() };
});

const platformKindMock = vi.mocked(platformKind);

/** Notiz anlegen (bodyText ist Pflicht im Backend-Vertrag). */
async function seed(title: string): Promise<string> {
  const note = await backend.createNote({
    title,
    bodyText: `Inhalt von ${title}`,
  });
  return note.id;
}

beforeEach(async () => {
  platformKindMock.mockReset();
  platformKindMock.mockResolvedValue("desktop");
  await initPlatform();
  await backend.resetAll();
  ui.activeArea = "notizen";
  ui.selectedNoteId = null;
  ui.searchQuery = "";
  ui.activeFolderId = null;
  ui.activeTagId = null;
  ui.folderDeleteIds = [];
  ui.noteDeleteIds = [];
  foldersState.list.splice(0, foldersState.list.length);
  foldersState.rootCount = 0;
  tagsState.list.splice(0, tagsState.list.length);
  tagsState.counts = {};
  notes.splice(0, notes.length);
});

afterEach(() => {
  cleanup();
});

describe("FolderPickerDialog — Einzel-Modus", () => {
  it("verschiebt eine Notiz in den Zielordner und meldt den Erfolg", async () => {
    const ziel = await backend.folders.create("Archiv");
    const id = await seed("Brief");
    await refreshFolders();
    const onDone = vi.fn();
    render(FolderPickerDialog, {
      props: { noteId: id, noteTitle: "Brief", mode: "move", onDone },
    });
    expect(screen.getByTestId("folder-picker-title").textContent).toBe(
      "„Brief“ verschieben",
    );
    expect(screen.getByTestId("folder-picker-sub").textContent).toContain(
      "Zielordner",
    );
    await fireEvent.click(screen.getByTestId(`picker-${ziel.id}`));
    await fireEvent.click(screen.getByTestId("folder-picker-confirm"));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(notes.find((n) => n.id === id)?.folderId).toBe(ziel.id);
  });

  it("kopiert eine Notiz; das Original bleibt unverändert", async () => {
    const ziel = await backend.folders.create("Archiv");
    const id = await seed("Brief");
    await refreshFolders();
    const onDone = vi.fn();
    render(FolderPickerDialog, {
      props: { noteId: id, noteTitle: "Brief", mode: "copy", onDone },
    });
    expect(screen.getByTestId("folder-picker-title").textContent).toBe(
      "„Brief“ kopieren",
    );
    await fireEvent.click(screen.getByTestId(`picker-${ziel.id}`));
    await fireEvent.click(screen.getByTestId("folder-picker-confirm"));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    // Original bleibt in der Wurzel; die Kopie sitzt im Zielordner.
    expect(notes.find((n) => n.id === id)?.folderId).toBeNull();
    expect(notes.filter((n) => n.folderId === ziel.id).length).toBe(1);
  });
});

describe("FolderPickerDialog — Sammel-Modus (Task 5.3)", () => {
  it("verschiebt alle gewählten Notizen atomar in den Zielordner", async () => {
    const ziel = await backend.folders.create("Archiv");
    const a = await seed("A");
    const b = await seed("B");
    await refreshFolders();
    const onConfirmed = vi.fn();
    const onDone = vi.fn();
    render(FolderPickerDialog, {
      props: {
        ids: [a, b],
        kind: "notes",
        mode: "move",
        onConfirmed,
        onDone,
      },
    });
    expect(screen.getByTestId("folder-picker-title").textContent).toBe(
      "2 Notizen verschieben",
    );
    expect(screen.getByTestId("folder-picker-sub").textContent).toContain(
      "Zielordner",
    );
    await fireEvent.click(screen.getByTestId(`picker-${ziel.id}`));
    await fireEvent.click(screen.getByTestId("folder-picker-confirm"));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(notes.find((n) => n.id === a)?.folderId).toBe(ziel.id);
    expect(notes.find((n) => n.id === b)?.folderId).toBe(ziel.id);
    // Erfolg ist gemeldet, bevor der Dialog schließt (Host liest pickerReq).
    expect(onConfirmed).toHaveBeenCalledTimes(1);
  });

  it("kopiert alle gewählten Notizen; Originale bleiben unverändert", async () => {
    const ziel = await backend.folders.create("Archiv");
    const a = await seed("A");
    const b = await seed("B");
    await refreshFolders();
    const onDone = vi.fn();
    render(FolderPickerDialog, {
      props: {
        ids: [a, b],
        kind: "notes",
        mode: "copy",
        onDone,
      },
    });
    expect(screen.getByTestId("folder-picker-title").textContent).toBe(
      "2 Notizen kopieren",
    );
    await fireEvent.click(screen.getByTestId(`picker-${ziel.id}`));
    await fireEvent.click(screen.getByTestId("folder-picker-confirm"));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(notes.find((n) => n.id === a)?.folderId).toBeNull();
    expect(notes.find((n) => n.id === b)?.folderId).toBeNull();
    expect(notes.filter((n) => n.folderId === ziel.id).length).toBe(2);
  });

  it("verschiebt gewählte Ordner unter den Zielordner", async () => {
    const ziel = await backend.folders.create("Ziel");
    const wanderschar = await backend.folders.create("Wanderschar");
    await refreshFolders();
    const onDone = vi.fn();
    render(FolderPickerDialog, {
      props: {
        ids: [wanderschar.id],
        kind: "folders",
        mode: "move",
        onDone,
      },
    });
    expect(screen.getByTestId("folder-picker-title").textContent).toBe(
      "1 Ordner verschieben",
    );
    await fireEvent.click(screen.getByTestId(`picker-${ziel.id}`));
    await fireEvent.click(screen.getByTestId("folder-picker-confirm"));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(
      foldersState.list.find((f) => f.id === wanderschar.id)?.parentId,
    ).toBe(ziel.id);
  });

  it("lehnt ein Zyklus-Ziel ab: Fehler im Dialog, nichts ändert sich", async () => {
    const eltern = await backend.folders.create("Eltern");
    const unter = await backend.folders.create("Unter", eltern.id);
    await refreshFolders();
    const onDone = vi.fn();
    render(FolderPickerDialog, {
      props: {
        ids: [eltern.id],
        kind: "folders",
        mode: "move",
        onDone,
      },
    });
    // Ziel = eigener Unterordner → das Backend lehnt ab (Zyklus).
    await fireEvent.click(screen.getByTestId(`picker-${unter.id}`));
    await fireEvent.click(screen.getByTestId("folder-picker-confirm"));
    await vi.waitFor(() =>
      expect(screen.getByTestId("folder-picker-error").textContent).not.toBe(
        "",
      ),
    );
    // Der Dialog bleibt offen, es wird kein Erfolg gemeldet, die Struktur
    // ist unverändert.
    expect(screen.getByTestId("folder-picker-dialog")).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    expect(
      foldersState.list.find((f) => f.id === eltern.id)?.parentId,
    ).toBeNull();
  });
});

describe("FolderPickerDialog — Abbrechen", () => {
  it("Abbrechen schließt nur; es ändert sich nichts", async () => {
    const ziel = await backend.folders.create("Archiv");
    const id = await seed("Brief");
    await refreshFolders();
    await refreshNotes();
    const onDone = vi.fn();
    render(FolderPickerDialog, {
      props: { noteId: id, noteTitle: "Brief", mode: "move", onDone },
    });
    // Auswahl treffen, dann abbrechen: der Zielordner wird nicht angewandt.
    await fireEvent.click(screen.getByTestId(`picker-${ziel.id}`));
    await fireEvent.click(screen.getByTestId("folder-picker-cancel"));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(notes.find((n) => n.id === id)?.folderId).toBeNull();
  });

  it("Escape schließt den Dialog", async () => {
    const id = await seed("Brief");
    await refreshFolders();
    await refreshNotes();
    const onDone = vi.fn();
    render(FolderPickerDialog, {
      props: { noteId: id, noteTitle: "Brief", mode: "move", onDone },
    });
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(notes.find((n) => n.id === id)?.folderId).toBeNull();
  });
});