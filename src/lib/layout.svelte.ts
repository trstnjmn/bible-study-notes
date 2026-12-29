/**
 * Adaptive Layout-Bestimmung (OpenSpec tasks 3.1, mobile-layout Task 1.1).
 *
 * Breakpoints laut Spec:
 *   compact  < 600px   — Einzelpane, untere Navigationsleiste
 *   medium   600–1023px — Zwei Pane (Liste + Editor), obere Navigationsleiste
 *   expanded >= 1024px — Drei Pane (Navigation + Liste + Editor)
 *
 * Die reine Funktion `layoutForWidth` ist ohne DOM testbar; `currentLayout`
 * reagiert auf Resize/Orientierung.
 *
 * Mobile-Signal (mobile-layout D1): `isMobile` leitet sich aus der
 * Plattform-Kennung des Rust-Kerns (`platform_kind()`) ab — nicht aus der
 * Breite. Ein schmales Desktop-Fenster soll das Mobil-Verhalten nicht
 * erben; ein Android-Tablet im Querformat ist ein Mobilgerät. Die
 * Orientierungs-Rune `landscape` folgt der `(orientation: landscape)`-
 * Media-Query mit Change-Listener.
 */
import { platform } from "./platform.svelte";

export type Layout = "compact" | "medium" | "expanded";

export const COMPACT_MAX = 599;
export const MEDIUM_MAX = 1023;

export function layoutForWidth(width: number): Layout {
  if (width < 600) return "compact";
  if (width < 1024) return "medium";
  return "expanded";
}

// --- Mobile-Signal (D1) -----------------------------------------------------

/**
 * `true` nur, wenn der Rust-Kern einen Android-Build meldet. Reaktiv über
 * `platform()`; ein schmales Desktop-Fenster bleibt `false` — die
 * Mobil-Verzweigung hängt an der Plattform, nicht an der Breite.
 */
export function isMobile(): boolean {
  return platform() === "android";
}

/** Kürzere Displaykante, unter der ein Android-Gerät als Handy gilt (sw600dp). */
const PHONE_SCREEN_MAX = 600;

/**
 * Bewusst die Display- statt der Fenstergröße: die Tastatur verkleinert das
 * Fenster, ein Tablet im Querformat würde sonst beim Tippen zum „Handy".
 */
function readPhoneScreen(): boolean {
  if (typeof window === "undefined") return false;
  return Math.min(window.screen.width, window.screen.height) < PHONE_SCREEN_MAX;
}

let phoneScreen = $state<boolean>(readPhoneScreen());

/** `true` auf Android-Handys in beiden Ausrichtungen, nicht auf Tablets. */
export function isPhone(): boolean {
  return isMobile() && phoneScreen;
}

// --- Orientierung (landscape-Rune) -----------------------------------------

const LANDSCAPE_QUERY = "(orientation: landscape)";

function hasMatchMedia(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function";
}

function readLandscape(): boolean {
  if (!hasMatchMedia()) return false;
  return window.matchMedia(LANDSCAPE_QUERY).matches;
}

let isLandscape = $state<boolean>(readLandscape());

/** Aktive watcher-Zähler: der Listener bleibt, solange jemand schaut. */
let landscapeWatchers = 0;
let landscapeMq: MediaQueryList | null = null;

function onLandscapeChange(e: MediaQueryListEvent): void {
  isLandscape = e.matches;
}

/**
 * Verdrahtet den Orientierungs-Listener und liefert die Cleanup-Funktion.
 * Referenzgezählt: bei null → eins wird der Listener registriert und der
 * State synchron gehalten; wenn der letzte Watcher abgebaut wird, verschwindet
 * der Listener wieder (Cleanup beim Unmount). Ohne `matchMedia` (SSR-artige
 * Umgebung, jsdom ohne Mock) ist die Cleanup-Funktion ein No-op.
 */
export function watchLandscape(): () => void {
  if (!hasMatchMedia()) return () => {};
  landscapeWatchers += 1;
  if (landscapeWatchers === 1) {
    landscapeMq = window.matchMedia(LANDSCAPE_QUERY);
    isLandscape = landscapeMq.matches;
    landscapeMq.addEventListener("change", onLandscapeChange);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    landscapeWatchers = Math.max(0, landscapeWatchers - 1);
    if (landscapeWatchers === 0 && landscapeMq) {
      landscapeMq.removeEventListener("change", onLandscapeChange);
      landscapeMq = null;
    }
  };
}

/** Aktuelle Orientierung: `true` im Querformat (Standard `false`). */
export function landscape(): boolean {
  return isLandscape;
}

// --- Breiten-Layout (unverändert) ------------------------------------------

function readWidth(): number {
  if (typeof window === "undefined") return 1440;
  return window.innerWidth;
}

let current = $state<Layout>(layoutForWidth(readWidth()));
let attached = false;

function onResize(): void {
  current = layoutForWidth(readWidth());
  // Foldables wechseln beim Auf-/Zuklappen das aktive Display.
  phoneScreen = readPhoneScreen();
}

/** Erst am ersten Aufruf; idempotent (Safe in tests with SSR-like env). */
export function watchLayout(): () => void {
  if (typeof window === "undefined") return () => {};
  if (!attached) {
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    attached = true;
  }
  onResize();
  return () => {
    // Listener bleiben bewusst registriert (modul-globaler Zustand);
    // die Returned-Funktion erzwingt nur eine sofortige Neuberechnung.
    onResize();
  };
}

export function currentLayout(): Layout {
  return current;
}