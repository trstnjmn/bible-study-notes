/**
 * Explorer-Pane (redesign-note-explorer Task 4.1): Vollfenster-Drill-down,
 * Views-Umschalter und Ordner-Front. Portiert aus der alten
 * NoteListPane.test.ts (Kontextmenü-Auslöser, Verschieben/Kopieren über den
 * Picker, „Neuer Ordner …", Namenskollision, Top-Sheet-Offset) plus die
 * neuen Explorer-Verhalten:
 *
 * - Drill-down: der Ordner zeigt nur seine DIREKT-Notizen, Unterordner als
 *   Kacheln; Zurück/Brotkrümel navigieren hoch; die Wurzelebene filtert
 *   clientseitig auf notizenlose Notizen.
 * - Badge-Regel D3: die Zähler tragen `noteCount` (Direkt-Zähler), nicht
 *   die rekursive Summe.
 * - Suche füllt flach über alle Ordner (Karten mit Ordner-Label), der
 *   Tag-Filter verengt im Drill-down die Direkt-Notizen.
 * - Views-Umschalter Grid/Liste im Options-Menü (Default geräteabhängig, Wahl
 *   persistiert); dort auch „Neuer Ordner" (Dialog mit Farbwahl, Dez 2026) und
 *   „Kategorien verwalten" (Dez 2026, Kopf entschlacken).
 * - Ordner-⋯-Menü (FolderTreeMenu): Umbenennen (Inline), Farbe (Swatch-
 *   Palette), „Neuer Unterordner …" (Dialog, navigiert hinein), Löschen.
 * - Mehrfachauswahl (Task 5.1, Design D8): Mode-Schalter, Ctrl/Cmd-Klick und
 *   langer Druck starten den Modus; Action-Bar mit Sammel-Löschen/-Verschieben/-
 *   Kopieren (Notizen) bzw. -Löschen/-Verschieben (Ordner); nach der Aktion
 *   wird die Auswahl geleert, beim Verschieben in den Zielordner navigiert.
 *
 * Alles gegen das In-Memory-Backend; die Plattform kommt aus dem gemockten
 * `platformKind`-Befehl (Muster: AppShell.test.ts). Fixtur: „Familie" mit
 * Kind „Briefe", Notizen in beiden + eine Wurzel-Notiz.
 *
 * Konvention: jedes `fireEvent.*` wird geawaitet, damit der Svelte-Effect-
 * Flush (DOM-Neuzeichnung) abgeschlossen ist, bevor assertiert wird.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { tick } from "svelte";
import ExplorerPane from "./ExplorerPane.svelte";
import explorerPaneSrc from "./ExplorerPane.svelte?raw";
import DeleteNoteDialog from "./DeleteNoteDialog.svelte";
import DeleteFolderDialog from "./DeleteFolderDialog.svelte";
import { platformKind } from "../lib/api";
import { initPlatform } from "../lib/platform.svelte";
import { closeReader, reading } from "../lib/reading.svelte";
import { resetExplorer } from "../lib/explorer.svelte";
import {
  backend,
  foldersState,
  notes,
  tagsState,
  ui,
  refreshFolders,
  refreshNotes,
  refreshTags,
  setActiveFolder,
  setActiveTag,
} from "../lib/state.svelte";

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, platformKind: vi.fn() };
});

const platformKindMock = vi.mocked(platformKind);

const VIEW_MODE_KEY = "bnotes.explorer.viewMode.v1";

/** Notiz anlegen, optional mit Kategorie und Ordner. */
async function seed(opts: {
  title: string;
  folderId?: string | null;
  tagName?: string;
}): Promise<string> {
  const note = await backend.createNote({
    title: opts.title,
    bodyText: `Inhalt von ${opts.title}`,
  });
  if (opts.tagName) {
    const tag = await backend.createTag(opts.tagName);
    await backend.setNoteTags(note.id, [tag.id]);
  }
  if (opts.folderId) await backend.setNoteFolder(note.id, opts.folderId);
  return note.id;
}

/** Fixtur-Ordner: „Familie" mit Kind „Briefe". */
async function familyFixture(): Promise<{ famId: string; briefeId: string }> {
  const fam = await backend.folders.create("Familie");
  const briefe = await backend.folders.create("Briefe", fam.id);
  return { famId: fam.id, briefeId: briefe.id };
}

async function renderExplorer(): Promise<void> {
  await refreshFolders();
  await refreshNotes();
  await refreshTags();
  render(ExplorerPane);
}

beforeEach(async () => {
  platformKindMock.mockReset();
  platformKindMock.mockResolvedValue("desktop");
  await initPlatform();
  localStorage.removeItem(VIEW_MODE_KEY);
  resetExplorer();
  await backend.resetAll();
  ui.activeArea = "notizen";
  ui.selectedNoteId = null;
  ui.searchQuery = "";
  ui.notesLoaded = false;
  ui.compactEditorOpen = false;
  ui.isNewNote = false;
  ui.listScrollTop = 0;
  ui.pendingNav = null;
  ui.deleteConfirmId = null;
  ui.savingDraft = false;
  ui.activeTagId = null;
  ui.tagManagerOpen = false;
  ui.activeFolderId = null;
  ui.folderDeleteIds = [];
  ui.noteDeleteIds = [];
  reading.topsheetHeight = 0;
  foldersState.list.splice(0, foldersState.list.length);
  foldersState.rootCount = 0;
  tagsState.list.splice(0, tagsState.list.length);
  tagsState.counts = {};
  notes.splice(0, notes.length);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Top-Sheet-Verschiebe-Offset (mobile-polish-einschub 2.2)", () => {
  it("schiebt die Liste nach unten, solange reading.topsheetHeight eine Höhe trägt", async () => {
    await renderExplorer();
    const list = screen.getByTestId("note-list");
    expect(list.getAttribute("style") ?? "").not.toContain("padding-top");
    reading.topsheetHeight = 140;
    await tick();
    expect(list.getAttribute("style")).toContain("padding-top: 140px");
    // Schließen nimmt den Offset wieder zurück (closeReader).
    closeReader();
    await tick();
    expect(list.getAttribute("style") ?? "").not.toContain("padding-top");
  });
});

