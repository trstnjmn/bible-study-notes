/**
 * Gruppe „Bibelstellen“ (mobile-polish-einschub Task 1.2): Ohne
 * „Automatisch“, pro Geräteklasse eigene Optionen und Defaults
 * (Tablet: Einschub oben, Desktop: Seitenleiste), auf dem Handy werden
 * die drei Surface-Zeilen ausgeblendet. Muster wie SettingsSection.test.ts:
 * Plattform-Mock + Viewport per Resize-Event, Settings-Store mit
 * In-Memory-Adapter.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import BibleSettings from "./BibleSettings.svelte";
import {
  initSettings,
  resetSettings,
  settings,
  type SettingsAdapter,
  type SettingsState,
} from "../lib/settings.svelte";
import { watchLayout } from "../lib/layout.svelte";

// Plattform-Kennung pro Test steuerbar (Muster SettingsSection.test.ts);
// isMobile() leitet sich daraus ab (layout.svelte.ts).
const platformMocks = vi.hoisted(() => ({ kind: "desktop" as "desktop" | "android" }));
vi.mock("../lib/platform.svelte", () => ({
  platform: () => platformMocks.kind,
}));

/** Adapter mit In-Memory-Speicher (Muster settings.test.ts). */
function memoryAdapter(initial: Partial<SettingsState> = {}) {
  const store: Record<string, unknown> = { ...initial };
  const adapter: SettingsAdapter = {
    async load() {
      return { ...store } as Partial<SettingsState>;
    },
    async save(key, value) {
      store[key] = value;
    },
  };
  return { adapter, store };
}

/** Setzt die Viewport-Breite und stößt ein Resize-Anlassung aus. */
function setViewport(width: number): void {
  Object.defineProperty(window, "innerWidth", {
    value: width,
    configurable: true,
    writable: true,
  });
  window.dispatchEvent(new Event("resize"));
}

