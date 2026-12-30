/**
 * Ordner-State (add-note-folders Task 3.1): Der Baum wird beim Laden geholt
 * und nach jeder Mutation neu geladen; Verschieben/Kopieren laufen über die
 * neuen IPC-Befehle; der Ordner-Filter wandert als `folder` in die Listen-
 * Anfrage. Getestet wird der echte `tauriBackend`-Adapter gegen einen
 * gemockten `invoke` — so werden Wrapper und State zusammen geprüft.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: mocks.invoke,
  isTauri: async () => true,
}));

import {
  copyNoteToFolder,
  createFolder,
  deleteFolder,
  foldersState,
  moveNoteToFolder,
  refreshFolders,
  renameFolder,
  setActiveFolder,
  setBackend,
  ui,
} from "./state.svelte";
import { tauriBackend } from "./api";

/** Baum-Fixtur: „Studium“ (Wurzel) mit Unterordner „Briefe“. */
const TREE = [
  {
    id: "f1",
    name: "Studium",
    parentId: null,
    depth: 0,
    noteCount: 2,
    totalCount: 3,
    color: null,
  },
  {
    id: "f2",
    name: "Briefe",
    parentId: "f1",
    depth: 1,
    noteCount: 1,
    totalCount: 1,
    color: "#3b82f6",
  },
];

/** Standard-Antwort von `folders_list`: Baum + Wurzel-Zähler (Notizen ohne
 *  Ordner — Badge-Regel „was beim Öffnen sichtbar ist“). */
const TREE_RESPONSE = { nodes: TREE, rootCount: 5 };

/** Beantwortet jeden bekannten Befehl; unbekannte Befehle werfen laut. */
function respond(
  handlers: Record<string, (args: Record<string, unknown>) => unknown>,
): void {
  mocks.invoke.mockImplementation(
    async (cmd: string, args?: Record<string, unknown>) => {
      const handler = handlers[cmd];
      if (!handler) throw new Error(`Unerwarteter Befehl: ${cmd}`);
      return handler(args ?? {});
    },
  );
}

/** Standard-Antworten: leerer Baum, leere Liste, neutrale Mutationen. */
function defaultHandlers(
  overrides: Record<string, (args: Record<string, unknown>) => unknown> = {},
): void {
  respond({
    folders_list: () => ({
      nodes: TREE.map((f) => ({ ...f })),
      rootCount: TREE_RESPONSE.rootCount,
    }),
    notes_list: () => [],
    notes_tag_counts: () => ({}),
    folder_create: (args) => ({
      id: "f-neu",
      name: args.name,
      parentId: args.parentId ?? null,
      color: null,
    }),
    folder_rename: (args) => ({ id: args.id, name: args.name, parentId: null, color: null }),
    folder_delete: () => ({
      movedNotes: 2,
      subfolderNotes: 1,
      liftedFolders: 1,
      deletedNotes: 0,
    }),
    notes_set_folder: (args) => ({ id: args.noteId, folderId: args.folderId }),
    notes_duplicate: (args) => ({
      id: "n-kopie",
      title: "Kopie",
      folderId: args.folderId,
    }),
    folder_set_color: (args) => ({
      id: args.id,
      name: "Studium",
      parentId: null,
      color: args.color ?? null,
    }),
    folders_bulk_delete: () => ({
      movedNotes: 0,
      subfolderNotes: 0,
      liftedFolders: 0,
      deletedNotes: 0,
    }),
    folders_bulk_move: () => undefined,
    notes_bulk_move: () => 0,
    notes_bulk_copy: () => [],
    notes_bulk_delete: () => 0,
    ...overrides,
  });
}

beforeEach(() => {
  mocks.invoke.mockReset();
  setBackend(tauriBackend);
  // Modul-State der Tests zurücksetzen (State ist modul-global).
  foldersState.list.splice(0, foldersState.list.length);
  foldersState.rootCount = 0;
  ui.activeFolderId = null;
  ui.searchQuery = "";
  ui.activeTagId = null;
  ui.notesLoaded = false;
});

