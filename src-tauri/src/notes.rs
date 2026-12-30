//! Notizen-CRUD mit Validierung in Rust (Spec: notes).
//!
//! Der Editor liefert ProseMirror-Dokument-JSON; der Rust-Kern leitet daraus
//! deterministisch einen Klartext-Suchindex (`body_text`, `body_text_fold`) ab.
//! Der Quellen-Typ wird serverseitig geprüft — nie vertrauen. Kategorien sind
//! normale Tags (vereintes System, Spec: unify-categories-into-tags).

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::Db;
use crate::model::SOURCE_KINDS;
use crate::AppError;

/// Titel-Längenlimit (Spec: notes — Title single line, reasonable max).
const TITLE_MAX: usize = 200;
/// Such-Snippet-Länge für die Listenansicht.
const SNIPPET_MAX: usize = 120;

/// Kleinschreib- und Diakritika-freie Fassung für LIKE-Suche.
/// ß/ẞ werden zu „ss“, Tonzeichen fallen weg.
pub(crate) fn fold_text(text: &str) -> String {
    use unicode_normalization::UnicodeNormalization;
    text.chars()
        .flat_map(|c| match c {
            'ß' | 'ẞ' => vec!['s', 's'],
            _ => vec![c],
        })
        .flat_map(|c| c.to_lowercase())
        .nfd()
        .filter(|c| !matches!(c, '\u{0300}'..='\u{036f}'))
        .collect()
}

/// ProseMirror-ähnliches Dokument deterministisch zu Klartext flachen.
/// Unbekannte Knoten liefern keinen Text, werfen aber nicht (robust gegen
/// handgefertigtes JSON aus der UI).
pub(crate) fn extract_body_text(body: &serde_json::Value) -> String {
    let mut out = String::new();
    walk_text(body, &mut out);
    out
}

fn walk_text(node: &serde_json::Value, out: &mut String) {
    match node {
        serde_json::Value::Object(map) => {
            let node_type = map.get("type").and_then(|v| v.as_str()).unwrap_or("");
            // bibleQuote: Zitattext in Klartext übernehmen, mit Trenner
            // davor, damit Wortgrenzen beim Fließen erhalten bleiben.
            if node_type == "bibleQuote" || node_type == "paragraph" || node_type == "heading" {
                if !out.is_empty() && !out.ends_with('\n') {
                    out.push('\n');
                }
            }
            if let Some(content) = map.get("content").and_then(|v| v.as_array()) {
                for child in content {
                    walk_text(child, out);
                }
            }
            if node_type == "text" || node_type == "bibleQuote" {
                if let Some(t) = map.get("text").and_then(|v| v.as_str()) {
                    out.push_str(t);
                }
            }
        }
        serde_json::Value::Array(items) => {
            for item in items {
                walk_text(item, out);
            }
        }
        _ => {}
    }
}

#[derive(Serialize)]
pub struct NoteSummary {
    pub id: String,
    pub title: String,
    pub snippet: String,
    pub tags: Vec<crate::tags::Tag>,
    /// Ordner der Notiz (NULL = Wurzel „Alle Notizen“); Spec: note-folders.
    #[serde(rename = "folderId")]
    pub folder_id: Option<String>,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "updatedAt")]
    pub updated_at: String,
}

#[derive(Serialize)]
pub struct Note {
    pub id: String,
    pub title: String,
    #[serde(rename = "bodyJson")]
    pub body_json: serde_json::Value,
    #[serde(rename = "bodyText")]
    pub body_text: String,
    pub tags: Vec<crate::tags::Tag>,
    #[serde(rename = "sourceKind")]
    pub source_kind: String,
    /// Ordner der Notiz (NULL = Wurzel „Alle Notizen“); Spec: note-folders.
    #[serde(rename = "folderId")]
    pub folder_id: Option<String>,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "updatedAt")]
    pub updated_at: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NoteCreateInput {
    pub title: String,
    #[serde(rename = "bodyJson")]
    pub body_json: serde_json::Value,
    #[serde(rename = "sourceKind")]
    pub source_kind: Option<String>,
    /// Optionale Tag-Zuordnung beim Anlegen (z. B. EPUB-Import, Spec:
    /// content-import). Unbekannte IDs sind ein Fehler.
    pub tags: Option<Vec<String>>,
    /// Zielordner beim Anlegen (NULL = Wurzel, Spec: note-folders);
    /// unbekannte IDs sind ein Fehler. Importe tragen die im Dialog
    /// gewählte Auswahl hier ein.
    #[serde(rename = "folderId")]
    pub folder_id: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub struct NoteUpdateInput {
    pub title: Option<String>,
    #[serde(rename = "bodyJson")]
    pub body_json: Option<serde_json::Value>,
}

pub(crate) fn now_rfc3339() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

/// Titel-Prüfung; auch für Backup-Import-Zeilen genutzt (backup.rs).
pub(crate) fn validate_title(title: &str) -> Result<String, AppError> {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput(
            "Der Titel darf nicht leer sein.".into(),
        ));
    }
    if trimmed.chars().count() > TITLE_MAX {
        return Err(AppError::InvalidInput(format!(
            "Der Titel darf höchstens {TITLE_MAX} Zeichen lang sein."
        )));
    }
    Ok(trimmed.to_string())
}

fn validate_source_kind(kind: Option<&str>) -> Result<String, AppError> {
    match kind {
        None => Ok("manual".to_string()),
        Some(k) if SOURCE_KINDS.contains(&k) => Ok(k.to_string()),
        Some(k) => Err(AppError::InvalidInput(format!(
            "Unbekannter Quellen-Typ: {k}"
        ))),
    }
}

