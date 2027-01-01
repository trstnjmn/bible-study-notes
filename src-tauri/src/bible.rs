//! Zugriff auf die lokal importierte Bibel-Datenbank (NWT).
//!
//! Task 7.5/7.7/7.9 brauchen Zwei Dinge aus der importierten NWT:
//! - den Vers-Text für eine Spanne (Zitat-Einfüge-Service, „Vers-Text als
//!   Zitat einfügen"),
//! - die Vers-Anzahl pro Kapitel (Vers-Raster im Referenz-Picker).
//!
//! Task 8.1 erweitert dieses Modul um die komplette Referenz-Auflösung
//! (Text + Bereiche + Kapitel-Kontext + Notiz-Referenz-Position).
//! Ohne Import liefern alle Befehle `None`/leere Ergebnisse — die App
//! bleibt funktionsfähig und zeigt die Import-Aufforderung.

use rusqlite::params;
use serde::Serialize;

use crate::books;
use crate::db::Db;
use crate::notes::{fold_text, now_rfc3339};
use crate::references::parse_with_bounds;
use crate::AppError;

/// Kern-Logik: Vers-Texte einer Spanne (inklusive) als zusammenhängenden
/// Text. Gibt `None` zurück, wenn die NWT fehlt oder die Spanne leer ist.
pub(crate) fn verse_text(
    conn: &rusqlite::Connection,
    book: u8,
    chapter: u16,
    from: u16,
    to: u16,
) -> Result<Option<String>, AppError> {
    if to < from {
        return Ok(None);
    }
    let mut stmt = conn
        .prepare(
            "SELECT text FROM bible_verses
             WHERE book = ?1 AND chapter = ?2 AND verse >= ?3 AND verse <= ?4
             ORDER BY verse",
        )
        .map_err(AppError::Db)?;
    let rows = stmt
        .query_map(
            params![book as i64, chapter as i64, from as i64, to as i64],
            |row| row.get::<_, String>(0),
        )
        .map_err(AppError::Db)?;
    let mut parts: Vec<String> = Vec::new();
    for text in rows {
        parts.push(text.map_err(AppError::Db)?);
    }
    if parts.is_empty() {
        Ok(None)
    } else {
        Ok(Some(parts.join(" ")))
    }
}

/// Kern-Logik: höchste Versnummer eines Kapitels (Vers-Obergrenze im Picker).
/// `None` = Kapitel unbekannt/leer (NWT nicht importiert).
pub(crate) fn chapter_verse_count(
    conn: &rusqlite::Connection,
    book: u8,
    chapter: u16,
) -> Result<Option<u16>, AppError> {
    let max: Option<i64> = conn
        .query_row(
            "SELECT MAX(verse) FROM bible_verses WHERE book = ?1 AND chapter = ?2",
            params![book as i64, chapter as i64],
            |row| row.get(0),
        )
        .map_err(AppError::Db)?;
    Ok(max.and_then(|m| u16::try_from(m).ok()))
}

/// Löscht ausschließlich die Bibel-Datenbank (Verse + Metadaten).
/// Notizen, Ordner, Tags und Einstellungen bleiben unangetastet.
pub(crate) fn delete_bible(conn: &rusqlite::Connection) -> Result<(), AppError> {
    let tx = conn.unchecked_transaction().map_err(AppError::Db)?;
    tx.execute("DELETE FROM bible_verses", []).map_err(AppError::Db)?;
    tx.execute("DELETE FROM bible_meta", []).map_err(AppError::Db)?;
    tx.commit().map_err(AppError::Db)?;
    Ok(())
}

/// Löscht die importierte NWT (Issue #35).
#[tauri::command]
pub fn bible_delete(db: tauri::State<Db>) -> Result<(), AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    delete_bible(&conn)
}

/// Vers-Text einer Spanne (inklusive). `None`, wenn die NWT fehlt oder die
/// Spanne keine Verse enthält — die UI zeigt dann die Import-Aufforderung
/// bzw. fügt nur die Referenz ein.
#[tauri::command]
pub fn bible_verse_text(
    db: tauri::State<Db>,
    book: u8,
    chapter: u16,
    from: u16,
    to: u16,
) -> Result<Option<String>, AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    verse_text(&conn, book, chapter, from, to)
}

/// Vers-Anzahl eines Kapitels (für das Vers-Raster im Picker).
/// `None` = NWT nicht importiert oder Kapitel leer.
#[tauri::command]
pub fn bible_chapter_verse_count(
    db: tauri::State<Db>,
    book: u8,
    chapter: u16,
) -> Result<Option<u16>, AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    chapter_verse_count(&conn, book, chapter)
}

