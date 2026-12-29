/**
 * Mobile Tastatur beim Öffnen eines Bibelstellen-Popups schließen (Issue #21).
 *
 * Zuerst verliert das aktive Eingabefeld den Fokus (wirkt auf Android und iOS
 * sowie im Browser), zusätzlich wird über den Rust-Kern die native
 * `InputMethodManager`-Brücke aufgerufen. Auf Desktop passiert nichts, damit
 * die Tastaturbedienung des Editors ungestört bleibt.
 */
import { hideMobileKeyboard } from "./api";
import { platform } from "./platform.svelte";

/** Aktives Eingabefeld verliert den Fokus, ohne den Fokus-Rückgabewert zu speichern. */
export function blurActiveInput(): void {
  const el = document.activeElement;
  if (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLElement && el.isContentEditable)
  ) {
    el.blur();
  }
}

/**
 * Ist die Soft-Tastatur sichtbar? Der Fokus allein verrät es nicht: die
 * Zurück-Geste klappt sie zu, der Cursor bleibt im Feld. Die App läuft
 * bildschirmfüllend und schrumpft über der Tastatur (MainActivity), deshalb
 * genügt der Vergleich mit der Displayhöhe; 120 px liegen über den
 * Systemleisten und unter jeder Tastatur.
 */
export function isKeyboardOpen(): boolean {
  return window.innerHeight < window.screen.height - 120;
}

export function dismissMobileKeyboard(): void {
  if (platform() === "desktop") return;
  blurActiveInput();
  void hideMobileKeyboard().catch(() => {
    // Ohne native Brücke (Browser/iOS) genügt das Blur.
  });
}