fn snippet_from(text: &str) -> String {
    let flat = text.replace('\n', " ");
    let chars: Vec<char> = flat.chars().collect();
    if chars.len() <= SNIPPET_MAX {
        return flat;
    }
    let mut s: String = chars[..SNIPPET_MAX].iter().collect();
    s.push('…');
    s
}

fn row_to_summary(
    row: &rusqlite::Row,
    tags: &std::collections::HashMap<String, Vec<crate::tags::Tag>>,
) -> rusqlite::Result<NoteSummary> {
    let id: String = row.get("id")?;
    Ok(NoteSummary {
        id: id.clone(),
        title: row.get("title")?,
        snippet: snippet_from(&row.get::<_, String>("body_text")?),
        tags: tags.get(&id).cloned().unwrap_or_default(),
        folder_id: row.get("folder_id")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

fn row_to_note(
    row: &rusqlite::Row,
    tags: &std::collections::HashMap<String, Vec<crate::tags::Tag>>,
) -> rusqlite::Result<Note> {
    let body_json: String = row.get("body_json")?;
    let id: String = row.get("id")?;
    Ok(Note {
        id: id.clone(),
        title: row.get("title")?,
        body_json: serde_json::from_str(&body_json)
            .map_err(|_| rusqlite::Error::QueryReturnedNoRows)?,
        body_text: row.get("body_text")?,
        tags: tags.get(&id).cloned().unwrap_or_default(),
        source_kind: row.get("source_kind")?,
        folder_id: row.get("folder_id")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

/// Alle Notiz→Tag-Zuordnungen als Map (Notiz-ID → Tags, nach Name sortiert).
/// Eine einzige Abfrage für Liste und Detailansicht.
pub(crate) fn all_note_tags(
    conn: &rusqlite::Connection,
) -> Result<std::collections::HashMap<String, Vec<crate::tags::Tag>>, AppError> {
    let mut map: std::collections::HashMap<String, Vec<crate::tags::Tag>> =
        std::collections::HashMap::new();
    let mut stmt = conn.prepare(
        "SELECT nt.note_id, t.id, t.name FROM note_tags nt JOIN tags t ON t.id = nt.tag_id
         ORDER BY t.name",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            crate::tags::Tag {
                id: row.get(1)?,
                name: row.get(2)?,
            },
        ))
    })?;
    for r in rows {
        let (note_id, tag) = r?;
        map.entry(note_id).or_default().push(tag);
    }
    Ok(map)
}

const SUMMARY_COLS: &str = "id, title, body_text, folder_id, created_at, updated_at";
const NOTE_COLS: &str =
    "id, title, body_json, body_text, source_kind, folder_id, created_at, updated_at";

/// Legt eine Notiz an. Interne Funktion (testbar ohne tauri::State).
/// Optionale Tags werden in derselben Transaktion zugeordnet.
pub fn create_note(
    conn: &mut rusqlite::Connection,
    input: NoteCreateInput,
) -> Result<Note, AppError> {
    let tx = conn.transaction()?;
    let note = create_note_in_tx(&tx, input)?;
    tx.commit()?;
    Ok(note)
}

/// Legt Notiz und Tag-Zuordnungen auf der übergebenen Verbindung an, ohne
/// eigene Transaktion: Der Aufrufer ist für die Atomicity verantwortlich —
/// so nutzt es der Import (epub.rs) innerhalb seiner offenen Import-
/// Transaktion.
pub fn create_note_in_tx(
    conn: &rusqlite::Connection,
    input: NoteCreateInput,
) -> Result<Note, AppError> {
    let title = validate_title(&input.title)?;
    let title_fold = fold_text(&title);
    let source_kind = validate_source_kind(input.source_kind.as_deref())?;
    let body_text = extract_body_text(&input.body_json);
    let body_text_fold = fold_text(&body_text);
    let tag_ids = input.tags.unwrap_or_default();
    // Zielordner prüfen (klare Meldung statt FK-Abbruch, Spec: note-folders).
    let folder_id = input.folder_id.clone();
    if let Some(fid) = folder_id.as_deref() {
        crate::folders::ensure_parent_exists(conn, Some(fid))?;
    }
    let id = Uuid::new_v4().to_string();
    let now = now_rfc3339();
    conn.execute(
        "INSERT INTO notes (id, title, title_fold, body_json, body_text, body_text_fold, source_kind, folder_id, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            id,
            title,
            title_fold,
            input.body_json.to_string(),
            body_text,
            body_text_fold,
            source_kind,
            folder_id,
            now,
            now,
        ],
    )?;
    let mut tags = Vec::with_capacity(tag_ids.len());
    for tag_id in &tag_ids {
        // Tag muss existieren; sonst wäre die Zuordnung ungültig.
        let row: Option<(String, String)> = conn
            .query_row(
                "SELECT id, name FROM tags WHERE id = ?1",
                params![tag_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let (tid, tname) = row.ok_or_else(|| AppError::NotFound(format!("Kategorie {tag_id}")))?;
        conn.execute(
            "INSERT OR IGNORE INTO note_tags (note_id, tag_id) VALUES (?1, ?2)",
            params![id, tid],
        )?;
        tags.push(crate::tags::Tag {
            id: tid,
            name: tname,
        });
    }
    tags.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(Note {
        id,
        title,
        body_json: input.body_json,
        body_text,
        tags,
        source_kind,
        folder_id,
        created_at: now.clone(),
        updated_at: now,
    })
}

#[tauri::command]
pub fn notes_create(db: tauri::State<Db>, input: NoteCreateInput) -> Result<Note, AppError> {
    let mut conn = db.0.lock().map_err(|_| AppError::Locked)?;
    create_note(&mut conn, input)
}

/// Listet Notizen (optional nach Ordner, Tag und/oder Suchtext gefiltert).
/// Interne Funktion. Der Tag-Filter ist der einzige Kategorie-/Tag-Filter
/// (vereintes System: Kategorien sind normale Tags). Der Ordner-Filter ist
/// DIREKT (nur Notizen im Ordner selbst, keine Unterordner — Explorer
/// Drill-down, Spec: note-folders — Navigate into folders); `None` heißt
/// „Alle Notizen“ (Wurzel).
pub fn list_notes(
    conn: &rusqlite::Connection,
    tag: Option<String>,
    folder: Option<String>,
    query: Option<String>,
) -> Result<Vec<NoteSummary>, AppError> {
    // Tag-Filter: unbekannte Tag-ID ist ein Fehler (kein stiller leerlauf).
    let tag_filter = match tag.as_deref() {
        None | Some("") => None,
        Some(t) => {
            let exists: Option<String> = conn
                .query_row("SELECT id FROM tags WHERE id = ?1", params![t], |row| {
                    row.get(0)
                })
                .optional()?;
            if exists.is_none() {
                return Err(AppError::NotFound(format!("Kategorie {t}")));
            }
            Some(t.to_string())
        }
    };
    // Ordner-Filter: unbekannte Ordner-ID ist ein Fehler (wie beim Tag).
    let folder_filter = match folder.as_deref() {
        None | Some("") => None,
        Some(f) => {
            let exists: Option<String> = conn
                .query_row("SELECT id FROM folders WHERE id = ?1", params![f], |row| {
                    row.get(0)
                })
                .optional()?;
            if exists.is_none() {
                return Err(AppError::NotFound(format!("Ordner {f}")));
            }
            Some(f.to_string())
        }
    };
    let has_query = query.as_deref().map(|q| !q.trim().is_empty()).unwrap_or(false);

    // Platzhalter dynamisch durchnummerieren: SQLite verlangt lückenlose
    // ?1..?n, wenn nicht alle Filter gesetzt sind. Der Ordner-Filter steht
    // zuerst im SQL, seine Platzhalter kommen zuerst in die Liste.
    let mut sql = String::new();
    let mut params: Vec<String> = Vec::new();
    if let Some(f) = &folder_filter {
        params.push(f.clone());
        sql.push_str(&format!(
            "SELECT {SUMMARY_COLS} FROM notes WHERE folder_id = ?1"
        ));
    } else {
        sql.push_str(&format!("SELECT {SUMMARY_COLS} FROM notes WHERE 1=1"));
    }
    if let Some(t) = &tag_filter {
        params.push(t.clone());
        sql.push_str(&format!(
            " AND id IN (SELECT note_id FROM note_tags WHERE tag_id = ?{})",
            params.len()
        ));
    }
    if has_query {
        // Suche durchsucht Titel UND Text (Spec: notes) — beide Falt-Spalten.
        let like = format!("%{}%", fold_text(query.as_deref().unwrap().trim()));
        params.push(like.clone());
        params.push(like);
        sql.push_str(&format!(
            " AND (body_text_fold LIKE ?{} ESCAPE '\\' OR title_fold LIKE ?{} ESCAPE '\\')",
            params.len() - 1,
            params.len()
        ));
    }
    sql.push_str(" ORDER BY updated_at DESC");

    let tag_map = all_note_tags(conn)?;
    let mut stmt = conn.prepare(&sql)?;
    let rows: Vec<NoteSummary> = stmt
        .query_map(
            rusqlite::params_from_iter(params.iter()),
            |row| row_to_summary(row, &tag_map),
        )?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

#[tauri::command]
pub fn notes_list(
    db: tauri::State<Db>,
    tag: Option<String>,
    folder: Option<String>,
    query: Option<String>,
) -> Result<Vec<NoteSummary>, AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    list_notes(&conn, tag, folder, query)
}

/// Liest eine Notiz (Volltext, inkl. Tags). Interne Funktion.
pub fn get_note(conn: &rusqlite::Connection, id: &str) -> Result<Note, AppError> {
    let tag_map = all_note_tags(conn)?;
    let sql = format!("SELECT {NOTE_COLS} FROM notes WHERE id = ?1");
    let note: Option<Note> = conn
        .query_row(&sql, params![id], |row| row_to_note(row, &tag_map))
        .optional()?;
    note.ok_or_else(|| AppError::NotFound(id.to_string()))
}

#[tauri::command]
pub fn notes_get(db: tauri::State<Db>, id: String) -> Result<Note, AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    get_note(&conn, &id)
}

/// Aktualisiert eine Notiz; fehlende Felder bleiben unverändert.
pub fn update_note(
    conn: &rusqlite::Connection,
    id: &str,
    input: NoteUpdateInput,
) -> Result<Note, AppError> {
    let existing = get_note(conn, id)?;

    let title = match input.title {
        Some(t) => validate_title(&t)?,
        None => existing.title.clone(),
    };
    let (body_json, body_text, body_text_fold) = match input.body_json {
        Some(b) => {
            let text = extract_body_text(&b);
            let fold = fold_text(&text);
            (b.to_string(), text, fold)
        }
        None => (
            existing.body_json.to_string(),
            existing.body_text.clone(),
            fold_text(&existing.body_text),
        ),
    };

    let now = now_rfc3339();
    let title_fold = fold_text(&title);
    conn.execute(
        "UPDATE notes SET title = ?1, title_fold = ?2, body_json = ?3, body_text = ?4, body_text_fold = ?5, updated_at = ?6 WHERE id = ?7",
        params![title, title_fold, body_json, body_text, body_text_fold, now, id],
    )?;
    get_note(conn, id)
}

#[tauri::command]
pub fn notes_update(
    db: tauri::State<Db>,
    id: String,
    input: NoteUpdateInput,
) -> Result<Note, AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    update_note(&conn, &id, input)
}

/// Löscht eine Notiz. Interne Funktion.
pub fn delete_note(conn: &rusqlite::Connection, id: &str) -> Result<(), AppError> {
    let changed = conn.execute("DELETE FROM notes WHERE id = ?1", params![id])?;
    if changed == 0 {
        return Err(AppError::NotFound(id.to_string()));
    }
    Ok(())
}

#[tauri::command]
pub fn notes_delete(db: tauri::State<Db>, id: String) -> Result<(), AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    delete_note(&conn, &id)
}