// ---------------------------------------------------------------------------
// Task 8: Kapitel-Liste, Suche und Lese-Position
// ---------------------------------------------------------------------------

/// Ein Vers eines Kapitels (Kapitel-Leser und Kapitel-Grid).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterVerse {
    pub verse: u16,
    pub text: String,
}

/// Kern-Logik: alle Verse eines Kapitels in Vers-Reihenfolge. `None`, wenn
/// das Kapitel keine Verse enthält (NWT fehlt) — der Leser zeigt dann die
/// Import-Aufforderung statt eines leeren Texts.
pub(crate) fn chapter_verses(
    conn: &rusqlite::Connection,
    book: u8,
    chapter: u16,
) -> Result<Option<Vec<ChapterVerse>>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT verse, text FROM bible_verses WHERE book = ?1 AND chapter = ?2 ORDER BY verse",
    )?;
    let rows = stmt
        .query_map(params![book, chapter], |row| {
            Ok(ChapterVerse {
                verse: row.get(0)?,
                text: row.get(1)?,
            })
        })?
        .collect::<Result<Vec<_>, rusqlite::Error>>()?;
    Ok(if rows.is_empty() { None } else { Some(rows) })
}

/// Alle Verse eines Kapitels (Kapitel-Leser). `None` = Kapitel leer/NWT fehlt.
#[tauri::command]
pub fn bible_chapter_verses(
    db: tauri::State<Db>,
    book: u8,
    chapter: u16,
) -> Result<Option<Vec<ChapterVerse>>, AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    chapter_verses(&conn, book, chapter)
}

/// Ein Suchtreffer (Schlüsselwort-Suche): Vers-Stelle + Snippet mit
/// Highlight-Spannen (Zeichenindizes im Snippet).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub book: u8,
    pub book_name: String,
    pub chapter: u16,
    pub verse: u16,
    pub snippet: String,
    /// [von, bis) Zeichen-Spannen im Snippet (nicht überlappend, sortiert).
    pub highlights: Vec<(usize, usize)>,
}

/// Ergebnis der Bibel-Suche. `kind` steuert die UI:
/// - `"reference"`: gültige Referenz → Kapitel öffnen, Vers fokussieren
///   (`from`/`to` = erstes Vers-Segment; `None` bei Kapitel-only).
/// - `"keyword"`: Schlüsselwort-Treffer in kanonischer Reihenfolge.
/// - `"none"`: nichts gefunden → Leerzustand.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub kind: &'static str,
    pub book: Option<u8>,
    pub book_name: Option<String>,
    pub chapter: Option<u16>,
    pub from: Option<u16>,
    pub to: Option<u16>,
    pub hits: Vec<SearchHit>,
}

fn no_result() -> SearchResult {
    SearchResult {
        kind: "none",
        book: None,
        book_name: None,
        chapter: None,
        from: None,
        to: None,
        hits: Vec::new(),
    }
}

