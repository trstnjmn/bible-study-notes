//! Notiz-Ordner (Spec: note-folders).
//!
//! Ordner sind ein optionaler, hierarchischer Organisations-AAchse neben
//! den flachen Kategorien (Tags): anlegen, umbenennen, löschen — auch mit
//! Inhalt (dann rutschen Notizen an die Wurzel, Unterordner eine Ebene
//! hoch). Die Eindeutigkeit läuft pro Parent über `name_fold`
//! (Groß-/Kleinschreibung und Umlauten egal), gleiches Muster wie bei den
//! Tags. Zähler für den Tree werden bottom-up im Rust aggregiert.

use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use uuid::Uuid;

use crate::db::Db;
use crate::notes::{fold_text, now_rfc3339};
use crate::AppError;

/// Ordner-Namen-Längenlimit (Ordner sind kurze Bezeichner).
const FOLDER_NAME_MAX: usize = 60;

/// Ein Ordner (Ergebnis von Anlegen/Umbenennen/Färben).
#[derive(Serialize, Clone)]
pub struct Folder {
    pub id: String,
    pub name: String,
    #[serde(rename = "parentId")]
    pub parent_id: Option<String>,
    /// Ordner-Farbe aus der Fix-Palette (`#rrggbb`); NULL = keine Farbe
    /// (Spec: note-folders — Folder color).
    pub color: Option<String>,
}

/// Ein Knoten des Ordner-Baums (für die Notizen-Liste).
#[derive(Serialize)]
pub struct FolderNode {
    pub id: String,
    pub name: String,
    #[serde(rename = "parentId")]
    pub parent_id: Option<String>,
    /// Baumtiefe: Wurzelebene = 0 (Frontend rückt daraus ein).
    pub depth: usize,
    /// Notizen direkt in diesem Ordner.
    #[serde(rename = "noteCount")]
    pub note_count: i64,
    /// Notizen direkt + in allen Unterordnern.
    #[serde(rename = "totalCount")]
    pub total_count: i64,
    /// Ordner-Farbe (`#rrggbb`) oder NULL (Spec: note-folders — Folder color).
    pub color: Option<String>,
}

/// Ergebnis des Löschens: die Zahlen für den Warntext und das
/// Nach-Zustands-Protokoll.
#[derive(Serialize)]
pub struct FolderDeleteResult {
    /// Notizen, die im Ordner lagen und an die Wurzel rutschten
    /// (Variante „Inhalt behalten"; 0 bei „Inhalt auch löschen").
    #[serde(rename = "movedNotes")]
    pub moved_notes: i64,
    /// Notizen in Unterordnern (rekursiv). Bei „Inhalt behalten" bleiben
    /// sie inhaltlich unangetastet (ihre Ordner rücken nur eine Ebene
    /// hoch); bei „Inhalt auch löschen" verschwinden sie mit dem subtree.
    #[serde(rename = "subfolderNotes")]
    pub subfolder_notes: i64,
    /// Direkte Unterordner, die eine Ebene hoch gehoben wurden
    /// (nur „Inhalt behalten").
    #[serde(rename = "liftedFolders")]
    pub lifted_folders: i64,
    /// Notizen, die rekursiv endgültig gelöscht wurden (nur „Inhalt auch
    /// löschen"; 0 bei „Inhalt behalten").
    #[serde(rename = "deletedNotes")]
    pub deleted_notes: i64,
}

/// Antwort von `folders_list`: der Baum plus die Zahl der Notizen ohne
/// Ordner — der Zähler für „Alle Notizen“ im Explorer (Badge-Regel „was
/// beim Öffnen sichtbar ist“, Spec: note-folders — Navigate into folders).
#[derive(Serialize)]
pub struct FolderTreeResponse {
    pub nodes: Vec<FolderNode>,
    #[serde(rename = "rootCount")]
    pub root_count: i64,
}

/// Namen prüfen: nicht leer, nicht zu lang; zurück kommt die getrimmte Fassung.
fn validate_folder_name(name: &str) -> Result<String, AppError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput(
            "Der Ordner-Name darf nicht leer sein.".into(),
        ));
    }
    if trimmed.chars().count() > FOLDER_NAME_MAX {
        return Err(AppError::InvalidInput(format!(
            "Der Ordner-Name darf höchstens {FOLDER_NAME_MAX} Zeichen lang sein."
        )));
    }
    Ok(trimmed.to_string())
}

/// Parent existiert-Prüfung (NULL = Wurzel, immer gültig). Wird auch von
/// `notes.rs` für `note_set_folder`/`note_duplicate` genutzt.
pub(crate) fn ensure_parent_exists(
    conn: &rusqlite::Connection,
    parent_id: Option<&str>,
) -> Result<(), AppError> {
    if let Some(pid) = parent_id {
        let exists: Option<String> = conn
            .query_row("SELECT id FROM folders WHERE id = ?1", params![pid], |row| {
                row.get(0)
            })
            .optional()?;
        if exists.is_none() {
            return Err(AppError::NotFound(format!("Ordner {pid}")));
        }
    }
    Ok(())
}

/// Eindeutigkeit pro Parent über `name_fold`; `except_id` umgeht den
/// eigenen Namen beim Umbenennen.
fn ensure_name_free_per_parent(
    conn: &rusqlite::Connection,
    fold: &str,
    parent_id: Option<&str>,
    except_id: Option<&str>,
) -> Result<(), AppError> {
    let parent_key = parent_id.unwrap_or("");
    let mut sql = String::from(
        "SELECT id FROM folders WHERE name_fold = ?1 AND IFNULL(parent_id, '') = ?2",
    );
    let mut params: Vec<String> = vec![fold.to_string(), parent_key.to_string()];
    if let Some(id) = except_id {
        params.push(id.to_string());
        sql.push_str(" AND id <> ?3");
    }
    let existing: Option<String> = conn
        .query_row(
            &sql,
            rusqlite::params_from_iter(params.iter()),
            |row| row.get(0),
        )
        .optional()?;
    if existing.is_some() {
        return Err(AppError::InvalidInput(
            "Ein Ordner mit diesem Namen existiert bereits unter diesem Elternordner."
                .into(),
        ));
    }
    Ok(())
}

