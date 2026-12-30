# Design

## Context

Motivation: siehe `proposal.md` — Why. Stand Main (`5ea76c2`):

- Kein Top-Sheet-Code; Leseflächen sind `sidebar`/`popup`/`sidesheet`
  (`reading.svelte.ts`, `readerSurfaceFor(layout)`), eingebunden über
  `ReadingSurface.svelte` + `AppShell.svelte`.
- `ReferencePicker.svelte` (Zeile ~150) und `ReadingSurface.svelte`
  (Zeile ~91) rufen `dismissMobileKeyboard()` auf (`lib/mobileKeyboard.ts`,
  Verhalten aus Issue #21 / archiviertem `address-feedback-round-2`).
- `NoteEditorPane.svelte` (Zeile ~409):
  `toolbarPlacement={compact ? "bottom" : "top"}`;
  `editor.css` enthält `toolbar-bottom`-Regeln, der Einfüge-Knopf
  (`.insert-bible`, bereits in `--accent`) sitzt rechts nach einem Spacer.
- `settings.readerOpenIn` = `"auto" | "sidebar" | "popup"`
  (`settings.svelte.ts` + `oneOf`-Validierung, `settingsCatalog.ts`).
- `isMobile()` + `COMPACT_MAX = 599` existieren bereits
  (`layout.svelte.ts`, aus `mobile-layout`); AppShell-Root trägt die
  Klasse `mobile`.
- Die verlorenen Commits (`47c36ea`, `152a9ac`, `8c54093`) sind nur als
  Referenz im Objektspeicher; Cherry-Pick oder History-Eingriffe sind
  untersagt — dies ist ein Nullstart auf Main.

## Goals / Non-Goals

**Goals:**

- Top-Sheet als vierte Leseflächen-Art, auf Handys erzwungen, auf Tablets
  wählbar + Standard.
- Tastatur-Zustand bei allen Öffnungsarten erhalten (Erhalt ersetzt
  `dismissMobileKeyboard`).
- Toolbar oben auf Mobil, Einfüge-Knopf links + Akzent (Akzent-Codes
  `--accent*` existieren bereits).
- Icon-Swapping nur auf Mobilgeräten über eine gemeinsame CSS-Konvention.

**Non-Goals:**

- Gestapelte mobile Einstellungen → `add-android-build`.
- Explorer-Redesign → eigenes Change.
- Versions-Anzeige-Bug, Android-Update-Mechanik.
- Querformat-Layout-Regeln jenseits der Tastatur-Entflechtung (siehe
  Decision 4).

## Decisions

### 1. `topsheet` als vierte Surface-Art; `auto` entfällt als Option

`ReaderSurfaceKind` bekommt `"topsheet"`. Die UI-Option `Automatisch`
wird aus „Öffnen in" entfernt (Nutzer-Entscheid Dez 2026); `auto` bleibt
als Persistenz-Wert gültig (Legacy) und resolved auf das Geräte-Default:

- Handy (`isMobile()` + `layout === "compact"`, beide Ausrichtungen):
  immer `"topsheet"`, gespeicherte Wahl wird ignoriert; die Zeile wird
  ausgeblendet.
- Tablet (`isMobile()` + nicht compact): Optionen `Einschub oben`
  (Default), `Seitenleiste`, `Popup`; `auto`/leer → `topsheet`.
- Desktop: Optionen `Seitenleiste` (Default), `Popup`; `auto`/leer →
  `sidebar` (kein layoutabhängiges Popup mehr — bewusste Entscheidung
  „Seitenleiste als Default"); ein gespeichertes `topsheet` (kann auf
  Desktop nicht entstehen) fällt auf `sidebar` zurück.
- `oneOf`-Validierung: `auto` (legacy), `sidebar`, `popup`, `topsheet`.

Alternative „auto als nicht wählbaren Internal-Default beibehalten"
verworfen: der Nutzer will die Option sichtbar entfernt haben; das
Legacy-`auto` deckt die Abwärtskompatibilität ab.

### 2. Top-Sheet-Rendering in `ReadingSurface` + Verschiebe-Offset

Die Surface bleibt `ReadingSurface` (eine Komponente, drei Presentations);
neuer Modus `topsheet`: full-width, oben verankert, slide-in von oben
(`transform: translateY`), schließt über Scrim/Escape/Zurück-Knopf wie
die anderen Flächen. „Schiebt die Notiz nach unten": solange das
Top-Sheet offen ist, erhält der Notizbereich einen Top-Offset über ein
Signal aus `reading` (z. B. `topsheetHeight`), den `AppShell`/
`NoteEditorPane` als Padding/Margin anwendet — kein Overlay, das Text
verdeckt. `AppShell` rendert die Surface über dem Notiz-Pane.

Alternative „eigenes `TopSheet.svelte`" verworfen: dupliciert Header,
Nav-Pfeile, Kopieren/Teilen und Ref-Chips der bestehenden Surface.

### 3. Tastatur-Erhalt: `dismissMobileKeyboard`-Aufrufe entfallen + `inputmode`-Trick

Die Aufrufe in `ReferencePicker` und `ReadingSurface` werden entfernt
(`mobileKeyboard.ts` bleibt für `isKeyboardOpen` der AppShell erhalten).
Damit die WebView die Tastatur beim Fokuswechsel nicht nachträglich
schließt (Wettlauf), bekommt der Editor beim `pointerdown` außerhalb des
Textes `inputmode="none"`; der nächste Tipp in den Text hebt das wieder
auf (Mechanismus aus dem verlorenen Commit — als Referenz neu
implementiert, nicht cherry-picked). `dismissMobileKeyboard`/
`blurActiveInput`-Tests in `mobileKeyboard.test.ts` bleiben grün
(Hilfsfunktionen unverändert, nur Aufrufstellen entfallen).

### 4. Querformat-Entflechtung bei offener Tastatur

Mit offener Tastatur im Querformat rücken Kopfzeile, Werkzeugleiste und
untere Navigation zurück (bestehende `keyboard-open`-Mechanik der
AppShell wird auf den Top-Sheet-Kontext ausgedehnt), damit die
Schreibzeile und der Einschub sichtbar bleiben. Ohne dies wäre die
Tastatur-Erhalt-Anforderung auf schmalen Screens unerfüllbar.

### 5. Toolbar: `toolbarPlacement` entfällt; Einfüge-Knopf mobil nach links

`NoteEditorPane` rendert die Werkzeugleiste immer oben; das
`toolbarPlacement`-Prop und die `toolbar-bottom`-CSS-Regeln entfallen.
Statt des Props erhält `RichTextEditor` ein `compact`-Signal (von
`NoteEditorPane`, das `compact` schon kennt) für die Mobile-Ausstattung:

- Einfüge-Knopf: auf Mobil via CSS `order: -1` vor den Fett-Button
  (DOM-Reihenfolge bleibt, Desktop-DOM unverändert); die Akzent-Regeln
  (`.toolbar-bottom .insert-bible`, existieren schon) werden auf die
  kompakte Variante umgepielt (`.editor-root.compact .insert-bible`).
- Desktop: Knopf bleibt rechts nach dem Spacer, dezent (`--faint`-Label)
  wie bisher.
- Label bleibt in allen Breiten (`insert-label-full`/`-short`).

### 6. Icon-Konvention: eine Klasse, geteilte SVGs, CSS-Swap

Alle betroffenen Buttons erhalten ein Inline-SVG (24×24, Stroke-Stil wie
die bestehenden `.ico`-Pfade) plus Label in einem `<span class="btn-text">`
und die Klasse `m-swap`. Globale Regel: Desktop versteckt `.m-swap .ico`,
`.app-shell.mobile` versteckt `.m-swap .btn-text` und zeigt das Icon.
`aria-label`/`title` bleiben überall (Accessibility + Desktop-Tooltips).
Zentral gepflegte Icon-Map (Trash, Stift, Plus, X, Speicher, Haken, Pfeil,
Kopier) als `svelte:component`-Map oder JSON-Map in `lib/icons.ts` —
eine Wahrheit für die 11 Zuordnungen.

Ausnahmen: `Importieren` und `Alle Daten löschen` behalten Text auf allen
Geräten (keine `m-swap`-Klasse).

Risiko-Hinweis: Dialoge, die außerhalb des AppShell-Trees gerendert
werden, müssen die `mobile`-Klasse erben (Root-Klasse oder Body-Klasse);
in Task 6.x verifizieren.

## Risks / Trade-offs

- [Tastatur-Wettlauf WebView] → `inputmode="none"` beim pointerdown
  (Decision 3); Fallback: Fokus-Handling testet mit
  `mobileKeyboard.test.ts`-Erweiterung.
- [Top-Sheet verschiebt Layout, was bei kleiner Höhe viel Platz kostet]
  → Sheet Höhe begrenzt (max ~45 % Viewport), innerer Scroll; bei
  offener Tastatur im Querformat greift Decision 4.
- [Desktop-SchmalFenster: `auto` gab dort bisher Popup, der neue
  Default ist immer Seitenleiste] → bewusste Nutzer-Entscheidung
  („Seitenleiste als Default"); Legacy-Nutzer mit gespeichertem `auto`
  erhalten das Geräte-Default (Desktop: Seitenleiste); getestet über
  das Settings-Szenario „Desktop default"
- [Icon-Swap bricht Labels in Tests] → Tests prüfen `aria-label`/
  `data-testid` (bestehen unverändert); sichtbarer Text nur auf Desktop
  asserted.
- [Überschneidung mit `mobile-layout` (AppShell, BibleSettings, layout.ts)]
  → dieses Change baut auf dem bestehenden `isMobile`/`mobile`-Klassen-
  Fundament auf; keine parallelen Änderungen an denselben Zeilen.

## Migration Plan

Keine Daten-Migration. `readerOpenIn`-Persistenz: `oneOf`-Validierung
nimmt `topsheet` neben `auto` (legacy), `sidebar`, `popup` auf; leere oder
unbekannte Werte fallen auf `auto` (Bestehendes unverändert). `auto`
wird zur Laufzeit auf das Geräte-Default aufgelöst (Handy/Tablet:
Einschub oben, Desktop: Seitenleiste) — Desktop-SchmalFenster, die
bisher per `auto` ein Popup bekamen, wechseln damit auf Seitenleiste
(bewusste Entscheidung). Rollback = Revert des Commits; keine
Migration nötig.

## Open Questions

- Genaue max. Höhe des Top-Sheets (Vorschlag: 45 % Viewport, Task 2.x
  validiert auf 360×640) — ohne Einfluss auf Specs.