/** Wartet einen Makrotask, damit fire-and-forget-Saves abgeschlossen sind. */
function flush(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

let mem: ReturnType<typeof memoryAdapter>;

beforeEach(async () => {
  // Resize-Listener sicher registrieren (idempotent) und neu berechnen.
  watchLayout();
  platformMocks.kind = "desktop";
  // Modul-State und Adapter zwischen Tests zurücksetzen.
  resetSettings();
  localStorage.clear();
  mem = memoryAdapter();
  await initSettings(mem.adapter);
});

afterEach(() => {
  cleanup();
});

describe("Desktop: zwei Optionen, Seitenleiste als Default (1.2)", () => {
  it("zeigt Seitenleiste und Popup, kein „Automatisch“, kein „Einschub oben“", () => {
    setViewport(1440);
    render(BibleSettings);
    expect(screen.queryByTestId("reader-open-in-auto")).toBeNull();
    expect(screen.queryByTestId("reader-open-in-topsheet")).toBeNull();
    expect(screen.getByTestId("reader-open-in-sidebar")).toBeTruthy();
    expect(screen.getByTestId("reader-open-in-popup")).toBeTruthy();
  });

  it("markiert beim frischen Default (auto) die Seitenleiste", () => {
    setViewport(1440);
    render(BibleSettings);
    expect(settings.readerOpenIn).toBe("auto");
    expect(
      screen.getByTestId("reader-open-in-sidebar").getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      screen.getByTestId("reader-open-in-popup").getAttribute("aria-checked"),
    ).toBe("false");
    expect(screen.getByText("Standard auf diesem Gerät: Seitenleiste.")).toBeTruthy();
  });

  it("Popup wählen wirkt sofort, bleibt aktiv und persistiert", async () => {
    setViewport(1440);
    render(BibleSettings);
    await fireEvent.click(screen.getByTestId("reader-open-in-popup"));
    expect(settings.readerOpenIn).toBe("popup");
    expect(
      screen.getByTestId("reader-open-in-popup").getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      screen.getByTestId("reader-open-in-sidebar").getAttribute("aria-checked"),
    ).toBe("false");
    await flush();
    expect(mem.store.readerOpenIn).toBe("popup");
  });

  it("ein schmales Desktop-Fenster bleibt Seitenleiste-Default (kein Mobil-Verhalten)", () => {
    setViewport(500);
    render(BibleSettings);
    expect(screen.getByTestId("setting-row-readerOpenIn")).toBeTruthy();
    expect(
      screen.getByTestId("reader-open-in-sidebar").getAttribute("aria-checked"),
    ).toBe("true");
    expect(screen.queryByTestId("reader-open-in-topsheet")).toBeNull();
  });
});

describe("Tablet (Android): drei Optionen, Einschub oben als Default (1.2)", () => {
  beforeEach(() => {
    platformMocks.kind = "android";
  });

  it("zeigt Einschub oben, Seitenleiste und Popup — kein „Automatisch“", () => {
    setViewport(800);
    render(BibleSettings);
    expect(screen.queryByTestId("reader-open-in-auto")).toBeNull();
    expect(screen.getByTestId("reader-open-in-topsheet")).toBeTruthy();
    expect(screen.getByTestId("reader-open-in-sidebar")).toBeTruthy();
    expect(screen.getByTestId("reader-open-in-popup")).toBeTruthy();
  });

  it("markiert beim frischen Default (auto) den Einschub oben", () => {
    setViewport(800);
    render(BibleSettings);
    expect(settings.readerOpenIn).toBe("auto");
    expect(
      screen.getByTestId("reader-open-in-topsheet").getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      screen.getByTestId("reader-open-in-sidebar").getAttribute("aria-checked"),
    ).toBe("false");
    expect(screen.getByText("Standard auf diesem Gerät: Einschub oben.")).toBeTruthy();
  });

  it("Wahl auf Seitenleiste/Einschub oben wirkt sofort und persistiert", async () => {
    setViewport(800);
    render(BibleSettings);
    await fireEvent.click(screen.getByTestId("reader-open-in-sidebar"));
    expect(settings.readerOpenIn).toBe("sidebar");
    expect(
      screen.getByTestId("reader-open-in-sidebar").getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      screen.getByTestId("reader-open-in-topsheet").getAttribute("aria-checked"),
    ).toBe("false");
    await fireEvent.click(screen.getByTestId("reader-open-in-topsheet"));
    expect(settings.readerOpenIn).toBe("topsheet");
    expect(
      screen.getByTestId("reader-open-in-topsheet").getAttribute("aria-checked"),
    ).toBe("true");
    await flush();
    expect(mem.store.readerOpenIn).toBe("topsheet");
  });

  it("Seitenleisten-Breite bleibt auf dem Tablet sichtbar, Position entfällt", () => {
    setViewport(800);
    render(BibleSettings);
    expect(screen.queryByTestId("setting-row-readerSidebarSide")).toBeNull();
    expect(screen.getByTestId("setting-row-readerSidebarWidth")).toBeTruthy();
  });
});

describe("Handy (Android + compact): Surface-Zeilen ausgeblendet (1.2)", () => {
  beforeEach(() => {
    platformMocks.kind = "android";
  });

  it("blendet Öffnungsart, Seitenleisten-Position und -Breite aus", () => {
    setViewport(390);
    render(BibleSettings);
    expect(screen.queryByTestId("setting-row-readerOpenIn")).toBeNull();
    expect(screen.queryByTestId("setting-row-readerSidebarSide")).toBeNull();
    expect(screen.queryByTestId("setting-row-readerSidebarWidth")).toBeNull();
  });

  it("lässt die übrigen Zeilen der Gruppe sichtbar", () => {
    setViewport(390);
    render(BibleSettings);
    expect(screen.getByTestId("setting-row-highlightReferences")).toBeTruthy();
    expect(screen.getByTestId("setting-row-directOnUniqueMatch")).toBeTruthy();
    expect(screen.getByTestId("setting-row-insertDefault")).toBeTruthy();
    expect(screen.getByTestId("setting-row-typoSuggestions")).toBeTruthy();
  });
});
