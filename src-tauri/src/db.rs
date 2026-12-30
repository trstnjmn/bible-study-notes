//! SQLite-Initialisierung mit versionierten Migrationen (`PRAGMA user_version`).
//! Die Datenbank liegt im App-Datenverzeichnis; es werden keine Inhalte
//! gebündelt — die lokale Bibel entsteht erst durch den NWT-Import.

use std::path::Path;
use std::sync::Mutex;
use rusqlite::{Connection, OptionalExtension};

/// Aktueller Schema-Stand; neue Migrationen erhöhen die Zahl um 1.
pub const SCHEMA_VERSION: i32 = 6;

const SCHEMA_V1: &str = r#"
CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    body_json TEXT NOT NULL,
    body_text TEXT NOT NULL,
    body_text_fold TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('Allgemein', 'Arbeitsheft', 'Kongress')),
    source_kind TEXT NOT NULL DEFAULT 'manual'
        CHECK (source_kind IN ('manual', 'paste', 'workbook')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notes_category ON notes(category);
CREATE INDEX IF NOT EXISTS idx_notes_updated_at ON notes(updated_at);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bible_meta (
    key TEXT PRIMARY KEY,
    value TEXT
);

CREATE TABLE IF NOT EXISTS bible_verses (
    book INTEGER NOT NULL,
    chapter INTEGER NOT NULL,
    verse INTEGER NOT NULL,
    text TEXT NOT NULL,
    text_fold TEXT NOT NULL,
    PRIMARY KEY (book, chapter, verse)
);
CREATE INDEX IF NOT EXISTS idx_bible_verses_fold ON bible_verses(text_fold);

CREATE TABLE IF NOT EXISTS reading_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    book INTEGER,
    chapter INTEGER,
    verse INTEGER,
    updated_at TEXT
);
"#;

/// v3: eigene Tags der Nutzerin (Spec: notes — User-defined tags).
/// `name_fold` macht die Eindeutigkeit unabhängig von Groß-/Kleinschreibung
/// und Umlauten (gespeichert wird der Name wie eingegeben); `note_tags` ist
/// die Zuordnungstabelle mit Kaskade in beide Richtungen.
const SCHEMA_V3: &str = r#"
CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    name_fold TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tags_name_fold ON tags(name_fold);
CREATE TABLE IF NOT EXISTS note_tags (
    note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (note_id, tag_id)
);
CREATE INDEX IF NOT EXISTS idx_note_tags_tag ON note_tags(tag_id);
"#;

/// v5: Notiz-Ordner (Spec: note-folders). `folders` ist ein Baum
/// (`parent_id`, NULL = Wurzel); `name_fold` macht die Eindeutigkeit pro
/// Parent unabhängig von Groß-/Kleinschreibung und Umlauten — gleiches
/// Muster wie bei den Tags. Der Expression-Index nutzt
/// `IFNULL(parent_id, '')`, weil SQLite NULL-Werte in Unique-Indexes als
/// untereinander verschieden behandelt (die Wurzel wäre sonst nicht
/// vergleichbar). `parent_id … ON DELETE RESTRICT` erzwingt, dass
/// Unterordner vor dem Löschen gehoben werden; `notes.folder_id …
/// ON DELETE SET NULL` ist das Sicherheitsnetz — spec-gemäß hängen
/// Notizen nach dem Ordner-Löschen an der Wurzel. Bestehende Notizen
/// bleiben ordnerlos (NULL), kein Backfill.
const SCHEMA_V5: &str = r#"
CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    name_fold TEXT NOT NULL,
    parent_id TEXT REFERENCES folders(id) ON DELETE RESTRICT,
    created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_folders_parent_name_fold
    ON folders(IFNULL(parent_id, ''), name_fold);
"#;

pub struct Db(pub Mutex<Connection>);

impl Db {
    /// Öffnet (oder legt) die Datenbank unter `path` und migriert sie.
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        let conn = Connection::open(path)?;
        Self::init(conn)
    }

    /// Nur für Tests: Datenbank im Speicher ohne Datei.
    pub fn open_in_memory() -> rusqlite::Result<Self> {
        let conn = Connection::open_in_memory()?;
        Self::init(conn)
    }

    fn init(conn: Connection) -> rusqlite::Result<Self> {
        let mut conn = conn;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        migrate(&mut conn)?;
        Ok(Db(Mutex::new(conn)))
    }
}