describe("Drill-down-Navigation", () => {
  it("Wurzel zeigt nur notizenlose Notizen; Erst-Kindebene als Kacheln", async () => {
    const { famId, briefeId } = await familyFixture();
    const root = await seed({ title: "Wurzel-Notiz" });
    await seed({ title: "Familien-Notiz", folderId: famId });
    await seed({ title: "Brief-Notiz", folderId: briefeId });
    await renderExplorer();

    // Nur die Wurzel-Notiz ist sichtbar, die geordneten nicht.
    expect(screen.getByTestId(`note-card-${root}`)).toBeTruthy();
    expect(screen.queryByText("Familien-Notiz")).toBeNull();
    expect(screen.queryByText("Brief-Notiz")).toBeNull();
    // Nur die Wurzelebene: „Familie" als Kachel, „Briefe" (Kind) nicht.
    expect(screen.getByTestId(`folder-${famId}`)).toBeTruthy();
    expect(screen.queryByTestId(`folder-${briefeId}`)).toBeNull();
    // Badge-Regel D3: Direkt-Zähler (1), nicht die Summe (2).
    expect(screen.getByTestId(`folder-count-${famId}`).textContent).toBe("1");
  });

  it("Ordner-Klick zeigt nur die Direkt-Inhalte; Unterordner wird Kachel", async () => {
    const { famId, briefeId } = await familyFixture();
    await seed({ title: "Wurzel-Notiz" });
    await seed({ title: "Familien-Notiz", folderId: famId });
    await seed({ title: "Brief-Notiz", folderId: briefeId });
    await renderExplorer();

    await fireEvent.click(screen.getByTestId(`folder-${famId}`));
    await vi.waitFor(() => expect(ui.activeFolderId).toBe(famId));
    expect(screen.getByTestId(`folder-${briefeId}`)).toBeTruthy();
    expect(screen.getByText("Familien-Notiz")).toBeTruthy();
    expect(screen.queryByText("Brief-Notiz")).toBeNull();
    expect(screen.queryByText("Wurzel-Notiz")).toBeNull();
    // Direkt-Zähler des Unterordners.
    expect(screen.getByTestId(`folder-count-${briefeId}`).textContent).toBe("1");
  });

  it("Zurück-Button wechselt eine Ebene hoch", async () => {
    const { famId, briefeId } = await familyFixture();
    await renderExplorer();
    await setActiveFolder(briefeId);
    expect(screen.getByTestId("explorer-back")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("explorer-back"));
    await vi.waitFor(() => expect(ui.activeFolderId).toBe(famId));
    // In „Familie" erscheint „Briefe" wieder als Kachel.
    expect(screen.getByTestId(`folder-${briefeId}`)).toBeTruthy();
  });

  it("Brotkrümel navigieren per Klick", async () => {
    const { famId, briefeId } = await familyFixture();
    await renderExplorer();
    await setActiveFolder(briefeId);
    // Kette: Wurzel › Familie › Briefe.
    expect(screen.getByTestId("crumb-root")).toBeTruthy();
    expect(screen.getByTestId(`crumb-${famId}`).textContent).toBe("Familie");
    await fireEvent.click(screen.getByTestId(`crumb-${famId}`));
    await vi.waitFor(() => expect(ui.activeFolderId).toBe(famId));
    await fireEvent.click(screen.getByTestId("crumb-root"));
    await vi.waitFor(() => expect(ui.activeFolderId).toBeNull());
  });

  it("leerer Ordner zeigt den Ordner-Hinweis", async () => {
    const { famId } = await familyFixture();
    await renderExplorer();
    await setActiveFolder(famId);
    expect(screen.getByTestId("list-empty-folder")).toBeTruthy();
  });

  it("leere Wurzel zeigt den allgemeinen Hinweis", async () => {
    await renderExplorer();
    expect(screen.getByTestId("list-empty")).toBeTruthy();
  });
});

describe("Suche (flach über alle Ordner)", () => {
  it("gefülltes Suchfeld durchsucht alle Ordner und beschriftet die Karten", async () => {
    const { famId, briefeId } = await familyFixture();
    await seed({ title: "Wurzel-Notiz" });
    const famNote = await seed({ title: "Familien-Notiz", folderId: famId });
    await seed({ title: "Brief-Notiz", folderId: briefeId });
    await renderExplorer();

    await fireEvent.input(screen.getByTestId("note-search"), {
      target: { value: "Familien" },
    });
    await vi.waitFor(() =>
      expect(screen.getByTestId(`note-card-${famNote}`)).toBeTruthy(),
    );
    // Ordner-Label der Suchkarte (D4).
    expect(screen.getByTestId(`note-folder-${famNote}`).textContent).toBe(
      "Familie",
    );
    // Die Ordner-Ebene verschwindet während der Suche.
    expect(screen.queryByTestId("folder-list")).toBeNull();
    expect(screen.queryByTestId(`folder-${famId}`)).toBeNull();
  });

  it("Karte ohne Ordner trägt kein Ordner-Label", async () => {
    const { famId } = await familyFixture();
    const root = await seed({ title: "Wurzel-Notiz" });
    const famNote = await seed({ title: "Familien-Notiz", folderId: famId });
    await renderExplorer();

    await fireEvent.input(screen.getByTestId("note-search"), {
      target: { value: "Notiz" },
    });
    await vi.waitFor(() => {
      expect(screen.getByTestId(`note-card-${root}`)).toBeTruthy();
      expect(screen.getByTestId(`note-card-${famNote}`)).toBeTruthy();
    });
    // Die Karte im Ordner ist beschriftet, die Wurzel-Karte nicht.
    expect(screen.getByTestId(`note-folder-${famNote}`)).toBeTruthy();
    expect(screen.queryByTestId(`note-folder-${root}`)).toBeNull();
  });
});

