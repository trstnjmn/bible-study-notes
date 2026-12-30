/**
 * Zentral gepflegte Icon-Map (mobile-polish-einschub 5.1, Design
 * Decision 6): eine Wahrheit für die Zuordnungen der Task-Gruppen
 * 5.2–5.4. Stil: 24×24-ViewBox, Stroke-Pfade wie die bestehenden
 * `.ico`-Symbole (settings-controls.css: `stroke: currentColor`,
 * `fill: none`, Breite 1.8, runde Kanten) — keine Füllformen, keine
 * Emoji/Schriftzeichen.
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
} as const;

export type ActionIconName = keyof typeof ACTION_ICONS;