/// Wendet alle ausstehenden Migrationen an. Idempotent und transaktional.
pub fn migrate(conn: &mut Connection) -> rusqlite::Result<()> {
    let mut version: i32 = conn.pragma_query_value(None, "user_version", |row| {
        row.get(0)
    })?;
    if version < 1 {
        let tx = conn.transaction()?;
        tx.execute_batch(SCHEMA_V1)?;
        // Nur auf 1 setzen: danach läuft die v2-Migration ganz normal an,
        // damit frische Datenbanken denselben Weg wie Altbestände nehmen.
        tx.execute("PRAGMA user_version = 1", [])?;
        tx.commit()?;
        version = 1;
    }
    if version < 2 {
        // v2: `title_fold` — die Suche durchsuchtTitel UND Text (Spec: notes).
        // Das Falten (NFD, ß→ss) macht Rust; SQLite hat kein Äquivalent.
        let tx = conn.transaction()?;
        tx.execute(
            "ALTER TABLE notes ADD COLUMN title_fold TEXT NOT NULL DEFAULT ''",
            [],
        )?;
        let mut stmt = tx.prepare("SELECT id, title FROM notes")?;
        let rows: Vec<(String, String)> = stmt
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
            .filter_map(Result::ok)
            .collect();
        drop(stmt);
        for (id, title) in rows {
            let folded = crate::notes::fold_text(&title);
            tx.execute(
                "UPDATE notes SET title_fold = ?1 WHERE id = ?2",
                rusqlite::params![folded, id],
            )?;
        }
        tx.execute(&format!("PRAGMA user_version = {SCHEMA_VERSION}"), [])?;
        tx.commit()?;
    }
    if version < 3 {
        // v3: Tags (eigene Schlagworte der Nutzerin) + Zuordnungstabelle.
        // Rein additiv: bestehende Notizen und Einstellungen bleiben unangetastet.
        let tx = conn.transaction()?;
        tx.execute_batch(SCHEMA_V3)?;
        tx.execute(&format!("PRAGMA user_version = {SCHEMA_VERSION}"), [])?;
        tx.commit()?;
    }
    if version < 4 {
        // v4: Die festen Kategorien werden zu normalen Tags (vereintes
        // System, Spec: unify-categories-into-tags). Die drei Seed-Kategorien
        // werden als gewöhnliche Tags angelegt (Get-or-Create über name_fold:
        // ein gleiches Tag der Nutzerin wird wiederverwendet, nie dupliziert),
        // die Zuordnungen aus notes.category werden nach note_tags
        // zurückgespielt, danach verschwinden Index und Spalte. Läuft auch
        // auf frischen Datenbanken (dort leer, aber die Seeds entstehen so
        // bei der Initialisierung).
        let tx = conn.transaction()?;
        for seed in ["Allgemein", "Arbeitsheft", "Kongress"] {
            let folded = crate::notes::fold_text(seed);
            let exists: Option<String> = tx
                .query_row(
                    "SELECT id FROM tags WHERE name_fold = ?1",
                    rusqlite::params![folded],
                    |row| row.get(0),
                )
                .optional()?;
            if exists.is_none() {
                tx.execute(
                    "INSERT INTO tags (id, name, name_fold, created_at) VALUES (?1, ?2, ?3, ?4)",
                    rusqlite::params![
                        uuid::Uuid::new_v4().to_string(),
                        seed,
                        folded,
                        crate::notes::now_rfc3339()
                    ],
                )?;
            }
        }
        // Backfill: jede Notiz-Kategorie wird zu einer Tag-Zuordnung.
        let mut stmt = tx.prepare("SELECT id, category FROM notes")?;
        let rows: Vec<(String, String)> = stmt
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
            .filter_map(Result::ok)
            .collect();
        drop(stmt);
        for (note_id, category) in rows {
            let folded = crate::notes::fold_text(&category);
            let tag_id: Option<String> = tx
                .query_row(
                    "SELECT id FROM tags WHERE name_fold = ?1",
                    rusqlite::params![folded],
                    |row| row.get(0),
                )
                .optional()?;
            if let Some(tag_id) = tag_id {
                tx.execute(
                    "INSERT OR IGNORE INTO note_tags (note_id, tag_id) VALUES (?1, ?2)",
                    rusqlite::params![note_id, tag_id],
                )?;
            }
        }
        // Index zuerst, dann Spalte (DROP COLUMN scheitert an indexierten Spalten).
        tx.execute("DROP INDEX IF EXISTS idx_notes_category", [])?;
        tx.execute("ALTER TABLE notes DROP COLUMN category", [])?;
        tx.execute(&format!("PRAGMA user_version = {SCHEMA_VERSION}"), [])?;
        tx.commit()?;
    }
    if version < 5 {
        // v5: Ordner-Baum für Notizen. Rein additiv: die neue Tabelle und
        // die Spalte `notes.folder_id` lassen Notizen, Tags und
        // Einstellungen unangetastet; Altbestände starten ordnerlos.
        let tx = conn.transaction()?;
        tx.execute_batch(SCHEMA_V5)?;
        tx.execute(
            "ALTER TABLE notes ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL",
            [],
        )?;
        tx.execute(
            "CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(folder_id)",
            [],
        )?;
        tx.execute(&format!("PRAGMA user_version = {SCHEMA_VERSION}"), [])?;
        tx.commit()?;
    }
    if version < 6 {
        // v6: Ordner-Farben (redesign-note-explorer, Spec: note-folders —
        // Folder color). Rein additiv: `color` ist optional (NULL = keine
        // Farbe); Altbestände behalten ihre Ordner unverändert, kein
        // Backfill. Der Explorer zeigt bei NULL keinen Farbpunkt.
        let tx = conn.transaction()?;
        tx.execute("ALTER TABLE folders ADD COLUMN color TEXT", [])?;
        tx.execute(&format!("PRAGMA user_version = {SCHEMA_VERSION}"), [])?;
        tx.commit()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::params;

    fn temp_db_path(name: &str) -> std::path::PathBuf {
        let mut path = std::env::temp_dir();
        path.push(format!("bns-db-test-{}-{}.db", name, std::process::id()));
        path
    }

    #[test]
    fn fresh_db_has_all_tables_and_version() {
        let db = Db::open_in_memory().unwrap();
        let conn = db.0.lock().unwrap();
        for table in [
            "notes",
            "settings",
            "bible_meta",
            "bible_verses",
            "reading_state",
            "tags",
            "note_tags",
            "folders",
        ] {
            let count: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?1",
                    params![table],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(count, 1, "Tabelle {table} fehlt");
        }
        let version: i32 = conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        assert_eq!(version, SCHEMA_VERSION);
        // Frische Installationen erhalten die drei Seed-Kategorien sofort
        // als gewöhnliche Tags (vereintes Kategorie-System).
        let names: Vec<String> = {
            let mut stmt = conn.prepare("SELECT name FROM tags ORDER BY name").unwrap();
            stmt.query_map([], |row| row.get(0))
                .unwrap()
                .collect::<Result<Vec<_>, _>>()
                .unwrap()
        };
        assert_eq!(names, vec!["Allgemein", "Arbeitsheft", "Kongress"]);
    }

    #[test]
    fn reopen_preserves_data_and_version() {
        let path = temp_db_path("reopen");
        let _ = std::fs::remove_file(&path);
        {
            let db = Db::open(&path).unwrap();
            let conn = db.0.lock().unwrap();
            conn.execute(
                "INSERT INTO notes (id, title, body_json, body_text, body_text_fold, source_kind, created_at, updated_at)
                 VALUES ('n1', 'Test', '{\"type\":\"doc\"}', 'Test', 'test', 'manual', 't', 't')",
                [],
            )
            .unwrap();
        } // Verbindung schließen
        {
            let db = Db::open(&path).unwrap();
            let conn = db.0.lock().unwrap();
            let title: String = conn
                .query_row("SELECT title FROM notes WHERE id='n1'", [], |row| {
                    row.get(0)
                })
                .unwrap();
            assert_eq!(title, "Test");
            let version: i32 = conn
                .pragma_query_value(None, "user_version", |row| row.get(0))
                .unwrap();
            assert_eq!(version, SCHEMA_VERSION);
        }
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn migration_v2_backfills_title_fold() {
        let path = temp_db_path("v2-backfill");
        let _ = std::fs::remove_file(&path);
        {
            // Altbestand simulieren: v1-Schema ohne title_fold, Version 1.
            let conn = rusqlite::Connection::open(&path).unwrap();
            conn.execute_batch(SCHEMA_V1).unwrap();
            conn.pragma_update(None, "user_version", 1).unwrap();
            conn.execute(
                "INSERT INTO notes (id, title, body_json, body_text, body_text_fold, category, source_kind, created_at, updated_at)
                 VALUES ('old1', 'Grüße ß', '{}', 'x', 'x', 'Allgemein', 'manual', 't', 't')",
                [],
            )
            .unwrap();
        }
        {
            let db = Db::open(&path).unwrap();
            let conn = db.0.lock().unwrap();
            let fold: String = conn
                .query_row("SELECT title_fold FROM notes WHERE id='old1'", [], |row| {
                    row.get(0)
                })
                .unwrap();
            // „Grüße ß" → ß→ss, Umlaut fällt, Kleinschreibung: "grusse ss".
            assert_eq!(fold, "grusse ss");
            let version: i32 = conn
                .pragma_query_value(None, "user_version", |row| row.get(0))
                .unwrap();
            assert_eq!(version, SCHEMA_VERSION);
        }
        let _ = std::fs::remove_file(&path);
    }

    /// v5-Migration: Ordner-Tabelle und `folder_id`-Spalte entstehen,
    /// Altbestand (Notizen + Tags aus v4) bleibt unangetastet und ist
    /// ordnerlos; ein zweiter Lauf ist idempotent.
    #[test]
    fn migration_v5_adds_folders_and_keeps_notes() {
        let path = temp_db_path("v5-folders");
        let _ = std::fs::remove_file(&path);
        {
            // Altbestand simulieren: v3-Stand, Version 3 — Db::open lässt
            // danach die v4- und v5-Migrationen laufen.
            let conn = rusqlite::Connection::open(&path).unwrap();
            conn.execute_batch(SCHEMA_V1).unwrap();
            conn.execute(
                "ALTER TABLE notes ADD COLUMN title_fold TEXT NOT NULL DEFAULT ''",
                [],
            )
            .unwrap();
            conn.execute_batch(SCHEMA_V3).unwrap();
            conn.pragma_update(None, "user_version", 3).unwrap();
            insert_legacy_note(&conn, "alt1", "Alt", "Kongress");
        }
        {
            let db = Db::open(&path).unwrap();
            let conn = db.0.lock().unwrap();
            // folders-Tabelle existiert.
            let count: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='folders'",
                    [],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(count, 1, "Tabelle folders fehlt");
            // notes hat die Spalte folder_id, Altbestand ist NULL (Wurzel).
            let cols: Vec<String> = {
                let mut stmt = conn.prepare("PRAGMA table_info(notes)").unwrap();
                stmt.query_map([], |row| row.get(1))
                    .unwrap()
                    .collect::<Result<Vec<_>, _>>()
                    .unwrap()
            };
            assert!(cols.iter().any(|c| c == "folder_id"), "Spalten: {cols:?}");
            let folder: Option<String> = conn
                .query_row("SELECT folder_id FROM notes WHERE id='alt1'", [], |row| {
                    row.get(0)
                })
                .unwrap();
            assert_eq!(folder, None);
            // Notiz und ihr Tag-Bestand sind unangetastet.
            let title: String = conn
                .query_row("SELECT title FROM notes WHERE id='alt1'", [], |row| {
                    row.get(0)
                })
                .unwrap();
            assert_eq!(title, "Alt");
            let links: i64 = conn
                .query_row("SELECT COUNT(*) FROM note_tags", [], |row| row.get(0))
                .unwrap();
            assert_eq!(links, 1);
            let version: i32 = conn
                .pragma_query_value(None, "user_version", |row| row.get(0))
                .unwrap();
            assert_eq!(version, SCHEMA_VERSION);
        }
        // Zweiter Lauf: idempotent, kein Duplikat.
        {
            let db = Db::open(&path).unwrap();
            let conn = db.0.lock().unwrap();
            let folders: i64 = conn
                .query_row("SELECT COUNT(*) FROM folders", [], |row| row.get(0))
                .unwrap();
            assert_eq!(folders, 0);
        }
        let _ = std::fs::remove_file(&path);
    }

    /// v6-Migration: `folders.color` entsteht (rein additiv); Altbestand
    /// (Ordner + Notizen aus v5) bleibt unangetastet (`color = NULL`);
    /// ein zweiter Lauf ist idempotent.
    #[test]
    fn migration_v6_adds_folder_color_and_keeps_data() {
        let path = temp_db_path("v6-color");
        let _ = std::fs::remove_file(&path);
        {
            // Altbestand simulieren: v5-Stand (Ordner-Tabelle + folder_id),
            // Version 5 — Db::open lässt danach nur die v6-Migration laufen.
            let conn = rusqlite::Connection::open(&path).unwrap();
            conn.execute_batch(SCHEMA_V1).unwrap();
            conn.execute(
                "ALTER TABLE notes ADD COLUMN title_fold TEXT NOT NULL DEFAULT ''",
                [],
            )
            .unwrap();
            conn.execute_batch(SCHEMA_V3).unwrap();
            // v4-Nachwirkung: Kategorie-Index und -Spalte verschwinden,
            // damit der fixture echte v5-Gestalt hat.
            conn.execute("DROP INDEX IF EXISTS idx_notes_category", [])
                .unwrap();
            conn.execute("ALTER TABLE notes DROP COLUMN category", [])
                .unwrap();
            conn.execute_batch(SCHEMA_V5).unwrap();
            conn.execute(
                "ALTER TABLE notes ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL",
                [],
            )
            .unwrap();
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(folder_id)",
                [],
            )
            .unwrap();
            conn.pragma_update(None, "user_version", 5).unwrap();
            conn.execute(
                "INSERT INTO folders (id, name, name_fold, parent_id, created_at)
                 VALUES ('f1', 'Familie', 'familie', NULL, 't')",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO notes (id, title, title_fold, body_json, body_text, body_text_fold, source_kind, folder_id, created_at, updated_at)
                 VALUES ('n1', 'Alt', 'alt', '{}', 'x', 'x', 'manual', 'f1', 't', 't')",
                [],
            )
            .unwrap();
        }
        {
            let db = Db::open(&path).unwrap();
            let conn = db.0.lock().unwrap();
            // Spalte color existiert an folders.
            let cols: Vec<String> = {
                let mut stmt = conn.prepare("PRAGMA table_info(folders)").unwrap();
                stmt.query_map([], |row| row.get(1))
                    .unwrap()
                    .collect::<Result<Vec<_>, _>>()
                    .unwrap()
            };
            assert!(cols.iter().any(|c| c == "color"), "Spalten: {cols:?}");
            // Altbestand unangetastet: Ordner + Notiz da, Farbe NULL.
            let color: Option<String> = conn
                .query_row("SELECT color FROM folders WHERE id='f1'", [], |row| {
                    row.get(0)
                })
                .unwrap();
            assert_eq!(color, None);
            let title: String = conn
                .query_row("SELECT title FROM notes WHERE id='n1'", [], |row| {
                    row.get(0)
                })
                .unwrap();
            assert_eq!(title, "Alt");
            let version: i32 = conn
                .pragma_query_value(None, "user_version", |row| row.get(0))
                .unwrap();
            assert_eq!(version, SCHEMA_VERSION);
        }
        // Zweiter Lauf: idempotent, kein Fehler, Farbe bleibt NULL.
        {
            let db = Db::open(&path).unwrap();
            let conn = db.0.lock().unwrap();
            let color: Option<String> = conn
                .query_row("SELECT color FROM folders WHERE id='f1'", [], |row| {
                    row.get(0)
                })
                .unwrap();
            assert_eq!(color, None);
            let version: i32 = conn
                .pragma_query_value(None, "user_version", |row| row.get(0))
                .unwrap();
            assert_eq!(version, SCHEMA_VERSION);
        }
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn migrate_is_idempotent() {
        let db = Db::open_in_memory().unwrap();
        let mut conn = db.0.lock().unwrap();
        migrate(&mut conn).unwrap();
        migrate(&mut conn).unwrap();
        let version: i32 = conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        assert_eq!(version, SCHEMA_VERSION);
    }

    #[test]
    fn migration_v3_adds_tags_tables_and_keeps_notes() {
        let path = temp_db_path("v3-tags");
        let _ = std::fs::remove_file(&path);
        {
            // Altbestand simulieren: v1-Schema plus title_fold (entspricht v2).
            let conn = rusqlite::Connection::open(&path).unwrap();
            conn.execute_batch(SCHEMA_V1).unwrap();
            conn.execute(
                "ALTER TABLE notes ADD COLUMN title_fold TEXT NOT NULL DEFAULT ''",
                [],
            )
            .unwrap();
            conn.pragma_update(None, "user_version", 2).unwrap();
            conn.execute(
                "INSERT INTO notes (id, title, body_json, body_text, body_text_fold, category, source_kind, created_at, updated_at)
                 VALUES ('keep1', 'Bestand', '{}', 'x', 'x', 'Allgemein', 'manual', 't', 't')",
                [],
            )
            .unwrap();
        }
        {
            let db = Db::open(&path).unwrap();
            let conn = db.0.lock().unwrap();
            // Bestandsnotiz bleibt erhalten, die neuen Tabellen existieren.
            let title: String = conn
                .query_row("SELECT title FROM notes WHERE id='keep1'", [], |row| {
                    row.get(0)
                })
                .unwrap();
            assert_eq!(title, "Bestand");
            for table in ["tags", "note_tags"] {
                let count: i64 = conn
                    .query_row(
                        "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?1",
                        params![table],
                        |row| row.get(0),
                    )
                    .unwrap();
                assert_eq!(count, 1, "Tabelle {table} fehlt");
            }
            let version: i32 = conn
                .pragma_query_value(None, "user_version", |row| row.get(0))
                .unwrap();
            assert_eq!(version, SCHEMA_VERSION);
        }
        let _ = std::fs::remove_file(&path);
    }

    /// Hilfsfunktion: Notiz in einen Altbestand (mit category-Spalte) legen.
    fn insert_legacy_note(conn: &rusqlite::Connection, id: &str, title: &str, category: &str) {
        conn.execute(
            "INSERT INTO notes (id, title, body_json, body_text, body_text_fold, category, source_kind, created_at, updated_at)
             VALUES (?1, ?2, '{}', 'x', 'x', ?3, 'manual', 't', 't')",
            rusqlite::params![id, title, category],
        )
        .unwrap();
    }

    #[test]
    fn migration_v4_converts_categories_to_tags() {
        let path = temp_db_path("v4-tags");
        let _ = std::fs::remove_file(&path);
        {
            // Altbestand simulieren: v3-Stand (Tags-Tabellen existieren,
            // notes hat noch die category-Spalte), Version 3.
            let conn = rusqlite::Connection::open(&path).unwrap();
            conn.execute_batch(SCHEMA_V1).unwrap();
            conn.execute(
                "ALTER TABLE notes ADD COLUMN title_fold TEXT NOT NULL DEFAULT ''",
                [],
            )
            .unwrap();
            conn.execute_batch(SCHEMA_V3).unwrap();
            conn.pragma_update(None, "user_version", 3).unwrap();
            insert_legacy_note(&conn, "alt1", "Alt", "Kongress");
            insert_legacy_note(&conn, "alt2", "Alt 2", "Allgemein");
        }
        {
            let db = Db::open(&path).unwrap();
            let conn = db.0.lock().unwrap();
            // Die drei Seed-Kategorien existieren genau einmal als Tags.
            let names: Vec<String> = {
                let mut stmt = conn.prepare("SELECT name FROM tags ORDER BY name").unwrap();
                stmt.query_map([], |row| row.get(0))
                    .unwrap()
                    .collect::<Result<Vec<_>, _>>()
                    .unwrap()
            };
            assert_eq!(names, vec!["Allgemein", "Arbeitsheft", "Kongress"]);
            // Backfill: alt1 → Kongress, alt2 → Allgemein (je eine Zuordnung).
            let links: Vec<(String, String)> = {
                let mut stmt = conn
                    .prepare(
                        "SELECT n.id, t.name FROM notes n
                         JOIN note_tags nt ON nt.note_id = n.id
                         JOIN tags t ON t.id = nt.tag_id
                         ORDER BY n.id",
                    )
                    .unwrap();
                stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
                    .unwrap()
                    .collect::<Result<Vec<_>, _>>()
                    .unwrap()
            };
            assert_eq!(
                links,
                vec![
                    ("alt1".to_string(), "Kongress".to_string()),
                    ("alt2".to_string(), "Allgemein".to_string()),
                ]
            );
            // Spalte und Index sind weg.
            let cols: Vec<String> = {
                let mut stmt = conn.prepare("PRAGMA table_info(notes)").unwrap();
                stmt.query_map([], |row| row.get(1))
                    .unwrap()
                    .collect::<Result<Vec<_>, _>>()
                    .unwrap()
            };
            assert!(!cols.iter().any(|c| c == "category"), "Spalten: {cols:?}");
            let idx: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='idx_notes_category'",
                    [],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(idx, 0);
            let version: i32 = conn
                .pragma_query_value(None, "user_version", |row| row.get(0))
                .unwrap();
            assert_eq!(version, SCHEMA_VERSION);
        }
        // Erneutes Öffnen ist idempotent: keine doppelten Tags/Zuordnungen.
        {
            let db = Db::open(&path).unwrap();
            let conn = db.0.lock().unwrap();
            let tag_count: i64 = conn
                .query_row("SELECT COUNT(*) FROM tags", [], |row| row.get(0))
                .unwrap();
            assert_eq!(tag_count, 3);
            let link_count: i64 = conn
                .query_row("SELECT COUNT(*) FROM note_tags", [], |row| row.get(0))
                .unwrap();
            assert_eq!(link_count, 2);
        }
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn migration_v4_reuses_existing_tag_with_same_name() {
        let path = temp_db_path("v4-reuse");
        let _ = std::fs::remove_file(&path);
        {
            // Altbestand mit einem eigenen Tag „kongress" (schreibt sich
            // anders als die Seed-Kategorie): die Migration darf keinen
            // zweiten Tag mit demselben Namen anlegen, sondern verknüpft damit.
            let conn = rusqlite::Connection::open(&path).unwrap();
            conn.execute_batch(SCHEMA_V1).unwrap();
            conn.execute(
                "ALTER TABLE notes ADD COLUMN title_fold TEXT NOT NULL DEFAULT ''",
                [],
            )
            .unwrap();
            conn.execute_batch(SCHEMA_V3).unwrap();
            conn.pragma_update(None, "user_version", 3).unwrap();
            conn.execute(
                "INSERT INTO tags (id, name, name_fold, created_at)
                 VALUES ('t1', 'kongress', 'kongress', 't')",
                [],
            )
            .unwrap();
            insert_legacy_note(&conn, "alt1", "Alt", "Kongress");
        }
        {
            let db = Db::open(&path).unwrap();
            let conn = db.0.lock().unwrap();
            // Genau drei Tags: „kongress" wurde wiederverwendet, nicht dupliziert.
            let tag_count: i64 = conn
                .query_row("SELECT COUNT(*) FROM tags", [], |row| row.get(0))
                .unwrap();
            assert_eq!(tag_count, 3);
            // Die Category-Zuordnung zeigt auf das bestehende Tag t1.
            let linked: Option<String> = conn
                .query_row(
                    "SELECT t.id FROM note_tags nt JOIN tags t ON t.id = nt.tag_id
                     WHERE nt.note_id = 'alt1'",
                    [],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(linked.as_deref(), Some("t1"));
        }
        let _ = std::fs::remove_file(&path);
    }
}