/// Weist eine Notiz einen Ordner zu (`None` = Wurzel „Ohne Ordner“).
/// Reine Zuordnungs-Änderung: Titel, Inhalt und `updated_at` bleiben
/// unangetastet, damit die Notiz in der sortierten Liste nicht springt.
/// Interne Funktion (testbar ohne tauri::State).
pub fn set_note_folder(
    conn: &rusqlite::Connection,
    note_id: &str,
    folder_id: Option<&str>,
) -> Result<Note, AppError> {
    let exists: Option<String> = conn
        .query_row("SELECT id FROM notes WHERE id = ?1", params![note_id], |row| {
            row.get(0)
        })
        .optional()?;
    if exists.is_none() {
        return Err(AppError::NotFound(note_id.to_string()));
    }
    crate::folders::ensure_parent_exists(conn, folder_id)?;
    conn.execute(
        "UPDATE notes SET folder_id = ?1 WHERE id = ?2",
        params![folder_id, note_id],
    )?;
    get_note(conn, note_id)
}

#[tauri::command]
pub fn notes_set_folder(
    db: tauri::State<Db>,
    note_id: String,
    folder_id: Option<String>,
) -> Result<Note, AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    set_note_folder(&conn, &note_id, folder_id.as_deref())
}

/// Kopiert eine Notiz in einen Ordner (`None` = Wurzel): neue UUID,
/// Titel/Inhalt/Formatierung und Tags 1:1, Original bleibt unverändert
/// (Spec: note-folders). Anlegen, Tag-Zuordnung und Ordnerzuweisung laufen
/// in einer Transaktion. Interne Funktion.
pub fn duplicate_note(
    conn: &mut rusqlite::Connection,
    note_id: &str,
    folder_id: Option<&str>,
) -> Result<Note, AppError> {
    let source = get_note(conn, note_id)?;
    crate::folders::ensure_parent_exists(conn, folder_id)?;
    let input = NoteCreateInput {
        title: source.title.clone(),
        body_json: source.body_json.clone(),
        source_kind: Some(source.source_kind.clone()),
        tags: Some(source.tags.iter().map(|t| t.id.clone()).collect()),
        folder_id: None,
    };
    let tx = conn.transaction()?;
    let copy = create_note_in_tx(&tx, input)?;
    tx.execute(
        "UPDATE notes SET folder_id = ?1 WHERE id = ?2",
        params![folder_id, copy.id],
    )?;
    let note = get_note(&tx, &copy.id)?;
    tx.commit()?;
    Ok(note)
}

