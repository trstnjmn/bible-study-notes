/**
 * Zentral gepflegte Icon-Map (mobile-polish-einschub 5.1, Design
 * Decision 6): eine Wahrheit für die Zuordnungen der Task-Gruppen
 * 5.2–5.4. Stil: 24×24-ViewBox, Stroke-Pfade wie die bestehenden
 * `.ico`-Symbole (settings-controls.css: `stroke: currentColor`,
 * `fill: none`, Breite 1.8, runde Kanten) — keine Emoji/Schriftzeichen.
 * Ausnahme: die Palette führt kleine gefüllte Punkte als Farbtupfer.
 *
 * Die Inhalte sind statische SVG-Fragmente ohne Nutzereingaben und
 * werden per `{@html}` in `ActionIcon.svelte` gerendert.
 */
export const ACTION_ICONS = {
  /** Löschen / Papiergekorb. */
  trash:
    '<path d="M4 7h16"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/><path d="m6 7 1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M10 11v6M14 11v6"/>',
  /** Umbenennen / Stift. */
  pen:
    '<path d="m4 20 1-4L16.5 4.5a2.12 2.12 0 0 1 3 3L8 19l-4 1Z"/><path d="m14.5 6.5 3 3"/>',
  /** Hinzufügen / Anlegen / Einfügen. */
  plus: '<path d="M12 5v14M5 12h14"/>',
  /** Abbrechen / Schließen. */
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  /** Speichern / Diskette. */
  save:
    '<path d="M6 3h10l4 4v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M9 3v4h6V3"/><path d="M8 21v-7h8v7"/>',
  /** Fertig / bestätigen / Alle auswählen. */
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  /** Verschieben / Weiterlesen / vorwärts. */
  arrow: '<path d="M4 12h15M13 6l6 6-6 6"/>',
  /** Kopieren / zwei Blätter. */
  copy:
    '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 15V5a1 1 0 0 1 1-1h10"/>',
  /** Ordner-Farbe / Palette (redesign-note-explorer 4.1). */
  palette:
    '<circle cx="13.5" cy="6.5" r=".5" fill="currentColor" stroke="none"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor" stroke="none"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor" stroke="none"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor" stroke="none"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2Z"/>',
  /** Neuer Unterordner / Ordner mit Plus (redesign-note-explorer 4.1). */
  "folder-plus":
    '<path d="M3 8V6a2 2 0 0 1 2-2h4.5a2 2 0 0 1 1.4.6L12.4 6H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M12 11v6M9 14h6"/>',
} as const;

export type ActionIconName = keyof typeof ACTION_ICONS;