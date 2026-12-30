/**
 * Einstellungen-Store (Task-Gruppe 5.3/5.6): sofortige Wirkung, Persistenz
 * über austauschbare Adapter, Bereichsgrenzen und Recovery von
 * ungültigen/beschädigten gespeicherten Werten (Spiegel der Rust-Validierer).
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  initSettings,
  resetSettings,
  sanitize,
  setBool,
  setSetting,
  setSettingsAdapter,
  settings,
  SETTINGS_DEFAULTS,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  TRIGGER_LENGTH_MAX,
  TRIGGER_LENGTH_MIN,
  type SettingsAdapter,
  type SettingsState,
} from "./settings.svelte";

/** Adapter mit In-Memory-Speicher; zeichnet jeden save-Aufruf auf. */
function memoryAdapter(initial: Partial<SettingsState> = {}) {
  const store: Record<string, unknown> = { ...initial };
  const saves: Array<[string, unknown]> = [];
  const adapter: SettingsAdapter = {
    async load() {
      return { ...store } as Partial<SettingsState>;
    },
    async save(key, value) {
      saves.push([key, value]);
      store[key] = value;
    },
  };
  return { adapter, saves };
}

beforeEach(() => {
  // Modul-State und localStorage zwischen Tests zurücksetzen.
  resetSettings();
  localStorage.clear();
});

describe("sanitize (Task 5.6)", () => {
  it("wirft ungültige Enum-, Zahlen- und Textwerte weg und behält gültige", () => {
    const result = sanitize({
      readerOpenIn: "galaxy" as unknown as SettingsState["readerOpenIn"],
      readerSidebarWidth: 999,
      suggestionTriggerLength: 99,
      autosave: "yes" as unknown as boolean,
      quoteStyle: "italic",
      externalSearchEnabled: false,
    });
    expect(result).toEqual({ quoteStyle: "italic", externalSearchEnabled: false });
  });

  it("ignoriert den alten defaultCategory-Schlüssel (Dead-Row alter Daten)", () => {
    // Vor der Kategorie-Vereinigung gab es eine Standard-Kategorie-Einstellung;
    // alte Stores/Backups tragen die Zeile weiter — sanitize kopiert sie nicht.
    const result = sanitize({
      defaultCategory: "Kongress",
      quoteStyle: "italic",
    } as unknown as Partial<SettingsState>);
    expect(result).toEqual({ quoteStyle: "italic" });
  });

  it("lässt Werte an den Bereichsgrenzen durch", () => {
    const result = sanitize({
      readerSidebarWidth: SIDEBAR_WIDTH_MIN,
      suggestionTriggerLength: TRIGGER_LENGTH_MAX,
    });
    expect(result.readerSidebarWidth).toBe(SIDEBAR_WIDTH_MIN);
    expect(result.suggestionTriggerLength).toBe(TRIGGER_LENGTH_MAX);
  });
});

describe("initSettings (Task 5.6)", () => {
  it("Default beim Einfügen ist „Nur Bibelstelle“ (Nutzer-Wunsch Dez 2026)", () => {
    expect(SETTINGS_DEFAULTS.insertDefault).toBe("reference");
  });

  it("fällt bei beschädigten Werten sicher auf die Defaults zurück", async () => {
    const { adapter } = memoryAdapter({
      readerSidebarWidth: 999,
      readerOpenIn: "galaxy" as unknown as SettingsState["readerOpenIn"],
      autosave: "yes" as unknown as boolean,
      suggestionTriggerLength: 0,
    });
    await initSettings(adapter);
    expect(settings).toEqual(SETTINGS_DEFAULTS);
  });

  it("restauriert gültige geänderte Werte (Neustart-Persistenz)", async () => {
    const { adapter } = memoryAdapter({
      readerSidebarWidth: 400,
      autosave: false,
      typoSuggestions: false,
    });
    await initSettings(adapter);
    expect(settings.readerSidebarWidth).toBe(400);
    expect(settings.autosave).toBe(false);
    expect(settings.typoSuggestions).toBe(false);
    // Unberührte Schlüssel behalten ihre Defaults.
    expect(settings.quoteStyle).toBe(SETTINGS_DEFAULTS.quoteStyle);
    expect(settings.importPreview).toBe(SETTINGS_DEFAULTS.importPreview);
  });

  it("übernimmt gültige localStorage-Werte (Browser-Persistenz)", async () => {
    localStorage.setItem(
      "bnotes.settings.v1",
      JSON.stringify({ readerSidebarWidth: 350, autosave: false }),
    );
    await initSettings();
    expect(settings.readerSidebarWidth).toBe(350);
    expect(settings.autosave).toBe(false);
  });

  it("übersteht defektes localStorage-JSON mit Defaults", async () => {
    localStorage.setItem("bnotes.settings.v1", "{definitiv kein json");
    await initSettings();
    expect(settings).toEqual(SETTINGS_DEFAULTS);
  });
});