#[tauri::command]
pub fn notes_duplicate(
    db: tauri::State<Db>,
    note_id: String,
    folder_id: Option<String>,
) -> Result<Note, AppError> {
    let mut conn = db.0.lock().map_err(|_| AppError::Locked)?;
    duplicate_note(&mut conn, &note_id, folder_id.as_deref())
}

/// Weist mehreren Notizen einen Ordner zu (`None` = Wurzel). Alles oder
/// nichts: fehlt eine Notiz oder der Ziel-Ordner, ändert sich nichts
/// (Spec: note-folders — Multi-selection and bulk actions). Interne Funktion.
pub fn bulk_set_note_folders(
    conn: &rusqlite::Connection,
    ids: &[String],
    folder_id: Option<&str>,
) -> Result<usize, AppError> {
    if ids.is_empty() {
        return Ok(0);
    }
    crate::folders::ensure_parent_exists(conn, folder_id)?;
    for id in ids {
        let exists: Option<String> = conn
            .query_row("SELECT id FROM notes WHERE id = ?1", params![id], |r| {
                r.get(0)
            })
            .optional()?;
        if exists.is_none() {
            return Err(AppError::NotFound(id.clone()));
        }
    }
    // Platzhalter: ?1 = folder_id, ?2..?n = Notizen-IDs.
    let ph: Vec<String> = (2..=ids.len() + 1).map(|i| format!("?{i}")).collect();
    let sql = format!("UPDATE notes SET folder_id = ?1 WHERE id IN ({})", ph.join(", "));
    let mut params: Vec<&dyn rusqlite::ToSql> = Vec::with_capacity(ids.len() + 1);
    params.push(&folder_id);
    for id in ids {
        params.push(id);
    }
    let changed = conn.execute(&sql, params.as_slice())?;
    Ok(changed)
}

#[tauri::command]
pub fn notes_bulk_move(
    db: tauri::State<Db>,
    ids: Vec<String>,
    folder_id: Option<String>,
) -> Result<usize, AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    bulk_set_note_folders(&conn, &ids, folder_id.as_deref())
}

