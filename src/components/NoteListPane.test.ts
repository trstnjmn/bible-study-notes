/**
 * Notizliste + Kontextmenü/Ordner-Picker (add-note-folders Tasks 4.1/4.2):
 * Rechtsklick und langer Druck öffnen das Kontextmenü, der ⋯-Button ist
 * unter `platform_kind() === "android"` sichtbar, Verschieben/Kopieren über
 * den Picker ändern den Ordner der Notiz (Zähler aktualisieren sich),
 * „Neuer Ordner …“ legt einen Ordner an und nutzt ihn, Namenskonflikte
 * zeigen die Backend-Meldung. Langer Druck unterdrückt den syntheticen
 * Klick (keine Textauswahl/Auswahl beim Menü-Aufbau).
 *
 * Alles gegen das In-Memory-Backend; die Plattform kommt aus dem gemockten
 * `platformKind`-Befehl (Muster: platform.test.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { tick } from "svelte";
import NoteListPane from "./NoteListPane.svelte";
import noteListPaneSrc from "./NoteListPane.svelte?raw";
import { platformKind } from "../lib/api";
import { initPlatform } from "../lib/platform.svelte";
import { closeReader, reading } from "../lib/reading.svelte";
import {
  backend,
  foldersState,
  notes,
  refreshFolders,
  refreshNotes,
  setActiveFolder,
  ui,
} from "../lib/state.svelte";

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, platformKind: vi.fn() };
});

const platformKindMock = vi.mocked(platformKind);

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

async function renderList(): Promise<void> {
  await refreshFolders();
  await refreshNotes();
  render(NoteListPane);
}

beforeEach(async () => {
  platformKindMock.mockReset();
  platformKindMock.mockResolvedValue("desktop");
  await initPlatform();
  await backend.resetAll();
  ui.activeFolderId = null;
  ui.searchQuery = "";
  ui.activeTagId = null;
  ui.selectedNoteId = null;
  foldersState.list.splice(0, foldersState.list.length);
  foldersState.rootCount = 0;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Top-Sheet-Verschiebe-Offset (mobile-polish-einschub 2.2)", () => {
  it("schiebt die Liste nach unten, solange reading.topsheetHeight eine Höhe trägt", async () => {
    await renderList();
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

describe("Kontextmenü-Auslöser", () => {
  it("Rechtsklick öffnet das Menü mit Verschieben und Kopieren", async () => {
    const id = await seed({ title: "Brieftaube" });
    await renderList();
    await fireEvent.contextMenu(screen.getByTestId(`note-card-${id}`));
    expect(screen.getByTestId("note-context-menu")).toBeTruthy();
    expect(screen.getByTestId("ctx-move").textContent).toContain(
      "Verschieben nach",
    );
    expect(screen.getByTestId("ctx-copy").textContent).toContain(
      "Kopieren nach",
    );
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
    expect(copy.querySelector(".btn-text")?.textContent).toBe(
      "Kopieren nach …",
    );
    expect(copy.getAttribute("aria-label")).toBe("Kopieren nach …");
  });

  it("langer Druck öffnet das Menü und unterdrückt den Klick", async () => {
    vi.useFakeTimers();
    const id = await seed({ title: "Lang" });
    await renderList();
    const hit = screen.getByTestId(`note-card-${id}`);
    await fireEvent.touchStart(hit);
    await vi.advanceTimersByTimeAsync(500);
    expect(screen.getByTestId("note-context-menu")).toBeTruthy();
    await fireEvent.touchEnd(hit);
    // Der synthetische Klick nach langem Druck darf die Notiz nicht wählen.
    await fireEvent.click(hit);
    expect(ui.selectedNoteId).toBeNull();
  });

  it("Kurzer Druck wählt die Notiz weiterhin aus", async () => {
    vi.useFakeTimers();
    const id = await seed({ title: "Kurz" });
    await renderList();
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
    await renderList();
    const more = screen.getByTestId(`note-more-${id}`);
    expect(more.classList.contains("touch-always")).toBe(true);
    await fireEvent.click(more);
    expect(screen.getByTestId("note-context-menu")).toBeTruthy();
  });

  it("⋯-Button ist auf Desktop nur per Hover erreichbar", async () => {
    const id = await seed({ title: "Desktop" });
    await renderList();
    const more = screen.getByTestId(`note-more-${id}`);
    expect(more.classList.contains("touch-always")).toBe(false);
    // Sichtbarkeit läuft über die Hover-Regel (jsdom rechnet kein Hover).
    expect(noteListPaneSrc).toContain(".note-card:hover .note-more");
  });

  it("langer Druck löst keine Textauswahl-Geste aus", async () => {
    // CSS-Schutz gegen die Auswahl-/Callout-Geste (jsdom prüft Quelle).
    expect(noteListPaneSrc).toContain("user-select: none");
    expect(noteListPaneSrc).toContain("-webkit-touch-callout: none");
  });
});

describe("Verschieben und Kopieren über den Picker", () => {
  it("Verschieben ändert den Ordner, Zähler und Filter folgen", async () => {
    const arbeit = await backend.folders.create("Arbeit");
    const briefe = await backend.folders.create("Briefe");
    const id = await seed({ title: "Rechnung", folderId: arbeit.id });
    await renderList();

    await fireEvent.contextMenu(screen.getByTestId(`note-card-${id}`));
    await fireEvent.click(screen.getByTestId("ctx-move"));
    // Dialog öffnet sich mit dem aktuellen Ordner vorbelegt.
    expect(screen.getByTestId("folder-picker-dialog")).toBeTruthy();
    expect(
      screen.getByTestId(`picker-${arbeit.id}`).classList.contains("selected"),
    ).toBe(true);

    await fireEvent.click(screen.getByTestId(`picker-${briefe.id}`));
    // Mobile-Polish (5.5): m-swap-Vertrag — Verschieben mit Pfeil-Icon.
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
    await vi.waitFor(() => {
      expect(
        foldersState.list.find((f) => f.id === briefe.id)?.totalCount,
      ).toBe(1);
      expect(
        foldersState.list.find((f) => f.id === arbeit.id)?.totalCount,
      ).toBe(0);
    });
    // Filter: unter „Briefe“ sichtbar, unter „Arbeit“ nicht mehr.
    await setActiveFolder(briefe.id);
    expect(notes.map((n) => n.id)).toContain(id);
    await setActiveFolder(arbeit.id);
    expect(notes.map((n) => n.id)).not.toContain(id);
  });

  it("Kopieren erzeugt ein Duplikat mit Titel und Kategorie, Original bleibt", async () => {
    const archiv = await backend.folders.create("Archiv");
    const id = await seed({ title: "Studie", tagName: "Quest" });
    await renderList();

    await fireEvent.contextMenu(screen.getByTestId(`note-card-${id}`));
    await fireEvent.click(screen.getByTestId("ctx-copy"));
    expect(screen.getByTestId("folder-picker-title").textContent).toContain(
      "kopieren",
    );
    await fireEvent.click(screen.getByTestId(`picker-${archiv.id}`));
    // Mobile-Polish (5.5): m-swap-Vertrag — Kopieren mit Kopier-Icon.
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
    await renderList();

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
        screen.getByTestId(`picker-${folder!.id}`).classList.contains(
          "selected",
        ),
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
    await renderList();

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
    expect(foldersState.list.filter((f) => f.name === "Quellen").length).toBe(
      1,
    );
  });
});