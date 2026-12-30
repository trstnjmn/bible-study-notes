# Tasks

## 1. Datenmodell und Migration v6

- [x] 1.1 `src-tauri/src/db.rs`: `SCHEMA_VERSION` auf 6; neuer Migrations-Zweig
  `if version < 6` mit `ALTER TABLE folders ADD COLUMN color TEXT` (rein
  additiv, kein Backfill — Bestände starten mit `color = NULL`) und
  `PRAGMA user_version = 6`; verify: `cargo test` — Migration auf v5-Fixture
  behält Ordner + Notizen (`color = NULL`), zweiter Lauf idempotent, frische
  DB landet auf v6

## 2. Rust-Backend: Farbe, direkter Filter, rekursives Löschen, Sammel-Aktionen

- [x] 2.1 `src-tauri/src/folders.rs`: `Folder`/`FolderNode` um
  `color: Option<String>` erweitern; neuer Befehl `folder_set_color(id, color)`
  (validiert `#rrggbb` bzw. `NULL` = Farbe entfernen); `folder_tree`:
  `rootCount` zählt nur Notizen **ohne** Ordner (Badge-Regel „was beim Öffnen
  sichtbar ist"); `folder_delete(id, deleteContents)` — „Inhalt behalten"
  unverändert, „Inhalt auch löschen" löscht den Subtree in einer Transaktion
  (Notizen zuerst, Ordner bottom-up wegen `parent_id … ON DELETE RESTRICT`);
  `FolderDeleteResult` um `deleted_notes` erweitern; Befehle in `lib.rs`
  registrieren; verify: cargo-Tests — Farbe setzen/entfernen (ungültiger Hex
  abgelehnt), `rootCount`-Semantik, rekursives Löschen entfernt alle Notizen +
  Unterordner, „behalten"-Variante unverändert
- [x] 2.2 `src-tauri/src/notes.rs`: `note_list`-Ordner-Filter wird direkt
  (`WHERE folder_id = ?1`, kein Subtree); verify: cargo-Test — Notizen aus
  Unterordnern erscheinen nicht mehr beim Filtern des Parent-Ordners
- [x] 2.3 Fünf Sammel-Befehle, je **eine** Transaktion (alles oder nichts):
  `notes_bulk_move(ids, folderId)`, `notes_bulk_copy(ids, folderId)`
  (Duplikate wie `note_duplicate`, Original unverändert),
  `notes_bulk_delete(ids)`, `folders_bulk_move(ids, newParentId)` mit
  **Zyklus-Check** (Ziel darf nicht selbst oder Nachfahre eines gezogenen
  Ordners sein — sonst Fehler mit den betroffenen Ordnern, Rollback),
  `folders_bulk_delete(ids, deleteContents)` (wie 2.1, mehrfach); in `lib.rs`
  registrieren; verify: cargo-Tests — Bulk-Move/Kopie/Löschen greifen komplett
  oder gar nicht, Zyklus wird abgelehnt ohne Änderung, Bulk-rekursives Löschen
  liefert dieselben Zahlen wie einfach rekursiv

## 3. Frontend: API, State, Explorer-Modul

- [x] 3.1 `src/lib/api.ts`: Typen (`color`, `deleteContents`, `deletedNotes`) +
  Invoke-Wrapper für die neuen Befehle; `src/lib/state.svelte.ts`:
  `Backend`-Interface erweitern und **alle** neuen Fähigkeiten im
  `memoryBackend` spiegeln (direkter Ordner-Filter, `rootCount` = Notizen ohne
  Ordner, `folder_set_color`, rekursives Löschen, fünf Bulk-Befehle inkl.
  Zyklus-Ablehnung mit gleicher Fehlermeldung); verify: vitest mit gemocktem
  `invoke` — Wrapper rufen die richtigen Befehle auf; Memory-Backend verhält
  sich wie Rust (direkter Filter, Zyklus abgelehnt, Bulk atomar)
- [x] 3.2 Neues Modul `src/lib/explorer.svelte.ts` (Accessor-Muster wie
  `panes.svelte.ts`, keine Neuzuweisung exportierter `$state`):
  `viewMode` („grid" | „list") aus localStorage
  `bnotes.explorer.viewMode.v1`, Default über `isMobile()` (Handy = list,
  sonst grid), gespeicherte Wahl überschreibt den Default; Auswahl:
  `Set<string>` + `selectionMode` mit `toggleSelect`, `isSelected`,
  `clearSelection`, `enterSelectionMode`; verify: vitest — Geräte-Defaults,
  Wahl persistiert und überschreibt Default, Auswahl hinzufügen/entfernen/
  leeren, `init`/`reset`/`unload` wie im panes-Muster

## 4. Explorer und Layout

- [x] 4.1 Neu `src/components/ExplorerPane.svelte` (ersetzt
  `NoteListPane.svelte` + `FolderTree.svelte`, beide entfernen):
  Brotkrümel/Zurück-Knopf (Parent-Kette aus `foldersState`),
  Ordner-Einträge als Kachel/Zeile (Farb-Punkt, Direkt-Zähler, ⋯-Menü:
  Umbenennen / Farbe / Löschen / Neuer Unterordner), Notiz-Einträge im Grid
  oder in der Liste je `viewMode`, Suchfeld (nicht leer = globale flache Suche
  mit Ordner-Beschriftung) + Kategorie-Filter (verengt den aktuellen Ordner),
  Views-Toggle; neues `src/lib/folderColors.ts` mit `FOLDER_COLORS` (10 Hex,
  über OKLCH in `colors.ts` gewählt, in beiden Themes als Punkt sichtbar);
  `NoteContextMenu`/`FolderPickerDialog`/`DeleteNoteDialog` wiederverwenden;
  verify: vitest — Drill-down zeigt nur Direkt-Inhalte, Zurück-Navigation,
  Suche über alle Ordner mit Labels, Tag-Filter verengt den Ordner, Toggle
  schaltet Grid/Liste, leere Ordner sichtbar mit Zähler 0
- [x] 4.2 `src/components/AppShell.svelte`: Grid für expanded + medium auf
  `nav | main` umstellen (`grid-template-areas: "nav main"`), `main` =
  Explorer oder Editor (`ui.compactEditorOpen`, Zurück über
  `requestCloseCompactEditor` mit Guard); `PaneDivider` +
  `notesCollapsed`-Toggle entfernen; `src/lib/panes.svelte.ts` +
  `panes.test.ts` löschen, `notesCollapsed`-State + Referenzen in
  `AppShell.test.ts` mitreißen; verify: vitest (AppShell-Tests grün) + manuell
  — Desktop-Editor im Vollfenster mit Zurück-Knopf, keine toten Referenzen
  (`grep` nach `listWidthPx`/`notesCollapsed`/`PaneDivider` leer)

## 5. Auswahl, Sammel-Aktionen und Lösch-Dialog

- [x] 5.1 Selection-Mode + Action-Bar in `ExplorerPane.svelte`: Mode-Schalter
  im Header (alle Geräte), `Ctrl/Cmd`+Klick auf Desktop, langer Druck (~500 ms)
  auf Touch startet den Mode und wählt; im Mode togglt Tap; Action-Bar (mobil
  unten, Desktop über der Liste) mit Anzahl + „Abbrechen"; Aktionen: Notizen →
  Löschen/Verschieben/Kopieren, Ordner → Löschen/Verschieben; nach der Aktion
  `refreshFolders` + `refreshNotes`, Auswahl leeren, bei Verschieben in den
  Zielordner navigieren; verify: vitest — Tap im Mode wählt/enthält ab,
  Ctrl/Cmd-Klick wählt auf Desktop, langer Druck startet den Mode, Aktions-
  aufrufe treffen die Bulk-Befehle mit den gewählten IDs
- [x] 5.2 `src/components/DeleteFolderDialog.svelte` auf `ids: string[]`
  erweitern (Einzelfall = ein Element): Varianten-Auswahl „Inhalt behalten"
  (Default) / „Inhalt auch löschen" (rekursiv, endgültig, danger, als
  irreversibel gekennzeichnet); aggregierte Zahlen (Direkt-Notizen,
  Unterordner-Notizen, Ordneranzahl); Bestätigung ruft
  `folders_bulk_delete(ids, variante)` bzw. `folder_delete(id, variante)` auf,
  Fehler lassen den Dialog offen; verify: vitest — Variantenwahl ruft den
  richtigen Befehl mit dem richtigen Flag, Zahlen stimmen bei mehreren
  Ordnern, Abbruch ändert nichts