/// Kopiert mehreren Notizen 1:1 in einen Ordner (`None` = Wurzel): je
/// Notiz ein Duplikat (neue UUID, Titel/Inhalt/Formatierung/Tags wie beim
/// `note_duplicate`), Originale unverändert. Eine Transaktion über alle
/// Kopien: schlägt eine fehl, gibt es keine Kopien (Spec: note-folders —
/// Multi-selection and bulk actions). Interne Funktion.
pub fn bulk_duplicate_notes(
    conn: &mut rusqlite::Connection,
    ids: &[String],
    folder_id: Option<&str>,
) -> Result<Vec<Note>, AppError> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    crate::folders::ensure_parent_exists(conn, folder_id)?;
    for id in ids {
        let exists: Option<String> = conn
            .query_row("SELECT id FROM notes WHERE id = ?1", params![id], |r| {
                r.get(0)
            })
            .optional()?;
        if exists.is_none() {
            return Err(AppError::NotFound(id.clone()));
        }
    }
    let tx = conn.transaction()?;
    let mut copies = Vec::with_capacity(ids.len());
    for id in ids {
        let source = get_note(&tx, id)?;
        let input = NoteCreateInput {
            title: source.title.clone(),
            body_json: source.body_json.clone(),
            source_kind: Some(source.source_kind.clone()),
            tags: Some(source.tags.iter().map(|t| t.id.clone()).collect()),
            folder_id: None,
        };
        let copy = create_note_in_tx(&tx, input)?;
        tx.execute(
            "UPDATE notes SET folder_id = ?1 WHERE id = ?2",
            params![folder_id, copy.id],
        )?;
        copies.push(get_note(&tx, &copy.id)?);
    }
    tx.commit()?;
    Ok(copies)
}

#[tauri::command]
pub fn notes_bulk_copy(
    db: tauri::State<Db>,
    ids: Vec<String>,
    folder_id: Option<String>,
) -> Result<Vec<Note>, AppError> {
    let mut conn = db.0.lock().map_err(|_| AppError::Locked)?;
    bulk_duplicate_notes(&mut conn, &ids, folder_id.as_deref())
}

/// Löscht mehrere Notizen. Alles oder nichts: fehlt eine Notiz, ändert
/// sich nichts (Spec: note-folders — Multi-selection and bulk actions).
/// Interne Funktion.
pub fn bulk_delete_notes(conn: &rusqlite::Connection, ids: &[String]) -> Result<usize, AppError> {
    if ids.is_empty() {
        return Ok(0);
    }
    for id in ids {
        let exists: Option<String> = conn
            .query_row("SELECT id FROM notes WHERE id = ?1", params![id], |r| {
                r.get(0)
            })
            .optional()?;
        if exists.is_none() {
            return Err(AppError::NotFound(id.clone()));
        }
    }
    let ph: Vec<String> = (1..=ids.len()).map(|i| format!("?{i}")).collect();
    let sql = format!("DELETE FROM notes WHERE id IN ({})", ph.join(", "));
    let changed = conn.execute(&sql, rusqlite::params_from_iter(ids.iter()))?;
    Ok(changed)
}

