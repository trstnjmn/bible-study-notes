/**
 * Ordner-Lösch-Warnung (add-note-folders Task 6.1): Der Dialog nennt die
 * Anzahl der Notizen im Ordner selbst UND die in seinen Unterordnern und
 * verlangt ausdrückliche Bestätigung. Danach rutschen die direkten Notizen
 * zu „Alle Notizen“, Unterordner eine Ebene hoch; Abbrechen/Escape lassen
 * alles unverändert. Alles gegen das In-Memory-Backend.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import DeleteFolderDialog from "./DeleteFolderDialog.svelte";
import {
  backend,
  foldersState,
  notes,
  refreshFolders,
  refreshNotes,
  requestDeleteFolder,
  ui,
} from "../lib/state.svelte";

/** Fixtur: „Familie“ mit 5 Notizen, Unterordner „Briefe“ mit 3 Notizen. */
async function seedFolder(): Promise<{ parentId: string; childId: string }> {
  const parent = await backend.folders.create("Familie");
  const child = await backend.folders.create("Briefe", parent.id);
  for (let i = 0; i < 5; i++) {
    const n = await backend.createNote({ title: `F${i}`, bodyText: "f" });
    await backend.setNoteFolder(n.id, parent.id);
  }
  for (let i = 0; i < 3; i++) {
    const n = await backend.createNote({ title: `B${i}`, bodyText: "b" });
    await backend.setNoteFolder(n.id, child.id);
  }
  return { parentId: parent.id, childId: child.id };
}

/** Baum + Liste laden, Löschung anfordern und den Dialog rendern. */
async function openDialog(folderId: string): Promise<void> {
  await refreshFolders();
  await refreshNotes();
  requestDeleteFolder(folderId);
  render(DeleteFolderDialog);
}

beforeEach(async () => {
  await backend.resetAll();
  ui.activeFolderId = null;
  ui.searchQuery = "";
  ui.activeTagId = null;
  ui.folderDeleteId = null;
  foldersState.list.splice(0, foldersState.list.length);
  foldersState.rootCount = 0;
});

afterEach(() => {
  cleanup();
  ui.folderDeleteId = null;
});

describe("Warntext nennt beide Zahlen", () => {
  it("nennt 5 Notizen im Ordner und 3 in Unterordnern", async () => {
    // Spec-Szenario „Warning names the counts“.
    const { parentId } = await seedFolder();
    await openDialog(parentId);
    expect(screen.getByTestId("delete-folder-dialog")).toBeTruthy();
    expect(
      screen.getByTestId("delete-folder-sub").textContent,
    ).toContain("Familie");
    expect(
      screen.getByTestId("delete-folder-direct-count").textContent,
    ).toBe("5");
    expect(
      screen.getByTestId("delete-folder-sub-count").textContent,
    ).toBe("3");
  });

  it("lässt den Unterordner-Zähler weg, wenn es keine gibt", async () => {
    const folder = await backend.folders.create("Leer");
    await refreshFolders();
    requestDeleteFolder(folder.id);
    render(DeleteFolderDialog);
    expect(
      screen.getByTestId("delete-folder-direct-count").textContent,
    ).toBe("0");
    expect(screen.queryByTestId("delete-folder-sub-count")).toBeNull();
  });
});

describe("Bestätigung", () => {
  it("Notizen rutschen zur Wurzel, Unterordner eine Ebene hoch", async () => {
    // Spec-Szenario „Notes and subfolders survive the deletion“.
    const { parentId, childId } = await seedFolder();
    await openDialog(parentId);
    await fireEvent.click(screen.getByTestId("delete-folder-confirm"));
    await vi.waitFor(() => {
      expect(ui.folderDeleteId).toBeNull();
      expect(screen.queryByTestId("delete-folder-dialog")).toBeNull();
    });
    // Baum: „Familie“ weg; „Briefe“ ist jetzt ein Wurzel-Ordner.
    expect(foldersState.list.some((f) => f.id === parentId)).toBe(false);
    const child = foldersState.list.find((f) => f.id === childId);
    expect(child).toBeTruthy();
    expect(child?.parentId).toBeNull();
    // Liste: alle 8 Notizen überlebt; keine hängt mehr im gelöschten Ordner.
    expect(notes.length).toBe(8);
    expect(notes.every((n) => n.folderId !== parentId)).toBe(true);
    // Die 5 direkten Notizen sind ordnerlos (Wurzel), die 3 bleiben in „Briefe“.
    expect(notes.filter((n) => n.folderId === null).length).toBe(5);
    expect(notes.filter((n) => n.folderId === childId).length).toBe(3);
  });

  it("setzt den aktiven Ordner-Filter auf die Wurzel zurück", async () => {
    const { parentId } = await seedFolder();
    await refreshFolders();
    ui.activeFolderId = parentId;
    await openDialog(parentId);
    await fireEvent.click(screen.getByTestId("delete-folder-confirm"));
    await vi.waitFor(() => {
      expect(ui.activeFolderId).toBeNull();
    });
  });
});

describe("Abbrechen", () => {
  it("lässt Ordner, Notizen und Unterordner unverändert", async () => {
    // Spec-Szenario „Cancelling keeps everything“.
    const { parentId, childId } = await seedFolder();
    await openDialog(parentId);
    await fireEvent.click(screen.getByTestId("delete-folder-cancel"));
    expect(ui.folderDeleteId).toBeNull();
    expect(screen.queryByTestId("delete-folder-dialog")).toBeNull();
    expect(foldersState.list.some((f) => f.id === parentId)).toBe(true);
    expect(foldersState.list.find((f) => f.id === childId)?.parentId).toBe(
      parentId,
    );
    expect(notes.length).toBe(8);
    expect(notes.every((n) => n.folderId === null || n.folderId === parentId || n.folderId === childId)).toBe(true);
  });

  it("Escape schließt ohne Löschung", async () => {
    const { parentId } = await seedFolder();
    await openDialog(parentId);
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(ui.folderDeleteId).toBeNull();
    expect(screen.queryByTestId("delete-folder-dialog")).toBeNull();
    expect(foldersState.list.some((f) => f.id === parentId)).toBe(true);
  });
});

describe("m-swap-Vertrag (mobile-polish-einschub 5.2)", () => {
  it("Bestätigungs-Knopf trägt m-swap, Trash-Icon, Text und aria-label", async () => {
    const { parentId } = await seedFolder();
    await openDialog(parentId);
    const btn = screen.getByTestId("delete-folder-confirm");
    expect(btn.classList.contains("m-swap")).toBe(true);
    expect(btn.querySelector('svg[data-icon="trash"]')).toBeTruthy();
    expect(btn.querySelector(".btn-text")?.textContent).toBe("Ordner löschen");
    expect(btn.getAttribute("aria-label")).toBe("Ordner löschen");
  });

  it("Abbrechen-Knopf trägt m-swap, X-Icon, Text und aria-label", async () => {
    const { parentId } = await seedFolder();
    await openDialog(parentId);
    const btn = screen.getByTestId("delete-folder-cancel");
    expect(btn.classList.contains("m-swap")).toBe(true);
    expect(btn.querySelector('svg[data-icon="x"]')).toBeTruthy();
    expect(btn.querySelector(".btn-text")?.textContent).toBe("Abbrechen");
    expect(btn.getAttribute("aria-label")).toBe("Abbrechen");
  });
});