describe("refreshFolders", () => {
  it("lädt den Baum aus dem Backend", async () => {
    defaultHandlers();
    await refreshFolders();
    expect(foldersState.list).toEqual(TREE);
    expect(foldersState.rootCount).toBe(TREE_RESPONSE.rootCount);
    expect(mocks.invoke).toHaveBeenCalledWith("folders_list");
  });

  it("lässt einen nicht mehr vorhandenen aktiven Filter auf die Wurzel fallen", async () => {
    ui.activeFolderId = "f-geloescht";
    defaultHandlers({ folders_list: () => ({ nodes: [], rootCount: 0 }) });
    await refreshFolders();
    expect(ui.activeFolderId).toBeNull();
  });

  it("behält einen aktiven Filter, wenn der Ordner noch existiert", async () => {
    ui.activeFolderId = "f1";
    defaultHandlers();
    await refreshFolders();
    expect(ui.activeFolderId).toBe("f1");
  });
});

describe("Ordner-Mutationen laden den Baum neu", () => {
  it("createFolder ruft folder_create und lädt danach den Baum", async () => {
    const calls: string[] = [];
    defaultHandlers({
      folders_list: () => {
        calls.push("folders_list");
        return { nodes: [], rootCount: 0 };
      },
      folder_create: (args) => {
        calls.push("folder_create");
        return { id: "f-neu", name: args.name, parentId: args.parentId ?? null };
      },
    });
    const folder = await createFolder("Seminar", null);
    expect(folder.name).toBe("Seminar");
    expect(calls).toEqual(["folder_create", "folders_list"]);
    expect(mocks.invoke).toHaveBeenCalledWith("folder_create", {
      name: "Seminar",
      parentId: null,
    });
  });

  it("renameFolder ruft folder_rename mit ID und Name", async () => {
    defaultHandlers();
    await renameFolder("f1", "Neu");
    expect(mocks.invoke).toHaveBeenCalledWith("folder_rename", {
      id: "f1",
      name: "Neu",
    });
  });

  it("deleteFolder ruft folder_delete und lädt Liste + Baum neu", async () => {
    const calls: string[] = [];
    defaultHandlers({
      folder_delete: () => {
        calls.push("folder_delete");
        return {
          movedNotes: 2,
          subfolderNotes: 1,
          liftedFolders: 1,
          deletedNotes: 0,
        };
      },
      folders_list: () => {
        calls.push("folders_list");
        return { nodes: [], rootCount: 0 };
      },
      notes_list: () => {
        calls.push("notes_list");
        return [];
      },
    });
    const result = await deleteFolder("f1");
    expect(result).toEqual({
      movedNotes: 2,
      subfolderNotes: 1,
      liftedFolders: 1,
      deletedNotes: 0,
    });
    // Standard: „Inhalt behalten“ (deleteContents = false).
    expect(mocks.invoke).toHaveBeenCalledWith("folder_delete", {
      id: "f1",
      deleteContents: false,
    });
    expect(calls).toEqual(["folder_delete", "folders_list", "notes_list"]);
  });

  it("deleteFolder mit „Inhalt auch löschen“ reicht deleteContents = true", async () => {
    defaultHandlers({
      folder_delete: () => ({
        movedNotes: 0,
        subfolderNotes: 3,
        liftedFolders: 0,
        deletedNotes: 4,
      }),
    });
    const result = await deleteFolder("f1", true);
    expect(mocks.invoke).toHaveBeenCalledWith("folder_delete", {
      id: "f1",
      deleteContents: true,
    });
    expect(result.deletedNotes).toBe(4);
  });
});