describe("Tag-Filter", () => {
  it("verengt im Drill-down die Direkt-Notizen (Menü-Auswahl)", async () => {
    const { famId } = await familyFixture();
    await seed({ title: "Familien-Notiz", folderId: famId, tagName: "Reise" });
    await renderExplorer();
    await setActiveFolder(famId);
    expect(screen.getByText("Familien-Notiz")).toBeTruthy();

    // Kategorie über das Menü wählen.
    await fireEvent.click(screen.getByTestId("tag-filter"));
    const option = screen
      .getAllByRole("option")
      .find((el) => el.textContent?.includes("Reise"));
    expect(option).toBeTruthy();
    await fireEvent.click(option!);
    await vi.waitFor(() =>
      expect(screen.getByTestId("tag-filter").textContent).toContain("Reise"),
    );
    // Die kategorisierte Notiz bleibt sichtbar.
    expect(screen.getByText("Familien-Notiz")).toBeTruthy();
  });

  it("ohne Treffer auf der Wurzel erscheint der Kategorie-Hinweis", async () => {
    // Notiz ohne Kategorie auf der Wurzel; Filter „Andere" läuft leer.
    await seed({ title: "Familien-Notiz" });
    const andere = await backend.createTag("Andere");
    await renderExplorer();
    await setActiveTag(andere.id);
    expect(screen.getByTestId("list-empty-tag")).toBeTruthy();
  });
});

