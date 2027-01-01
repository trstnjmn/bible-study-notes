//! Typisierte Einstellungs-Registry (Spec: settings).
//!
//! Jede Einstellung hat einen dokumentierten Default, einen Validierer und
//! einen Klarnamen. Ungültige oder beschädigte gespeicherte Werte fallen auf
//! den Default zurück, statt die App zu crashen. Neue Einstellungen werden
//! hier registriert und sind damit sofort in `settings_get`/`settings_set`
//! verfügbar.

use std::collections::BTreeMap;

use rusqlite::params;
use serde_json::{Map, Value};

use crate::db::Db;
use crate::AppError;

/// Validierer: prüft und normalisiert einen Wert; gibt den zu speichernden
/// String zurück oder einen Fehler.
type Validator = Box<dyn Fn(&str) -> Result<String, AppError>>;

/// Eine registrierte Einstellung.
struct SettingSpec {
    /// Default in der internen (JSON-)Form.
    default: &'static str,
    validate: Validator,
}

/// Registry der bekannten Einstellungen. Schlüssel stabil, Anzahl = 23.
fn registry() -> BTreeMap<&'static str, SettingSpec> {
    let mut m: BTreeMap<&'static str, SettingSpec> = BTreeMap::new();
    m.insert(
        "themeMode",
        SettingSpec {
            default: "\"system\"",
            validate: one_of(&["system", "light", "dark"], "Design-Modus"),
        },
    );
    m.insert(
        "colorScheme",
        SettingSpec {
            default: "\"klassisch_gruen\"",
            validate: one_of(
                &[
                    "klassisch_gruen",
                    "klassisch_blau",
                    "klassisch_rot",
                    "klassisch_gold",
                    "klassisch_violett",
                    "klassisch_anthrazit",
                    "custom",
                ],
                "Farbschema",
            ),
        },
    );
    m.insert(
        "customAccent",
        SettingSpec {
            default: "null",
            validate: Box::new(|v: &str| {
                let s = v.trim().trim_matches('"');
                if s == "null" || s.is_empty() {
                    return Ok("null".to_string());
                }
                // Erwartet "#rrggbb" oder "#rrggbbaa".
                let body = s.strip_prefix('#').ok_or_else(|| {
                    AppError::InvalidInput("Farbe erwartet hexadezimal #rrggbb.".into())
                })?;
                if (body.len() == 6 || body.len() == 8)
                    && body.chars().all(|c| c.is_ascii_hexdigit())
                {
                    Ok(format!("\"#{}\"", body.to_ascii_lowercase()))
                } else {
                    Err(AppError::InvalidInput(
                        "Farbe erwartet hexadezimal #rrggbb.".into(),
                    ))
                }
            }),
        },
    );
    m.insert(
        "fontSize",
        SettingSpec {
            default: "16",
            validate: Box::new(|v: &str| {
                let n: i32 = v
                    .parse()
                    .map_err(|_| AppError::InvalidInput("Schriftgröße erwartet Zahl.".into()))?;
                // Spec: kompakter Text nie unter 16 px; Bereich 14–28.
                if !(14..=28).contains(&n) {
                    return Err(AppError::InvalidInput(
                        "Schriftgröße muss zwischen 14 und 28 liegen.".into(),
                    ));
                }
                Ok(n.to_string())
            }),
        },
    );
    m.insert(
        "fontFamily",
        SettingSpec {
            default: "\"system\"",
            validate: one_of(&["system", "sans", "serif"], "Schriftfamilie"),
        },
    );
    m.insert(
        "lineSpacing",
        SettingSpec {
            default: "\"normal\"",
            validate: one_of(&["eng", "normal", "weit"], "Zeilenabstand"),
        },
    );
    m.insert(
        "readerOpenIn",
        SettingSpec {
            default: "\"auto\"",
            validate: one_of(&["auto", "sidebar", "popup", "topsheet"], "Öffnen in"),
        },
    );
    m.insert(
        "readerSidebarWidth",
        SettingSpec {
            default: "312",
            validate: Box::new(|v: &str| {
                let n: i32 = v
                    .parse()
                    .map_err(|_| {
                        AppError::InvalidInput("Seitenleisten-Breite erwartet Zahl.".into())
                    })?;
                // Begrenzt (Spec: bounded sidebar width); Sliderbereich 240–480.
                if !(240..=480).contains(&n) {
                    return Err(AppError::InvalidInput(
                        "Seitenleisten-Breite muss zwischen 240 und 480 liegen.".into(),
                    ));
                }
                Ok(n.to_string())
            }),
        },
    );
    m.insert(
        "highlightReferences",
        SettingSpec {
            default: "true",
            validate: Box::new(boolean),
        },
    );
    m.insert(
        "directOnUniqueMatch",
        SettingSpec {
            default: "true",
            validate: Box::new(boolean),
        },
    );
    m.insert(
        "insertDefault",
        SettingSpec {
            default: "\"reference\"",
            validate: one_of(
                &["reference", "reference_quote", "ask"],
                "Standard beim Einfügen",
            ),
        },
    );
    m.insert(
        "insertSuffix",
        SettingSpec {
            default: "\" \"",
            validate: Box::new(|v: &str| {
                // Gespeicherte Werte kommen JSON-kodiert (mit Anführungszeichen),
                // IPC-/Backup-Werte als roher String — beides akzeptieren,
                // Leerzeichen bleiben erhalten.
                let s = if v.starts_with('"') && v.ends_with('"') {
                    serde_json::from_str::<String>(v).unwrap_or_else(|_| v.to_string())
                } else {
                    v.to_string()
                };
                let count = s.chars().count();
                if count == 0 || count > 8 {
                    return Err(AppError::InvalidInput(
                        "Trennzeichen muss 1 bis 8 Zeichen lang sein.".into(),
                    ));
                }
                Ok(serde_json::to_string(&s).unwrap())
            }),
        },
    );
    m.insert(
        "quoteStyle",
        SettingSpec {
            default: "\"block\"",
            validate: one_of(&["block", "italic", "paragraph"], "Zitat-Stil"),
        },
    );
    m.insert(
        "referenceFormat",
        SettingSpec {
            default: "\"kurz\"",
            validate: one_of(&["kurz", "lang"], "Referenz-Format"),
        },
    );
    m.insert(
        "typoSuggestions",
        SettingSpec {
            default: "true",
            validate: Box::new(boolean),
        },
    );
    m.insert(
        "suggestionTriggerLength",
        SettingSpec {
            default: "3",
            validate: Box::new(|v: &str| {
                let n: i32 = v
                    .parse()
                    .map_err(|_| AppError::InvalidInput("Vorschläge ab erwartet Zahl.".into()))?;
                // Spec: nur 3, 4 oder 5 Buchstaben.
                if !(3..=5).contains(&n) {
                    return Err(AppError::InvalidInput(
                        "Vorschläge ab muss 3, 4 oder 5 sein.".into(),
                    ));
                }
                Ok(n.to_string())
            }),
        },
    );
    m.insert(
        "wholeWordsOnly",
        SettingSpec {
            default: "true",
            validate: Box::new(boolean),
        },
    );
    m.insert(
        "selectionToolbar",
        SettingSpec {
            default: "true",
            validate: Box::new(boolean),
        },
    );
    m.insert(
        "externalSearchEnabled",
        SettingSpec {
            default: "false",
            validate: Box::new(boolean),
        },
    );
    m.insert(
        "externalSearchDirectOpen",
        SettingSpec {
            default: "false",
            validate: Box::new(boolean),
        },
    );
    m.insert(
        "autosave",
        SettingSpec {
            default: "true",
            validate: Box::new(boolean),
        },
    );
    m.insert(
        "importPreview",
        SettingSpec {
            default: "true",
            validate: Box::new(boolean),
        },
    );
    m.insert(
        "autoUpdateCheck",
        SettingSpec {
            default: "true",
            validate: Box::new(boolean),
        },
    );
    m
}