/// Legt einen Ordner an (optional unter einem Parent). Interne Funktion
/// (testbar ohne tauri::State).
pub fn create_folder(
    conn: &rusqlite::Connection,
    name: &str,
    parent_id: Option<&str>,
) -> Result<Folder, AppError> {
    let name = validate_folder_name(name)?;
    ensure_parent_exists(conn, parent_id)?;
    let fold = fold_text(&name);
    ensure_name_free_per_parent(conn, &fold, parent_id, None)?;
    let id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO folders (id, name, name_fold, parent_id, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![id, name, fold, parent_id, now_rfc3339()],
    )?;
    Ok(Folder {
        id,
        name,
        parent_id: parent_id.map(|s| s.to_string()),
        // Neu angelegte Ordner starten ohne Farbe (NULL).
        color: None,
    })
}

#[tauri::command]
pub fn folder_create(
    db: tauri::State<Db>,
    name: String,
    parent_id: Option<String>,
) -> Result<Folder, AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    create_folder(&conn, &name, parent_id.as_deref())
}

/// Benennt einen Ordner um; ID bleibt gleich. Umbenennen auf den eigenen
/// (gefalteten) Namen ist kein Konflikt.
pub fn rename_folder(
    conn: &rusqlite::Connection,
    id: &str,
    name: &str,
) -> Result<Folder, AppError> {
    let name = validate_folder_name(name)?;
    let fold = fold_text(&name);
    let row: Option<(Option<String>, Option<String>)> = conn
        .query_row(
            "SELECT parent_id, color FROM folders WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let (parent_id, color) = row.ok_or_else(|| AppError::NotFound(id.to_string()))?;
    ensure_name_free_per_parent(conn, &fold, parent_id.as_deref(), Some(id))?;
    conn.execute(
        "UPDATE folders SET name = ?1, name_fold = ?2 WHERE id = ?3",
        params![name, fold, id],
    )?;
    Ok(Folder {
        id: id.to_string(),
        name,
        parent_id,
        // Umbenennen lässt die Farbe unangetastet.
        color,
    })
}

#[tauri::command]
pub fn folder_rename(
    db: tauri::State<Db>,
    id: String,
    name: String,
) -> Result<Folder, AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    rename_folder(&conn, &id, &name)
}

/// Farbe prüfen: `#rrggbb` (7 Zeichen, Hex). Die Fix-Palette erzwingt das
/// Frontend; das Backend prüft nur das Format (Spec: note-folders —
/// Folder color).
fn validate_color(color: &str) -> Result<(), AppError> {
    let bytes = color.as_bytes();
    if bytes.len() != 7 || bytes[0] != b'#' || !bytes[1..].iter().all(|b| b.is_ascii_hexdigit()) {
        return Err(AppError::InvalidInput(
            "Ungültige Farbe: erwartet #rrggbb.".into(),
        ));
    }
    Ok(())
}

/// Setzt die Farbe eines Ordners (`None` entfernt sie wieder). Interne
/// Funktion (testbar ohne tauri::State).
pub fn set_folder_color(
    conn: &rusqlite::Connection,
    id: &str,
    color: Option<&str>,
) -> Result<Folder, AppError> {
    if let Some(c) = color {
        validate_color(c)?;
    }
    let row: Option<(String, Option<String>)> = conn
        .query_row(
            "SELECT name, parent_id FROM folders WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let (name, parent_id) = row.ok_or_else(|| AppError::NotFound(id.to_string()))?;
    conn.execute(
        "UPDATE folders SET color = ?1 WHERE id = ?2",
        params![color, id],
    )?;
    Ok(Folder {
        id: id.to_string(),
        name,
        parent_id,
        color: color.map(|s| s.to_string()),
    })
}

#[tauri::command]
pub fn folder_set_color(
    db: tauri::State<Db>,
    id: String,
    color: Option<String>,
) -> Result<Folder, AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    set_folder_color(&conn, &id, color.as_deref())
}

/// Zählt Notizen direkt in einem Ordner und in allen Unterordnern
/// (rekursiv); unbekannter Ordner → NotFound. Interne Hilfsfunktion.
fn count_folder_contents(
    conn: &rusqlite::Connection,
    id: &str,
) -> Result<(i64, i64), AppError> {
    let exists: Option<String> = conn
        .query_row("SELECT id FROM folders WHERE id = ?1", params![id], |r| {
            r.get(0)
        })
        .optional()?;
    if exists.is_none() {
        return Err(AppError::NotFound(id.to_string()));
    }
    let direct: i64 = conn.query_row(
        "SELECT COUNT(*) FROM notes WHERE folder_id = ?1",
        params![id],
        |row| row.get(0),
    )?;
    let subfolder_notes: i64 = conn.query_row(
        "WITH RECURSIVE sub(fid) AS (
             SELECT id FROM folders WHERE parent_id = ?1
             UNION ALL
             SELECT f.id FROM folders f JOIN sub ON f.parent_id = sub.fid
         )
         SELECT COUNT(*) FROM notes WHERE folder_id IN (SELECT fid FROM sub)",
        params![id],
        |row| row.get(0),
    )?;
    Ok((direct, subfolder_notes))
}

/// Kern der „Inhalt behalten"-Variante auf einer offenen Transaktion:
/// Notizen rutschen an die Wurzel (`folder_id = NULL`), direkte
/// Unterordner werden eine Ebene hoch gehoben (RESTRICT auf `parent_id`
/// lässt das Löschen sonst nicht zu). Liefert die drei Warntext-Zahlen.
fn delete_folder_keep(
    tx: &rusqlite::Transaction,
    id: &str,
) -> Result<(i64, i64, i64), AppError> {
    let (direct, subfolder_notes) = count_folder_contents(tx, id)?;
    let row: Option<(Option<String>,)> = tx
        .query_row(
            "SELECT parent_id FROM folders WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?,)),
        )
        .optional()?;
    let Some((parent_id,)) = row else {
        return Err(AppError::NotFound(id.to_string()));
    };
    let lifted: i64 = tx.query_row(
        "SELECT COUNT(*) FROM folders WHERE parent_id = ?1",
        params![id],
        |row| row.get(0),
    )?;
    tx.execute(
        "UPDATE notes SET folder_id = NULL WHERE folder_id = ?1",
        params![id],
    )?;
    tx.execute(
        "UPDATE folders SET parent_id = ?2 WHERE parent_id = ?1",
        params![id, parent_id],
    )?;
    tx.execute("DELETE FROM folders WHERE id = ?1", params![id])?;
    Ok((direct, subfolder_notes, lifted))
}

