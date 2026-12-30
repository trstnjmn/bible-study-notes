# Proposal

## Why

Der Einschub von oben für mobile Bibelstellen (ehemals v0.4.1) ging beim
Reset auf `5ea76c2` verloren: Main hat kein Top-Sheet — die Tastatur wird
beim Antippen einer Bibelstelle geschlossen (`dismissMobileKeyboard` in
`ReferencePicker`/`ReadingSurface`, Issue-#21-Verhalten) und die
Lesefläche (Popup/Side-Sheet) verdeckt die Notiz. Gleichzeitig
zeigt die Mobile-Praxis weitere Reibungen: die Format-Werkzeugleiste sitzt
auf Mobilgeräten unten statt über dem Editor, der Einfüge-Knopf für
Bibelstellen rechts in der Leiste, und textlastige Buttons sprengen auf
schmalen Screens.

## What Changes

- **Einschub-Neubau (Top-Drop-down):** Auf Handys öffnet jede angetippte
  Bibelstelle immer einen Einschub von oben, der die Notiz nach unten
  schiebt statt sie zu verdecken. Auf Tablets ist „Einschub oben" als
  zusätzliche Öffnungsart wählbar und dort Standard. Desktop:
  Seitenleiste (Default) und Popup wählbar — die Auto-Option entfällt
  dort ebenfalls (siehe nächster Punkt).
- **Tastatur bleibt offen:** Bei allen Öffnungsarten (Einschub,
  Seitenleiste, Popup) bleibt eine offene Tastatur offen und der Cursor im
  Editor erhalten; war sie zu, bleibt sie zu. Ersetzt das #21-Verhalten
  (`dismissMobileKeyboard` entfällt).
- **Einstellungen — „Automatisch" entfällt:** Die Option `Automatisch`
  wird aus „Öffnen in" entfernt; statt einer Auto-Option setzt jedes
  Gerät seinen passenden Default: Handy → Einschub oben (erzwungen,
  Zeile ausgeblendet), Tablet → Einschub oben (Default) plus
  Seitenleiste/Popup wählbar, Desktop → Seitenleiste (Default) plus
  Popup. Der legacy-Wert `auto` (frühere Installationen) wird auf das
  Geräte-Default aufgelöst. Die auf Handys wirkungslosen Zeilen
  (Position/Breite der Seitenleiste) werden ausgeblendet.
- **Werkzeugleiste oben auf Mobil:** Die compact→bottom-Verzweigung von
  `toolbarPlacement` entfällt; die Format-Leiste sitzt auf Mobilgeräten
  ebenfalls über dem Editor.
- **„Bibelstelle einfügen" ganz links (nur Mobil):** Der Einfüge-Knopf
  wird auf Mobilgeräten das erste Steuerungs-Element der Werkzeugleiste
  (vor „Fett") und in Akzentfarbe hervorgehoben; das Label bleibt
  erhalten (nicht icon-only). Auf Desktop bleibt der Knopf rechts und
  dezent wie bisher.
- **Icon-Regeln auf Mobil** (Desktop behält Textlabels), in drei Batches:
  1. Löschen→Trash, Umbenennen→Stift, Hinzufügen/Anlegen→Plus
  2. Abbrechen→X, Speichern→Speicher-Icon, Fertig→Haken, Importieren
     bleibt Text
  3. Einfügen→Plus, Verschieben→Pfeil, Kopieren→Kopier-Icon,
     Alle auswählen/abwählen→Haken, Weiterlesen→Pfeil rechts
- **Lösch-Buttons:** Trash-Icon statt Text, Ausnahme: „Alle Daten löschen"
  bleibt Text.

Nicht Teil dieses Changes (bewusst ausgegliedert): Gestapelte mobile
Einstellungen (in `add-android-build`), Explorer-Redesign (eigenes neues
Change nach `add-note-folders`), Versions-Anzeige-Bug.

## Capabilities

### New Capabilities

Die Haupt-Specs (`openspec/specs/`) sind leer; die genannten Pfade werden
von aktiven Changes als Delta-Dateien geführt. Dieses Change ergänzt
weitere Requirements unter denselben Capability-Pfaden (Projektkonvention).

- `bible-reader`: Einschub-Oberfläche von oben auf Mobilgeräten und
  Erhalt des Tastatur-Zustands beim Öffnen einer Bibelstelle.
- `settings`: Öffnungsart ohne „Automatisch" — pro Geräte-Default
  (Handy/Tablet: Einschub oben, Desktop: Seitenleiste), „Einschub oben"
  als Tablet-Option, erzwungener Einschub + ausgeblendete Zeilen auf
  Handy, Legacy-Wert `auto` wird aufgelöst.
- `adaptive-layout`: Werkzeugleiste über dem Editor auf Mobil, Einfüge-
  Knopf ganz links in Akzentfarbe, Icon-only-Actions auf Mobilgeräten.

### Modified Capabilities

Keine — es gibt keine synchronisierten Haupt-Specs; alle Anforderungen
entstehen als ADDED-Deltas (Konvention der aktiven Changes).

## Impact

- **Komponenten:** `ReferencePicker.svelte`, `ReadingSurface.svelte`,
  `AppShell.svelte`, `RichTextEditor.svelte`, `NoteEditorPane.svelte`,
  `BibleSettings.svelte`, `SettingsSection.svelte`, `FolderTree.svelte`,
  `FolderTreeMenu.svelte`, `FolderPicker.svelte`, `NoteContextMenu.svelte`,
  `BibleArea.svelte`, `DataSettings.svelte` sowie die Dialoge
  (`DeleteNoteDialog`, `DeleteFolderDialog`, `SaveGuardDialog`,
  `GenericImportDialog`, `ExportFormatDialog`, `ExternalSearchDialog`,
  `FolderPickerDialog`, `TagManagerDialog`, `MwbImportDialog`).
- **Lib:** `settings.svelte.ts` (neuer Wert `topsheet` + Validierung,
  `auto` bleibt Legacy-Wert), `settingsCatalog.ts` (Eintrag),
  `reading.svelte.ts` (`ReaderSurfaceKind` + `readerSurfaceFor`),
  `mobileKeyboard.ts` (Aufrufe entfallen), `editor.css`
  (toolbar-bottom-Regeln → kompakte Mobile-Regeln, Akzentfarbe).
- **Tests:** bestehende Suite (592 Tests, `npx vitest run`) bleibt grün;
  neue Tests für Surface-Matrix, Tastatur-Erhalt und Icon-Rendering.
- **Keine** Breaking Changes an Daten oder Import/Export; die
  `readerOpenIn`-Persistenz bleibt abwärtskompatibel (bekannte Werte
  bleiben gültig).