fn boolean(v: &str) -> Result<String, AppError> {
    match v.trim() {
        "true" | "1" => Ok("true".to_string()),
        "false" | "0" => Ok("false".to_string()),
        _ => Err(AppError::InvalidInput(
            "Erwartet true oder false.".into(),
        )),
    }
}

/// Erlaubt nur Werte aus `options`; normalisiert auf die interne Form.
fn one_of(options: &[&'static str], label: &str) -> Validator {
    let opts: Vec<String> = options.iter().map(|s| s.to_string()).collect();
    let label = label.to_string();
    Box::new(move |v: &str| {
        let s = v.trim().trim_matches('"');
        if opts.iter().any(|o| o == s) {
            Ok(format!("\"{s}\""))
        } else {
            Err(AppError::InvalidInput(format!(
                "Ungültiger Wert für {label}: {s}"
            )))
        }
    })
}

/// Liefert alle Einstellungen als JSON-Objekt (Defaults aufgefüllt,
/// beschädigte gespeicherte Werte durch Defaults ersetzt).
pub fn settings_object(conn: &rusqlite::Connection) -> Result<Value, AppError> {
    let reg = registry();
    let mut stored: BTreeMap<String, String> = BTreeMap::new();
    let mut stmt = conn.prepare("SELECT key, value FROM settings")?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    for row in rows {
        let (k, v) = row?;
        stored.insert(k, v);
    }
    let mut out = Map::new();
    for (key, spec) in &reg {
        let raw = stored.get(*key).map(|s| s.as_str()).unwrap_or(spec.default);
        // Ungültige gespeicherte Werte → Default (Spec: corrupted value).
        let value = match (spec.validate)(raw) {
            Ok(normalized) => serde_json::from_str(&normalized).unwrap_or(Value::Null),
            Err(_) => serde_json::from_str(spec.default).unwrap_or(Value::Null),
        };
        out.insert(key.to_string(), value);
    }
    Ok(Value::Object(out))
}

/// Übernimmt Werte aus einem Backup (Ersetzen-Import): bekannte Schlüssel
/// werden validiert und geschrieben, unbekannte oder ungültige Werte
/// übersprungen (Default bleibt gelten — wie bei beschädigten Werten).
/// Gibt die Anzahl tatsächlich übernommener Einstellungen zurück.
pub fn restore_from_backup(
    conn: &rusqlite::Connection,
    map: &Map<String, Value>,
) -> Result<usize, AppError> {
    let reg = registry();
    let mut restored = 0usize;
    for (key, value) in map {
        let Some(spec) = reg.get(key.as_str()) else {
            continue; // Unbekannter Schlüssel: nichts erraten.
        };
        let raw = match value {
            Value::String(s) => s.clone(),
            Value::Bool(b) => b.to_string(),
            Value::Number(n) => n.to_string(),
            Value::Null => "null".to_string(),
            other => other.to_string(),
        };
        let Ok(normalized) = (spec.validate)(&raw) else {
            continue; // Ungültiger Wert: lokalen Wert/Default behalten.
        };
        conn.execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, normalized],
        )?;
        restored += 1;
    }
    Ok(restored)
}

