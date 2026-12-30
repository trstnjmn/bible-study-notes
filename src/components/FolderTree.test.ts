/**
 * Ordner-Baum (add-note-folders Tasks 3.2 + 6.1): Die Tree über Suche +
 * Kategorie-Filter zeigt die Wurzel „Alle Notizen“ mit der Gesamtzahl und die
 * Ordner als geflachte Liste mit Einrückung und rekursivem Zähler-Badge (der
 * Badge passt zum Filterverhalten: Ordner = Ordner + Unterordner). Klick auf
 * einen Ordner setzt den Ordner-Filter (Parent zeigt auch Unterordner-
 * Notizen), Klick auf die Wurzel hebt ihn auf.
 *
 * Task 6.1: Das ⋯-Menü bietet „Umbenennen“ (Inline-Eingabe mit Enter/Escape,
 * Konfliktnahme aus dem Backend) und „Löschen“ (globale Lösch-Bestätigung
 * über `ui.folderDeleteId`); auf Android ist der ⋯-Button immer sichtbar.
 *
 * Das Filterverhalten wird Ende-zu-Ende gegen das In-Memory-Backend geprüft
 * (Fixtur: „Familie“ mit Kind „Briefe“, Notizen in beiden + eine Wurzel-
 * Notiz). jsdom rechnet Styles nicht: Einrückung läuft über `data-depth`
 * plus Quellen-Check der calc()-Regel (Muster: AppShell.test.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import FolderTree from "./FolderTree.svelte";
import folderTreeSrc from "./FolderTree.svelte?raw";
import { platformKind } from "../lib/api";
import { initPlatform } from "../lib/platform.svelte";
import {
  backend,
  foldersState,
  notes,
  refreshFolders,
  ui,
} from "../lib/state.svelte";

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, platformKind: vi.fn() };
});

const platformKindMock = vi.mocked(platformKind);

/** Fixtur direkt in den State: „Familie“ (Wurzel) mit Kind „Briefe“. */
function seedTree(): void {
  foldersState.list.splice(
    0,
    foldersState.list.length,
    {
      id: "f1",
      name: "Familie",
      parentId: null,
      depth: 0,
      noteCount: 0,
      totalCount: 1,
    },
    {
      id: "f2",
      name: "Briefe",
      parentId: "f1",
      depth: 1,
      noteCount: 1,
      totalCount: 1,
    },
  );
  foldersState.rootCount = 5;
}

/** Text einer Element-Query, Whitespace-normalisiert (Quelltext-Umbrüche). */
function textOf(testId: string): string {
  const el = screen.getByTestId(testId);
  return (el.textContent ?? "").replace(/\s+/g, " ").trim();
}

beforeEach(async () => {
  platformKindMock.mockReset();
  platformKindMock.mockResolvedValue("desktop");
  await initPlatform();
  ui.activeFolderId = null;
  ui.searchQuery = "";
  ui.activeTagId = null;
  ui.folderDeleteId = null;
  // Der In-Memory-Store sammelt über Tests: Notizen/Ordner der vorherigen
  // Fälle würden die Zähler-/Listen-Assertions verfälschen.
  await backend.resetAll();
  foldersState.list.splice(0, foldersState.list.length);
  foldersState.rootCount = 0;
});

afterEach(() => {
  cleanup();
});

describe("Darstellung", () => {
  it("zeigt die Wurzel „Alle Notizen“ mit der Gesamtzahl", () => {
    seedTree();
    render(FolderTree);
    expect(textOf("folder-root")).toContain("Alle Notizen");
    expect(textOf("folder-count-root")).toBe("5");
  });

  it("zeigt Ordner mit rekursivem Zähler als Badge", () => {
    // Spec-Szenario: „Familie“ (mit Kind „Briefe“) und eine Notiz in
    // „Briefe“ → „Familie“ zeigt 1, „Briefe“ zeigt 1.
    seedTree();
    render(FolderTree);
    expect(textOf("folder-f1")).toContain("Familie");
    expect(textOf("folder-count-f1")).toBe("1");
    expect(textOf("folder-f2")).toContain("Briefe");
    expect(textOf("folder-count-f2")).toBe("1");
  });

  it("rückt Unterordner eine Ebene tiefer ein", () => {
    seedTree();
    render(FolderTree);
    const parent = screen.getByTestId("folder-f1");
    const child = screen.getByTestId("folder-f2");
    expect(parent.getAttribute("data-depth")).toBe("0");
    expect(child.getAttribute("data-depth")).toBe("1");
    // Die Einrückung kommt aus der calc()-Regel über `--depth`.
    expect(folderTreeSrc).toContain("--depth");
    expect(folderTreeSrc).toContain("calc(");
  });
});