/// Escaped LIKE-Metazeichen (`\`, `%`, `_`) für Suchbegriffe.
fn escape_like(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        if matches!(c, '\\' | '%' | '_') {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

/// Faltet pro Zeichen wie `notes::fold_text` und markiert für jedes
/// gefaltete Zeichen den **Zeichen**-Index (nicht Byte-Offset!) des
/// Original-Texts — Grundlage für Snippet-Hervorhebungen, die auf ein
/// `Vec<char>` gemappt werden. Bei Umlauten (2 Byte in UTF-8) lagen
/// Byte-Offsets neben dem Ziel und konnten die App abbrechen (#23).
pub(crate) fn fold_with_map(text: &str) -> (String, Vec<usize>) {
    use unicode_normalization::UnicodeNormalization;
    let mut folded = String::new();
    let mut map: Vec<usize> = Vec::new();
    for (ci, c) in text.chars().enumerate() {
        let expanded: Vec<char> = match c {
            'ß' | 'ẞ' => vec!['s', 's'],
            _ => vec![c],
        };
        for e in expanded {
            for f in e.to_lowercase().nfd() {
                if matches!(f, '\u{0300}'..='\u{036f}') {
                    continue; // Kombinationszeichen fallen weg.
                }
                folded.push(f);
                map.push(ci);
            }
        }
    }
    (folded, map)
}

/// Baut ein ~120-Zeichen-Snippet um den ersten Treffer (gefaltet) und mappt
/// alle Treffer im Fenster auf Zeichen-Spannen des Original-Snippets.
/// `needles_folded` sind die bereits gefalteten Suchbegriffe (ein oder mehrere
/// Wörter einer Stichwortsuche).
pub(crate) fn build_snippet(
    text: &str,
    needles_folded: &[String],
) -> Option<(String, Vec<(usize, usize)>)> {
    let needles: Vec<Vec<char>> = needles_folded
        .iter()
        .map(|s| s.chars().collect())
        .filter(|v: &Vec<char>| !v.is_empty())
        .collect();
    if needles.is_empty() {
        return None;
    }
    let (folded, map) = fold_with_map(text);
    let folded_chars: Vec<char> = folded.chars().collect();
    let n = folded_chars.len();
    // Alle nicht überlappenden Treffer aller Begriffe sammeln.
    let mut occurrences: Vec<(usize, usize)> = Vec::new();
    let mut max_len = 0usize;
    for needle in &needles {
        let m = needle.len();
        max_len = max_len.max(m);
        if m == 0 || n < m {
            continue;
        }
        let mut i = 0;
        while i + m <= n {
            if folded_chars[i..i + m] == needle[..] {
                occurrences.push((i, m));
                i += m;
            } else {
                i += 1;
            }
        }
    }
    occurrences.sort_by_key(|&(start, _)| start);
    occurrences.dedup();
    let first = occurrences.first()?.0;
    const BEFORE: usize = 40;
    const AFTER: usize = 80;
    let ws = first.saturating_sub(BEFORE);
    let we = (first + max_len + AFTER).min(n);
    let prefix = ws > 0;
    let suffix = we < n;
    let text_chars: Vec<char> = text.chars().collect();
    let orig_start = map.get(ws).copied().unwrap_or(0).min(text_chars.len());
    let orig_end = map
        .get(we)
        .copied()
        .unwrap_or(text_chars.len())
        .max(orig_start)
        .min(text_chars.len());
    let mut snippet = String::new();
    if prefix {
        snippet.push('…');
    }
    snippet.extend(text_chars[orig_start..orig_end].iter());
    if suffix {
        snippet.push('…');
    }
    let shift = usize::from(prefix);
    let snippet_chars = snippet.chars().count();
    let highlights: Vec<(usize, usize)> = occurrences
        .iter()
        .filter(|&&(o, m)| o >= ws && o + m <= we)
        .filter_map(|&(o, m)| {
            let a = map.get(o).copied()?;
            let b = map.get(o + m - 1).copied()? + 1;
            let start = a.checked_sub(orig_start)?.saturating_add(shift);
            let end = b.checked_sub(orig_start)?.saturating_add(shift);
            (start <= end && end <= snippet_chars).then_some((start, end))
        })
        .collect();
    Some((snippet, highlights))
}

/// Maximale Trefferzahl der Schlüsselwort-Suche (Spec: „reasonable limit").
const SEARCH_LIMIT: i64 = 50;
/// Obergrenze für die Suchanfrage (schützt vor extremen Eingaben, #23).
const MAX_QUERY_CHARS: usize = 200;

/// Kern-Logik der Bibel-Suche: erst Referenz-Check (Parse mit NWT-Vers-
/// Grenzen gegen den ganzen Query), dann gefaltete Schlüsselwort-Suche.
pub(crate) fn search_core(
    conn: &rusqlite::Connection,
    query: &str,
) -> Result<SearchResult, AppError> {
    let q = query.trim();
    if q.is_empty() || q.chars().count() > MAX_QUERY_CHARS {
        return Ok(no_result());
    }
    // 1) Reference-first: die komplette Abfrage mit Vers-Grenzen der
    //    importierten NWT parsen. Nur wenn GENAU eine Referenz den ganzen
    //    Query ausfüllt, gilt die Abfrage als Referenz.
    let bounds = |book: u8, chapter: u16| -> Option<u16> {
        chapter_verse_count(conn, book, chapter).ok().flatten()
    };
    let parsed = parse_with_bounds(q, &bounds);
    if parsed.references.len() == 1 {
        let r = &parsed.references[0];
        let before = &q[..r.span.0];
        let after = &q[r.span.1..];
        if before.trim().is_empty() && after.trim().is_empty() {
            let (from, to) = match &r.body.verse_segments {
                Some(segs) if !segs.is_empty() => (Some(segs[0].0), Some(segs[0].1)),
                _ => (None, None),
            };
            return Ok(SearchResult {
                kind: "reference",
                book: Some(r.book),
                book_name: Some(r.name.clone()),
                chapter: Some(r.body.chapter),
                from,
                to,
                hits: Vec::new(),
            });
        }
    }
    // 2) Schlüsselwort-Suche im gefalteten Text (Groß-/Kleinschreibung,
    //    Diakritika und ß/ss egal). Mehrere Wörter werden als AND verknüpft,
    //    damit Stichwörter auch bei Wortstellung/Zeichensetzung gefunden
    //    werden; genaue Wortfolge wird vorgezogen (#23).
    let normalized = q.split_whitespace().collect::<Vec<_>>().join(" ");
    let needle = fold_text(&normalized);
    let tokens: Vec<String> = needle
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();
    if tokens.is_empty() {
        return Ok(no_result());
    }
    let mut sql = String::from(
        "SELECT book, chapter, verse, text FROM bible_verses WHERE ",
    );
    let mut like_params: Vec<String> = Vec::new();
    for (i, token) in tokens.iter().enumerate() {
        if i > 0 {
            sql.push_str(" AND ");
        }
        sql.push_str(&format!("text_fold LIKE ?{} ESCAPE '\\'", i + 1));
        like_params.push(format!("%{}%", escape_like(token)));
    }
    if tokens.len() > 1 {
        sql.push_str(&format!(
            " ORDER BY CASE WHEN text_fold LIKE ?{} ESCAPE '\\' THEN 0 ELSE 1 END, book, chapter, verse LIMIT ?{}",
            like_params.len() + 1,
            like_params.len() + 2,
        ));
        like_params.push(format!("%{}%", escape_like(&needle)));
    } else {
        sql.push_str(&format!(
            " ORDER BY book, chapter, verse LIMIT ?{}",
            like_params.len() + 1,
        ));
    }
    like_params.push(SEARCH_LIMIT.to_string());
    let mut stmt = conn.prepare(&sql)?;
    let param_refs: Vec<&dyn rusqlite::ToSql> =
        like_params.iter().map(|p| p as &dyn rusqlite::ToSql).collect();
    let rows = stmt.query_map(param_refs.as_slice(), |row| {
        Ok((
            row.get::<_, u8>(0)?,
            row.get::<_, u16>(1)?,
            row.get::<_, u16>(2)?,
            row.get::<_, String>(3)?,
        ))
    })?;
    let mut hits = Vec::new();
    for row in rows {
        let (book, chapter, verse, text) = row?;
        // Ohne Treffer im Original-Text (z. B. gefaltete Sonderfälle) still
        // überspringen — LIKE ist eine Vorfilterung.
        let Some((snippet, highlights)) = build_snippet(&text, &tokens) else {
            continue;
        };
        let book_name = books::book(book)
            .map(|b| b.name.to_string())
            .unwrap_or_default();
        hits.push(SearchHit {
            book,
            book_name,
            chapter,
            verse,
            snippet,
            highlights,
        });
    }
    if hits.is_empty() {
        return Ok(no_result());
    }
    Ok(SearchResult {
        kind: "keyword",
        book: None,
        book_name: None,
        chapter: None,
        from: None,
        to: None,
        hits,
    })
}

/// Lokale Suche in der importierten NWT (ohne Netzwerk).
#[tauri::command]
pub fn bible_search(
    db: tauri::State<Db>,
    query: String,
) -> Result<SearchResult, AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    search_core(&conn, &query)
}

/// Persistierte Lese-Position („Weiterlesen"-Karte der Bibel-Übersicht).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadingState {
    pub book: u8,
    pub chapter: u16,
    pub verse: u16,
}