#[tauri::command]
pub fn settings_get(db: tauri::State<Db>) -> Result<Value, AppError> {
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    settings_object(&conn)
}

#[tauri::command]
pub fn settings_set(db: tauri::State<Db>, key: String, value: Value) -> Result<Value, AppError> {
    let reg = registry();
    let spec = reg
        .get(key.as_str())
        .ok_or_else(|| AppError::UnknownSetting(key.clone()))?;
    // Eingehender IPC-Wert → interne String-Form, dann validieren.
    let raw = match &value {
        Value::String(s) => s.clone(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => n.to_string(),
        Value::Null => "null".to_string(),
        other => other.to_string(),
    };
    let normalized = (spec.validate)(&raw)?;
    let conn = db.0.lock().map_err(|_| AppError::Locked)?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, normalized],
    )?;
    settings_object(&conn)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_has_all_documented_settings() {
        let reg = registry();
        for key in [
            "themeMode",
            "colorScheme",
            "customAccent",
            "fontSize",
            "fontFamily",
            "lineSpacing",
            "readerOpenIn",
            "readerSidebarWidth",
            "highlightReferences",
            "directOnUniqueMatch",
            "insertDefault",
            "quoteStyle",
            "referenceFormat",
            "typoSuggestions",
            "suggestionTriggerLength",
            "wholeWordsOnly",
            "selectionToolbar",
            "externalSearchEnabled",
            "externalSearchDirectOpen",
            "autosave",
            "importPreview",
            "autoUpdateCheck",
            "insertSuffix",
        ] {
            assert!(reg.contains_key(key), "Einstellung fehlt: {key}");
        }
        assert_eq!(reg.len(), 23);
    }

    #[test]
    fn defaults_match_spec() {
        let db = Db::open_in_memory().unwrap();
        let conn = db.0.lock().unwrap();
        let obj = settings_object(&conn).unwrap();
        assert_eq!(obj["themeMode"], "system");
        assert_eq!(obj["colorScheme"], "klassisch_gruen");
        assert!(obj["customAccent"].is_null());
        assert_eq!(obj["fontSize"], 16);
        assert_eq!(obj["fontFamily"], "system");
        assert_eq!(obj["lineSpacing"], "normal");
        assert_eq!(obj["readerOpenIn"], "auto");
        assert_eq!(obj["readerSidebarWidth"], 312);
        assert_eq!(obj["highlightReferences"], true);
        assert_eq!(obj["directOnUniqueMatch"], true);
        assert_eq!(obj["insertDefault"], "reference");
        assert_eq!(obj["quoteStyle"], "block");
        assert_eq!(obj["referenceFormat"], "kurz");
        assert_eq!(obj["typoSuggestions"], true);
        assert_eq!(obj["suggestionTriggerLength"], 3);
        assert_eq!(obj["wholeWordsOnly"], true);
        assert_eq!(obj["selectionToolbar"], true);
        assert_eq!(obj["externalSearchEnabled"], false);
        assert_eq!(obj["externalSearchDirectOpen"], false);
        assert_eq!(obj["autosave"], true);
        assert_eq!(obj["importPreview"], true);
        assert_eq!(obj["autoUpdateCheck"], true);
        assert_eq!(obj["insertSuffix"], " ");
        // defaultCategory ist entfallen (Kategorien sind normale Tags);
        // ein Alt-Import wird nicht mehr ausgeworfen.
        assert!(obj.get("defaultCategory").is_none());
    }

    #[test]
    fn corrupted_stored_values_fall_back_to_default() {
        let db = Db::open_in_memory().unwrap();
        {
            let conn = db.0.lock().unwrap();
            conn.execute(
                "INSERT INTO settings (key, value) VALUES ('suggestionTriggerLength', '\"7\"')",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO settings (key, value) VALUES ('readerSidebarWidth', '99999')",
                [],
            )
            .unwrap();
        }
        let conn = db.0.lock().unwrap();
        let obj = settings_object(&conn).unwrap();
        assert_eq!(obj["suggestionTriggerLength"], 3);
        assert_eq!(obj["readerSidebarWidth"], 312);
    }

    #[test]
    fn stored_default_category_row_is_ignored() {
        // Altbestand mit defaultCategory-Zeile (aus einem v0.1.0-Backup):
        // die Zeile bleibt als tote Zeile liegen, wird aber ignoriert —
        // Kategorien sind jetzt normale Tags, keine Einstellung mehr.
        let db = Db::open_in_memory().unwrap();
        {
            let conn = db.0.lock().unwrap();
            conn.execute(
                "INSERT INTO settings (key, value) VALUES ('defaultCategory', '\"Kongress\"')",
                [],
            )
            .unwrap();
        }
        let conn = db.0.lock().unwrap();
        let obj = settings_object(&conn).unwrap();
        assert!(obj.get("defaultCategory").is_none());
    }

    #[test]
    fn persisted_settings_survive_reopen() {
        let dir = std::env::temp_dir();
        let path = dir.join(format!("bns-settings-test-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        {
            let db = Db::open(&path).unwrap();
            let conn = db.0.lock().unwrap();
            conn.execute(
                "INSERT INTO settings (key, value) VALUES ('autosave', 'false')",
                [],
            )
            .unwrap();
        }
        {
            let db = Db::open(&path).unwrap();
            let conn = db.0.lock().unwrap();
            let obj = settings_object(&conn).unwrap();
            assert_eq!(obj["autosave"], false);
        }
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn validators_reject_bad_input() {
        let reg = registry();
        let trigger = reg.get("suggestionTriggerLength").unwrap();
        assert!((trigger.validate)("2").is_err());
        assert!((trigger.validate)("6").is_err());
        assert_eq!((trigger.validate)("4").unwrap(), "4");
        let width = reg.get("readerSidebarWidth").unwrap();
        assert!((width.validate)("239").is_err());
        assert!((width.validate)("481").is_err());
        assert_eq!((width.validate)("312").unwrap(), "312");
        let accent = reg.get("customAccent").unwrap();
        assert!((accent.validate)("gruen").is_err());
        // Großbuchstaben werden normalisiert; angeführte (gespeicherte) Form
        // wird ebenfalls akzeptiert.
        assert_eq!((accent.validate)("#2E7D32").unwrap(), "\"#2e7d32\"");
        assert_eq!((accent.validate)("\"#2e7d32\"").unwrap(), "\"#2e7d32\"");
        assert_eq!((accent.validate)("null").unwrap(), "null");
        let bool = reg.get("autosave").unwrap();
        assert!((bool.validate)("vielleicht").is_err());
        assert_eq!((bool.validate)("true").unwrap(), "true");
        let suffix = reg.get("insertSuffix").unwrap();
        assert_eq!((suffix.validate)(" ").unwrap(), "\" \"");
        assert_eq!((suffix.validate)("\"; \"").unwrap(), "\"; \"");
        assert_eq!((suffix.validate)("; ").unwrap(), "\"; \"");
        assert!((suffix.validate)("").is_err());
        assert!((suffix.validate)("123456789").is_err());
        assert_eq!((suffix.validate)("12345678").unwrap(), "\"12345678\"");
    }
}