describe("Setter (Task 5.3)", () => {
  it("setSetting wirkt sofort und persistiert", () => {
    const { adapter, saves } = memoryAdapter();
    setSettingsAdapter(adapter);
    setBool("highlightReferences", false);
    setSetting("readerSidebarWidth", 420);
    expect(settings.highlightReferences).toBe(false);
    expect(settings.readerSidebarWidth).toBe(420);
    expect(saves).toContainEqual(["highlightReferences", false]);
    expect(saves).toContainEqual(["readerSidebarWidth", 420]);
  });

  it("klemt die Seitenleisten-Breite auf 240–480", () => {
    setSetting("readerSidebarWidth", 700);
    expect(settings.readerSidebarWidth).toBe(SIDEBAR_WIDTH_MAX);
    setSetting("readerSidebarWidth", 10);
    expect(settings.readerSidebarWidth).toBe(SIDEBAR_WIDTH_MIN);
    setSetting("readerSidebarWidth", 312);
    expect(settings.readerSidebarWidth).toBe(312);
  });

  it("klemt die Vorschlags-Schwelle auf 3–5", () => {
    setSetting("suggestionTriggerLength", 9);
    expect(settings.suggestionTriggerLength).toBe(TRIGGER_LENGTH_MAX);
    setSetting("suggestionTriggerLength", 1);
    expect(settings.suggestionTriggerLength).toBe(TRIGGER_LENGTH_MIN);
  });

  it("setBool ignoriert Nicht-Bool-Schlüssel kippt aber Bool-Werte", () => {
    setBool("autosave", false);
    expect(settings.autosave).toBe(false);
    setBool("readerOpenIn", true as unknown as boolean);
    // readerOpenIn ist ein Enum — der Setter darf ihn nicht destructive ändern.
    expect(settings.readerOpenIn).toBe(SETTINGS_DEFAULTS.readerOpenIn);
  });
});

describe("resetSettings (Task 5.5, nach Delete-all)", () => {
  it("stellt Defaults her und entfernt den localStorage-Schlüssel", () => {
    setBool("autosave", false);
    setSetting("readerSidebarWidth", 460);
    resetSettings();
    expect(settings).toEqual(SETTINGS_DEFAULTS);
    expect(localStorage.getItem("bnotes.settings.v1")).toBeNull();
  });
});

describe("readerOpenIn: topsheet (mobile-polish-einschub 1.1)", () => {
  it("topsheet ist gültig, persistiert und übersteht loadSettings", async () => {
    const { adapter } = memoryAdapter();
    setSettingsAdapter(adapter);
    setSetting("readerOpenIn", "topsheet");
    expect(settings.readerOpenIn).toBe("topsheet");
    await initSettings(adapter);
    expect(settings.readerOpenIn).toBe("topsheet");
  });

  it("„auto“ (Legacy) und „sidebar“/„popup“ bleiben gültig", () => {
    for (const value of ["auto", "sidebar", "popup", "topsheet"] as const) {
      const result = sanitize({ readerOpenIn: value });
      expect(result.readerOpenIn).toBe(value);
    }
  });

  it("unbekannte Werte fallen wie bisher auf den Default „auto“ zurück", async () => {
    const { adapter } = memoryAdapter({
      readerOpenIn: "galaxy" as unknown as SettingsState["readerOpenIn"],
    });
    await initSettings(adapter);
    expect(settings.readerOpenIn).toBe("auto");
    expect(SETTINGS_DEFAULTS.readerOpenIn).toBe("auto");
  });
});