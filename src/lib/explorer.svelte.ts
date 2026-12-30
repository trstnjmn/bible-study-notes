/**
 * Explorer-Zustand (redesign-note-explorer Task 3.2, Design D2).
 *
 * Zwei Dinge, die nicht zu den backend-validierten Einstellungen gehören:
 *
 * 1. **Views-Modus** („grid" | „list") für den Vollfenster-Explorer.
 *    Gespeichert lokal in localStorage unter `bnotes.explorer.viewMode.v1`
 *    (gleiche Reihenfolge wie sidebar). Der **Default hängt an der
 *    Plattform** über `isMobile()`: Handy = Liste, Groß-Gerät = Raster.
 *    Eine gespeicherte Wahl überschreibt den Default — deshalb bleibt der
 *    gespeicherte Wert `null`, bis die Nutzerin/was wirklich wählt, und
 *    `viewMode()` leitet den Default live aus `isMobile()` ab (die
 *    Plattform steht erst nach `initPlatform()` fest; ein starres Default-
 *    Lesen beim Init wäre gegen die Reihenfolge anfällig).
 *
 * 2. **Mehrfachauswahl** (`Set<string>` + `selectionMode`): Tap im Modus
 *    toggelt, Ctrl/Cmd-Klick und langer Druck starten den Modus (Task 5.1).
 *    Die Auswahl wird bei der Navigation (Ordner-Wechsel) geleert — das
 *    verdrahtet `setActiveFolder` in state.svelte.ts über `clearSelection`.
 *
 * Modul-privater Runes-State mit Accessor-Funktionen (Svelte-5-Regel:
 * exportierte $state-Variablen dürfen nicht neu zugewiesen werden) — wie in
 * sidebar.svelte.ts.
 */
import { isMobile } from "./layout.svelte";

const VIEW_MODE_KEY = "bnotes.explorer.viewMode.v1";

export type ExplorerViewMode = "grid" | "list";

/** Gespeicherte Wahl; `null` = „noch nie gewählt, Default gilt". */
let savedViewMode = $state<ExplorerViewMode | null>(null);
let loaded = false;

let selectionMode = $state(false);
let selection = $state<Set<string>>(new Set());

// --- Views-Modus -------------------------------------------------------------

/**
 * Aktueller Views-Modus: gespeicherte Wahl oder geräteabhängiger Default
 * (Handy = „list", Groß-Gerät = „grid"). Reaktiv über `isMobile()`.
 */
export function viewMode(): ExplorerViewMode {
  return savedViewMode ?? (isMobile() ? "list" : "grid");
}

/** Setzt den Views-Modus und speichert die Wahl sofort (überschreibt den
 *  Geräte-Default). Speicher blockiert → die Wahl gilt trotzdem. */
export function setViewMode(mode: ExplorerViewMode): void {
  savedViewMode = mode;
  try {
    localStorage.setItem(VIEW_MODE_KEY, mode);
  } catch {
    // Speicher blockiert (z. B. privater Modus): Zustand gilt trotzdem.
  }
}

/** Einmalig aus localStorage lesen; im Browser/SSR/Tests sicher. Eine
 *  unbekannte Stored-Zahl lässt den Geräte-Default gelten. */
export function initExplorer(): void {
  if (loaded || typeof localStorage === "undefined") return;
  loaded = true;
  try {
    const raw = localStorage.getItem(VIEW_MODE_KEY);
    if (raw === "grid" || raw === "list") {
      savedViewMode = raw;
    }
  } catch {
    savedViewMode = null;
  }
}

/** Zurück auf den Default (auch für Tests: Storage leeren + neu laden). */
export function resetExplorer(): void {
  savedViewMode = null;
  loaded = false;
  clearSelection();
  try {
    localStorage.removeItem(VIEW_MODE_KEY);
  } catch {
    // Ohne localStorage (SSR/Tests) ist das Entfernen kein Fehler.
  }
}

/**
 * Verwirft nur den In-Memory-Zustand, der Storage bleibt — Tests nutzen
 * das, um einen „Neustart" zu simulieren (Storage lesen, neu init).
 */
export function unloadExplorer(): void {
  savedViewMode = null;
  loaded = false;
  clearSelection();
}

// --- Mehrfachauswahl ----------------------------------------------------------

/** `true`, solange der Auswahl-Modus aktiv ist (Action-Bar sichtbar). */
export function selectionModeOn(): boolean {
  return selectionMode;
}

/** Ist die Kennung (Ordner oder Notiz) ausgewählt? */
export function isSelected(id: string): boolean {
  return selection.has(id);
}

/** Anzahl der ausgewählten Kennungen (für die Action-Bar). */
export function selectionCount(): number {
  return selection.size;
}

/** Aktiviert den Auswahl-Modus (ohne die Auswahl zu leeren). */
export function enterSelectionMode(): void {
  selectionMode = true;
}

/** Toggelt eine Kennung in der Auswahl (Set wird ersetzt, damit die Rune
 *  reagiert). Verändert den Modus nicht — Starter (langer Druck,
 *  Ctrl/Cmd-Klick) rufen `enterSelectionMode` selbst auf. */
export function toggleSelect(id: string): void {
  const next = new Set(selection);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  selection = next;
}

/** Leert die Auswahl und verlässt den Auswahl-Modus („Abbrechen" und
 *  „nach der Aktion"). */
export function clearSelection(): void {
  selection = new Set();
  selectionMode = false;
}