/**
 * Einstellungen jenseits der Darstellung (Task-Gruppe 5, OpenSpec settings).
 *
 * Modul-Pattern wie theme.svelte.ts: ein `$state`-Objekt für die 17 Nicht-
 * Darstellungs-Einstellungen, Setter, die sofort wirken und über einen
 * austauschbaren Adapter persistieren (Tauri-Settings im Betrieb,
 * localStorage im Browser, In-Memory in Tests).
 *
 * Die sechs Darstellungs-Einstellungen (themeMode, colorScheme, customAccent,
 * fontSize, fontFamily, lineSpacing) gehören zu theme.svelte.ts und werden
 * hier bewusst NICHT geführt.
 *
 * Schlüssel und Werte spiegeln 1:1 die Rust-Registry (src-tauri/settings.rs):
 * camelCase-Schlüssel, typisierte Werte (Booleans/Zahlen/Enums) — keine
 * "on"/"off"-Strings. Ungültige oder beschädigte Werte fallen auf die
 * dokumentierten Defaults zurück (sanitize), statt die App zu crashen.
 */
import { isTauri } from "@tauri-apps/api/core";
import { settingsGet, settingsSet } from "./api";

export type ReaderOpenIn = "auto" | "sidebar" | "popup" | "topsheet";
export type InsertDefault = "reference" | "reference_quote" | "ask";
export type QuoteStyle = "block" | "italic" | "paragraph";
export type ReferenceFormat = "kurz" | "lang";

export interface SettingsState {
  readerOpenIn: ReaderOpenIn;
  readerSidebarWidth: number;
  highlightReferences: boolean;
  directOnUniqueMatch: boolean;
  insertDefault: InsertDefault;
  quoteStyle: QuoteStyle;
  referenceFormat: ReferenceFormat;
  typoSuggestions: boolean;
  suggestionTriggerLength: number;
  wholeWordsOnly: boolean;
  selectionToolbar: boolean;
  externalSearchEnabled: boolean;
  externalSearchDirectOpen: boolean;
  autosave: boolean;
  importPreview: boolean;
  autoUpdateCheck: boolean;
  insertSuffix: string;
}

/** Dokumentierte Defaults — identisch mit der Rust-Registry. */
export const SETTINGS_DEFAULTS: SettingsState = {
  readerOpenIn: "auto",
  readerSidebarWidth: 312,
  highlightReferences: true,
  directOnUniqueMatch: true,
  // Nutzer-Wunsch Dez 2026: frische Installationen starten mit „Nur
  // Bibelstelle"; Zitate nur per Picker-Checkbox erzwungen.
  insertDefault: "reference",
  quoteStyle: "block",
  referenceFormat: "kurz",
  typoSuggestions: true,
  suggestionTriggerLength: 3,
  wholeWordsOnly: true,
  selectionToolbar: true,
  externalSearchEnabled: false,
  externalSearchDirectOpen: false,
  autosave: true,
  importPreview: true,
  autoUpdateCheck: true,
  insertSuffix: " ",
};

/** Slider-/Eingabebereiche (Rust-Validierer: readerSidebarWidth, suggestionTriggerLength). */
export const SIDEBAR_WIDTH_MIN = 240;
export const SIDEBAR_WIDTH_MAX = 480;
export const TRIGGER_LENGTH_MIN = 3;
export const TRIGGER_LENGTH_MAX = 5;
export const INSERT_SUFFIX_MAX = 8;

/** Gültig sind 1–8 Zeichen; alles andere (inkl. leer) ist ungültig. */
export function normalizeInsertSuffix(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const chars = Array.from(v);
  if (chars.length < 1 || chars.length > INSERT_SUFFIX_MAX) return undefined;
  return v;
}

// --- Zustand ---------------------------------------------------------------

export const settings = $state<SettingsState>({ ...SETTINGS_DEFAULTS });

// --- Adapter ---------------------------------------------------------------

export interface SettingsAdapter {
  load(): Promise<Partial<SettingsState>>;
  save(key: keyof SettingsState, value: string | boolean | number | null): Promise<void>;
}