#[tauri::command]
pub fn notes_bulk_delete(db: tauri::State<Db>, ids: Vec<String>) -> Result<usize, AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    bulk_delete_notes(&conn, &ids)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Db;

    fn test_db() -> Db {
        Db::open_in_memory().unwrap()
    }

    fn doc(text: &str) -> serde_json::Value {
        serde_json::json!({
            "type": "doc",
            "content": [
                {"type": "paragraph", "content": [{"type": "text", "text": text}]}
            ]
        })
    }

    #[test]
    fn extract_body_text_flattens_paragraphs() {
        let body = serde_json::json!({
            "type": "doc",
            "content": [
                {"type": "paragraph", "content": [{"type": "text", "text": "Erster"}]},
                {"type": "paragraph", "content": [{"type": "text", "text": "Zweiter"}]}
            ]
        });
        assert_eq!(extract_body_text(&body), "Erster\nZweiter");
    }

    #[test]
    fn extract_body_text_includes_bible_quote() {
        let body = serde_json::json!({
            "type": "doc",
            "content": [
                {"type": "bibleQuote", "content": [{"type": "text", "text": "Psalm 23:1"}]}
            ]
        });
        assert!(extract_body_text(&body).contains("Psalm 23:1"));
    }

    #[test]
    fn extract_body_text_survives_garbage() {
        let body = serde_json::json!({"type": "doc", "content": "kein Array"});
        let _ = extract_body_text(&body);
        let body2 = serde_json::json!("null");
        let _ = extract_body_text(&body2);
    }

    #[test]
    fn fold_text_ignores_case_and_accents() {
        assert_eq!(fold_text("Jehovas"), fold_text("JEHOVAS"));
        assert_eq!(fold_text("Übung"), fold_text("übung"));
        assert_eq!(fold_text("ẞ"), fold_text("ss".to_uppercase().as_str()));
        assert_eq!(fold_text("Straße"), fold_text("STRASSE"));
    }

    #[test]
    fn validate_title_rules() {
        assert!(validate_title("  Hallo  ").unwrap() == "Hallo");
        assert!(validate_title("").is_err());
        assert!(validate_title("   ").is_err());
        let long = "x".repeat(201);
        assert!(validate_title(&long).is_err());
        let ok = "x".repeat(200);
        assert!(validate_title(&ok).is_ok());
    }

    #[test]
    fn validate_source_kind_rules() {
        assert_eq!(validate_source_kind(None).unwrap(), "manual");
        assert_eq!(validate_source_kind(Some("paste")).unwrap(), "paste");
        assert!(validate_source_kind(Some("llm")).is_err());
    }

    #[test]
    fn snippet_truncates() {
        let long = "a".repeat(200);
        let s = snippet_from(&long);
        assert_eq!(s.chars().count(), SNIPPET_MAX + 1);
        assert!(s.ends_with('…'));
        assert_eq!(snippet_from(" kurz "), " kurz ");
    }

    #[test]
    fn crud_round_trip_preserves_note() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        let created = create_note(
            &mut conn,
            NoteCreateInput {
                title: "  Mein Titel  ".into(),
                body_json: doc("Inhalt mit Straße"),
                source_kind: Some("manual".into()),
                tags: None,
                folder_id: None,
            },
        )
        .unwrap();
        assert_eq!(created.title, "Mein Titel");
        assert_eq!(created.body_text, "Inhalt mit Straße");
        assert!(created.tags.is_empty(), "neue Notizen starten ungetagggt");

        let fetched = get_note(&conn, &created.id).unwrap();
        assert_eq!(fetched.title, created.title);
        assert_eq!(fetched.body_json, created.body_json);

        // Teil-Update: nur Titel; Body bleibt, updated_at ändert sich nicht
        // rückwärts.
        let updated = update_note(
            &mut conn,
            &created.id,
            NoteUpdateInput {
                title: Some("Neuer Titel".into()),
                body_json: None,
            },
        )
        .unwrap();
        assert_eq!(updated.title, "Neuer Titel");
        assert_eq!(updated.body_text, "Inhalt mit Straße");

        // Nach Update findet die Suche den neuen Inhalt (Falt-Spalte).
        let hits = list_notes(&conn, None, None, Some("STRASSE".into())).unwrap();
        assert_eq!(hits.len(), 1);
        let hits_fold = list_notes(&conn, None, None, Some("straße".into())).unwrap();
        assert_eq!(hits_fold.len(), 1);

        delete_note(&conn, &created.id).unwrap();
        assert!(get_note(&conn, &created.id).is_err());
        assert!(delete_note(&conn, &created.id).is_err());
    }

    #[test]
    fn create_rejects_unknown_source() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        let err = create_note(
            &mut conn,
            NoteCreateInput {
                title: "X".into(),
                body_json: doc("y"),
                source_kind: Some("llm".into()),
                tags: None,
                folder_id: None,
            },
        )
        .err();
        assert!(err.is_some());
    }

    #[test]
    fn list_filters_by_tag_and_query() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        let tag_a = crate::tags::create_tag(&conn, "Studie").unwrap();
        let tag_b = crate::tags::create_tag(&conn, "Vortrag").unwrap();
        // A: nur Studie, B: nur Vortrag, C: beide (mehrere Kategorien je Notiz).
        create_note(
            &mut conn,
            NoteCreateInput {
                title: "A".into(),
                body_json: doc("Psalm 23"),
                source_kind: None,
                tags: Some(vec![tag_a.id.clone()]),
                folder_id: None,
            },
        )
        .unwrap();
        create_note(
            &mut conn,
            NoteCreateInput {
                title: "B".into(),
                body_json: doc("Römer 8"),
                source_kind: None,
                tags: Some(vec![tag_b.id.clone()]),
                folder_id: None,
            },
        )
        .unwrap();
        create_note(
            &mut conn,
            NoteCreateInput {
                title: "C".into(),
                body_json: doc("Gideon"),
                source_kind: None,
                tags: Some(vec![tag_a.id.clone(), tag_b.id.clone()]),
                folder_id: None,
            },
        )
        .unwrap();

        let all = list_notes(&conn, None, None, None).unwrap();
        assert_eq!(all.len(), 3);
        // Einzel-Filter: beide Tags finden A bzw. B und C (C hat beide).
        let studium = list_notes(&conn, Some(tag_a.id.clone()), None, None).unwrap();
        let mut titles: Vec<&str> = studium.iter().map(|n| n.title.as_str()).collect();
        titles.sort();
        assert_eq!(titles, vec!["A", "C"]);
        let vortrag = list_notes(&conn, Some(tag_b.id.clone()), None, None).unwrap();
        assert_eq!(vortrag.len(), 2);
        // Suchfilter wirkt unabhängig vom Tag-Filter.
        let search = list_notes(&conn, None, None, Some("psalm".into())).unwrap();
        assert_eq!(search.len(), 1);
        assert_eq!(search[0].title, "A");
        // Tag + Suche kombiniert: nur die getaggte Notiz mit Treffer.
        let both = list_notes(&conn, Some(tag_a.id.clone()), None, Some("psalm".into())).unwrap();
        assert_eq!(both.len(), 1);
        assert_eq!(both[0].title, "A");
        let none = list_notes(&conn, Some(tag_b.id.clone()), None, Some("psalm".into())).unwrap();
        assert!(none.is_empty());
        // Unbekannter Tag: Fehler, nicht stiller Leerfilter.
        assert!(list_notes(&conn, Some("gibts-nicht".into()), None, None).is_err());
        // Unbekannte Tag-ID beim Anlegen: Fehler.
        let err = create_note(
            &mut conn,
            NoteCreateInput {
                title: "D".into(),
                body_json: doc("x"),
                source_kind: None,
                tags: Some(vec!["gibts-nicht".to_string()]),
                folder_id: None,
            },
        )
        .err();
        assert!(err.is_some());
    }

    #[test]
    fn search_matches_title_and_body() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        create_note(
            &mut conn,
            NoteCreateInput {
                title: "Grüße aus Psalm 37".into(),
                body_json: doc("Geduld und Zuversicht"),
                source_kind: None,
                tags: None,
                folder_id: None,
            },
        )
        .unwrap();
        // Titeltreffer mit Umlaut-Faltung („grusse" findet „Grüße").
        let hits = list_notes(&conn, None, None, Some("grusse".into())).unwrap();
        assert_eq!(hits.len(), 1);
        // Texttreffer.
        let hits = list_notes(&conn, None, None, Some("zuversicht".into())).unwrap();
        assert_eq!(hits.len(), 1);
        // Titel + Text together in one query.
        let hits = list_notes(&conn, None, None, Some("psalm".into())).unwrap();
        assert_eq!(hits.len(), 1);
        // Kein Treffer → leer.
        assert!(list_notes(&conn, None, None, Some("anaconda".into())).unwrap().is_empty());
    }

    /// Legt eine Notiz im Wurzel-Ordner an (ohne Tags).
    fn make_note(conn: &mut rusqlite::Connection, title: &str, text: &str) -> Note {
        create_note(
            conn,
            NoteCreateInput {
                title: title.to_string(),
                body_json: doc(text),
                source_kind: None,
                tags: None,
                folder_id: None,
            },
        )
        .unwrap()
    }

    #[test]
    fn set_note_folder_moves_note_and_back_to_root() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        let note = make_note(&mut conn, "Brief", "Inhalt");
        let ordner = crate::folders::create_folder(&conn, "Arbeit", None).unwrap();
        // Verschieben in den Ordner: folderId gesetzt, Titel/Inhalt
        // unverändert, updated_at unverändert (Liste springt nicht).
        let before = note.updated_at.clone();
        let moved = set_note_folder(&conn, &note.id, Some(&ordner.id)).unwrap();
        assert_eq!(moved.folder_id.as_deref(), Some(ordner.id.as_str()));
        assert_eq!(moved.title, note.title);
        assert_eq!(moved.body_json, note.body_json);
        assert_eq!(moved.updated_at, before);
        // Zurück auf die Wurzel: folder_id NULL.
        let rooted = set_note_folder(&conn, &note.id, None).unwrap();
        assert_eq!(rooted.folder_id, None);
        // Unbekannte Notiz: NotFound.
        assert!(set_note_folder(&conn, "gibts-nicht", None).is_err());
        // Unbekannter Ordner: Fehler (kein stiller Leerlauf).
        assert!(set_note_folder(&conn, &note.id, Some("gibts-nicht")).is_err());
    }

    #[test]
    fn duplicate_note_copies_title_body_tags_into_folder() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        let tag = crate::tags::create_tag(&conn, "Studie").unwrap();
        let note = create_note(
            &mut conn,
            NoteCreateInput {
                title: "Psalm-Gedanken".into(),
                body_json: doc("Jehova ist mein Hirte"),
                source_kind: None,
                tags: Some(vec![tag.id.clone()]),
                folder_id: None,
            },
        )
        .unwrap();
        let ziel = crate::folders::create_folder(&conn, "Archiv", None).unwrap();
        let copy = duplicate_note(&mut conn, &note.id, Some(&ziel.id)).unwrap();
        // Neue Identität, sonst 1:1 (Spec: note-folders).
        assert_ne!(copy.id, note.id);
        assert_eq!(copy.title, note.title);
        assert_eq!(copy.body_json, note.body_json);
        assert_eq!(copy.source_kind, note.source_kind);
        let copy_tags: Vec<&str> = copy.tags.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(copy_tags, vec!["Studie"]);
        assert_eq!(copy.folder_id.as_deref(), Some(ziel.id.as_str()));
        // Original bleibt unangetastet: Wurzel, Titel, Inhalt.
        let unchanged = get_note(&conn, &note.id).unwrap();
        assert_eq!(unchanged.folder_id, None);
        assert_eq!(unchanged.title, note.title);
        assert_eq!(unchanged.body_json, note.body_json);
        // Kopie auf die Wurzel ist erlaubt.
        let rooted = duplicate_note(&mut conn, &note.id, None).unwrap();
        assert_eq!(rooted.folder_id, None);
        // Unbekannte Notiz / Ordner: Fehler.
        assert!(duplicate_note(&mut conn, "gibts-nicht", None).is_err());
        assert!(duplicate_note(&mut conn, &note.id, Some("gibts-nicht")).is_err());
    }

    #[test]
    fn list_folder_filter_is_direct_and_combines() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        let ober = crate::folders::create_folder(&conn, "Ober", None).unwrap();
        let mitte = crate::folders::create_folder(&conn, "Mitte", Some(&ober.id)).unwrap();
        let tief = crate::folders::create_folder(&conn, "Tief", Some(&mitte.id)).unwrap();
        let n1 = make_note(&mut conn, "n1", "Erster");
        let n2 = make_note(&mut conn, "n2", "Zweiter");
        let n3 = make_note(&mut conn, "n3", "Psalm-Lob");
        make_note(&mut conn, "n4", "Vierter");
        // n1 direkt in „Ober“, n2 in „Mitte“, n3 in „Tief“ (2 Ebenen
        // unter „Ober“), n4 bleibt auf der Wurzel.
        set_note_folder(&conn, &n1.id, Some(&ober.id)).unwrap();
        set_note_folder(&conn, &n2.id, Some(&mitte.id)).unwrap();
        set_note_folder(&conn, &n3.id, Some(&tief.id)).unwrap();

        // Filter „Ober“ (direkt, Explorer Drill-down): nur n1 — Notizen
        // aus Unterordnern erscheinen nicht mehr (Spec: note-folders —
        // Navigate into folders).
        let in_ober = list_notes(&conn, None, Some(ober.id.clone()), None).unwrap();
        let mut titles: Vec<&str> = in_ober.iter().map(|n| n.title.as_str()).collect();
        titles.sort();
        assert_eq!(titles, vec!["n1"]);
        // Filter „Mitte“: nur n2.
        let in_mitte = list_notes(&conn, None, Some(mitte.id.clone()), None).unwrap();
        assert_eq!(in_mitte.len(), 1);
        assert_eq!(in_mitte[0].title, "n2");
        // Filter „Tief“: nur n3.
        let in_tief = list_notes(&conn, None, Some(tief.id.clone()), None).unwrap();
        assert_eq!(in_tief.len(), 1);
        assert_eq!(in_tief[0].title, "n3");
        // Kombination mit Suche: nur die gesuchte Notiz im Ordner selbst.
        let combo = list_notes(&conn, None, Some(ober.id.clone()), Some("psalm".into())).unwrap();
        assert!(combo.is_empty(), "n3 liegt in „Tief“, nicht direkt in „Ober“");
        let combo2 = list_notes(&conn, None, Some(tief.id.clone()), Some("psalm".into())).unwrap();
        assert_eq!(combo2.len(), 1);
        assert_eq!(combo2[0].title, "n3");
        // Wurzel (None): alle Notizen, egal welcher Ordner.
        let all = list_notes(&conn, None, None, None).unwrap();
        assert_eq!(all.len(), 4);
        // Unbekannter Ordner: Fehler.
        assert!(list_notes(&conn, None, Some("gibts-nicht".into()), None).is_err());
    }

    #[test]
    fn bulk_move_assigns_all_notes_or_none() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        let ziel = crate::folders::create_folder(&conn, "Ziel", None).unwrap();
        let n1 = make_note(&mut conn, "n1", "eins");
        let n2 = make_note(&mut conn, "n2", "zwei");
        let ids = vec![n1.id.clone(), n2.id.clone()];
        let changed = bulk_set_note_folders(&conn, &ids, Some(&ziel.id)).unwrap();
        assert_eq!(changed, 2);
        for id in [&n1.id, &n2.id] {
            let n = get_note(&conn, id).unwrap();
            assert_eq!(n.folder_id.as_deref(), Some(ziel.id.as_str()));
        }
        // Alles oder nichts: eine unbekannte Notiz → keine Änderung.
        let n3 = make_note(&mut conn, "n3", "drei");
        let ids_bad = vec![n1.id.clone(), n3.id.clone(), "gibts-nicht".into()];
        assert!(bulk_set_note_folders(&conn, &ids_bad, Some(&ziel.id)).is_err());
        assert_eq!(
            get_note(&conn, &n3.id).unwrap().folder_id,
            None,
            "n3 bleibt auf der Wurzel"
        );
        // Unbekannter Ziel-Ordner: Fehler.
        assert!(bulk_set_note_folders(&conn, &ids, Some("gibts-nicht")).is_err());
        // Leere Liste: No-op.
        assert_eq!(bulk_set_note_folders(&conn, &[], Some(&ziel.id)).unwrap(), 0);
    }

    #[test]
    fn bulk_copy_duplicates_into_folder_atomically() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        let ziel = crate::folders::create_folder(&conn, "Kopie-Ziel", None).unwrap();
        let tag = crate::tags::create_tag(&conn, "Psalm").unwrap();
        let n1 = create_note(
            &mut conn,
            NoteCreateInput {
                title: "Tagged".into(),
                body_json: doc("Inhalt"),
                source_kind: None,
                tags: Some(vec![tag.id.clone()]),
                folder_id: None,
            },
        )
        .unwrap();
        let n2 = make_note(&mut conn, "Ungetaggte", "zwei");
        let ids = vec![n1.id.clone(), n2.id.clone()];
        let copies = bulk_duplicate_notes(&mut conn, &ids, Some(&ziel.id)).unwrap();
        assert_eq!(copies.len(), 2);
        // Neue Identität, sonst 1:1, Ziel-Ordner gesetzt.
        for (src, copy) in [&n1, &n2].iter().zip(copies.iter()) {
            assert_ne!(src.id, copy.id);
            assert_eq!(src.title, copy.title);
            assert_eq!(src.body_json, copy.body_json);
            assert_eq!(copy.folder_id.as_deref(), Some(ziel.id.as_str()));
        }
        assert_eq!(copies[0].tags.len(), 1);
        assert_eq!(copies[0].tags[0].name, "Psalm");
        // Originale unverändert (Wurzel, kein Duplikat-Effekt).
        assert_eq!(get_note(&conn, &n1.id).unwrap().folder_id, None);
        // Alles oder nichts: eine unbekannte Notiz → keine Kopien.
        let ids_bad = vec![n1.id.clone(), "gibts-nicht".into()];
        assert!(bulk_duplicate_notes(&mut conn, &ids_bad, Some(&ziel.id)).is_err());
        let in_ziel: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM notes WHERE folder_id = ?1",
                params![ziel.id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(in_ziel, 2, "nach dem Fehler keine neuen Kopien");
    }

    #[test]
    fn bulk_delete_removes_all_or_none() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        let n1 = make_note(&mut conn, "n1", "eins");
        let n2 = make_note(&mut conn, "n2", "zwei");
        let mut ids = vec![n1.id.clone(), n2.id.clone()];
        // Eine unbekannte Notiz → nichts gelöscht.
        ids.push("gibts-nicht".into());
        assert!(bulk_delete_notes(&conn, &ids).is_err());
        assert!(get_note(&conn, &n1.id).is_ok());
        assert!(get_note(&conn, &n2.id).is_ok());
        // Gültige Liste → beide weg.
        ids.pop();
        let changed = bulk_delete_notes(&conn, &ids).unwrap();
        assert_eq!(changed, 2);
        assert!(get_note(&conn, &n1.id).is_err());
        assert!(get_note(&conn, &n2.id).is_err());
        // Leere Liste: No-op.
        assert_eq!(bulk_delete_notes(&conn, &[]).unwrap(), 0);
    }
}