/// Sammelt die IDs der Ordner in `roots` selbst plus aller Nachfahren
/// (rekursive Vereinigung; überlappende Wurzeln liefern keine Duplikate).
fn collect_subtree_ids(
    conn: &rusqlite::Connection,
    roots: &[String],
) -> Result<Vec<String>, AppError> {
    if roots.is_empty() {
        return Ok(Vec::new());
    }
    let placeholders: Vec<String> = (1..=roots.len()).map(|i| format!("?{i}")).collect();
    let sql = format!(
        "WITH RECURSIVE sub(fid) AS (
             SELECT id FROM folders WHERE id IN ({})
             UNION
             SELECT f.id FROM folders f JOIN sub ON f.parent_id = sub.fid
         )
         SELECT fid FROM sub",
        placeholders.join(", ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows: Vec<String> = stmt
        .query_map(rusqlite::params_from_iter(roots.iter()), |row| row.get(0))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Löscht alle Notizen in den übergebenen Ordnern (eine Anweisung;
/// `note_tags` kaskadiert per FK mit). Interne Hilfsfunktion.
fn delete_notes_in_folders(
    conn: &rusqlite::Connection,
    folder_ids: &[String],
) -> Result<(), AppError> {
    if folder_ids.is_empty() {
        return Ok(());
    }
    let placeholders: Vec<String> = (1..=folder_ids.len()).map(|i| format!("?{i}")).collect();
    conn.execute(
        &format!(
            "DELETE FROM notes WHERE folder_id IN ({})",
            placeholders.join(", ")
        ),
        rusqlite::params_from_iter(folder_ids.iter()),
    )?;
    Ok(())
}

/// Löscht Ordner bottom-up: wiederholt die Blätter (Ordner aus der Menge
/// ohne Kinder in der Menge) und entfernt sie. Da `collect_subtree_ids`
/// alle Nachfahren sammelt, hat jeder Ordner mit Kindern auch Kinder in
/// der Menge — das Loop endet immer und hält `ON DELETE RESTRICT` auf
/// `parent_id` ein. Interne Hilfsfunktion.
fn delete_folders_bottom_up(
    conn: &rusqlite::Connection,
    folder_ids: &[String],
) -> Result<(), AppError> {
    if folder_ids.is_empty() {
        return Ok(());
    }
    let placeholders: Vec<String> = (1..=folder_ids.len()).map(|i| format!("?{i}")).collect();
    let ph = placeholders.join(", ");
    let find_leaves = format!(
        "SELECT id FROM folders WHERE id IN ({ph})
         AND id NOT IN (
             SELECT parent_id FROM folders
             WHERE parent_id IN ({ph}) AND parent_id IS NOT NULL
         )",
    );
    let mut remaining = folder_ids.len();
    loop {
        let leaves: Vec<String> = {
            let mut stmt = conn.prepare(&find_leaves)?;
            let found = stmt
                .query_map(rusqlite::params_from_iter(folder_ids.iter()), |row| {
                    row.get(0)
                })?
                .collect::<Result<Vec<_>, _>>()?;
            drop(stmt);
            found
        };
        if leaves.is_empty() {
            // Theoretisch unerreichbar (Menge ist ein Verein von Subtrees,
            // also azyklisch und blattend); die Guard verhindert endloses
            // Loopen, sollte die Annahme je doch kippen.
            if remaining > 0 {
                return Err(AppError::InvalidInput(
                    "Ordner-Löschen abgebrochen: Unerwartete Ordner-Struktur.".into(),
                ));
            }
            break;
        }
        for leaf in &leaves {
            conn.execute("DELETE FROM folders WHERE id = ?1", params![leaf])?;
        }
        remaining -= leaves.len();
    }
    Ok(())
}

/// Löscht einen Ordner — zwei Varianten (Spec: note-folders — Deleting a
/// folder with content): „Inhalt behalten" (`delete_contents = false`;
/// Notizen an die Wurzel, Unterordner eine Ebene hoch) oder „Inhalt auch
/// löschen" (`true`; Ordner, Unterordner und alle Notizen daraus werden
/// rekursiv und endgültig entfernt). Alles in einer Transaktion.
pub fn delete_folder(
    conn: &mut rusqlite::Connection,
    id: &str,
    delete_contents: bool,
) -> Result<FolderDeleteResult, AppError> {
    let tx = conn.transaction()?;
    if delete_contents {
        let (direct, subfolder_notes) = count_folder_contents(&tx, id)?;
        let subtree = collect_subtree_ids(&tx, &[id.to_string()])?;
        delete_notes_in_folders(&tx, &subtree)?;
        delete_folders_bottom_up(&tx, &subtree)?;
        tx.commit()?;
        Ok(FolderDeleteResult {
            moved_notes: 0,
            subfolder_notes,
            lifted_folders: 0,
            deleted_notes: direct + subfolder_notes,
        })
    } else {
        let (direct, subfolder_notes, lifted) = delete_folder_keep(&tx, id)?;
        tx.commit()?;
        Ok(FolderDeleteResult {
            moved_notes: direct,
            subfolder_notes,
            lifted_folders: lifted,
            deleted_notes: 0,
        })
    }
}

#[tauri::command]
pub fn folder_delete(
    db: tauri::State<Db>,
    id: String,
    delete_contents: bool,
) -> Result<FolderDeleteResult, AppError> {
    let mut conn = db.0.lock().map_err(|_| AppError::Locked)?;
    delete_folder(&mut conn, &id, delete_contents)
}

/// Löscht mehrere Ordner (optional inkl. Inhalt) atomar in einer
/// Transaktion — alles oder nichts (Spec: note-folders — Multi-selection
/// and bulk actions). Überlappende Auswahl (Ordner + eigener
/// Unterordner) wird bei der rekursiven Variante vereinigt; ein Fehler
/// (unbekannter Ordner) rollt alles zurück.
pub fn delete_folders(
    conn: &mut rusqlite::Connection,
    ids: &[String],
    delete_contents: bool,
) -> Result<FolderDeleteResult, AppError> {
    if ids.is_empty() {
        return Ok(FolderDeleteResult {
            moved_notes: 0,
            subfolder_notes: 0,
            lifted_folders: 0,
            deleted_notes: 0,
        });
    }
    // Alle Ordner müssen existieren (klare Meldung statt Teil-Erfolg).
    for id in ids {
        let exists: Option<String> = conn
            .query_row("SELECT id FROM folders WHERE id = ?1", params![id], |r| {
                r.get(0)
            })
            .optional()?;
        if exists.is_none() {
            return Err(AppError::NotFound(id.clone()));
        }
    }
    let tx = conn.transaction()?;
    if delete_contents {
        // Vereinigter Subtree über alle gewählten Ordner (Überlappungen
        // werden hier bewusst zusammengelegt, nicht doppelt gezählt).
        let subtree = collect_subtree_ids(&tx, ids)?;
        let placeholders: Vec<String> = (1..=ids.len()).map(|i| format!("?{i}")).collect();
        let direct: i64 = tx.query_row(
            &format!(
                "SELECT COUNT(*) FROM notes WHERE folder_id IN ({})",
                placeholders.join(", ")
            ),
            rusqlite::params_from_iter(ids.iter()),
            |row| row.get(0),
        )?;
        let subtree_total: i64 = {
            let ph2: Vec<String> = (1..=subtree.len()).map(|i| format!("?{i}")).collect();
            tx.query_row(
                &format!(
                    "SELECT COUNT(*) FROM notes WHERE folder_id IN ({})",
                    ph2.join(", ")
                ),
                rusqlite::params_from_iter(subtree.iter()),
                |row| row.get(0),
            )?
        };
        delete_notes_in_folders(&tx, &subtree)?;
        delete_folders_bottom_up(&tx, &subtree)?;
        tx.commit()?;
        Ok(FolderDeleteResult {
            moved_notes: 0,
            subfolder_notes: subtree_total - direct,
            lifted_folders: 0,
            deleted_notes: subtree_total,
        })
    } else {
        // Blätter zuerst: hat die Auswahl einen Ordner und seinen Unter-
        // ordinal, wird der Kind-Ordner vorher entfernt — so zählt kein
        // angehobener Unterordner doppelt und die Zahlen bleiben plausibel.
        let mut remaining: Vec<String> = ids.to_vec();
        let mut moved = 0i64;
        let mut sub = 0i64;
        let mut lifted = 0i64;
        while !remaining.is_empty() {
            let ph: Vec<String> = (1..=remaining.len()).map(|i| format!("?{i}")).collect();
            let find_leaves = format!(
                "SELECT id FROM folders WHERE id IN ({})
                 AND id NOT IN (
                     SELECT parent_id FROM folders
                     WHERE parent_id IN ({}) AND parent_id IS NOT NULL
                 )",
                ph.join(", "),
                ph.join(", ")
            );
            let leaves: Vec<String> = {
                let mut stmt = tx.prepare(&find_leaves)?;
                let found = stmt
                    .query_map(rusqlite::params_from_iter(remaining.iter()), |row| {
                        row.get(0)
                    })?
                    .collect::<Result<Vec<_>, _>>()?;
                drop(stmt);
                found
            };
            if leaves.is_empty() {
                return Err(AppError::InvalidInput(
                    "Ordner-Löschen abgebrochen: Unerwartete Ordner-Struktur.".into(),
                ));
            }
            for leaf in &leaves {
                let (d, s, l) = delete_folder_keep(&tx, leaf)?;
                moved += d;
                sub += s;
                lifted += l;
            }
            remaining.retain(|id| !leaves.contains(id));
        }
        tx.commit()?;
        Ok(FolderDeleteResult {
            moved_notes: moved,
            subfolder_notes: sub,
            lifted_folders: lifted,
            deleted_notes: 0,
        })
    }
}

#[tauri::command]
pub fn folders_bulk_delete(
    db: tauri::State<Db>,
    ids: Vec<String>,
    delete_contents: bool,
) -> Result<FolderDeleteResult, AppError> {
    let mut conn = db.0.lock().map_err(|_| AppError::Locked)?;
    delete_folders(&mut conn, &ids, delete_contents)
}

/// Verschiebt mehrere Ordner unter einen neuen Eltern-Ordner
/// (`None` = Wurzel). Zyklus-Check: das Ziel darf nicht selbst oder ein
/// Nachfahre eines gezogenen Ordners sein — sonst entstünde ein Zyklus im
/// Baum (Spec: note-folders — Multi-selection and bulk actions). Alle
/// Ordner müssen existieren; ein Fehler rollt alles zurück. Interne
/// Funktion.
pub fn move_folders(
    conn: &rusqlite::Connection,
    ids: &[String],
    new_parent_id: Option<&str>,
) -> Result<(), AppError> {
    if ids.is_empty() {
        return Ok(());
    }
    ensure_parent_exists(conn, new_parent_id)?;
    for id in ids {
        let exists: Option<String> = conn
            .query_row("SELECT id FROM folders WHERE id = ?1", params![id], |r| {
                r.get(0)
            })
            .optional()?;
        if exists.is_none() {
            return Err(AppError::NotFound(id.clone()));
        }
    }
    // Zyklus-Check: gehe von dem neuen Ziel die Vorfahren-Kette hoch.
    // Trifft die Kette auf einen der gezogenen Ordner (oder auf das Ziel
    // selbst), würde dieser Ordner unter seinen eigenen Nachkommen
    // (= sich selbst) landen → abgelehnt, ohne Änderung.
    if let Some(pid) = new_parent_id {
        let chosen: std::collections::HashSet<&str> = ids.iter().map(|s| s.as_str()).collect();
        let mut cursor = Some(pid.to_string());
        let mut steps = 0usize;
        while let Some(cur) = cursor {
            steps += 1;
            if steps > 10_000 {
                // Sicherheitsnetz: der Baum ist akzyklisch (RESTRICT),
                // daher unerreichbar — beendet das Loop auf jeden Fall.
                return Err(AppError::InvalidInput(
                    "Verschieben abgebrochen: Unerwartete Ordner-Struktur.".into(),
                ));
            }
            if chosen.contains(cur.as_str()) {
                return Err(AppError::InvalidInput(format!(
                    "Verschieben abgelehnt: Ordner „{cur}“ kann nicht unter einen \
                     eigenen Unterordner verschoben werden."
                )));
            }
            cursor = conn
                .query_row(
                    "SELECT parent_id FROM folders WHERE id = ?1",
                    params![cur],
                    |r| r.get(0),
                )
                .optional()?
                .flatten();
        }
    }
    // Platzhalter: ?1 = new_parent_id, ?2..?n = Ordner-IDs.
    let ph: Vec<String> = (2..=ids.len() + 1).map(|i| format!("?{i}")).collect();
    let sql = format!("UPDATE folders SET parent_id = ?1 WHERE id IN ({})", ph.join(", "));
    let mut params: Vec<&dyn rusqlite::ToSql> = Vec::with_capacity(ids.len() + 1);
    params.push(&new_parent_id);
    for id in ids {
        params.push(id);
    }
    conn.execute(&sql, params.as_slice())?;
    Ok(())
}

#[tauri::command]
pub fn folders_bulk_move(
    db: tauri::State<Db>,
    ids: Vec<String>,
    new_parent_id: Option<String>,
) -> Result<(), AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    move_folders(&conn, &ids, new_parent_id.as_deref())
}

/// Liefert den Ordner-Baum als geflachte Liste (Wurzel-Ebene zuerst,
/// Eltern vor Kindern, Geschwister alphabetisch) mit Tiefe und Zählern
/// (direkt + rekursiv). Die Zähler werden bottom-up über die Vororder-
/// Liste aggregiert — keine rekursive SQL-Logik.
pub fn folder_tree(conn: &rusqlite::Connection) -> Result<Vec<FolderNode>, AppError> {
    // Alle Ordner, alphabetisch nach gefalteter Name (stabile Reihenfolge).
    let mut stmt = conn.prepare(
        "SELECT id, name, parent_id, color FROM folders ORDER BY name_fold, name",
    )?;
    let rows: Vec<(String, String, Option<String>, Option<String>)> = stmt
        .query_map([], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);

    // Direkte Zähler in einer Query.
    let mut stmt = conn.prepare(
        "SELECT folder_id, COUNT(*) FROM notes WHERE folder_id IS NOT NULL GROUP BY folder_id",
    )?;
    let direct_counts: std::collections::HashMap<String, i64> = stmt
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<Vec<_>, _>>()?
        .into_iter()
        .collect();
    drop(stmt);

    // Kinder je Parent sammeln; Wurzel-Knoten = parent_id NULL oder
    // Zeiger auf einen nicht existenten Ordner (Sicherheitsnetz).
    let ids: std::collections::HashSet<String> =
        rows.iter().map(|(id, ..)| id.clone()).collect();
    let mut children: std::collections::HashMap<
        String,
        Vec<&(String, String, Option<String>, Option<String>)>,
    > = std::collections::HashMap::new();
    let mut roots: Vec<&(String, String, Option<String>, Option<String>)> = Vec::new();
    for row in &rows {
        match &row.2 {
            Some(pid) if ids.contains(pid) => {
                children.entry(pid.clone()).or_default().push(row);
            }
            _ => roots.push(row),
        }
    }

    // Vororder-Durchlauf (Eltern vor Kindern) mit Tiefe; iterative Liste.
    let mut preorder: Vec<(usize, String, String, Option<String>, Option<String>)> = Vec::new();
    let mut stack: Vec<(usize, &(String, String, Option<String>, Option<String>))> =
        roots.iter().rev().map(|r| (0usize, *r)).collect();
    // Stack ist LIFO; damit die alphabetische Reihenfolge erhalten bleibt,
    // Wurzel-Reihe und Kinder rückwärts pushen.
    while let Some((depth, row)) = stack.pop() {
        preorder.push((
            depth,
            row.0.clone(),
            row.1.clone(),
            row.2.clone(),
            row.3.clone(),
        ));
        if let Some(kids) = children.get(&row.0) {
            for kid in kids.iter().rev() {
                stack.push((depth + 1, kid));
            }
        }
    }

    // Rekursive Zähler: umgekehrte Vororder = Kinder vor Eltern.
    let mut totals: std::collections::HashMap<String, i64> = std::collections::HashMap::new();
    let mut result: Vec<FolderNode> = Vec::with_capacity(preorder.len());
    for (depth, id, name, parent_id, color) in preorder.iter().rev() {
        let direct = *direct_counts.get(id).unwrap_or(&0);
        let mut total = direct;
        if let Some(kids) = children.get(id) {
            for kid in kids {
                total += *totals.get(&kid.0).unwrap_or(&0);
            }
        }
        totals.insert(id.clone(), total);
        result.push(FolderNode {
            id: id.clone(),
            name: name.clone(),
            parent_id: parent_id.clone(),
            depth: *depth,
            note_count: direct,
            total_count: total,
            color: color.clone(),
        });
    }
    // Wieder in Vororder bringen (Eltern vor Kindern).
    result.reverse();
    Ok(result)
}

/// Zählt Notizen ohne Ordner — der Badge für „Alle Notizen“ im Explorer:
/// er zeigt, was beim Öffnen auf der Wurzel-Ebene sichtbar ist (Spec:
/// note-folders — Navigate into folders). Interne Funktion (testbar ohne
/// tauri::State).
pub fn root_note_count(conn: &rusqlite::Connection) -> Result<i64, AppError> {
    conn.query_row(
        "SELECT COUNT(*) FROM notes WHERE folder_id IS NULL",
        [],
        |row| row.get(0),
    )
    .map_err(AppError::from)
}

#[tauri::command]
pub fn folders_list(db: tauri::State<Db>) -> Result<FolderTreeResponse, AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    let nodes = folder_tree(&conn)?;
    let root_count = root_note_count(&conn)?;
    Ok(FolderTreeResponse { nodes, root_count })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Db;

    fn test_db() -> Db {
        Db::open_in_memory().unwrap()
    }

    fn make_note(conn: &mut rusqlite::Connection, title: &str, folder_id: Option<&str>) -> String {
        let note = crate::notes::create_note(
            conn,
            crate::notes::NoteCreateInput {
                title: title.to_string(),
                body_json: serde_json::json!({
                    "type": "doc",
                    "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": title }] }]
                }),
                source_kind: None,
                tags: None,
                folder_id: None,
            },
        )
        .unwrap();
        if let Some(fid) = folder_id {
            conn.execute(
                "UPDATE notes SET folder_id = ?1 WHERE id = ?2",
                params![fid, note.id],
            )
            .unwrap();
        }
        note.id
    }

    #[test]
    fn create_and_tree_depth_and_order() {
        let db = test_db();
        let conn = db.0.lock().unwrap();
        let familie = create_folder(&conn, "Familie", None).unwrap();
        let briefe = create_folder(&conn, "Briefe", Some(&familie.id)).unwrap();
        create_folder(&conn, "Arbeit", None).unwrap();
        let tree = folder_tree(&conn).unwrap();
        // Alphabetisch unter den Wurzeln: Arbeit, Familie; Briefe hängt an Familie.
        let names: Vec<(&str, usize)> = tree.iter().map(|n| (n.name.as_str(), n.depth)).collect();
        assert_eq!(
            names,
            vec![("Arbeit", 0), ("Familie", 0), ("Briefe", 1)]
        );
        assert_eq!(tree[2].parent_id.as_deref(), Some(familie.id.as_str()));
        assert_eq!(briefe.name, "Briefe");
    }

    #[test]
    fn name_unique_per_parent_folding_case_and_umlaute() {
        let db = test_db();
        let conn = db.0.lock().unwrap();
        create_folder(&conn, "Briefe", None).unwrap();
        // Gleicher Name unter demselben Parent (Faltung: Groß-/Kleinschreibung):
        assert!(create_folder(&conn, "BRIEFE", None).is_err());
        // Umlaut-Faltung: „föhn“ und „FOHN“ kollidieren (ö → o).
        create_folder(&conn, "föhn", None).unwrap();
        assert!(create_folder(&conn, "FOHN", None).is_err());
        // Gleicher Name unter anderm Parent: erlaubt.
        let other = create_folder(&conn, "Anders", None).unwrap();
        create_folder(&conn, "briefe", Some(&other.id)).unwrap();
        // Leere Namen abgelehnt.
        assert!(create_folder(&conn, "   ", None).is_err());
        // Unbekannter Parent: Fehler.
        assert!(create_folder(&conn, "X", Some("gibts-nicht")).is_err());
    }

    #[test]
    fn rename_keeps_id_blocks_duplicates_allows_own_name() {
        let db = test_db();
        let conn = db.0.lock().unwrap();
        let a = create_folder(&conn, "A", None).unwrap();
        let b = create_folder(&conn, "B", None).unwrap();
        let renamed = rename_folder(&conn, &a.id, "Neu").unwrap();
        assert_eq!(renamed.id, a.id);
        // Eigener (gefalteter) Name ist kein Konflikt.
        rename_folder(&conn, &a.id, "NEU").unwrap();
        // Existierender Name unter demselben Parent: Konflikt.
        assert!(rename_folder(&conn, &a.id, &b.name).is_err());
        // Unbekannter Ordner: NotFound.
        assert!(rename_folder(&conn, "gibts-nicht", "X").is_err());
    }

    #[test]
    fn delete_folder_moves_notes_to_root_and_lifts_children() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        let familie = create_folder(&conn, "Familie", None).unwrap();
        let briefe = create_folder(&conn, "Briefe", Some(&familie.id)).unwrap();
        // 2 Notizen direkt in „Familie“, 1 in „Briefe“ (Unterordner).
        make_note(&mut conn, "n1", Some(&familie.id));
        make_note(&mut conn, "n2", Some(&familie.id));
        make_note(&mut conn, "n3", Some(&briefe.id));
        let result = delete_folder(&mut conn, &familie.id, false).unwrap();
        assert_eq!(result.moved_notes, 2);
        assert_eq!(result.subfolder_notes, 1);
        assert_eq!(result.lifted_folders, 1);
        // n1/n2 sind Wurzel-Notizen; n3 bleibt in „Briefe“ (das jetzt
        // ein Wurzel-Ordner ist).
        let rooted: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM notes WHERE folder_id IS NULL",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(rooted, 2);
        // „Briefe“ ist jetzt Wurzel-Ordner mit seiner Notiz.
        let tree = folder_tree(&conn).unwrap();
        let briefe_node = tree.iter().find(|n| n.name == "Briefe").unwrap();
        assert_eq!(briefe_node.parent_id, None);
        assert_eq!(briefe_node.depth, 0);
        assert_eq!(briefe_node.note_count, 1);
        // „Familie“ ist weg.
        assert!(tree.iter().all(|n| n.name != "Familie"));
    }

    #[test]
    fn delete_empty_folder_has_no_side_effects() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        let leer = create_folder(&conn, "Leer", None).unwrap();
        make_note(&mut conn, "n", None);
        let result = delete_folder(&mut conn, &leer.id, false).unwrap();
        assert_eq!(result.moved_notes, 0);
        assert_eq!(result.subfolder_notes, 0);
        assert_eq!(result.lifted_folders, 0);
        let notes: i64 = conn
            .query_row("SELECT COUNT(*) FROM notes", [], |row| row.get(0))
            .unwrap();
        assert_eq!(notes, 1, "Notizen bleiben unangetastet");
        // Unbekannter Ordner: NotFound.
        assert!(delete_folder(&mut conn, "gibts-nicht", false).is_err());
    }

    #[test]
    fn tree_counts_direct_and_recursive() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        let ober = create_folder(&conn, "Ober", None).unwrap();
        let mitte = create_folder(&conn, "Mitte", Some(&ober.id)).unwrap();
        let tief = create_folder(&conn, "Tief", Some(&mitte.id)).unwrap();
        make_note(&mut conn, "n1", Some(&ober.id));
        make_note(&mut conn, "n2", Some(&mitte.id));
        make_note(&mut conn, "n3", Some(&tief.id));
        make_note(&mut conn, "n4", None);
        let tree = folder_tree(&conn).unwrap();
        let ober_node = tree.iter().find(|n| n.name == "Ober").unwrap();
        let mitte_node = tree.iter().find(|n| n.name == "Mitte").unwrap();
        let tief_node = tree.iter().find(|n| n.name == "Tief").unwrap();
        assert_eq!((ober_node.note_count, ober_node.total_count), (1, 3));
        assert_eq!((mitte_node.note_count, mitte_node.total_count), (1, 2));
        assert_eq!((tief_node.note_count, tief_node.total_count), (1, 1));
        assert_eq!(tree.iter().map(|n| n.depth).max(), Some(2));
    }

    #[test]
    fn set_color_roundtrip_tree_and_validation() {
        let db = test_db();
        let conn = db.0.lock().unwrap();
        let a = create_folder(&conn, "A", None).unwrap();
        let b = create_folder(&conn, "B", None).unwrap();
        // Setzen: Farbe im Folder-Ergebnis und im Baum.
        let set = set_folder_color(&conn, &a.id, Some("#ff0000")).unwrap();
        assert_eq!(set.color.as_deref(), Some("#ff0000"));
        let tree = folder_tree(&conn).unwrap();
        let a_node = tree.iter().find(|n| n.name == "A").unwrap();
        assert_eq!(a_node.color.as_deref(), Some("#ff0000"));
        // Umbenennen lässt die Farbe unangetastet.
        let renamed = rename_folder(&conn, &a.id, "A2").unwrap();
        assert_eq!(renamed.color.as_deref(), Some("#ff0000"));
        // Entfernen: NULL.
        let cleared = set_folder_color(&conn, &a.id, None).unwrap();
        assert_eq!(cleared.color, None);
        let tree = folder_tree(&conn).unwrap();
        let a_node = tree.iter().find(|n| n.name == "A2").unwrap();
        assert_eq!(a_node.color, None);
        // Neu angelegte Ordner starten ohne Farbe.
        assert_eq!(b.color, None);
        // Ungültige Farben abgelehnt (Format-Check wie im Frontend-Palette-Zwang).
        assert!(set_folder_color(&conn, &a.id, Some("red")).is_err());
        assert!(set_folder_color(&conn, &a.id, Some("#gg0000")).is_err());
        assert!(set_folder_color(&conn, &a.id, Some("#ff00")).is_err());
        assert!(set_folder_color(&conn, &a.id, Some("#ff00000")).is_err());
        // Gültiges Format mit Großbuchstaben okay.
        assert!(set_folder_color(&conn, &a.id, Some("#A1B2C3")).is_ok());
        // Unbekannter Ordner: NotFound.
        assert!(set_folder_color(&conn, "gibts-nicht", Some("#ff0000")).is_err());
    }

    #[test]
    fn delete_folder_with_contents_removes_subtree() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        let ober = create_folder(&conn, "Ober", None).unwrap();
        let mitte = create_folder(&conn, "Mitte", Some(&ober.id)).unwrap();
        let tief = create_folder(&conn, "Tief", Some(&mitte.id)).unwrap();
        let ausserhalb = create_folder(&conn, "Ausserhalb", None).unwrap();
        make_note(&mut conn, "n1", Some(&ober.id));
        make_note(&mut conn, "n2", Some(&mitte.id));
        make_note(&mut conn, "n3", Some(&tief.id));
        make_note(&mut conn, "n4", Some(&ausserhalb.id));
        make_note(&mut conn, "n5", None);
        let result = delete_folder(&mut conn, &ober.id, true).unwrap();
        // Zahlen: alles rekursiv gelöscht, nichts angehoben/verschoben.
        assert_eq!(result.moved_notes, 0);
        assert_eq!(result.subfolder_notes, 2);
        assert_eq!(result.lifted_folders, 0);
        assert_eq!(result.deleted_notes, 3);
        // Ober-/Mitte-/Tief weg; „Ausserhalb“ und die Wurzel-Notizen bleiben.
        let tree = folder_tree(&conn).unwrap();
        let names: Vec<&str> = tree.iter().map(|n| n.name.as_str()).collect();
        assert_eq!(names, vec!["Ausserhalb"]);
        let notes: i64 = conn
            .query_row("SELECT COUNT(*) FROM notes", [], |row| row.get(0))
            .unwrap();
        assert_eq!(notes, 2);
        // Unbekannter Ordner: Fehler, auch in dieser Variante.
        assert!(delete_folder(&mut conn, "gibts-nicht", true).is_err());
    }

    #[test]
    fn root_note_count_ignores_filed_notes() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        let ordner = create_folder(&conn, "Ordner", None).unwrap();
        make_note(&mut conn, "n1", None);
        make_note(&mut conn, "n2", None);
        make_note(&mut conn, "n3", Some(&ordner.id));
        // Nur notizenlose Notizen zählen (Badge-Regel „was beim Öffnen
        // sichtbar ist“).
        assert_eq!(root_note_count(&conn).unwrap(), 2);
    }

    #[test]
    fn folders_bulk_delete_matches_single_recursive() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        // Zwei getrennte Bäume: A (mit Kind A1) und B (blatt).
        let a = create_folder(&conn, "A", None).unwrap();
        let a1 = create_folder(&conn, "A1", Some(&a.id)).unwrap();
        let b = create_folder(&conn, "B", None).unwrap();
        make_note(&mut conn, "n1", Some(&a.id));
        make_note(&mut conn, "n2", Some(&a1.id));
        make_note(&mut conn, "n3", Some(&b.id));
        let ids = vec![a.id.clone(), b.id.clone()];
        // Rekursive Variante: dieselben Zahlen wie einfach rekursiv
        // (3 Notizen in A+A1+B, 3 Ordner weg).
        let result = delete_folders(&mut conn, &ids, true).unwrap();
        assert_eq!(result.deleted_notes, 3);
        assert_eq!(result.moved_notes, 0);
        assert_eq!(result.lifted_folders, 0);
        let tree = folder_tree(&conn).unwrap();
        assert!(tree.is_empty());
        let notes: i64 = conn
            .query_row("SELECT COUNT(*) FROM notes", [], |row| row.get(0))
            .unwrap();
        assert_eq!(notes, 0);
    }

    #[test]
    fn folders_bulk_delete_keep_variant_and_overlap() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        let a = create_folder(&conn, "A", None).unwrap();
        let a1 = create_folder(&conn, "A1", Some(&a.id)).unwrap();
        make_note(&mut conn, "n1", Some(&a.id));
        make_note(&mut conn, "n2", Some(&a1.id));
        // Überlappende Auswahl (Eltern- + Kind-Ordner): „Inhalt behalten“
        // löscht beide, Notizen rutschen an die Wurzel — ohne Doppelzählung.
        let ids = vec![a.id.clone(), a1.id.clone()];
        let result = delete_folders(&mut conn, &ids, false).unwrap();
        assert_eq!(result.moved_notes, 2, "n1 + n2 an die Wurzel");
        assert_eq!(result.deleted_notes, 0);
        let rooted: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM notes WHERE folder_id IS NULL",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(rooted, 2);
        let tree = folder_tree(&conn).unwrap();
        assert!(tree.is_empty());
    }

    #[test]
    fn folders_bulk_delete_unknown_id_changes_nothing() {
        let db = test_db();
        let mut conn = db.0.lock().unwrap();
        let a = create_folder(&conn, "A", None).unwrap();
        make_note(&mut conn, "n1", Some(&a.id));
        let ids = vec![a.id.clone(), "gibts-nicht".into()];
        assert!(delete_folders(&mut conn, &ids, true).is_err());
        // Alles oder nichts: Ordner + Notiz sind noch da.
        let tree = folder_tree(&conn).unwrap();
        assert_eq!(tree.len(), 1);
        let notes: i64 = conn
            .query_row("SELECT COUNT(*) FROM notes", [], |row| row.get(0))
            .unwrap();
        assert_eq!(notes, 1);
        // Leere Liste: No-op.
        let empty = delete_folders(&mut conn, &[], true).unwrap();
        assert_eq!(empty.deleted_notes, 0);
    }

    #[test]
    fn move_folders_rejects_cycles_without_change() {
        let db = test_db();
        let conn = db.0.lock().unwrap();
        let a = create_folder(&conn, "A", None).unwrap();
        let a1 = create_folder(&conn, "A1", Some(&a.id)).unwrap();
        let a2 = create_folder(&conn, "A2", Some(&a1.id)).unwrap();
        // A unter seinen eigenen Unterordner A1: Zyklus → abgelehnt.
        let err = move_folders(&conn, &[a.id.clone()], Some(&a1.id)).unwrap_err();
        assert!(err.to_string().contains("eigenen Unterordner"), "{err}");
        // A2 (2 Ebenen tiefer) ebenso: Zyklus.
        assert!(move_folders(&conn, &[a.id.clone()], Some(&a2.id)).is_err());
        // Ein Ordner unter sich selbst: Zyklus.
        assert!(move_folders(&conn, &[a.id.clone()], Some(&a.id.clone())).is_err());
        // Struktur unverändert.
        let tree = folder_tree(&conn).unwrap();
        let a_node = tree.iter().find(|n| n.name == "A").unwrap();
        assert_eq!(a_node.parent_id, None);
        assert_eq!(a_node.depth, 0);
        let a1_node = tree.iter().find(|n| n.name == "A1").unwrap();
        assert_eq!(a1_node.parent_id.as_deref(), Some(a.id.as_str()));
        // Unbekannter Ordner oder unbekanntes Ziel: Fehler.
        assert!(move_folders(&conn, &["gibts-nicht".into()], None).is_err());
        assert!(move_folders(&conn, &[a.id.clone()], Some("gibts-nicht")).is_err());
        // Leere Liste: No-op.
        assert!(move_folders(&conn, &[], Some(&a1.id)).is_ok());
    }

    #[test]
    fn move_folders_reparents_and_to_root() {
        let db = test_db();
        let conn = db.0.lock().unwrap();
        let a = create_folder(&conn, "A", None).unwrap();
        let b = create_folder(&conn, "B", None).unwrap();
        let c = create_folder(&conn, "C", None).unwrap();
        // A und B unter C; C bleibt Wurzel.
        move_folders(&conn, &[a.id.clone(), b.id.clone()], Some(&c.id)).unwrap();
        let tree = folder_tree(&conn).unwrap();
        for name in ["A", "B"] {
            let node = tree.iter().find(|n| n.name == name).unwrap();
            assert_eq!(node.parent_id.as_deref(), Some(c.id.as_str()), "{name}");
            assert_eq!(node.depth, 1);
        }
        // Zurück auf die Wurzel (None).
        move_folders(&conn, &[a.id.clone()], None).unwrap();
        let tree = folder_tree(&conn).unwrap();
        let a_node = tree.iter().find(|n| n.name == "A").unwrap();
        assert_eq!(a_node.parent_id, None);
        assert_eq!(a_node.depth, 0);
    }
}