# Design

## Context

Siehe proposal.md — Why. constraints aus dem Bestand:

- SQLite-Schema steht bei v4 (`src-tauri/src/db.rs`, `SCHEMA_VERSION = 4`);
  Migrationen sind transactional, additiv, mit `SCHEMA_Vn`-Konstanten und
  Kommentaren, die den Grund nennen.
- Eindeutigkeit über Faltung: `tags.name_fold` + Unique-Index; die Faltung
  liefert `crate::notes::fold_text` (kleinschreiben, Umlaute/ß-Entfaltung).
  Dieses Muster ist die Vorgabe für Ordner-Namen.
- Die Notizliste (`NoteListPane.svelte`) hat bisher keine Kontextmenü- und
  keine Mehrfachauswahl; Mobil bedient sie Klick + Lösch-Dialog.
- Importflüsse (`src/lib/importFlow.svelte.ts` + die vier Dialoge) laufen
  als Preview → Confirm; der Confirm-Schritt enthält bereits die
  Kategorie-(Tag-)Auswahl pro Importlauf.
- Svelte-5-Runes-Regel im Repo: exportierte `$state`-Objekte werden
  eigenschaftsweise mutiert, nie neu zugewiesen
  (siehe Kopf von `importFlow.svelte.ts`).

## Goals / Non-Goals

**Goals:**

- Ordner-Baum (Unterordner, umbenennen, löschen mit Warnung + Umhängen)
  ohne Datenverlust, Migration v5 additiv.
- Verschieben/Kopieren per Kontextmenü, das auf Desktop (Rechtsklick) und
  Android (langer Druck + ⋯-Button) gleich funktioniert — der Android-Port
  ist das nächste Ziel.
- Ordner-Auswahl pro Importlauf (Batch) in MWB, generisch und Paste;
  NWT bleibt unberührt.

**Non-Goals:**

- Kein Drag & Drop (bewusst verworfen zugunsten Kontextmenü).
- Keine Mehrfachauswahl/Massenverschieben in diesem Change (Kontextmenü
  wirkt auf eine Notiz; Massenfälle decken die Import-Ordnerauswahl ab).
- Keine Ordner-Ebenen-Limits, keine manuelle Reihenfolge-Sortierung der Ordner.
- Keine Persistenz der letzten Ordnerauswahl (bei Start ist immer die
  Wurzel aktiv) — siehe Open Questions.

## Decisions

### D1: Datenmodell — `folders`-Tabelle + `notes.folder_id`

```sql
CREATE TABLE folders (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    name_fold TEXT NOT NULL,
    parent_id TEXT REFERENCES folders(id) ON DELETE RESTRICT,
    created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_folders_parent_name_fold
    ON folders(IFNULL(parent_id, ''), name_fold);
```

`notes` erhält `folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL`
(`NULL` = Wurzel/"Alle Notizen"). Begründung:

- `name_fold` + Expression-Index wiederholt das tags-Muster: Eindeutigkeit
  pro Parent, case-/diakritika-insensitiv. Der `IFNULL(parent_id, '')`
  macht die Wurzel im Index vergleichbar (SQLite behandelt NULL in
  Unique-Indexes als distinct).
- `parent_id … ON DELETE RESTRICT` erzwingt auf DB-Ebene, dass Unterordner
  vor dem Löschen gehoben werden; der Code hebt sie explizit (siehe D3),
  RESTRICT ist das Sicherheitsnetz.
- `notes.folder_id … ON DELETE SET NULL` ist das Sicherheitsnetz für die
  Notizen; spec-gemäß hängen sie nach dem Löschen an der Wurzel.
  Alternative „Ordner muss leer sein" wurde vom Nutzer verworfen.

### D2: Migration v5

`SCHEMA_V5` nach dem v4-Muster: `CREATE TABLE IF NOT EXISTS folders`,
Unique-Index, `ALTER TABLE notes ADD COLUMN folder_id …`,
Index `idx_notes_folder`. `SCHEMA_VERSION` auf 5. Lauf im bestehenden
Migrations-Transaction-Kontext; bestehende Notizen erhalten
`folder_id = NULL` (implizit), kein Datenverlust, kein Backfill nötig.

### D3: Rust-Modul `folders.rs`

Befehle (in `lib.rs` registriert, wie `notes`/`tags`):

- `folder_create(name, parent_id) -> Folder` — Get-or-Create-Prüfung über
  `(IFNULL(parent_id,''), name_fold)`; Konflikt → deutscher Fehler.
- `folder_rename(id, name)` — gleiche Eindeutigkeitsprüfung, außer beim
  eigenen `(parent_id, name_fold)`.
- `folder_delete(id) -> FolderDeleteResult { moved_notes, lifted_folders }`
  — eine Transaktion: (1) Notizen des Ordners auf `NULL` setzen,
  (2) direkte Unterordner auf den Parent heben, (3) Ordner löschen.
  Rückgabe trägt die Zahlen für den UI-Warn-Text (Notizen direkt/
  rekursov, Unterordner).
