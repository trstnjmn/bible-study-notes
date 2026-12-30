/**
 * Explorer-Modul (redesign-note-explorer Task 3.2): Der Views-Modus hängt
 * ohne gespeicherte Wahl an der Plattform (Handy = Liste, Groß-Gerät =
 * Raster); eine gespeicherte Wahl persistiert in localStorage und
 * überschreibt den Default auch nach einem „Neustart". Die Auswahl
 * (Set + selectionMode) wird getoggelt/geleert; `setActiveFolder` verdrahtet
 * das Leeren bei Navigation (Design D2).
 *
 * Die Plattform wird wie in foldersState.test.ts über einen gemockten
 * `invoke` gesteuert (`platform_kind` aus dem Rust-Kern).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  platform: "desktop" as string,
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: mocks.invoke,
  isTauri: async () => true,
}));

import { initPlatform } from "./platform.svelte";
import {
  clearSelection,
  enterSelectionMode,
  initExplorer,
  isSelected,
  resetExplorer,
  selectionCount,
  selectionModeOn,
  setViewMode,
  toggleSelect,
  unloadExplorer,
  viewMode,
} from "./explorer.svelte";
import { setActiveFolder } from "./state.svelte";

const VIEW_MODE_KEY = "bnotes.explorer.viewMode.v1";

/** Plattform-Kennung für `initPlatform` setzen. */
async function asPlatform(kind: "desktop" | "android"): Promise<void> {
  mocks.platform = kind;
  mocks.invoke.mockImplementation(async (cmd: string) => {
    if (cmd === "platform_kind") return kind;
    throw new Error(`Unerwarteter Befehl: ${cmd}`);
  });
  await initPlatform();
}

beforeEach(() => {
  mocks.invoke.mockReset();
  localStorage.removeItem(VIEW_MODE_KEY);
  resetExplorer();
});

describe("viewMode-Defaults (Task 3.2)", () => {
  it("Desktop-Default ist Raster", async () => {
    await asPlatform("desktop");
    expect(viewMode()).toBe("grid");
  });

  it("Handy-Default ist Liste", async () => {
    await asPlatform("android");
    expect(viewMode()).toBe("list");
  });
});

describe("gespeicherte Wahl (Task 3.2)", () => {
  it("überschreibt den Geräte-Default und persistiert", async () => {
    await asPlatform("android");
    setViewMode("grid");
    expect(viewMode()).toBe("grid");
    expect(localStorage.getItem(VIEW_MODE_KEY)).toBe("grid");
  });

  it("überlebt einen Neustart (unload verwirft nur den Speicherzustand)", async () => {
    await asPlatform("android");
    setViewMode("grid");
    unloadExplorer();
    // Ohne geladene Wahl gilt wieder der Geräte-Default…
    expect(viewMode()).toBe("list");
    // …nach dem erneuten Lesen aus dem Storage gewinnt die gespeicherte Wahl.
    initExplorer();
    expect(viewMode()).toBe("grid");
  });

  it("Desktop-Wahl „list“ bleibt auf dem Handy wirksam", async () => {
    await asPlatform("desktop");
    setViewMode("list");
    await asPlatform("android");
    initExplorer();
    expect(viewMode()).toBe("list");
  });

  it("init ist idempotent; unbekannte Stored-Werte lassen den Default gelten", async () => {
    await asPlatform("desktop");
    localStorage.setItem(VIEW_MODE_KEY, "raster");
    initExplorer();
    expect(viewMode()).toBe("grid");
    // Zweiter Lauf ändert nichts (loaded-Flag): selbst ein gültiger Wert
    // im Storage wird nicht mehr nachgezogen.
    localStorage.setItem(VIEW_MODE_KEY, "list");
    initExplorer();
    expect(viewMode()).toBe("grid");
    // resetExplorer verwirft geladen + Storage; mit neu gesetztem Wert
    // wird „list" beim nächsten Init wieder gelesen.
    resetExplorer();
    localStorage.setItem(VIEW_MODE_KEY, "list");
    initExplorer();
    expect(viewMode()).toBe("list");
  });

  it("resetExplorer leert Storage und Auswahl", () => {
    setViewMode("list");
    toggleSelect("f1");
    enterSelectionMode();
    resetExplorer();
    expect(localStorage.getItem(VIEW_MODE_KEY)).toBeNull();
    expect(selectionCount()).toBe(0);
    expect(selectionModeOn()).toBe(false);
  });
});

describe("Auswahl (Task 3.2)", () => {
  it("toggleSelect fügt hinzu und entfernt wieder", () => {
    toggleSelect("f1");
    expect(isSelected("f1")).toBe(true);
    expect(selectionCount()).toBe(1);
    toggleSelect("n1");
    expect(selectionCount()).toBe(2);
    toggleSelect("f1");
    expect(isSelected("f1")).toBe(false);
    expect(selectionCount()).toBe(1);
    expect(isSelected("n1")).toBe(true);
  });

  it("enterSelectionMode aktiviert den Modus, ohne die Auswahl zu leeren", () => {
    expect(selectionModeOn()).toBe(false);
    toggleSelect("f1");
    enterSelectionMode();
    expect(selectionModeOn()).toBe(true);
    expect(isSelected("f1")).toBe(true);
  });

  it("clearSelection leert die Auswahl und verlässt den Modus", () => {
    toggleSelect("f1");
    toggleSelect("n1");
    enterSelectionMode();
    clearSelection();
    expect(selectionCount()).toBe(0);
    expect(selectionModeOn()).toBe(false);
    expect(isSelected("f1")).toBe(false);
  });
});

describe("Navigation leert die Auswahl (Design D2)", () => {
  it("setActiveFolder verwirft Auswahl und Modus", async () => {
    toggleSelect("f1");
    enterSelectionMode();
    await setActiveFolder("f1");
    expect(selectionCount()).toBe(0);
    expect(selectionModeOn()).toBe(false);
  });

  it("Auch Zurück auf die Wurzel leert die Auswahl", async () => {
    toggleSelect("n1");
    enterSelectionMode();
    await setActiveFolder(null);
    expect(selectionCount()).toBe(0);
    expect(selectionModeOn()).toBe(false);
  });
});