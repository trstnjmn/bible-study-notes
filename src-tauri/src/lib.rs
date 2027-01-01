//! Bible Study Notes — Rust-Kern.
//!
//! Local-first: SQLite-Speicher, typisierte Einstellungen, Notizen-CRUD,
//! Referenz-Engine, Import und Updates. Kein Netzwerkzugriff außer dem
//! optionalen GitHub-Update-Check und dem Browser-Übergabe-Link-out der
//! externen Suche. Keine gebündelten JW-Inhalte.

mod android_updates;
mod backup;
mod books;
mod bible;
mod data;
mod db;
mod epub;
mod export;
mod external;
mod folders;
mod model;
mod notes;
mod platform;
mod references;
mod settings;
mod status;
mod tags;
mod uri_bridge;

use tauri::Manager;
use thiserror::Error;

pub use db::Db;

/// App-Fehler; serialisiert als UI-tauglicher deutscher Text.
#[derive(Debug, Error)]
pub enum AppError {
    #[error("Eintrag nicht gefunden: {0}")]
    NotFound(String),
    #[error("Ungültige Eingabe: {0}")]
    InvalidInput(String),
    #[error("Unbekannte Einstellung: {0}")]
    UnknownSetting(String),
    #[error("Datenbank ist gesperrt")]
    Locked,
    #[error("Datenbankfehler: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("Dateifehler: {0}")]
    Io(#[from] std::io::Error),
}

impl serde::Serialize for AppError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

/// App-Start. Unter Mobile (Android) erzeugt `mobile_entry_point` die von
/// der Plattform erwarteten JNI-Entry-Symbole; unter Desktop bleibt der
/// Aufruf unverändert.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init());

    // Auto-Update und Neustart sind Desktop-only: beide Plugins haben
    // unter Android keinen Support („none"). Die Android-App installiert
    // APKs von Hand (Sideloading), deshalb werden sie dort nicht
    // registriert. Das `plugins.updater`-Konfigurationsfeld in
    // tauri.conf.json bleibt stehen — nicht registrierte Plugins lesen
    // ihre Konfiguration nicht.
    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_process::init());
    }

    // URI-Brücke für `content://`-Dateien aus dem Android-Systempicker —
    // nur Mobil: Der Desktop-Picker liefert Dateipfade, die Brücke wird
    // dort nicht registriert (die Passthrough-Funktionen in `uri_bridge`
    // kompilieren überall mit und werden von den Import-/Backup-Befehlen
    // genutzt).
    #[cfg(mobile)]
    {
        builder = builder
            .plugin(uri_bridge::init())
            .plugin(android_updates::init());
    }

    builder
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let db = Db::open(&dir.join("bible-study-notes.db"))?;
            app.manage(db);
            // Alte Import-Kopien aus dem Cache entfernen (add-android-build
            // Task 3): der App-Start ist der sicherste Aufräumzeitpunkt.
            uri_bridge::clean_import_cache(app);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            notes::notes_create,
            notes::notes_list,
            notes::notes_get,
            notes::notes_update,
            notes::notes_delete,
            notes::notes_set_folder,
            notes::notes_duplicate,
            notes::notes_bulk_move,
            notes::notes_bulk_copy,
            notes::notes_bulk_delete,
            folders::folder_create,
            folders::folder_rename,
            folders::folder_set_color,
            folders::folder_delete,
            folders::folders_bulk_delete,
            folders::folders_bulk_move,
            folders::folders_list,
            tags::tags_list,
            tags::tags_create,
            tags::tags_rename,
            tags::tags_delete,
            tags::notes_set_tags,
            tags::notes_delete_by_tag,
            tags::notes_tag_counts,
            settings::settings_get,
            settings::settings_set,
            data::data_reset_all,
            status::app_status,
            platform::platform_kind,
            references::books_catalog,
            references::books_prefix,
            references::references_parse,
            references::references_format,
            bible::bible_verse_text,
            bible::bible_chapter_verse_count,
            bible::bible_chapter_verses,
            bible::bible_search,
            bible::bible_delete,
            bible::reading_state_get,
            bible::reading_state_set,
            external::external_open_search,
            epub::nwt_import_preview,
            epub::nwt_import_commit,
            epub::mwb_import_preview,
            epub::mwb_import_commit,
            epub::mwb_import_commit_single,
            epub::generic_import_preview,
            epub::generic_import_commit,
            epub::generic_import_commit_single,
            epub::detect_import_kind,
            backup::backup_export,
            backup::backup_import_preview,
            backup::backup_import_commit,
            backup::markdown_export,
            export::note_export,
            platform::hide_mobile_keyboard,
            android_updates::android_check_update,
            android_updates::android_download_update,
            android_updates::android_install_update,
        ])
        .run(tauri::generate_context!())
        .expect("Fehler beim Starten der App");
}