function tauriAdapter(): SettingsAdapter {
  return {
    async load() {
      const s = await settingsGet();
      return {
        readerOpenIn: s.readerOpenIn,
        readerSidebarWidth: s.readerSidebarWidth,
        highlightReferences: s.highlightReferences,
        directOnUniqueMatch: s.directOnUniqueMatch,
        insertDefault: s.insertDefault,
        quoteStyle: s.quoteStyle,
        referenceFormat: s.referenceFormat,
        typoSuggestions: s.typoSuggestions,
        suggestionTriggerLength: s.suggestionTriggerLength,
        wholeWordsOnly: s.wholeWordsOnly,
        selectionToolbar: s.selectionToolbar,
        externalSearchEnabled: s.externalSearchEnabled,
        externalSearchDirectOpen: s.externalSearchDirectOpen,
        autosave: s.autosave,
        importPreview: s.importPreview,
        autoUpdateCheck: s.autoUpdateCheck,
        insertSuffix: s.insertSuffix,
      };
    },
    async save(key, value) {
      await settingsSet(key, value);
    },
  };
}

const LOCAL_KEY = "bnotes.settings.v1";

function localAdapter(): SettingsAdapter {
  const read = (): Partial<SettingsState> => {
    try {
      const raw = localStorage.getItem(LOCAL_KEY);
      return raw ? (JSON.parse(raw) as Partial<SettingsState>) : {};
    } catch {
      return {};
    }
  };
  return {
    async load() {
      return read();
    },
    async save(key, value) {
      try {
        const next = { ...read(), [key]: value };
        localStorage.setItem(LOCAL_KEY, JSON.stringify(next));
      } catch {
        // Speicher voll oder blockiert: Einstellungen bleiben für die
        // laufende Sitzung erhalten.
      }
    },
  };
}

// Modulprivat: Svelte-Runes erlauben kein exportiertes `let`, das neu
// zugewiesen wird. Externer Zugriff nur über setSettingsAdapter/initSettings.
let settingsAdapter: SettingsAdapter = localAdapter();

export function setSettingsAdapter(a: SettingsAdapter): void {
  settingsAdapter = a;
}

// --- Validierung -----------------------------------------------------------

function bool(v: unknown): boolean | undefined {
  return typeof v === "boolean" ? v : undefined;
}

function intInRange(v: unknown, min: number, max: number): number | undefined {
  if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
  const n = Math.round(v);
  if (n < min || n > max) return undefined;
  return n;
}

function oneOf<T extends string>(v: unknown, options: readonly T[]): T | undefined {
  return options.includes(v as T) ? (v as T) : undefined;
}

/**
 * Übernimmt nur gültige Werte; unbekannte/beschädigte Werte fehlen im Ergebnis
 * und werden von initSettings mit dem Default aufgefüllt (Spiegel der
 * Rust-Validierer in settings.rs).
 */
export function sanitize(input: Partial<SettingsState>): Partial<SettingsState> {
  const out: Partial<SettingsState> = {};
  const readerOpenIn = oneOf(
    input.readerOpenIn,
    ["auto", "sidebar", "popup", "topsheet"] as const,
  );
  if (readerOpenIn) out.readerOpenIn = readerOpenIn;
  const readerSidebarWidth = intInRange(input.readerSidebarWidth, SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX);
  if (readerSidebarWidth !== undefined) out.readerSidebarWidth = readerSidebarWidth;
  const highlightReferences = bool(input.highlightReferences);
  if (highlightReferences !== undefined) out.highlightReferences = highlightReferences;
  const directOnUniqueMatch = bool(input.directOnUniqueMatch);
  if (directOnUniqueMatch !== undefined) out.directOnUniqueMatch = directOnUniqueMatch;
  const insertDefault = oneOf(input.insertDefault, ["reference", "reference_quote", "ask"] as const);
  if (insertDefault) out.insertDefault = insertDefault;
  const quoteStyle = oneOf(input.quoteStyle, ["block", "italic", "paragraph"] as const);
  if (quoteStyle) out.quoteStyle = quoteStyle;
  const referenceFormat = oneOf(input.referenceFormat, ["kurz", "lang"] as const);
  if (referenceFormat) out.referenceFormat = referenceFormat;
  const typoSuggestions = bool(input.typoSuggestions);
  if (typoSuggestions !== undefined) out.typoSuggestions = typoSuggestions;
  const suggestionTriggerLength = intInRange(input.suggestionTriggerLength, TRIGGER_LENGTH_MIN, TRIGGER_LENGTH_MAX);
  if (suggestionTriggerLength !== undefined) out.suggestionTriggerLength = suggestionTriggerLength;
  const wholeWordsOnly = bool(input.wholeWordsOnly);
  if (wholeWordsOnly !== undefined) out.wholeWordsOnly = wholeWordsOnly;
  const selectionToolbar = bool(input.selectionToolbar);
  if (selectionToolbar !== undefined) out.selectionToolbar = selectionToolbar;
  const externalSearchEnabled = bool(input.externalSearchEnabled);
  if (externalSearchEnabled !== undefined) out.externalSearchEnabled = externalSearchEnabled;
  const externalSearchDirectOpen = bool(input.externalSearchDirectOpen);
  if (externalSearchDirectOpen !== undefined) out.externalSearchDirectOpen = externalSearchDirectOpen;
  const autosave = bool(input.autosave);
  if (autosave !== undefined) out.autosave = autosave;
  // Der alte Schlüssel `defaultCategory` (vor der Kategorie-Vereinigung)
  // wird bewusst nicht übernommen — sanitize kopiert nur bekannte Schlüssel.
  const importPreview = bool(input.importPreview);
  if (importPreview !== undefined) out.importPreview = importPreview;
  const autoUpdateCheck = bool(input.autoUpdateCheck);
  if (autoUpdateCheck !== undefined) out.autoUpdateCheck = autoUpdateCheck;
  const insertSuffix = normalizeInsertSuffix(input.insertSuffix);
  if (insertSuffix !== undefined) out.insertSuffix = insertSuffix;
  return out;
}

