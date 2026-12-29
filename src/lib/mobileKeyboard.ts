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

/** Fokussiertes Eingabefeld (Titel, Notiztext …) oder `null`. */
function activeInput(): HTMLElement | null {
  const el = document.activeElement;
  return el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLElement && el.isContentEditable)
    ? el
    : null;
}

/** Wird gerade getippt, liegt der Fokus also in einem Eingabefeld? */
export function isEditing(): boolean {
  return activeInput() !== null;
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

/** Nur die Tastatur zuklappen, Fokus und Cursor bleiben. */
export function hideKeyboardKeepFocus(): void {
  void hideMobileKeyboard().catch(() => {
    // Ohne native Brücke bleibt die Tastatur, wie sie ist.
  });
}

/**
 * Vor einem Tap aufrufen (`pointerdown`): Trifft er bei geschlossener
 * Tastatur eine Bibelstelle, soll die WebView die Tastatur gar nicht erst
 * aufklappen. Nachträgliches Zuklappen verliert den Wettlauf, weil die WebView
 * sie erst nach dem Klick anfordert. Jeder andere Tap hebt die Sperre auf.
 */
export function holdKeyboardForTap(target: EventTarget | null): void {
  if (platform() === "desktop") return;
  for (const el of document.querySelectorAll(".ProseMirror[inputmode='none']")) {
    el.removeAttribute("inputmode");
  }
  if (isKeyboardOpen() || !(target instanceof Element)) return;
  target.closest(".bible-ref")?.closest(".ProseMirror")?.setAttribute("inputmode", "none");
}

/** Aktives Eingabefeld verliert den Fokus, ohne den Fokus-Rückgabewert zu speichern. */
export function blurActiveInput(): void {
  activeInput()?.blur();
}

/**
 * Svelte-Attachment: Antippen des Elements nimmt dem Eingabefeld nicht den Fokus —
 * die Tastatur bleibt offen. Klicks und Scrollen funktionieren weiter; nur
 * der Fokuswechsel (Standardaktion von `mousedown`) entfällt.
 */
export function keepInputFocus(node: HTMLElement): () => void {
  const onMouseDown = (e: MouseEvent): void => {
    if (isEditing()) e.preventDefault();
  };
  node.addEventListener("mousedown", onMouseDown);
  return () => node.removeEventListener("mousedown", onMouseDown);
}

export function dismissMobileKeyboard(): void {
  if (platform() === "desktop") return;
  blurActiveInput();
  void hideMobileKeyboard().catch(() => {
    // Ohne native Brücke (Browser/iOS) genügt das Blur.
  });
}
