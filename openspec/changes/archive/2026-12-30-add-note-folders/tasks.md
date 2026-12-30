# Tasks

## 1. Datenmodell und Migration v5

- [x] 1.1 `SCHEMA_V5` in `src-tauri/src/db.rs` anlegen: `folders`-Tabelle (`id`, `name`, `name_fold`, `parent_id … ON DELETE RESTRICT`, `created_at`), Unique-Index auf `(IFNULL(parent_id, ''), name_fold)`, `ALTER TABLE notes ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL`, Index `idx_notes_folder`; `SCHEMA_VERSION` auf 5; verify: `cargo test` — Migration auf frischer DB legt Tabelle/Spalte an, Migration auf v4-Fixture behält Notizen+Tags und setzt `folder_id = NULL`, zweiter Lauf ist idempotent

## 2. Rust-Backend: Ordner-CRUD und Notiz-Befehle

- [x] 2.1 Modul `src-tauri/src/folders.rs` mit `folder_create` (Eindeutigkeit über `fold_text` pro Parent, deutscher Konfliktfehler), `folder_rename` (eigener Name nie Konflikt), `folder_delete` (eine Transaktion: Notizen auf NULL, Unterordner einen Parent hoch, dann löschen; liefert Zahlen für den Warntext), `folder_tree` (alle Ordner, bottom-up Zähler direkt/rekursiv); Befehle in `lib.rs` registrieren; verify: cargo-Tests für Anlegen/Umbenennen (Kollision abgelehnt, gleicher Name unter anderm Parent erlaubt), Löschen mit Inhalt (Zahlen korrekt, Notizen Wurzel, Unterordner Geschwister), leerer Ordner löscht ohne Nebeneffekte
- [x] 2.2 `src-tauri/src/notes.rs`: `note_set_folder(note_id, folder_id)` (NULL = Wurzel) und `note_duplicate(note_id, folder_id)` (neue UUID, Titel/Inhalt/Formatierung 1:1, `note_tags` in derselben Transaktion dupliziert); `note_list` um optionalen `folder_id`-Filter erweitern (Notizen des Ordners + aller Unterordner, kombinierbar mit Suche/Tag); verify: cargo-Tests für Verschieben, Kopieren (Original unverändert, Kopie trägt Tags), Listenfilter inkl. Unterordner und Kombination mit Suche

## 3. Frontend: Ordner-Baum und Filter

- [x] 3.1 `src/lib/state.svelte.ts` um Ordner-State erweitern (geflachte Liste mit `depth` + Zählern, Laden beim Start, Neu-Laden nach Mutationen; Mutationen eigenschaftsweise gemäß Runes-Regel); `src/lib/api.ts` um Invoke-Wrapper für die neuen Befehle; verify: vitest mit gemocktem `invoke` — Tree wird geladen und nach Mutation neu geladen
- [x] 3.2 `FolderTree.svelte` (neu) in `NoteListPane.svelte` über Suche und Kategorie-Filter: Wurzel „Alle Notizen" + Ordner als geflachte Liste mit Einrückung, Zähler-Badges, Klick setzt Ordnerfilter; Filter mit Suche und Kategorie kombinierbar; verify: vitest — Auswahl eines Parent-Ordners zeigt Notizen aus Unterordnern, Zurücksetzen auf Wurzel zeigt alle, Zähler stimmen mit Testdaten überein

## 4. Kontextmenü und Verschieben/Kopieren

- [x] 4.1 `NoteContextMenu.svelte` (neu) + Auslöser auf der Notizkarte: `contextmenu` (Desktop), langes Drücken ~500 ms mit `preventDefault` (Touch), ⋯-Button (auf Touch sichtbar, Desktop per Hover); Menüpunkte „Verschieben nach …" / „Kopieren nach …"; verify: vitest — Rechtsklick und langer Druck öffnen das Menü, ⋯-Button unter `platform_kind() === "android"` sichtbar, Textauswahl beim langen Druck nicht gestört
- [x] 4.2 `FolderPickerDialog.svelte` (neu): Ordnerbaum mit Eindentückung, Optionen „Ohne Ordner" und „Neuer Ordner …" (Inline-Eingabe mit Konfliktmeldung); Verschieben ruft `note_set_folder`, Kopieren `note_duplicate` auf; Tree und Zähler aktualisieren sich danach; verify: vitest — Auswahl setzt `folder_id`, Duplikat erscheint im Zielordner mit identischem Titel und Tags, „Neuer Ordner" legt den Ordner an und nutzt ihn

## 5. Ordner-Auswahl in den Importflüssen

- [x] 5.1 `FolderPickerDialog` in `MwbImportDialog`, `GenericImportDialog` und `PasteNoteDialog` als Sektion im Confirm-Schritt unter der Tag-Auswahl integrate (`importFlow.svelte.ts` reicht `folder_id` oder `new_folder_name` an die Commit-Befehle; Commit-Befehle legen einen neuen Ordner in derselben Transaktion an); `NwtImportDialog` unverändert; verify: vitest — jeder der drei Importe fragt den Ordner (Default „Ohne Ordner"), Auswahl gilt für alle erzeugten Notizen, NWT-Import zeigt keine Ordnerfrage

## 6. Ordner-Löschen mit Warnung

- [x] 6.1 `DeleteFolderDialog.svelte` (neu) nach dem Muster `DeleteNoteDialog`: Warntext mit Anzahl der Notizen im Ordner und in Unterordnern (aus `folder_tree`), explizite Bestätigung, erst danach `folder_delete`, Abbruch ohne Änderung; Umbenennen über ein ⋯-Menü im Tree (Eingabezeile mit Konfliktmeldung); verify: vitest — Warnung nennt beide Zahlen, Bestätigung hängt Notizen an die Wurzel und hebt Unterordner, Abbruch lässt alles unverändert

## 7. Abnahme und Abschluss

- [x] 7.1 Manuelle Prüfung auf Desktop und Pixel 4a: Ordner/Unterordner anlegen, Notizen per Rechtsklick bzw. langer Druck/⋯ verschieben und kopieren, Tree-Filter mit Suche/Kategorie, Ordner mit Inhalt löschen (Warnung + Zahlen), MWB-Import mit Zielordner inkl. „Neuer Ordner"; verify: alle Abläufe auf beiden Plattformen bestanden, Android-Build kompiliert, keine Datenverluste bei Migration von v4-Daten
  – Nutzer-Bestätigung (30.12.2026): Ordner-Funktion getestet; die
  Implementierung läuft seit Release v0.3.0 (`6e71d8f`) im Betrieb auf
  Desktop und Pixel 4a.
- [x] 7.2 Vollständige Prüfung und Commit: vitest, `cargo test`, svelte-check grün; Commit-Nachricht auf Deutsch über `/tmp/opencode/commit-msg.txt`; Version bleibt 0.2.0; verify: alle Prüfungen bestanden, Working Tree sauber
  – Erledigt: Implementierungs-Commit `6e71d8f` (Sammel-Commit mit
  address-feedback-round-2); der Hinweis „Version bleibt 0.2.0" ist
  überholt (aktuell 0.3.0). Checks am 30.12.2026 erneut grün: 664/664
  vitest, 182/182 cargo test --lib, svelte-check 0 Errors/0 Warnings,
  Working Tree sauber.