/**
 * Ordner-Lösch-Bestätigung (add-note-folders 6.2, Multi-Delete in
 * redesign-note-explorer 5.2): Der Dialog bestätigt erst, was dann passiert
 * — „Inhalt behalten" (Notizen rutschen an die Wurzel) oder „Inhalt auch
 * löschen" (rekursiv, endgültig). Neu: mehrere Ordner auf einmal, mit
 * aggregierten Zahlen über den kompletten Auswahl-Unterbau.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import DeleteFolderDialog from "./DeleteFolderDialog.svelte";
import {
  backend,
  ui,
  notes,
  requestDeleteFolder,
  foldersState,
  refreshFolders,
  refreshNotes,
} from "../lib/state.svelte";

/** „Familie" mit zwei Direkt-Notizen und „Briefe" mit drei — die Unterebene
 *  für den Warntext. Liefert die ID von „Familie". */
async function familyFixture(): Promise<{ famId: string }> {
  const fam = await backend.folders.create("Familie");
  await backend.folders.create("Briefe", fam.id);
  await refreshFolders();
  const briefe = foldersState.list.find((f) => f.name === "Briefe")!;
  for (let i = 0; i < 2; i++) {
    const n = await backend.createNote({ title: `Familie ${i}`, bodyText: "f" });
    await backend.setNoteFolder(n.id, fam.id);
  }
  for (let i = 0; i < 3; i++) {
    const n = await backend.createNote({ title: `Brief ${i}`, bodyText: "b" });
    await backend.setNoteFolder(n.id, briefe.id);
  }
  // Zähler (noteCount) stimmen erst nach dem erneuten Laden des Baums.
  await refreshFolders();
  await refreshNotes();
  return { famId: fam.id };
}

beforeEach(async () => {
  await backend.resetAll();
  notes.splice(0, notes.length);
  ui.folderDeleteIds = [];
});

afterEach(() => {
  cleanup();
  ui.folderDeleteIds = [];
});

describe("Ordner-Lösch-Bestätigung (add-note-folders 6.2, bulk 5.2)", () => {
  it("Warnt mit dem aggregierten Count; Default ist „Inhalt behalten“", async () => {
    const { famId } = await familyFixture();
    requestDeleteFolder(famId);
    render(DeleteFolderDialog);

    // Titel nennt den Ordner, Warnbox zählt alle 5 Notizen (2 direkt + 3
    // in „Briefe“), Unterordner werden hochgehoben.
    expect(screen.getByTestId("delete-folder-dialog")).toBeTruthy();
    expect(screen.getByTestId("delete-folder-title").textContent).toContain(
      "Familie",
    );
    expect(screen.getByTestId("delete-folder-aggregate").textContent).toBe(
      "5 Notizen",
    );
    expect(screen.getByTestId("delete-folder-sub").textContent).toContain(
      "3 Notizen in Unterordnern",
    );
    expect(screen.getByTestId("delete-folder-sub").textContent).toContain(
      "1 Unterordner",
    );
    // Default: „Inhalt behalten“ ist vorausgewählt, die Endgültigkeit nicht.
    expect(
      (screen.getByTestId("delete-folder-keep") as HTMLInputElement).checked,
    ).toBe(true);
    expect(
      (screen.getByTestId("delete-folder-recursive") as HTMLInputElement)
        .checked,
    ).toBe(false);
  });

  it("Abbrechen löscht nichts", async () => {
    const { famId } = await familyFixture();
    requestDeleteFolder(famId);
    render(DeleteFolderDialog);

    await fireEvent.click(screen.getByTestId("delete-folder-cancel"));
    expect(screen.queryByTestId("delete-folder-dialog")).toBeNull();
    expect(ui.folderDeleteIds).toEqual([]);
    expect(foldersState.list.some((f) => f.id === famId)).toBe(true);
    expect(notes.length).toBe(5);
  });

  it("„Inhalt behalten“ hebt Unterordner hoch und rutscht die Notizen an die Wurzel", async () => {
    const { famId } = await familyFixture();
    requestDeleteFolder(famId);
    render(DeleteFolderDialog);

    await fireEvent.click(screen.getByTestId("delete-folder-confirm"));
    // fireEvent wartet nicht auf den async Handler; auf den finalen
    // State-Reset warten (er folgt nach beiden Refresh-Läufen).
    await vi.waitFor(() => expect(ui.folderDeleteIds).toEqual([]));
    expect(foldersState.list.some((f) => f.id === famId)).toBe(false);
    // „Briefe“ wurde eine Ebene hochgehoben (bleibt erhalten).
    const briefe = foldersState.list.find((f) => f.name === "Briefe");
    expect(briefe).toBeTruthy();
    expect(briefe!.parentId).toBeNull();
    // Direkt-Notizen werden root-Notizen; die Notizen in „Briefe“ bleiben
    // in „Briefe“ (Backend-Keep-Semantik: nur Direkt-Inhalt wandert).
    expect(notes.length).toBe(5);
    expect(
      notes
        .filter((n) => n.title.startsWith("Familie"))
        .every((n) => n.folderId === null),
    ).toBe(true);
    expect(notes.filter((n) => n.folderId === briefe!.id).length).toBe(3);
  });

  it("„Inhalt auch löschen“ entfernt den Ordner samt Unterordner UND Notizen endgültig", async () => {
    const { famId } = await familyFixture();
    requestDeleteFolder(famId);
    render(DeleteFolderDialog);

    // Endgültige Variante wählen (danger), dann bestätigen.
    await fireEvent.click(screen.getByTestId("delete-folder-recursive"));
    await fireEvent.click(screen.getByTestId("delete-folder-confirm"));
    await vi.waitFor(() => expect(ui.folderDeleteIds).toEqual([]));
    expect(foldersState.list.some((f) => f.id === famId)).toBe(false);
    expect(foldersState.list.some((f) => f.name === "Briefe")).toBe(false);
    expect(notes.length).toBe(0);
  });

  it("Bulk-Count über zwei Ordner addiert sich (inkl. gemeinsamer Unterordner-Zählung)", async () => {
    // „Familie“ (5 Notizen, darunter „Briefe“) + „Briefe“ selbst: Die
    // Aggregation zählt jeden Ordner des Unterbaus genau einmal — „Briefe“
    // taucht als eigener Auswahl-Eintrag UND als Unterordner von „Familie“
    // nicht doppelt auf.
    const { famId } = await familyFixture();
    const briefe = foldersState.list.find((f) => f.name === "Briefe")!;
    requestDeleteFolder(famId);
    ui.folderDeleteIds.push(briefe.id);
    render(DeleteFolderDialog);

    // 5 Notizen (alle), Unterordner: nur „Briefe“ (einmal, nicht doppelt).
    expect(screen.getByTestId("delete-folder-aggregate").textContent).toBe(
      "5 Notizen",
    );
    expect(screen.getByTestId("delete-folder-sub").textContent).toContain(
      "1 Unterordner",
    );

    await fireEvent.click(screen.getByTestId("delete-folder-recursive"));
    await fireEvent.click(screen.getByTestId("delete-folder-confirm"));
    await vi.waitFor(() => expect(ui.folderDeleteIds).toEqual([]));
    expect(foldersState.list.length).toBe(0);
    expect(notes.length).toBe(0);
  });
});