describe("Farbe und Sammel-Aktionen (redesign-note-explorer)", () => {
  it("folderSetColor ruft folder_set_color mit ID und Farbe", async () => {
    defaultHandlers({
      folder_set_color: (args) => ({
        id: args.id,
        name: "Studium",
        parentId: null,
        color: args.color,
      }),
    });
    const { setFolderColor } = await import("./state.svelte");
    const folder = await setFolderColor("f1", "#ff0000");
    expect(mocks.invoke).toHaveBeenCalledWith("folder_set_color", {
      id: "f1",
      color: "#ff0000",
    });
    expect(folder.color).toBe("#ff0000");
  });

  it("foldersBulkDelete ruft folders_bulk_delete mit IDs und Variante", async () => {
    defaultHandlers({
      folders_bulk_delete: () => ({
        movedNotes: 0,
        subfolderNotes: 5,
        liftedFolders: 0,
        deletedNotes: 7,
      }),
    });
    const { bulkDeleteFolders } = await import("./state.svelte");
    const result = await bulkDeleteFolders(["f1", "f2"], true);
    expect(mocks.invoke).toHaveBeenCalledWith("folders_bulk_delete", {
      ids: ["f1", "f2"],
      deleteContents: true,
    });
    expect(result.deletedNotes).toBe(7);
  });

  it("foldersBulkMove ruft folders_bulk_move mit IDs und Ziel", async () => {
    defaultHandlers();
    const { bulkMoveFolders } = await import("./state.svelte");
    await bulkMoveFolders(["f1"], "f2");
    expect(mocks.invoke).toHaveBeenCalledWith("folders_bulk_move", {
      ids: ["f1"],
      newParentId: "f2",
    });
  });

  it("Die Notiz-Bulk-Aktionen rufen die richtigen Befehle auf", async () => {
    defaultHandlers({
      notes_bulk_move: () => 3,
      notes_bulk_copy: () => [{ id: "n-k1" }, { id: "n-k2" }],
      notes_bulk_delete: () => 2,
    });
    const { bulkMoveNotes, bulkCopyNotes, bulkDeleteNotes } = await import(
      "./state.svelte"
    );
    expect(await bulkMoveNotes(["n1", "n2", "n3"], "f2")).toBe(3);
    expect(mocks.invoke).toHaveBeenCalledWith("notes_bulk_move", {
      ids: ["n1", "n2", "n3"],
      folderId: "f2",
    });
    expect((await bulkCopyNotes(["n1", "n2"], null)).length).toBe(2);
    expect(mocks.invoke).toHaveBeenCalledWith("notes_bulk_copy", {
      ids: ["n1", "n2"],
      folderId: null,
    });
    expect(await bulkDeleteNotes(["n1", "n2"])).toBe(2);
    expect(mocks.invoke).toHaveBeenCalledWith("notes_bulk_delete", {
      ids: ["n1", "n2"],
    });
  });
});

describe("Verschieben und Kopieren", () => {
  it("moveNoteToFolder ruft notes_set_folder und lädt Liste + Baum", async () => {
    const calls: string[] = [];
    defaultHandlers({
      notes_set_folder: (args) => {
        calls.push("notes_set_folder");
        return { id: args.noteId, folderId: args.folderId };
      },
      folders_list: () => {
        calls.push("folders_list");
        return { nodes: TREE, rootCount: TREE_RESPONSE.rootCount };
      },
      notes_list: () => {
        calls.push("notes_list");
        return [];
      },
    });
    await moveNoteToFolder("n1", "f2");
    expect(mocks.invoke).toHaveBeenCalledWith("notes_set_folder", {
      noteId: "n1",
      folderId: "f2",
    });
    expect(calls).toEqual(["notes_set_folder", "folders_list", "notes_list"]);
  });

  it("copyNoteToFolder ruft notes_duplicate mit Zielordner", async () => {
    defaultHandlers();
    const copy = await copyNoteToFolder("n1", null);
    expect(mocks.invoke).toHaveBeenCalledWith("notes_duplicate", {
      noteId: "n1",
      folderId: null,
    });
    expect(copy.id).toBe("n-kopie");
  });
});

describe("Ordner-Filter", () => {
  it("setActiveFolder setzt den Filter und fragt die Liste mit folder ab", async () => {
    const listArgs: Array<Record<string, unknown>> = [];
    defaultHandlers({
      notes_list: (args) => {
        listArgs.push(args);
        return [];
      },
    });
    await setActiveFolder("f1");
    expect(ui.activeFolderId).toBe("f1");
    expect(listArgs.at(-1)).toMatchObject({ folder: "f1" });
  });

  it("refreshNotes übergibt den aktiven Ordner-Filter", async () => {
    ui.activeFolderId = "f2";
    const listArgs: Array<Record<string, unknown>> = [];
    defaultHandlers({
      notes_list: (args) => {
        listArgs.push(args);
        return [];
      },
    });
    const { refreshNotes } = await import("./state.svelte");
    await refreshNotes();
    expect(listArgs.at(-1)).toMatchObject({ folder: "f2" });
  });
});