// --- Initialisierung -------------------------------------------------------

/**
 * Lädt gespeicherte Einstellungen (über den Adapter), füllt fehlende Werte mit
 * den Defaults auf. Ohne Adapter wird Tauri erkannt; im Browser gilt
 * localStorage als Persistenzquelle. Idempotent — nach `dataResetAll` erneut
 * aufrufbar, um den Zustand auf die (geleerten) Defaults zurückzusetzen.
 */
export async function initSettings(adapter?: SettingsAdapter): Promise<void> {
  if (adapter) {
    settingsAdapter = adapter;
  } else if (await isTauri()) {
    settingsAdapter = tauriAdapter();
  } else {
    settingsAdapter = localAdapter();
  }
  try {
    const stored = sanitize(await settingsAdapter.load());
    Object.assign(settings, SETTINGS_DEFAULTS, stored);
  } catch {
    Object.assign(settings, SETTINGS_DEFAULTS);
  }
}

/** Setzt den In-Memory-Zustand auf die Defaults zurück (nach Delete-all). */
export function resetSettings(): void {
  Object.assign(settings, SETTINGS_DEFAULTS);
  try {
    localStorage.removeItem(LOCAL_KEY);
  } catch {
    // Ohne localStorage (Test/Tauri) ist das Entfernen kein Fehler.
  }
}

// --- Setter ----------------------------------------------------------------

function persist(key: keyof SettingsState, value: string | boolean | number | null): void {
  void settingsAdapter.save(key, value).catch(() => {
    // Persistenzfehler soll die laufenden Einstellungen nicht kippen.
  });
}

/**
 * Generischer, typsicherer Setter: wirkt sofort auf den reaktiven Zustand und
 * persistiert fire-and-forget. Zahlenwerte werden auf ihre Bereichs-
 * grenzen geklemmt (Seitenleisten-Breite, Vorschlags-Schwelle).
 */
export function setSetting<K extends keyof SettingsState>(key: K, value: SettingsState[K]): void {
  let next = value;
  if (key === "readerSidebarWidth") {
    next = Math.max(
      SIDEBAR_WIDTH_MIN,
      Math.min(SIDEBAR_WIDTH_MAX, Math.round(value as number)),
    ) as SettingsState[K];
  } else if (key === "suggestionTriggerLength") {
    next = Math.max(
      TRIGGER_LENGTH_MIN,
      Math.min(TRIGGER_LENGTH_MAX, Math.round(value as number)),
    ) as SettingsState[K];
  }
  settings[key] = next;
  persist(key, next as string | boolean | number | null);
}

/** Bequeme Setter für die häufigsten Umschalter (Bool-Werte). */
export function setBool(key: keyof SettingsState, value: boolean): void {
  if (typeof settings[key] === "boolean") {
    setSetting(key, value as SettingsState[typeof key]);
  }
}