- [x] 5.3 Bulk-Verschieben/-Kopieren über den bestehenden
  `FolderPickerDialog` (ein Ziel für alle Ausgewählten), Zyklus-Fehlermeldung
  aus 2.3 im UI anzeigen (Dialog bleibt offen); verify: vitest — Auswahl aus
  dem Picker löst `folders_bulk_move`/`notes_bulk_move`/`notes_bulk_copy` mit
  den gewählten IDs aus, Zyklus-Ablehnung wird dem Nutzer gezeigt

## 6. Abnahme und Abschluss

- [ ] 6.1 Manuelle Prüfung auf Desktop und Pixel 4a: Drill-down + Zurück,
  Ordner-Farben (setzen/entfernen/persistiert), Raster/Liste-Toggle (Default
  je Gerät + gemerkte Wahl), Mehrfachauswahl mit Bulk-Verschieben/-Kopieren/-
  Löschen, Ordner-Löschung mit beiden Varianten, Zyklus-Ablehnung, Suche über
  alle Ordner; verify: alle Abläufe auf beiden Plattformen bestanden,
  Android-Build kompiliert, keine Datenverluste bei Migration von v5-Daten
- [x] 6.2 Vollständige Prüfung und Commit: `npx vitest run`,
  `cd src-tauri && cargo test --lib`, `npm run check` grün; Commit-Nachricht
  auf Deutsch über `/tmp/opencode/commit-msg.txt`; Version bleibt unverändert
  (Release macht den Sprung); verify: alle Prüfungen bestanden, Working Tree
  sauber