/// Kern-Logik: gespeicherte Lese-Position laden und validieren.
/// `None`, wenn nichts gespeichert ist oder die Position nach einem
/// NWT-Austausch nicht mehr gilt (Buch/Kapitel/Verse außerhalb) — die UI
/// versteckt dann die „Weiterlesen"-Karte statt ins Leere zu verweisen.
pub(crate) fn load_reading_state(
    conn: &rusqlite::Connection,
) -> Result<Option<ReadingState>, AppError> {
    let row: Option<(Option<i64>, Option<i64>, Option<i64>)> = conn
        .query_row(
            "SELECT book, chapter, verse FROM reading_state WHERE id = 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .ok();
    let Some((Some(book), Some(chapter), Some(verse))) = row else {
        return Ok(None);
    };
    // Katalog-Grenzen: Buch 1–66, Kapitel im Katalog des Buchs.
    let Ok(book_u8) = u8::try_from(book) else {
        return Ok(None);
    };
    if book < 1 || book > 66 {
        return Ok(None);
    }
    let Some(catalog) = books::book(book_u8) else {
        return Ok(None);
    };
    if chapter < 1 || chapter > i64::from(catalog.chapters) || verse < 1 {
        return Ok(None);
    }
    let chapter_u16 = chapter as u16;
    let max_verse: Option<i64> = {
        let mut stmt = conn.prepare(
            "SELECT MAX(verse) FROM bible_verses WHERE book = ?1 AND chapter = ?2",
        )?;
        stmt.query_row(params![book_u8, chapter_u16], |r| r.get(0))?
    };
    match max_verse {
        // Kapitel leer: NWT fehlt oder wurde ersetzt — Karte verbergen.
        None => Ok(None),
        Some(m) if verse <= m => Ok(Some(ReadingState {
            book: book_u8,
            chapter: chapter_u16,
            verse: verse as u16,
        })),
        // Vers jenseits der (neuen) Kapitel-Grenze: ignorieren.
        Some(_) => Ok(None),
    }
}

/// Kern-Logik: Lese-Position speichern (UPSERT, id=1). Buch/Kapitel werden
/// gegen den Katalog geprüft; der Vers wird beim Laden gegen die NWT validiert.
pub(crate) fn save_reading_state(
    conn: &rusqlite::Connection,
    book: u8,
    chapter: u16,
    verse: u16,
) -> Result<(), AppError> {
    let Some(catalog) = books::book(book) else {
        return Err(AppError::InvalidInput(
            "Unbekanntes Buch — Position nicht gespeichert".into(),
        ));
    };
    if chapter < 1 || chapter > catalog.chapters {
        return Err(AppError::InvalidInput(
            "Kapitel außerhalb des Buchs — Position nicht gespeichert".into(),
        ));
    }
    if verse < 1 {
        return Err(AppError::InvalidInput(
            "Ungültiger Vers — Position nicht gespeichert".into(),
        ));
    }
    conn.execute(
        "INSERT INTO reading_state (id, book, chapter, verse, updated_at)
         VALUES (1, ?1, ?2, ?3, ?4)
         ON CONFLICT(id) DO UPDATE SET
           book = excluded.book,
           chapter = excluded.chapter,
           verse = excluded.verse,
           updated_at = excluded.updated_at",
        params![book, chapter, verse, now_rfc3339()],
    )?;
    Ok(())
}

/// Gespeicherte Lese-Position laden („Weiterlesen"). `None` = nichts
/// gespeichert oder Position nach NWT-Austausch ungültig.
#[tauri::command]
pub fn reading_state_get(
    db: tauri::State<Db>,
) -> Result<Option<ReadingState>, AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    load_reading_state(&conn)
}