describe("Filterauswahl", () => {
  it("Klick auf einen Ordner setzt den Ordner-Filter", async () => {
    seedTree();
    render(FolderTree);
    await fireEvent.click(screen.getByTestId("folder-f1"));
    expect(ui.activeFolderId).toBe("f1");
    expect(screen.getByTestId("folder-f1").classList.contains("selected")).toBe(
      true,
    );
    expect(screen.getByTestId("folder-root").classList.contains("selected")).toBe(
      false,
    );
    expect(screen.getByTestId("folder-f1").getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("Klick auf die Wurzel hebt den Filter auf", async () => {
    seedTree();
    render(FolderTree);
    await fireEvent.click(screen.getByTestId("folder-f1"));
    await fireEvent.click(screen.getByTestId("folder-root"));
    expect(ui.activeFolderId).toBeNull();
    expect(screen.getByTestId("folder-root").classList.contains("selected")).toBe(
      true,
    );
    expect(screen.getByTestId("folder-f1").classList.contains("selected")).toBe(
      false,
    );
  });
});

describe("Filter gegen das In-Memory-Backend", () => {
  it("Parent-Ordner zeigt Unterordner-Notizen, Wurzel zeigt alle", async () => {
    // Fixtur: Notiz A in „Familie“, Notiz B im Kind „Briefe“, Notiz C
    // bleibt ordnerlos (Wurzel).
    const familie = await backend.folders.create("Familie");
    const briefe = await backend.folders.create("Briefe", familie.id);
    const noteA = await backend.createNote({ title: "A", bodyText: "a" });
    const noteB = await backend.createNote({ title: "B", bodyText: "b" });
    await backend.createNote({ title: "C", bodyText: "c" });
    await backend.setNoteFolder(noteA.id, familie.id);
    await backend.setNoteFolder(noteB.id, briefe.id);
    await refreshFolders();
    render(FolderTree);

    // „Familie“ wählen → Liste zeigt A (direkt) UND B (Unterordner).
    await fireEvent.click(screen.getByTestId(`folder-${familie.id}`));
    await vi.waitFor(() => {
      expect(ui.activeFolderId).toBe(familie.id);
      expect(notes.map((n) => n.title).sort()).toEqual(["A", "B"]);
    });

    // Wurzel wählen → alle Notizen unabhängig vom Ordner.
    await fireEvent.click(screen.getByTestId("folder-root"));
    await vi.waitFor(() => {
      expect(ui.activeFolderId).toBeNull();
      expect(notes.map((n) => n.title).sort()).toEqual(["A", "B", "C"]);
    });
  });
});

describe("⋯-Menü", () => {
  it("öffnet mit „Umbenennen“ und „Löschen“", async () => {
    seedTree();
    render(FolderTree);
    await fireEvent.click(screen.getByTestId("folder-more-f1"));
    expect(screen.getByTestId("folder-tree-menu")).toBeTruthy();
    expect(screen.getByTestId("folder-ctx-rename").textContent).toContain(
      "Umbenennen",
    );
    expect(screen.getByTestId("folder-ctx-delete").textContent).toContain(
      "Löschen",
    );
  });

  it("Menü-Einträge sind m-swap mit Icon, Text und aria-label (5.2)", async () => {
    seedTree();
    render(FolderTree);
    await fireEvent.click(screen.getByTestId("folder-more-f1"));
    const rename = screen.getByTestId("folder-ctx-rename");
    const del = screen.getByTestId("folder-ctx-delete");
    expect(rename.classList.contains("m-swap")).toBe(true);
    expect(del.classList.contains("m-swap")).toBe(true);
    expect(rename.querySelector('svg[data-icon="pen"]')).toBeTruthy();
    expect(del.querySelector('svg[data-icon="trash"]')).toBeTruthy();
    expect(rename.querySelector(".btn-text")?.textContent).toBe("Umbenennen");
    expect(del.querySelector(".btn-text")?.textContent).toBe("Löschen");
    expect(rename.getAttribute("aria-label")).toBe("Umbenennen");
    expect(del.getAttribute("aria-label")).toBe("Löschen");
  });

  it("„Löschen“ fordert die globale Lösch-Bestätigung an", async () => {
    seedTree();
    render(FolderTree);
    await fireEvent.click(screen.getByTestId("folder-more-f1"));
    await fireEvent.click(screen.getByTestId("folder-ctx-delete"));
    expect(ui.folderDeleteId).toBe("f1");
    expect(screen.queryByTestId("folder-tree-menu")).toBeNull();
  });

  it("Scrim-Klick und Escape schließen das Menü", async () => {
    seedTree();
    render(FolderTree);
    await fireEvent.click(screen.getByTestId("folder-more-f1"));
    await fireEvent.click(screen.getByTestId("folder-ctx-scrim"));
    expect(screen.queryByTestId("folder-tree-menu")).toBeNull();
    await fireEvent.click(screen.getByTestId("folder-more-f1"));
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("folder-tree-menu")).toBeNull();
  });
});

describe("Inline-Umbenennen", () => {
  /** Ordner direkt ins Backend legen und den Baum laden. */
  async function seedOne(name = "Familie"): Promise<string> {
    const f = await backend.folders.create(name);
    await refreshFolders();
    return f.id;
  }

  /** ⋯-Menü eines Ordners öffnen und „Umbenennen“ wählen. */
  async function startRename(id: string): Promise<void> {
    await fireEvent.click(screen.getByTestId(`folder-more-${id}`));
    await fireEvent.click(screen.getByTestId("folder-ctx-rename"));
  }

  it("zeigt ein vorausgefülltes Eingabefeld statt der Filterschaltfläche", async () => {
    const id = await seedOne("Familie");
    render(FolderTree);
    await startRename(id);
    const input = screen.getByTestId("folder-rename-input") as HTMLInputElement;
    expect(input.value).toBe("Familie");
    // Die Filterschaltfläche ist währenddessen ersetzt.
    expect(screen.queryByTestId(`folder-${id}`)).toBeNull();
  });

  it("Bestätigung benennt um und aktualisiert den Baum", async () => {
    const id = await seedOne("Familie");
    render(FolderTree);
    await startRename(id);
    const input = screen.getByTestId("folder-rename-input") as HTMLInputElement;
    await fireEvent.input(input, { target: { value: "Brieffreunde" } });
    await fireEvent.click(screen.getByTestId("folder-rename-confirm"));
    await vi.waitFor(() => {
      expect(
        foldersState.list.find((f) => f.id === id)?.name,
      ).toBe("Brieffreunde");
      // Eingabefeld ist weg, der Baum zeigt den neuen Namen.
      expect(screen.queryByTestId("folder-rename-input")).toBeNull();
      expect(screen.getByTestId(`folder-${id}`).textContent).toContain(
        "Brieffreunde",
      );
    });
  });

  it("Enter bestätigt, Escape bricht ab", async () => {
    const id = await seedOne("Familie");
    render(FolderTree);
    // Escape: Abbruch, der Name bleibt.
    await startRename(id);
    const input = screen.getByTestId("folder-rename-input") as HTMLInputElement;
    await fireEvent.input(input, { target: { value: "Abbruch" } });
    await fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByTestId("folder-rename-input")).toBeNull();
    expect(foldersState.list.find((f) => f.id === id)?.name).toBe("Familie");
    // Enter: bestätigen.
    await startRename(id);
    const input2 = screen.getByTestId(
      "folder-rename-input",
    ) as HTMLInputElement;
    await fireEvent.input(input2, { target: { value: "Enter-Weg" } });
    await fireEvent.keyDown(input2, { key: "Enter" });
    await vi.waitFor(() => {
      expect(
        foldersState.list.find((f) => f.id === id)?.name,
      ).toBe("Enter-Weg");
    });
  });

  it("leerer Name deaktiviert die Bestätigung", async () => {
    const id = await seedOne("Familie");
    render(FolderTree);
    await startRename(id);
    const input = screen.getByTestId("folder-rename-input") as HTMLInputElement;
    await fireEvent.input(input, { target: { value: "   " } });
    expect(
      (screen.getByTestId("folder-rename-confirm") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    await fireEvent.input(input, { target: { value: "Ja" } });
    expect(
      (screen.getByTestId("folder-rename-confirm") as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("Namenskonflikt zeigt die Backend-Meldung und behält den alten Namen", async () => {
    const a = await backend.folders.create("Familie");
    const b = await backend.folders.create("Arbeit");
    await refreshFolders();
    render(FolderTree);
    await startRename(b.id);
    const input = screen.getByTestId("folder-rename-input") as HTMLInputElement;
    await fireEvent.input(input, { target: { value: "Familie" } });
    await fireEvent.click(screen.getByTestId("folder-rename-confirm"));
    await vi.waitFor(() => {
      expect(screen.getByTestId("folder-rename-error").textContent).toContain(
        "existiert bereits",
      );
    });
    // Die Umbenennung bleibt offen; der Ordner heißt weiterhin „Arbeit“.
    expect(screen.getByTestId("folder-rename-input")).toBeTruthy();
    expect(foldersState.list.find((f) => f.id === b.id)?.name).toBe("Arbeit");
    expect(foldersState.list.find((f) => f.id === a.id)?.name).toBe("Familie");
  });
});

describe("⋯-Button-Sichtbarkeit", () => {
  it("ist auf Android immer sichtbar (touch-always)", async () => {
    platformKindMock.mockResolvedValue("android");
    await initPlatform();
    seedTree();
    render(FolderTree);
    expect(
      screen.getByTestId("folder-more-f1").classList.contains("touch-always"),
    ).toBe(true);
  });

  it("ist auf Desktop nur per Hover erreichbar", async () => {
    seedTree();
    render(FolderTree);
    expect(
      screen.getByTestId("folder-more-f1").classList.contains("touch-always"),
    ).toBe(false);
  });
});