- `folder_tree() -> Vec<FolderNode>` — alle Ordner in einer Query, Baum +
  Zähler (direkt und rekursov) werden im Rust bottom-up aggregiert
  (iterativ, keine rekursive SQL-Logik; die Tree-Aggregation über
  `WITH RECURSIVE` wäre möglich, verzichtet aber auf die CTE für
  Lesbarkeit und Tests).

`notes.rs` erhält:

- `note_set_folder(note_id, folder_id)` — Verschieben (NULL = Wurzel).
- `note_duplicate(note_id, folder_id) -> Note` — Kopieren: neue UUID,
  `title`/`body_json`/`body_text`/`body_text_fold`/`source_kind`
  1:1, `created_at`/`updated_at` neu, `note_tags`-Zeilen dupliziert.
  Eine Transaktion für Note + Tag-Zuordnungen.
- `note_list` erhält den optionalen Filter `folder_id`: liefert die Notizen
  des Ordners **und aller Unterordner** (rekursiv über die `folders`-Tabelle
  im SQL, ein `WITH RECURSIVE`-Teil oder ein `IN`-Subquery über die
  Ordner-IDs); kombinierbar mit dem bestehenden Suche-/Tag-Filter.

### D4: Frontend — Baum, Kontextmenü, Ordner-Picker

- `state.svelte.ts`: `folders`-State (geflachte Liste mit `depth`,
  Counter), geladen beim Start, nach jeder Mutation neu geladen;
  mutation-property-wise (Runes-Regel).
- `FolderTree.svelte` (neu) in `NoteListPane` über Suche + Kategorie-Filter:
  Wurzel „Alle Notizen" + Ordner, gerendert als geflachte Liste mit
  Einrückung pro `depth` (kein verschachteltes Rendering → keine
  Tiefen-Rekursion im DOM), Zähler als Badge; Klick setzt den
  Ordnerfilter.
- `NoteContextMenu.svelte` (neu): wird von der Notizkarte ausgelöst über
  `contextmenu` (Desktop), langes Drücken (~500 ms, mit
  `preventDefault` gegen Textauswahl) und einen ⋯-Button, der auf Touch
  (`platform.svelte.ts`/compact) sichtbar ist, auf Desktop per Hover.
  Menüpunkte: „Verschieben nach …", „Kopieren nach …" (später erweiterbar).
- `FolderPickerDialog.svelte` (neu): Liste der Ordner als Baum
  (Eindentückung), Optionen „Ohne Ordner" und „Neuer Ordner …"
  (Inline-Name-Eingabe, gleiche Eindeutigkeitsmeldung wie im Backend).
  Wird vom Kontextmenü **und** von den Import-Dialogen genutzt.
- Import-Dialoge (`MwbImportDialog`, `GenericImportDialog`,
  `PasteNoteDialog`): im Confirm-Schritt eine Ordner-Sektion unter der
  Tag-Auswahl (gleiches Batch-Prinzip). `importFlow.svelte.ts` reicht
  `folder_id` oder `new_folder_name` an die Commit-Befehle; die Commit-
  Befehle legen ggf. den Ordner **in derselben Transaktion** an (Vermeidung
  von Teilzuständen). `NwtImportDialog` unberührt.

### D5: Warn-Dialog beim Ordner-Löschen

`DeleteFolderDialog.svelte` (neu) nach dem Muster des bestehenden
`DeleteNoteDialog`: nennt die Zahlen aus `folder_delete`-Vorab-Count
(`folder_tree`-Zähler), verlangt expliziten Bestätigungsklick, führt erst
danach `folder_delete` aus. Abbruch = keine Änderung.

## Risks / Trade-offs

- [Langer Druck kollidiert mit Textauswahl auf Touch] → ⋯-Button als
  primäre Touch-Affordanz; langer Druck nur auf der Karte (nicht im
  Editor), `contextmenu`-Event unterdrücken; auf dem Pixel 4a verifizieren.
- [Tiefe Ordnerbäume] → keine harte Grenze, aber geflachte Tree-Rendering
  mit Einrückung statt DOM-Rekursion; Zähler bottom-up aggregiert.
- [Migration auf alten Datenbanken] → additiv + transactional; Test mit
  v4-Fixture (Notizen mit Tags bleiben unangetastet, `folder_id` NULL).
- [Kopieren könnte Tag-Zuordnungen verlieren] → `note_duplicate` kopiert
  `note_tags` in derselben Transaktion; vitest/cargo-Test deckt ab.
- [Import-Ordnerauswahl vergrößert Confirm-Dialoge] → eine Sektion unter
  der bestehenden Tag-Auswahl, gleicher visueller Sprachraum; auf Mobile
  stapelt sie (wie die Settings-Zeilen im `mobile-layout`-Change).

## Migration Plan

Automatisch beim App-Start über `db::open` (v4 → v5). Rollback nicht nötig:
die Migration ist additiv (neue Tabelle, neue Spalte); eine ältere App-Version
ignoriert `folders`/`folder_id` und zeigt alle Notizen wie bisher.

## Open Questions

- Soll die zuletzt gewählte Ordnerauswahl (Filter + Ziel beim Import) über
  Neustarts erhalten bleiben? Nicht spec-relevant; standardmäßig gilt
  „bei Start Wurzel, keine Persistenz".