/// Lese-Position speichern (beim Öffnen eines Kapitels im Leser).
#[tauri::command]
pub fn reading_state_set(
    db: tauri::State<Db>,
    book: u8,
    chapter: u16,
    verse: u16,
) -> Result<(), AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    save_reading_state(&conn, book, chapter, verse)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Db;

    fn test_db() -> Db {
        static COUNTER: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let n = COUNTER.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let dir = std::env::temp_dir().join(format!("bnotes-bible-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("test-{n}.db"));
        let _ = std::fs::remove_file(&path);
        Db::open(&path).unwrap()
    }

    fn seed_verses(db: &Db) {
        let conn = db.0.lock().unwrap();
        conn.execute(
            "INSERT INTO bible_verses (book, chapter, verse, text, text_fold) VALUES
             (19, 37, 10, 'Noch eine kleine Weile, und der Gottlose ist nicht mehr.', 'noch eine kleine weile'),
             (19, 37, 11, 'Er wird begraben werden.', 'er wird begraben werden'),
             (19, 37, 12, 'Und der Gottlose wird auferstehen am Ende.', 'und der Gottlose wird auferstehen')",
            [],
        )
        .unwrap();
    }

    #[test]
    fn vers_text_einfach_und_spanne() {
        let db = test_db();
        seed_verses(&db);
        let conn = db.0.lock().unwrap();
        let t = verse_text(&conn, 19, 37, 11, 11).unwrap();
        assert_eq!(t.as_deref(), Some("Er wird begraben werden."));
        let t = verse_text(&conn, 19, 37, 10, 12).unwrap();
        assert_eq!(
            t.as_deref(),
            Some("Noch eine kleine Weile, und der Gottlose ist nicht mehr. Er wird begraben werden. Und der Gottlose wird auferstehen am Ende.")
        );
    }

    #[test]
    fn vers_text_fehlend_oder_leer() {
        let db = test_db();
        {
            let conn = db.0.lock().unwrap();
            // Ohne Import: kein Vers.
            assert_eq!(verse_text(&conn, 19, 37, 10, 12).unwrap(), None);
        }
        // Lock wieder freigeben: seed_verses sperrt selbst (kein reentrant).
        seed_verses(&db);
        let conn = db.0.lock().unwrap();
        // Spanne außerhalb: leer.
        assert_eq!(verse_text(&conn, 19, 37, 20, 25).unwrap(), None);
        // Umgekehrte Spanne: ungültig.
        assert_eq!(verse_text(&conn, 19, 37, 12, 10).unwrap(), None);
        // Anderes Buch: leer.
        assert_eq!(verse_text(&conn, 1, 1, 1, 5).unwrap(), None);
    }

    #[test]
    fn vers_anzahl_pro_kapitel() {
        let db = test_db();
        seed_verses(&db);
        let conn = db.0.lock().unwrap();
        assert_eq!(chapter_verse_count(&conn, 19, 37).unwrap(), Some(12));
        assert_eq!(chapter_verse_count(&conn, 19, 38).unwrap(), None);
        assert_eq!(chapter_verse_count(&conn, 20, 1).unwrap(), None);
    }

    // --- Task 8: Kapitel-Liste, Suche, Lese-Position -----------------------

    /// Vers-Zeilen mit realistischer Faltung (ß→ss, Kleinschreibung, NFD).
    fn seed_real_verses(db: &Db) {
        let rows = [
            (19u8, 37u16, 10u16, "Noch eine kleine Weile, und der Gottlose ist nicht mehr."),
            (19, 37, 11, "Er wird begraben werden."),
            (19, 37, 12, "Und der Gottlose wird auferstehen."),
            (43, 5, 3, "Seele, Geist und Kraft — das Floß trägt."),
        ];
        let conn = db.0.lock().unwrap();
        for (book, chapter, verse, text) in rows {
            let fold = crate::notes::fold_text(text);
            conn.execute(
                "INSERT INTO bible_verses (book, chapter, verse, text, text_fold) VALUES (?1, ?2, ?3, ?4, ?5)",
                rusqlite::params![book, chapter, verse, text, fold],
            )
            .unwrap();
        }
    }

    #[test]
    fn kapitel_verse_liste() {
        let db = test_db();
        seed_real_verses(&db);
        let conn = db.0.lock().unwrap();
        let verses = chapter_verses(&conn, 19, 37).unwrap().unwrap();
        assert_eq!(verses.len(), 3);
        assert_eq!(verses[0].verse, 10);
        assert_eq!(verses[2].text, "Und der Gottlose wird auferstehen.");
        // Leeres Kapitel / fehlende NWT: None.
        assert_eq!(chapter_verses(&conn, 19, 38).unwrap(), None);
        assert_eq!(chapter_verses(&conn, 1, 1).unwrap(), None);
    }

    #[test]
    fn suche_gueltige_referenz() {
        let db = test_db();
        seed_real_verses(&db);
        let conn = db.0.lock().unwrap();
        // Vollständige Referenz mit Vers-Segment.
        let r = search_core(&conn, "Psalm 37:10").unwrap();
        assert_eq!(r.kind, "reference");
        assert_eq!(r.book, Some(19));
        assert_eq!(r.chapter, Some(37));
        assert_eq!((r.from, r.to), (Some(10), Some(10)));
        // Kapitel-only: ohne Vers-Fokus.
        let r = search_core(&conn, "Psalm 37").unwrap();
        assert_eq!(r.kind, "reference");
        assert_eq!((r.from, r.to), (None, None));
        // Bereich: erstes Segment zählt für den Fokus.
        let r = search_core(&conn, "Ps 37:10-12").unwrap();
        assert_eq!(r.kind, "reference");
        assert_eq!((r.from, r.to), (Some(10), Some(12)));
        // Umkreisender Text → keine Referenz-Deutung (Schlüsselwort-Pfad).
        let r = search_core(&conn, "lies Psalm 37:10 bitte").unwrap();
        assert_ne!(r.kind, "reference");
        // Vers außerhalb der importierten NWT → abgelehnt.
        let r = search_core(&conn, "Psalm 37:99").unwrap();
        assert_ne!(r.kind, "reference");
    }

    #[test]
    fn suche_schluesselwoerter_gefaltet_und_sortiert() {
        let db = test_db();
        seed_real_verses(&db);
        let conn = db.0.lock().unwrap();
        // Kleinschreibung findet Großschreibung; ß findet „ss" und umgekehrt.
        let r = search_core(&conn, "gottlose").unwrap();
        assert_eq!(r.kind, "keyword");
        assert_eq!(r.hits.len(), 2); // Psalm 37:10 und 37:12
        let r = search_core(&conn, "floss").unwrap();
        assert_eq!(r.kind, "keyword");
        assert_eq!(r.hits.len(), 1);
        assert_eq!(r.hits[0].book, 43);
        let r = search_core(&conn, "SS").unwrap();
        assert!(r.hits.iter().any(|h| h.book == 43));
        // Kanonische Reihenfolge: Buch 19 vor Buch 43.
        let r = search_core(&conn, "werden").unwrap();
        assert!(r.hits.windows(2).all(|w| (w[0].book, w[0].chapter, w[0].verse) < (w[1].book, w[1].chapter, w[1].verse)));
        // Snippet + Highlight-Spannen zeigen den Treffer.
        let r = search_core(&conn, "begraben").unwrap();
        let hit = &r.hits[0];
        assert!(hit.snippet.contains("begraben"));
        let (a, b) = hit.highlights[0];
        assert_eq!(&hit.snippet[a..b], "begraben");
        // Kein Treffer → none.
        let r = search_core(&conn, "Elefanten").unwrap();
        assert_eq!(r.kind, "none");
        assert!(r.hits.is_empty());
        // LIKE-Metazeichen werden ge escaped, nicht als Wildcard gedeutet.
        let r = search_core(&conn, "100%").unwrap();
        assert_eq!(r.kind, "none");
    }

    #[test]
    fn suche_mit_umlauten_kein_panic_und_korrektes_highlight() {
        let db = test_db();
        {
            let conn = db.0.lock().unwrap();
            let text = format!(
                "Für die örtliche Gemeinde {} Gott ist über allen und allen Völkern auf der ganzen Erde, heute und für immer.",
                "für ".repeat(30)
            );
            let fold = crate::notes::fold_text(&text);
            conn.execute(
                "INSERT INTO bible_verses (book, chapter, verse, text, text_fold) VALUES (?1, ?2, ?3, ?4, ?5)",
                rusqlite::params![19u8, 37u16, 10u16, text, fold],
            )
            .unwrap();
        }
        let conn = db.0.lock().unwrap();
        let r = search_core(&conn, "Gott").unwrap();
        assert_eq!(r.kind, "keyword");
        assert_eq!(r.hits.len(), 1);
        let hit = &r.hits[0];
        assert!(hit.snippet.contains("Gott"));
        // Highlights sind Zeichen-Indizes (passend zur JS-`slice`-Ansicht);
        // im Rust-Test für den UTF-8-Vergleich in Byte-Offsets umrechnen.
        let bytes: Vec<usize> = hit
            .snippet
            .char_indices()
            .map(|(i, _)| i)
            .chain(std::iter::once(hit.snippet.len()))
            .collect();
        assert!(hit
            .highlights
            .iter()
            .any(|&(a, b)| &hit.snippet[bytes[a]..bytes[b]] == "Gott"));
    }

    #[test]
    fn suche_mehrere_stichwoerter_and_und_zeichensetzung() {
        let db = test_db();
        {
            let conn = db.0.lock().unwrap();
            let rows = [
                (19u8, 37u16, 10u16, "Gott liebt die Gemeinde."),
                (19, 37, 11, "Die Gemeinde lobt Gott."),
                (19, 37, 12, "Gott ist gerecht."),
            ];
            for (book, chapter, verse, text) in rows {
                let fold = crate::notes::fold_text(text);
                conn.execute(
                    "INSERT INTO bible_verses (book, chapter, verse, text, text_fold) VALUES (?1, ?2, ?3, ?4, ?5)",
                    rusqlite::params![book, chapter, verse, text, fold],
                )
                .unwrap();
            }
        }
        let conn = db.0.lock().unwrap();
        // Wortstellung egal, beide Wörter müssen vorkommen; Satzeichen
        // zwischen den Wörtern darf die Suche nicht verhindern.
        let r = search_core(&conn, "Gott, Gemeinde!").unwrap();
        assert_eq!(r.kind, "keyword");
        assert_eq!(r.hits.len(), 2);
        // Genaue Wortfolge zuerst.
        assert_eq!(r.hits[0].verse, 10);
        assert_eq!(r.hits[1].verse, 11);
        // Beide Begriffe werden hervorgehoben.
        assert!(r.hits[0].highlights.len() >= 2);
    }

    #[test]
    fn suche_lange_eingaben_kein_panic() {
        let db = test_db();
        seed_real_verses(&db);
        let conn = db.0.lock().unwrap();
        for q in [
            "Psalm 9999999999999999999999999999999999999999:1",
            "Psalm 37:9999999999999999999999999999999999999999",
            &"ä".repeat(5000),
            "%",
            "_",
            "\\",
            "   ",
        ] {
            let _ = search_core(&conn, q).unwrap();
        }
    }

    #[test]
    fn suche_ohne_nwt_leer() {
        let db = test_db();
        let conn = db.0.lock().unwrap();
        // Ohne Import liefert die Schlüsselwort-Suche nichts (die UI zeigt
        // stattdessen die Import-Aufforderung).
        let r = search_core(&conn, "Gott").unwrap();
        assert_eq!(r.kind, "none");
    }

    #[test]
    fn lese_position_round_trip_und_validierung() {
        let db = test_db();
        seed_real_verses(&db);
        {
            let conn = db.0.lock().unwrap();
            // Vorher nichts gespeichert.
            assert_eq!(load_reading_state(&conn).unwrap(), None);
            save_reading_state(&conn, 19, 37, 11).unwrap();
        }
        {
            let conn = db.0.lock().unwrap();
            let s = load_reading_state(&conn).unwrap().unwrap();
            assert_eq!((s.book, s.chapter, s.verse), (19, 37, 11));
            // UPSERT überschreibt.
            save_reading_state(&conn, 43, 5, 3).unwrap();
            let s = load_reading_state(&conn).unwrap().unwrap();
            assert_eq!((s.book, s.chapter, s.verse), (43, 5, 3));
        }
        // Ungültige Eingaben werden abgelehnt.
        let conn = db.0.lock().unwrap();
        assert!(save_reading_state(&conn, 0, 1, 1).is_err());
        assert!(save_reading_state(&conn, 67, 1, 1).is_err());
        assert!(save_reading_state(&conn, 19, 151, 1).is_err()); // Psalm hat 150
        assert!(save_reading_state(&conn, 43, 22, 1).is_err()); // Johannes hat 21
    }

    #[test]
    fn lese_position_nach_nwt_austausch_ungueltig() {
        let db = test_db();
        seed_real_verses(&db);
        {
            let conn = db.0.lock().unwrap();
            save_reading_state(&conn, 19, 37, 11).unwrap();
            assert!(load_reading_state(&conn).unwrap().is_some());
        }
        {
            let conn = db.0.lock().unwrap();
            // NWT-Austausch: Kapitel 37 hat jetzt nur noch Vers 10.
            conn.execute(
                "DELETE FROM bible_verses WHERE book=19 AND chapter=37 AND verse>10",
                [],
            )
            .unwrap();
            // Gespeicherter Vers 11 existiert nicht mehr → Position ignorieren.
            assert!(load_reading_state(&conn).unwrap().is_none());
        }
        {
            let conn = db.0.lock().unwrap();
            // Kapitel komplett leer → ebenfalls none („Weiterlesen" versteckt).
            conn.execute("DELETE FROM bible_verses WHERE book=19 AND chapter=37", [])
                .unwrap();
            assert!(load_reading_state(&conn).unwrap().is_none());
        }
    }

    #[test]
    fn delete_bible_leert_nur_bibel_tabellen() {
        let db = test_db();
        seed_verses(&db);
        {
            let conn = db.0.lock().unwrap();
            conn.execute(
                "INSERT INTO bible_meta (key, value) VALUES ('imported_at', '2026-04-04T08:00:00Z')",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO notes (id, title, body_json, body_text, body_text_fold, source_kind, created_at, updated_at)
                 VALUES ('n1', 'Notiz', '{\"type\":\"doc\"}', 'Notiz', 'notiz', 'manual', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
                [],
            )
            .unwrap();
            delete_bible(&conn).unwrap();
            let verses: i64 = conn
                .query_row("SELECT COUNT(*) FROM bible_verses", [], |r| r.get(0))
                .unwrap();
            let meta: i64 = conn
                .query_row("SELECT COUNT(*) FROM bible_meta", [], |r| r.get(0))
                .unwrap();
            let notes: i64 = conn
                .query_row("SELECT COUNT(*) FROM notes", [], |r| r.get(0))
                .unwrap();
            assert_eq!(verses, 0);
            assert_eq!(meta, 0);
            assert_eq!(notes, 1);
            let status = crate::status::app_status_for(&conn).unwrap();
            assert!(!status.has_bible);
            assert_eq!(status.bible_imported_at, None);
            assert_eq!(status.note_count, 1);
        }
    }
}