describe("Views-Umschalter im ⋯-Menü", () => {
  it("Desktop-Default ist Raster; Umschalten auf Liste persistiert", async () => {
    await seed({ title: "X" });
    await renderExplorer();
    expect(screen.getByTestId("note-cards").className).toContain("notes-grid");
    await fireEvent.click(screen.getByTestId("explorer-more"));
    expect(screen.getByTestId("view-mode-grid").getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(screen.getByTestId("view-mode-list").getAttribute("aria-checked")).toBe(
      "false",
    );

    await fireEvent.click(screen.getByTestId("view-mode-list"));
    await vi.waitFor(() =>
      expect(localStorage.getItem(VIEW_MODE_KEY)).toBe("list"),
    );
    // Die Wahl schließt das Menü; erneut öffnen zeigt den Haken auf „Liste".
    expect(screen.queryByTestId("view-mode-list")).toBeNull();
    await fireEvent.click(screen.getByTestId("explorer-more"));
    expect(screen.getByTestId("view-mode-list").getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(screen.getByTestId("note-cards").className).toContain("notes-list");
  });

  it("gespeicherte Wahl überlebt den Neustart", async () => {
    localStorage.setItem(VIEW_MODE_KEY, "list");
    await seed({ title: "X" });
    await renderExplorer();
    expect(screen.getByTestId("note-cards").className).toContain("notes-list");
    await fireEvent.click(screen.getByTestId("explorer-more"));
    expect(screen.getByTestId("view-mode-list").getAttribute("aria-checked")).toBe(
      "true",
    );
  });

  it("Handy-Default ist Liste (Plattform Android)", async () => {
    platformKindMock.mockResolvedValue("android");
    await initPlatform();
    await seed({ title: "X" });
    await renderExplorer();
    expect(screen.getByTestId("note-cards").className).toContain("notes-list");
    await fireEvent.click(screen.getByTestId("explorer-more"));
    expect(screen.getByTestId("view-mode-list").getAttribute("aria-checked")).toBe(
      "true",
    );
  });
});

describe("Options-Menü im Kopf (Auswahl/Ansicht/Ordner/Kategorien)", () => {
  it("listet alle fünf Einträge; Escape schließt", async () => {
    await seed({ title: "X" });
    await renderExplorer();
    expect(screen.queryByTestId("explorer-more-menu")).toBeNull();
    await fireEvent.click(screen.getByTestId("explorer-more"));
    const menu = screen.getByTestId("explorer-more-menu");
    expect(menu.textContent).toContain("Auswählen");
    expect(menu.textContent).toContain("Raster-Ansicht");
    expect(menu.textContent).toContain("Listen-Ansicht");
    expect(menu.textContent).toContain("Neuer Ordner");
    expect(menu.textContent).toContain("Kategorien verwalten");
    await fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("explorer-more-menu")).toBeNull();
  });

  it("Trägt das Slider-Icon als Auslöser (Nutzer-Entscheidung Dez 2026)", async () => {
    await renderExplorer();
    // Zwei Linien mit Knöpfen: das Auslöser-Icon signalisiert „einstellen“
    // (Ansicht/Sortierung), nicht „mehr“ — die drei Punkte sind weg.
    const paths = Array.from(
      screen.getByTestId("explorer-more").querySelectorAll("svg path"),
    ).map((p) => p.getAttribute("d"));
    expect(paths).toContain("M4 7h6M15 7h5M4 17h2.5M11.5 17h8.5");
  });

  it("Neuer Ordner aus der Wurzel: Dialog, anlegen, hineinnavieren", async () => {
    await renderExplorer();
    await fireEvent.click(screen.getByTestId("explorer-more"));
    await fireEvent.click(screen.getByTestId("new-folder"));
    expect(screen.getByTestId("folder-new-dialog")).toBeTruthy();
    const input = screen.getByTestId("folder-new-input") as HTMLInputElement;
    await fireEvent.input(input, { target: { value: "Neue Sammlung" } });
    await fireEvent.click(screen.getByTestId("folder-new-confirm"));
    // Anlegen ist async (Backend + Refresh + Navigation): bis zum Schluss
    // warten — die Navigation läuft erst nach dem Refresh.
    await vi.waitFor(() => {
      expect(screen.queryByTestId("folder-new-dialog")).toBeNull();
      const created = foldersState.list.find((f) => f.name === "Neue Sammlung");
      expect(created).toBeTruthy();
      expect(created?.parentId).toBeNull();
      // Nach dem Anlegen steht der Explorer im neuen Ordner (Drill-down).
      expect(ui.activeFolderId).toBe(created?.id);
    });
  });

  it("Neuer Ordner in einem Ordner: Unterpunkt mit richtem Parent", async () => {
    const fam = await backend.folders.create("Familie");
    await renderExplorer();
    await setActiveFolder(fam.id);
    await fireEvent.click(screen.getByTestId("explorer-more"));
    await fireEvent.click(screen.getByTestId("new-folder"));
    const input = screen.getByTestId("folder-new-input") as HTMLInputElement;
    await fireEvent.input(input, { target: { value: "Briefe" } });
    await fireEvent.click(screen.getByTestId("folder-new-confirm"));
    // Auch hier läuft die Navigation nach dem Refresh — alles in ein
    // gemeinsames waitFor packen.
    await vi.waitFor(() => {
      const child = foldersState.list.find((f) => f.name === "Briefe");
      expect(child).toBeTruthy();
      expect(child?.parentId).toBe(fam.id);
      expect(ui.activeFolderId).toBe(child?.id);
    });
  });

  it("Neuer Ordner abbrechen tut nichts; leerer Name wird abgefangen", async () => {
    await renderExplorer();
    await fireEvent.click(screen.getByTestId("explorer-more"));
    await fireEvent.click(screen.getByTestId("new-folder"));
    await fireEvent.click(screen.getByTestId("folder-new-cancel"));
    expect(screen.queryByTestId("folder-new-dialog")).toBeNull();
    expect(foldersState.list.length).toBe(0);
    // Erneut öffnen; Enter mit leerem Feld → Fehler, Zeile bleibt offen.
    await fireEvent.click(screen.getByTestId("explorer-more"));
    await fireEvent.click(screen.getByTestId("new-folder"));
    const input = screen.getByTestId("folder-new-input") as HTMLInputElement;
    await fireEvent.keyDown(input, { key: "Enter" });
    await vi.waitFor(() => {
      expect(screen.getByTestId("folder-new-error").textContent).toContain("leer");
    });
    expect(screen.getByTestId("folder-new-dialog")).toBeTruthy();
    expect(foldersState.list.length).toBe(0);
  });
  it("Anlege-Dialog: Farbe direkt bei der Erstellung wählen (Nutzer-Feedback Dez 2026)", async () => {
    await renderExplorer();
    await fireEvent.click(screen.getByTestId("explorer-more"));
    await fireEvent.click(screen.getByTestId("new-folder"));
    expect(screen.getByTestId("folder-new-dialog")).toBeTruthy();
    // Swatches stehen im Dialog; „c36d67" ist der erste Paletten-Ton.
    await fireEvent.click(screen.getByTestId("folder-new-color-c36d67"));
    expect(
      screen
        .getByTestId("folder-new-color-c36d67")
        .classList.contains("selected"),
    ).toBe(true);
    const input = screen.getByTestId("folder-new-input");
    await fireEvent.input(input, { target: { value: "Gedichte" } });
    await fireEvent.click(screen.getByTestId("folder-new-confirm"));
    await vi.waitFor(() => {
      const created = foldersState.list.find((f) => f.name === "Gedichte");
      expect(created).toBeTruthy();
      expect(created?.color).toBe("#c36d67");
    });
  });

  it("Anlege-Dialog: Swatch wählen und zurück auf „Keine Farbe“ toggelt", async () => {
    await renderExplorer();
    await fireEvent.click(screen.getByTestId("explorer-more"));
    await fireEvent.click(screen.getByTestId("new-folder"));
    // Default ist „Keine Farbe"; ein Ton wird gewählt und wieder gelöst.
    expect(
      screen.getByTestId("folder-new-color-none").getAttribute("aria-pressed"),
    ).toBe("true");
    await fireEvent.click(screen.getByTestId("folder-new-color-c36d67"));
    expect(
      screen.getByTestId("folder-new-color-c36d67").getAttribute("aria-pressed"),
    ).toBe("true");
    await fireEvent.click(screen.getByTestId("folder-new-color-none"));
    expect(
      screen.getByTestId("folder-new-color-none").getAttribute("aria-pressed"),
    ).toBe("true");
    const input = screen.getByTestId("folder-new-input");
    await fireEvent.input(input, { target: { value: "Ohne Ton" } });
    await fireEvent.click(screen.getByTestId("folder-new-confirm"));
    await vi.waitFor(() => {
      const created = foldersState.list.find((f) => f.name === "Ohne Ton");
      expect(created).toBeTruthy();
      expect(created?.color).toBeNull();
    });
  });
});

describe("Kontextmenü-Auslöser (portiert)", () => {
  it("Rechtsklick öffnet das Menü mit Verschieben und Kopieren", async () => {
    const id = await seed({ title: "Brieftaube" });
    await renderExplorer();
    await fireEvent.contextMenu(screen.getByTestId(`note-card-${id}`));
    expect(screen.getByTestId("note-context-menu")).toBeTruthy();
    expect(screen.getByTestId("ctx-move").textContent).toContain(
      "Verschieben nach",
    );
    expect(screen.getByTestId("ctx-copy").textContent).toContain("Kopieren nach");
    // Mobile-Polish (5.4): m-swap-Vertrag — Desktop-Text, Mobil Icon.
    const move = screen.getByTestId("ctx-move");
    expect(move.classList.contains("m-swap")).toBe(true);
    expect(move.querySelector('svg[data-icon="arrow"]')).toBeTruthy();
    expect(move.querySelector(".btn-text")?.textContent).toBe(
      "Verschieben nach …",
    );
    expect(move.getAttribute("aria-label")).toBe("Verschieben nach …");
    const copy = screen.getByTestId("ctx-copy");
    expect(copy.classList.contains("m-swap")).toBe(true);
    expect(copy.querySelector('svg[data-icon="copy"]')).toBeTruthy();
    expect(copy.querySelector(".btn-text")?.textContent).toBe("Kopieren nach …");
    expect(copy.getAttribute("aria-label")).toBe("Kopieren nach …");
  });

  it("langer Druck startet die Auswahl und unterdrückt den Klick", async () => {
    vi.useFakeTimers();
    const id = await seed({ title: "Lang" });
    await renderExplorer();
    const hit = screen.getByTestId(`note-card-${id}`);
    await fireEvent.touchStart(hit);
    await vi.advanceTimersByTimeAsync(500);
    // D8 (Task 5.1): der lange Druck startet die Mehrfachauswahl — das
    // Kontextmenü gibt es weiterhin über ⋯-Button und Rechtsklick.
    expect(screen.queryByTestId("note-context-menu")).toBeNull();
    expect(hit.closest("article")?.getAttribute("data-selected")).toBe("true");
    expect(screen.getByTestId("selection-bar")).toBeTruthy();
    await fireEvent.touchEnd(hit);
    // Der synthetische Klick nach langem Druck darf nichts tun.
    await fireEvent.click(hit);
    expect(hit.closest("article")?.getAttribute("data-selected")).toBe("true");
    expect(ui.selectedNoteId).toBeNull();
  });

  it("Kurzer Druck wählt die Notiz weiterhin aus", async () => {
    vi.useFakeTimers();
    const id = await seed({ title: "Kurz" });
    await renderExplorer();
    const hit = screen.getByTestId(`note-card-${id}`);
    await fireEvent.touchStart(hit);
    await vi.advanceTimersByTimeAsync(200); // unter der 500-ms-Schwelle
    await fireEvent.touchEnd(hit);
    await fireEvent.click(hit);
    expect(ui.selectedNoteId).toBe(id);
  });

  it("⋯-Button ist auf Android sichtbar und öffnet das Menü", async () => {
    platformKindMock.mockResolvedValue("android");
    await initPlatform();
    const id = await seed({ title: "Mobil" });
    await renderExplorer();
    const more = screen.getByTestId(`note-more-${id}`);
    expect(more.classList.contains("touch-always")).toBe(true);
    await fireEvent.click(more);
    expect(screen.getByTestId("note-context-menu")).toBeTruthy();
  });

  it("⋯-Button ist auf Desktop nur per Hover erreichbar", async () => {
    const id = await seed({ title: "Desktop" });
    await renderExplorer();
    const more = screen.getByTestId(`note-more-${id}`);
    expect(more.classList.contains("touch-always")).toBe(false);
    // Sichtbarkeit läuft über die Hover-Regel (jsdom rechnet kein Hover).
    expect(explorerPaneSrc).toContain(".note-card:hover .note-more");
  });

  it("langer Druck löst keine Textauswahl-Geste aus", async () => {
    // CSS-Schutz gegen die Auswahl-/Callout-Geste (jsdom prüft Quelle).
    expect(explorerPaneSrc).toContain("user-select: none");
    expect(explorerPaneSrc).toContain("-webkit-touch-callout: none");
  });
});

describe("Mehrfachauswahl (Task 5.1, Design D8)", () => {
  it("Mode-Schalter startet den Modus; Tap toggelt, ohne die Notiz zu öffnen", async () => {
    const id = await seed({ title: "A" });
    await renderExplorer();
    expect(screen.queryByTestId("selection-bar")).toBeNull();
    await fireEvent.click(screen.getByTestId("explorer-more"));
    await fireEvent.click(screen.getByTestId("selection-toggle"));
    expect(
      screen.getByTestId("selection-count").textContent,
    ).toContain("0 ausgewählt");
    const hit = screen.getByTestId(`note-card-${id}`);
    await fireEvent.click(hit);
    expect(hit.closest("article")?.getAttribute("data-selected")).toBe("true");
    // Tap im Modus öffnet die Notiz nicht.
    expect(ui.selectedNoteId).toBeNull();
    expect(
      screen.getByTestId("selection-count").textContent,
    ).toContain("1 ausgewählt");
    // Nochmal tippen hebt die Auswahl auf.
    await fireEvent.click(hit);
    expect(hit.closest("article")?.getAttribute("data-selected")).toBe("false");
    // „Abbrechen" verlässt den Modus und leert die Auswahl.
    await fireEvent.click(screen.getByTestId("selection-cancel"));
    expect(screen.queryByTestId("selection-bar")).toBeNull();
  });

  it("Ctrl-Klick startet die Auswahl direkt (Desktop, ohne Modus-Schalter)", async () => {
    const id = await seed({ title: "Strg" });
    await renderExplorer();
    await fireEvent.click(screen.getByTestId(`note-card-${id}`), {
      ctrlKey: true,
    });
    expect(screen.getByTestId("selection-bar")).toBeTruthy();
    expect(
      screen
        .getByTestId(`note-card-${id}`)
        .closest("article")
        ?.getAttribute("data-selected"),
    ).toBe("true");
    expect(ui.selectedNoteId).toBeNull();
  });

  it("Ordner lassen sich im Modus wählen, ohne hineinzudrilllen", async () => {
    const a = await backend.folders.create("Familie");
    const b = await backend.folders.create("Arbeit");
    await renderExplorer();
    await fireEvent.click(screen.getByTestId("explorer-more"));
    await fireEvent.click(screen.getByTestId("selection-toggle"));
    await fireEvent.click(screen.getByTestId(`folder-${a.id}`));
    const rowA = screen.getByTestId(`folder-${a.id}`).closest(".folder-row");
    expect(rowA?.getAttribute("data-selected")).toBe("true");
    // Kein Drill-down im Auswahl-Modus.
    expect(ui.activeFolderId).toBeNull();
    expect(
      screen.getByTestId("selection-count").textContent,
    ).toContain("1 ausgewählt");
    // Zweiter Ordner dazu: Zähler folgt.
    await fireEvent.click(screen.getByTestId(`folder-${b.id}`));
    expect(
      screen.getByTestId("selection-count").textContent,
    ).toContain("2 ausgewählt");
    // Die Aktions-Leiste bietet Ordner-Aktionen, keine Notizen-Aktionen.
    expect(screen.getByTestId("selection-move-folders")).toBeTruthy();
    expect(screen.getByTestId("selection-delete-folders")).toBeTruthy();
    expect(screen.queryByTestId("selection-move-notes")).toBeNull();
  });

  it("Sammel-Löschen: Dialog nennt die Anzahl, danach ist alles weg", async () => {
    const a = await seed({ title: "Eins" });
    const b = await seed({ title: "Zwei" });
    await renderExplorer();
    // Der Lösch-Dialog sitzt in AppShell; hier zusätzlich mounten, damit die
    // Sammel-Aktion der Action-Bar durchspielt werden kann.
    render(DeleteNoteDialog);
    await fireEvent.click(screen.getByTestId("explorer-more"));
    await fireEvent.click(screen.getByTestId("selection-toggle"));
    await fireEvent.click(screen.getByTestId(`note-card-${a}`));
    await fireEvent.click(screen.getByTestId(`note-card-${b}`));
    await fireEvent.click(screen.getByTestId("selection-delete-notes"));
    expect(screen.getByTestId("delete-dialog")).toBeTruthy();
    expect(screen.getByTestId("delete-dialog-sub").textContent).toContain(
      "2 Notizen",
    );
    await fireEvent.click(screen.getByTestId("delete-confirm"));
    // Bestätigung ist async (Refresh-Kette) — auf den finalen State warten.
    await vi.waitFor(() => {
      expect(screen.queryByTestId("delete-dialog")).toBeNull();
    });
    expect(notes.map((n) => n.id)).not.toContain(a);
    expect(notes.map((n) => n.id)).not.toContain(b);
    // D8: nach der Aktion ist die Auswahl geleert.
    expect(screen.queryByTestId("selection-bar")).toBeNull();
  });

  it("Sammel-Verschieben: alle Notizen wandern; Navigation in den Zielordner", async () => {
    const ziel = await backend.folders.create("Archiv");
    const a = await seed({ title: "A" });
    const b = await seed({ title: "B" });
    await renderExplorer();
    await fireEvent.click(screen.getByTestId("explorer-more"));
    await fireEvent.click(screen.getByTestId("selection-toggle"));
    await fireEvent.click(screen.getByTestId(`note-card-${a}`));
    await fireEvent.click(screen.getByTestId(`note-card-${b}`));
    await fireEvent.click(screen.getByTestId("selection-move-notes"));
    expect(screen.getByTestId("folder-picker-dialog")).toBeTruthy();
    expect(screen.getByTestId("folder-picker-title").textContent).toContain(
      "2 Notizen",
    );
    await fireEvent.click(screen.getByTestId(`picker-${ziel.id}`));
    await fireEvent.click(screen.getByTestId("folder-picker-confirm"));
    await vi.waitFor(() => {
      expect(screen.queryByTestId("folder-picker-dialog")).toBeNull();
    });
    await vi.waitFor(() => {
      expect(notes.find((n) => n.id === a)?.folderId).toBe(ziel.id);
      expect(notes.find((n) => n.id === b)?.folderId).toBe(ziel.id);
    });
    // D8: bei Verschieben in den Zielordner navigieren; Auswahl geleert.
    expect(ui.activeFolderId).toBe(ziel.id);
    expect(screen.queryByTestId("selection-bar")).toBeNull();
  });

  it("Sammel-Kopieren: Originale bleiben unverändert; keine Navigation", async () => {
    const ziel = await backend.folders.create("Archiv");
    const a = await seed({ title: "A" });
    await renderExplorer();
    await fireEvent.click(screen.getByTestId("explorer-more"));
    await fireEvent.click(screen.getByTestId("selection-toggle"));
    await fireEvent.click(screen.getByTestId(`note-card-${a}`));
    await fireEvent.click(screen.getByTestId("selection-copy-notes"));
    expect(screen.getByTestId("folder-picker-title").textContent).toContain(
      "1 Notiz",
    );
    await fireEvent.click(screen.getByTestId(`picker-${ziel.id}`));
    await fireEvent.click(screen.getByTestId("folder-picker-confirm"));
    await vi.waitFor(() => {
      expect(screen.queryByTestId("folder-picker-dialog")).toBeNull();
    });
    await vi.waitFor(() => {
      expect(notes.filter((n) => n.folderId === ziel.id).length).toBe(1);
    });
    // Original unverändert in der Wurzel; Kopieren navigiert nicht.
    expect(notes.find((n) => n.id === a)?.folderId).toBeNull();
    expect(ui.activeFolderId).toBeNull();
    expect(screen.queryByTestId("selection-bar")).toBeNull();
  });

  it("Ordner-Auswahl: Lösch-Dialog mit beiden Varianten; Abbrechen ändert nichts", async () => {
    const a = await backend.folders.create("Alt");
    const b = await backend.folders.create("Kram");
    await renderExplorer();
    // Wie oben: den Dialog aus AppShell zusätzlich mounten.
    render(DeleteFolderDialog);
    await fireEvent.click(screen.getByTestId("explorer-more"));
    await fireEvent.click(screen.getByTestId("selection-toggle"));
    await fireEvent.click(screen.getByTestId(`folder-${a.id}`));
    await fireEvent.click(screen.getByTestId(`folder-${b.id}`));
    await fireEvent.click(screen.getByTestId("selection-delete-folders"));
    expect(screen.getByTestId("delete-folder-dialog")).toBeTruthy();
    // Beide Varianten angeboten (D9).
    expect(screen.getByTestId("delete-folder-keep")).toBeTruthy();
    expect(screen.getByTestId("delete-folder-recursive")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("delete-folder-cancel"));
    expect(screen.queryByTestId("delete-folder-dialog")).toBeNull();
    expect(foldersState.list.map((f) => f.id)).toContain(a.id);
    expect(foldersState.list.map((f) => f.id)).toContain(b.id);
  });

  it("Zyklus-Ziel: Sammel-Verschieben lehnt ab; der Picker bleibt offen", async () => {
    const eltern = await backend.folders.create("Eltern");
    const unter = await backend.folders.create("Unter", eltern.id);
    await renderExplorer();
    await fireEvent.click(screen.getByTestId("explorer-more"));
    await fireEvent.click(screen.getByTestId("selection-toggle"));
    await fireEvent.click(screen.getByTestId(`folder-${eltern.id}`));
    await fireEvent.click(screen.getByTestId("selection-move-folders"));
    // Ziel = eigener Unterordner → das Backend lehnt ab (InvalidInput).
    await fireEvent.click(screen.getByTestId(`picker-${unter.id}`));
    await fireEvent.click(screen.getByTestId("folder-picker-confirm"));
    await vi.waitFor(() => {
      expect(screen.getByTestId("folder-picker-error")).toBeTruthy();
    });
    expect(screen.getByTestId("folder-picker-dialog")).toBeTruthy();
    expect(foldersState.list.find((f) => f.id === eltern.id)?.parentId).toBeNull();
    // Abbrechen schließt den Picker; die Auswahl darf bleiben (nichts ändert sich).
    await fireEvent.click(screen.getByTestId("folder-picker-cancel"));
    expect(screen.queryByTestId("folder-picker-dialog")).toBeNull();
    expect(ui.activeFolderId).toBeNull();
  });
});

describe("Verschieben und Kopieren über den Picker (portiert)", () => {
  it("Verschieben ändert den Ordner, Zähler und Filter folgen", async () => {
    const arbeit = await backend.folders.create("Arbeit");
    const briefe = await backend.folders.create("Briefe");
    const id = await seed({ title: "Rechnung", folderId: arbeit.id });
    await renderExplorer();
    // In „Arbeit" drillen, damit die Karte sichtbar ist.
    await setActiveFolder(arbeit.id);
    await vi.waitFor(() =>
      expect(screen.getByTestId(`note-card-${id}`)).toBeTruthy(),
    );

    await fireEvent.contextMenu(screen.getByTestId(`note-card-${id}`));
    await fireEvent.click(screen.getByTestId("ctx-move"));
    // Dialog öffnet sich mit dem aktuellen Ordner vorbelegt.
    expect(screen.getByTestId("folder-picker-dialog")).toBeTruthy();
    expect(
      screen.getByTestId(`picker-${arbeit.id}`).classList.contains("selected"),
    ).toBe(true);

    await fireEvent.click(screen.getByTestId(`picker-${briefe.id}`));
    const confirm = screen.getByTestId("folder-picker-confirm");
    expect(confirm.classList.contains("m-swap")).toBe(true);
    expect(confirm.querySelector('svg[data-icon="arrow"]')).toBeTruthy();
    expect(confirm.querySelector(".btn-text")?.textContent).toBe("Verschieben");
    expect(confirm.getAttribute("aria-label")).toBe("Verschieben");
    await fireEvent.click(screen.getByTestId("folder-picker-confirm"));

    // Das Schließen passiert erst nach abgeschlossenem moveNoteToFolder.
    await vi.waitFor(() => {
      expect(screen.queryByTestId("folder-picker-dialog")).toBeNull();
    });
    // Badge-Regel D3: Direkt-Zähler (noteCount), nicht totalCount.
    await vi.waitFor(() => {
      expect(
        foldersState.list.find((f) => f.id === briefe.id)?.noteCount,
      ).toBe(1);
      expect(
        foldersState.list.find((f) => f.id === arbeit.id)?.noteCount,
      ).toBe(0);
    });
    // Filter: unter „Briefe" sichtbar, unter „Arbeit" nicht mehr.
    await setActiveFolder(briefe.id);
    expect(notes.map((n) => n.id)).toContain(id);
    await setActiveFolder(arbeit.id);
    expect(notes.map((n) => n.id)).not.toContain(id);
  });

  it("Kopieren erzeugt ein Duplikat mit Titel und Kategorie, Original bleibt", async () => {
    const archiv = await backend.folders.create("Archiv");
    const id = await seed({ title: "Studie", tagName: "Quest" });
    await renderExplorer();

    await fireEvent.contextMenu(screen.getByTestId(`note-card-${id}`));
    await fireEvent.click(screen.getByTestId("ctx-copy"));
    expect(screen.getByTestId("folder-picker-title").textContent).toContain(
      "kopieren",
    );
    await fireEvent.click(screen.getByTestId(`picker-${archiv.id}`));
    const confirm = screen.getByTestId("folder-picker-confirm");
    expect(confirm.classList.contains("m-swap")).toBe(true);
    expect(confirm.querySelector('svg[data-icon="copy"]')).toBeTruthy();
    expect(confirm.querySelector(".btn-text")?.textContent).toBe("Kopieren");
    expect(confirm.getAttribute("aria-label")).toBe("Kopieren");
    await fireEvent.click(screen.getByTestId("folder-picker-confirm"));

    await vi.waitFor(() => {
      expect(notes.filter((n) => n.title === "Studie").length).toBe(2);
    });
    const copy = notes.find((n) => n.id !== id);
    const original = notes.find((n) => n.id === id);
    expect(copy?.folderId).toBe(archiv.id);
    expect(copy?.tags.map((t) => t.name)).toContain("Quest");
    // Original: Ordner, Titel und Inhalt unverändert.
    expect(original?.folderId).toBeNull();
    expect(original?.title).toBe("Studie");
  });

  it("„Neuer Ordner …“ legt den Ordner an und nutzt ihn", async () => {
    const id = await seed({ title: "Quelle" });
    await renderExplorer();

    await fireEvent.contextMenu(screen.getByTestId(`note-card-${id}`));
    await fireEvent.click(screen.getByTestId("ctx-move"));
    await fireEvent.click(screen.getByTestId("picker-new"));
    await fireEvent.input(screen.getByTestId("picker-new-name"), {
      target: { value: "Schriften" },
    });
    await fireEvent.click(screen.getByTestId("picker-new-confirm"));

    await vi.waitFor(() => {
      const folder = foldersState.list.find((f) => f.name === "Schriften");
      expect(folder).toBeTruthy();
      // Der neue Ordner ist direkt gewählt.
      expect(
        screen.getByTestId(`picker-${folder!.id}`).classList.contains("selected"),
      ).toBe(true);
    });
    await fireEvent.click(screen.getByTestId("folder-picker-confirm"));
    await vi.waitFor(() => {
      const folder = foldersState.list.find((f) => f.name === "Schriften");
      expect(notes.find((n) => n.id === id)?.folderId).toBe(folder?.id);
    });
  });

  it("Namenskonflikt beim Neuen Ordner zeigt die Meldung, nichts wird angelegt", async () => {
    await backend.folders.create("Quellen");
    const id = await seed({ title: "X" });
    await renderExplorer();

    await fireEvent.contextMenu(screen.getByTestId(`note-card-${id}`));
    await fireEvent.click(screen.getByTestId("ctx-move"));
    await fireEvent.click(screen.getByTestId("picker-new"));
    await fireEvent.input(screen.getByTestId("picker-new-name"), {
      target: { value: "quellen" }, // Kleinschreibung kollidiert trotzdem.
    });
    await fireEvent.click(screen.getByTestId("picker-new-confirm"));

    await vi.waitFor(() => {
      expect(screen.getByTestId("picker-error").textContent).toContain(
        "existiert bereits",
      );
    });
    // Dialog bleibt offen, es entstand kein zweiter Ordner.
    expect(screen.getByTestId("folder-picker-dialog")).toBeTruthy();
    expect(
      foldersState.list.filter((f) => f.name === "Quellen").length,
    ).toBe(1);
  });
});

describe("Ordner-Options-Menü", () => {
  it("Trägt das Slider-Icon als Menü-Auslöser (Nutzer-Entscheidung Dez 2026)", async () => {
    const { famId } = await familyFixture();
    await renderExplorer();
    // Gleiches Glyphe-Muster wie im Kopf: zwei Linien mit Knöpfen, die drei
    // Punkte sind auf der Ordner-Zeile weg.
    const paths = Array.from(
      screen.getByTestId(`folder-more-${famId}`).querySelectorAll("svg path"),
    ).map((p) => p.getAttribute("d"));
    expect(paths).toContain("M4 7h6M15 7h5M4 17h2.5M11.5 17h8.5");
  });
  it("Umbenennen benennt inline um (Enter bestätigt)", async () => {
    const { famId } = await familyFixture();
    await renderExplorer();
    await fireEvent.click(screen.getByTestId(`folder-more-${famId}`));
    expect(screen.getByTestId("folder-tree-menu")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("folder-ctx-rename"));
    const input = screen.getByTestId("folder-rename-input");
    expect((input as HTMLInputElement).value).toBe("Familie");
    await fireEvent.input(input, { target: { value: "Familie Neu" } });
    await fireEvent.keyDown(input, { key: "Enter" });
    await vi.waitFor(() =>
      expect(
        foldersState.list.find((f) => f.id === famId)?.name,
      ).toBe("Familie Neu"),
    );
    // Die Umbenennen-Zeile schließt sich, sobald renamingId geleert ist.
    await vi.waitFor(() =>
      expect(screen.queryByTestId("folder-rename-input")).toBeNull(),
    );
  });

  it("leerer Name beim Umbenennen wird abgefangen", async () => {
    const { famId } = await familyFixture();
    await renderExplorer();
    await fireEvent.click(screen.getByTestId(`folder-more-${famId}`));
    await fireEvent.click(screen.getByTestId("folder-ctx-rename"));
    const input = screen.getByTestId("folder-rename-input");
    await fireEvent.input(input, { target: { value: "   " } });
    await fireEvent.click(screen.getByTestId("folder-rename-confirm"));
    await vi.waitFor(() =>
      expect(screen.getByTestId("folder-rename-error").textContent).toContain(
        "darf nicht leer sein",
      ),
    );
    // Der Name bleibt unverändert.
    expect(foldersState.list.find((f) => f.id === famId)?.name).toBe("Familie");
  });

  it("Farbe setzt den Swatch und färbt die Zeile; „Keine Farbe“ nimmt die Tönung weg", async () => {
    const { famId } = await familyFixture();
    await renderExplorer();
    await fireEvent.click(screen.getByTestId(`folder-more-${famId}`));
    await fireEvent.click(screen.getByTestId("folder-ctx-color"));
    expect(screen.getByTestId("folder-color-pop")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("folder-color-3893c2"));
    await vi.waitFor(() =>
      expect(
        foldersState.list.find((f) => f.id === famId)?.color,
      ).toBe("#3893c2"),
    );
    // Kein Farb-Punkt mehr (Nutzer-Feedback Dez 2026): die Farbe trägt die
    // Tönung des Zeilen-Hintergrunds.
    expect(screen.queryByTestId(`folder-dot-${famId}`)).toBeNull();
    expect(
      screen.getByTestId(`folder-row-${famId}`).classList.contains("tinted"),
    ).toBe(true);
    // Erneut geöffnet: der Swatch ist gewählt.
    await fireEvent.click(screen.getByTestId(`folder-more-${famId}`));
    await fireEvent.click(screen.getByTestId("folder-ctx-color"));
    expect(
      screen.getByTestId("folder-color-3893c2").classList.contains("selected"),
    ).toBe(true);
    // „Keine Farbe“ entfernt wieder.
    await fireEvent.click(screen.getByTestId("folder-color-none"));
    await vi.waitFor(() =>
      expect(
        foldersState.list.find((f) => f.id === famId)?.color,
      ).toBeNull(),
    );
    expect(
      screen.getByTestId(`folder-row-${famId}`).classList.contains("tinted"),
    ).toBe(false);
  });

  it("Unterordner-Dialog trägt den Eltern-Namen im Titel", async () => {
    const { famId } = await familyFixture();
    await renderExplorer();
    await fireEvent.click(screen.getByTestId(`folder-more-${famId}`));
    await fireEvent.click(screen.getByTestId("folder-ctx-subfolder"));
    expect(screen.getByTestId("folder-new-dialog")).toBeTruthy();
    expect(screen.getByTestId("folder-new-title").textContent).toContain(
      "Familie",
    );
  });

  it("„Neuer Unterordner …“ legt an und navigiert hinein", async () => {
    const { famId } = await familyFixture();
    await renderExplorer();
    await fireEvent.click(screen.getByTestId(`folder-more-${famId}`));
    await fireEvent.click(screen.getByTestId("folder-ctx-subfolder"));
    const input = screen.getByTestId("folder-new-input");
    await fireEvent.input(input, { target: { value: "Termine" } });
    await fireEvent.click(screen.getByTestId("folder-new-confirm"));
    await vi.waitFor(() => {
      const created = foldersState.list.find((f) => f.name === "Termine");
      expect(created).toBeTruthy();
      expect(created!.parentId).toBe(famId);
      // Drill-down fortsetzen: die Ansicht steht im neuen Ordner.
      expect(ui.activeFolderId).toBe(created!.id);
    });
  });

  it("Namenskonflikt beim Unterordner zeigt die Backend-Meldung", async () => {
    const { famId } = await familyFixture();
    await renderExplorer();
    await fireEvent.click(screen.getByTestId(`folder-more-${famId}`));
    await fireEvent.click(screen.getByTestId("folder-ctx-subfolder"));
    const input = screen.getByTestId("folder-new-input");
    // „Briefe" existiert unter „Familie" schon.
    await fireEvent.input(input, { target: { value: "Briefe" } });
    await fireEvent.click(screen.getByTestId("folder-new-confirm"));
    await vi.waitFor(() =>
      expect(screen.getByTestId("folder-new-error").textContent).toContain(
        "existiert bereits",
      ),
    );
    // Dialog bleibt offen, es entstand kein zweiter Ordner.
    expect(screen.getByTestId("folder-new-input")).toBeTruthy();
    expect(foldersState.list.filter((f) => f.name === "Briefe").length).toBe(1);
  });

  it("Löschen öffnet die Lösch-Bestätigung", async () => {
    const { famId } = await familyFixture();
    await renderExplorer();
    await fireEvent.click(screen.getByTestId(`folder-more-${famId}`));
    await fireEvent.click(screen.getByTestId("folder-ctx-delete"));
    expect(ui.folderDeleteIds).toEqual([famId]);
    expect(screen.queryByTestId("folder-tree-menu")).toBeNull();
  });
});

describe("Neue Notiz", () => {
  it("„Neue Notiz“ öffnet den Entwurf", async () => {
    await renderExplorer();
    await fireEvent.click(screen.getByTestId("new-note"));
    expect(ui.isNewNote).toBe(true);
    expect(ui.compactEditorOpen).toBe(true);
  });
});