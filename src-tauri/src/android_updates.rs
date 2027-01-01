//! Android-App-Updates über GitHub-Releases und den System-Installer
//! (OpenSpec address-feedback-round-3, Design D10).
//!
//! Unter Android gibt es kein stilles Selbst-Update: Der Rust-Teil prüft die
//! neueste GitHub-Release auf ein neueres Universal-APK, lädt es mit
//! Fortschritt in den app-privaten Cache (Größen-/SHA-256-Prüfung) und
//! übergibt es dem Kotlin-Plugin `UpdatesPlugin`, das Paketname, Signatur,
//! Installationsberechtigung und den `ACTION_VIEW`-Intent übernimmt.
//!
//! Auf dem Desktop bleiben die Befehle harmlos (Check/Download nutzen den
//! HTTP-Client, Install meldet eine deutsche Meldung); die UI registriert den
//! Adapter dort nicht.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::Manager;

#[cfg(target_os = "android")]
use tauri::plugin::PluginHandle;

use crate::AppError;

const PLUGIN_NAME: &str = "updates-plugin";
#[cfg(target_os = "android")]
const PLUGIN_IDENTIFIER: &str = "de.trstnjmn.biblestudynotes";
#[cfg(target_os = "android")]
const PLUGIN_CLASS: &str = "UpdatesPlugin";

const RELEASES_URL: &str =
    "https://api.github.com/repos/trstnjmn/bible-study-notes/releases/latest";
const APK_SUFFIX: &str = "_universal.apk";
/// Der Release-Workflow nennt das Universal-APK genau so (productName
/// „Bible Study Notes" mit Punkten, dazu Version und Ziel) — die Auswahl
/// verlangt den exakten Namen, damit kein fremdes `*_universal.apk`
/// eingezogen wird.
const APK_NAME_PREFIX: &str = "Bible.Study.Notes_";
const USER_AGENT: &str = concat!("bible-study-notes/", env!("CARGO_PKG_VERSION"));
const MAX_NOTES_CHARS: usize = 4000;

fn invalid(msg: impl Into<String>) -> AppError {
    AppError::InvalidInput(msg.into())
}

/// Registry-Eintrag für den Plugin-Handle. Eigenes Newtype, damit er nicht
/// mit dem `PluginHandle` der URI-Brücke kollidiert (Tauri-State ist nach
/// konkretem Typ geschlüsselt).
#[cfg(target_os = "android")]
pub struct UpdatesPluginHandle<R: tauri::Runtime>(pub PluginHandle<R>);

/// Registriert das Android-Update-Plugin (nur Android; auf anderen Zielen
/// ein No-op).
#[cfg(mobile)]
pub fn init<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new(PLUGIN_NAME)
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            {
                let handle = api.register_android_plugin(PLUGIN_IDENTIFIER, PLUGIN_CLASS)?;
                app.manage(UpdatesPluginHandle(handle));
            }
            Ok(())
        })
        .build()
}

#[cfg(not(mobile))]
pub fn init<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new(PLUGIN_NAME).build()
}

#[derive(Debug, Deserialize)]
struct GhRelease {
    #[serde(default)]
    tag_name: String,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

#[derive(Debug, Clone, Deserialize)]
struct GhAsset {
    name: String,
    #[serde(default)]
    browser_download_url: String,
    #[serde(default)]
    size: Option<u64>,
    #[serde(default)]
    digest: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AndroidUpdateCheck {
    /// `"up-to-date"` | `"available"` | `"failed"`
    pub status: String,
    pub version: Option<String>,
    pub notes: Option<String>,
    pub asset_url: Option<String>,
    pub asset_size: Option<u64>,
    pub digest: Option<String>,
    pub message: Option<String>,
}

impl AndroidUpdateCheck {
    fn failed(message: impl Into<String>) -> Self {
        Self {
            status: "failed".into(),
            version: None,
            notes: None,
            asset_url: None,
            asset_size: None,
            digest: None,
            message: Some(message.into()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    pub received: u64,
    pub total: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadResult {
    pub path: String,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallResult {
    /// `"installer-opened"` | `"needs-permission"` | `"failed"`
    pub status: String,
    pub message: String,
}

/// Entfernt ein führendes „v"/„V" und gibt den Kern der Version zurück.
pub fn strip_version_prefix(raw: &str) -> &str {
    raw.trim().trim_start_matches(['v', 'V'])
}

/// Parst `major.minor.patch` (fehlende Teile = 0, Vor-/Buildsuffix ignoriert).
pub fn parse_version(raw: &str) -> Option<(u64, u64, u64)> {
    let core = strip_version_prefix(raw)
        .split(['-', '+'])
        .next()?
        .trim();
    if core.is_empty() {
        return None;
    }
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

/// Wahr, wenn `candidate` semantisch neuer als `current` ist.
pub fn is_newer_version(candidate: &str, current: &str) -> bool {
    match (parse_version(candidate), parse_version(current)) {
        (Some(c), Some(cur)) => c > cur,
        _ => false,
    }
}

/// Wählt das Universal-APK-Asset der Release: exakt
/// `Bible.Study.Notes_<version>_universal.apk` (analog zum Namen, den der
/// Release-Workflow aus productName + Version + Ziel baut).
pub fn select_apk_asset<'a>(assets: &'a [GhAsset], version: &str) -> Option<&'a GhAsset> {
    let expected = format!("{APK_NAME_PREFIX}{version}{APK_SUFFIX}");
    assets
        .iter()
        .find(|a| a.name == expected && !a.browser_download_url.is_empty())
}

#[cfg(test)]
mod select_apk_tests {
    use super::*;

    fn asset(name: &str) -> GhAsset {
        GhAsset {
            name: name.to_string(),
            browser_download_url: format!("https://github.com/x/{name}"),
            size: Some(1),
            digest: None,
        }
    }

    #[test]
    fn waehlt_nur_den_exakten_namen() {
        let assets = vec![
            asset("Bible.Study.Notes_0.5.0_universal.apk"),
            asset("Other.App_0.5.0_universal.apk"),
            asset("Bible.Study.Notes_0.5.1_universal.apk"),
        ];
        let picked = select_apk_asset(&assets, "0.5.0").unwrap();
        assert_eq!(picked.name, "Bible.Study.Notes_0.5.0_universal.apk");
    }

    #[test]
    fn leer_oder_falscher_name_liefert_nichts() {
        assert!(select_apk_asset(&[], "0.5.0").is_none());
        let assets = vec![asset("other.apk")];
        assert!(select_apk_asset(&assets, "0.5.0").is_none());
    }
}

fn truncate_notes(body: Option<&str>) -> Option<String> {
    let text = body?.trim();
    if text.is_empty() {
        return None;
    }
    let mut out: String = text.chars().take(MAX_NOTES_CHARS).collect();
    if text.chars().count() > MAX_NOTES_CHARS {
        out.push('…');
    }
    Some(out)
}

/// Wertet die Release-JSON aus. Fehlerfälle werden als deutsche Meldung
/// zurückgegeben, nie als Panik.
pub fn evaluate_release(json: &str, current_version: &str) -> AndroidUpdateCheck {
    let release: GhRelease = match serde_json::from_str(json) {
        Ok(r) => r,
        Err(_) => return AndroidUpdateCheck::failed("Die Release-Antwort konnte nicht gelesen werden."),
    };
    let version = strip_version_prefix(&release.tag_name).to_string();
    if version.is_empty() || parse_version(&version).is_none() {
        return AndroidUpdateCheck::failed("Die Release enthält keine gültige Version.");
    }
    if !is_newer_version(&version, current_version) {
        return AndroidUpdateCheck {
            status: "up-to-date".into(),
            version: Some(current_version.to_string()),
            notes: None,
            asset_url: None,
            asset_size: None,
            digest: None,
            message: None,
        };
    }
    let Some(asset) = select_apk_asset(&release.assets, &version) else {
        return AndroidUpdateCheck::failed(
            "Die neueste Release enthält noch kein Android-APK \
             (Bible.Study.Notes_<Version>_universal.apk).",
        );
    };
    AndroidUpdateCheck {
        status: "available".into(),
        version: Some(version),
        notes: truncate_notes(release.body.as_deref()),
        asset_url: Some(asset.browser_download_url.clone()),
        asset_size: asset.size,
        digest: asset.digest.clone(),
        message: None,
    }
}

/// Erlaubt nur HTTPS-Downloads von GitHub-Domains.
pub fn validate_download_url(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    let host = rest.split('/').next().unwrap_or("");
    if host.is_empty() || host.contains('@') {
        return false;
    }
    let host = host.split(':').next().unwrap_or("");
    let lower = host.to_ascii_lowercase();
    lower == "github.com"
        || lower.ends_with(".github.com")
        || lower == "githubusercontent.com"
        || lower.ends_with(".githubusercontent.com")
}

/// Dateiname im Cache; nur harmlose Versionszeichen, kein Pfad.
pub fn apk_file_name(version: &str) -> Result<String, AppError> {
    let v = strip_version_prefix(version);
    if v.is_empty()
        || !v
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        || v.contains("..")
    {
        return Err(invalid("Ungültige Update-Version."));
    }
    Ok(format!("update-{v}.apk"))
}

/// Normalisiert ein GitHub-Digest (`sha256:<hex>`) auf Kleinbuchstaben-Hex.
pub fn normalize_digest(digest: &str) -> Option<String> {
    let raw = digest.trim();
    let hex = raw
        .strip_prefix("sha256:")
        .or_else(|| raw.strip_prefix("SHA256:"))
        .unwrap_or(raw)
        .trim()
        .to_ascii_lowercase();
    if hex.len() == 64 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(hex)
    } else {
        None
    }
}

/// SHA-256 einer Datei als Kleinbuchstaben-Hex.
pub fn sha256_file(path: &Path) -> Result<String, AppError> {
    let mut file = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    std::io::copy(&mut file, &mut hasher)?;
    let digest = hasher.finalize();
    Ok(hex::encode(digest))
}

/// Prüft Größe (falls bekannt) und Digest (falls GitHub einen liefert).
pub fn verify_downloaded_file(
    path: &Path,
    expected_size: Option<u64>,
    expected_digest: Option<&str>,
) -> Result<(), AppError> {
    let meta = std::fs::metadata(path)?;
    if let Some(size) = expected_size {
        if meta.len() != size {
            return Err(invalid(format!(
                "Die Update-Datei ist unvollständig ({} statt {} Bytes).",
                meta.len(),
                size
            )));
        }
    }
    if let Some(digest) = expected_digest {
        let Some(expected) = normalize_digest(digest) else {
            return Err(invalid("Die Update-Prüfsumme ist ungültig."));
        };
        let actual = sha256_file(path)?;
        if actual != expected {
            return Err(invalid(
                "Die Update-Prüfsumme stimmt nicht — die Datei wurde nicht installiert.",
            ));
        }
    }
    Ok(())
}

/// Vergleicht zwei Zertifikat-Fingerabdrücke (hex, Groß-/Kleinschreibung egal).
pub fn certificates_match(installed: &str, candidate: &str) -> bool {
    !installed.is_empty() && installed.eq_ignore_ascii_case(candidate)
}

fn http_client() -> Result<reqwest::Client, AppError> {
    // rustls ohne festgelegten Provider: Ring wird hier explizit installiert
    // (auf Android ist das Updater-Plugin nicht registriert).
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    // reqwests `rustls-no-provider` nutzt auf Android ohne eigene Wurzeln den
    // rustls-platform-verifier, der eine JVM-Initialisierung braucht und sonst
    // mit "Expect rustls-platform-verifier to be initialized" abbricht. Daher
    // die Mozilla-Wurzelzertifikate selbst über tls_certs_only übergeben; das
    // umgeht den Platform-Verifier auf allen Zielen (reqwest dann mit
    // with_root_certificates + Ring-Provider).
    let roots = webpki_root_certs::TLS_SERVER_ROOT_CERTS
        .iter()
        .map(|der| reqwest::tls::Certificate::from_der(der.as_ref()))
        .collect::<reqwest::Result<Vec<_>>>()
        .map_err(|e| invalid(format!("Wurzelzertifikate konnten nicht geladen werden: {e}")))?;
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(30))
        .tls_certs_only(roots)
        .build()
        .map_err(|e| invalid(format!("Netzwerk-Client konnte nicht erstellt werden: {e}")))
}

async fn fetch_latest_release() -> Result<String, AppError> {
    let client = http_client()?;
    let response = client
        .get(RELEASES_URL)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await
        .map_err(|_| invalid("Keine Verbindung zu GitHub — bitte später erneut versuchen."))?;
    let status = response.status();
    if status.as_u16() == 403 || status.as_u16() == 429 {
        return Err(invalid(
            "GitHub begrenzt gerade die Anfragen — bitte später erneut versuchen.",
        ));
    }
    if !status.is_success() {
        return Err(invalid(format!(
            "GitHub meldet einen Fehler (Status {}).",
            status.as_u16()
        )));
    }
    response
        .text()
        .await
        .map_err(|_| invalid("Die Release-Antwort konnte nicht gelesen werden."))
}

/// Prüft die neueste GitHub-Release gegen die installierte Version.
#[tauri::command]
pub async fn android_check_update() -> AndroidUpdateCheck {
    match fetch_latest_release().await {
        Ok(json) => evaluate_release(&json, env!("CARGO_PKG_VERSION")),
        Err(e) => AndroidUpdateCheck::failed(e.to_string()),
    }
}

/// Lädt das Universal-APK mit Fortschritt in `cacheDir/updates/` und prüft
/// Größe und SHA-256 (soweit GitHub sie liefert). Fehler entfernen die
/// Teil-Datei; eine bereits gültige Datei wird wiederverwendet.
#[tauri::command]
pub async fn android_download_update(
    app: tauri::AppHandle,
    version: String,
    asset_url: String,
    asset_size: Option<u64>,
    digest: Option<String>,
    on_progress: tauri::ipc::Channel<UpdateProgress>,
) -> Result<DownloadResult, AppError> {
    if !validate_download_url(&asset_url) {
        return Err(invalid("Die Update-Adresse ist ungültig."));
    }
    let file_name = apk_file_name(&version)?;
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| invalid(format!("Cache-Verzeichnis nicht verfügbar: {e}")))?
        .join("updates");
    std::fs::create_dir_all(&dir)?;
    let target = dir.join(&file_name);

    // Bereits geladene, gültige Datei wiederverwenden (Berechtigungs-Fluss).
    if target.is_file()
        && verify_downloaded_file(&target, asset_size, digest.as_deref()).is_ok()
    {
        let size = std::fs::metadata(&target)?.len();
        let _ = on_progress.send(UpdateProgress {
            received: size,
            total: Some(size),
        });
        return Ok(DownloadResult {
            path: target.to_string_lossy().into_owned(),
            size,
        });
    }
    let _ = std::fs::remove_file(&target);

    // Alte APKs und Teil-Dateien aufräumen (nur die aktuelle zählt).
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p != target
                && p.extension().map(|e| e == "apk" || e == "part").unwrap_or(false)
            {
                let _ = std::fs::remove_file(&p);
            }
        }
    }

    let part = dir.join(format!("{file_name}.part"));
    let client = http_client()?;
    let response = client
        .get(&asset_url)
        .header("Accept", "application/octet-stream")
        .send()
        .await
        .map_err(|_| invalid("Der Download ist fehlgeschlagen — bitte später erneut versuchen."))?;
    if !response.status().is_success() {
        return Err(invalid(format!(
            "Der Download ist fehlgeschlagen (Status {}).",
            response.status().as_u16()
        )));
    }
    let total = response.content_length().or(asset_size);
    let mut file = std::fs::File::create(&part)?;
    let mut received: u64 = 0;
    let _ = on_progress.send(UpdateProgress { received, total });
    let mut stream = response.bytes_stream();
    use futures_util::StreamExt;
    while let Some(chunk) = stream.next().await {
        let bytes = match chunk {
            Ok(b) => b,
            Err(_) => {
                drop(file);
                let _ = std::fs::remove_file(&part);
                return Err(invalid(
                    "Der Download wurde unterbrochen — bitte erneut versuchen.",
                ));
            }
        };
        if let Err(e) = file.write_all(&bytes) {
            drop(file);
            let _ = std::fs::remove_file(&part);
            return Err(e.into());
        }
        received += bytes.len() as u64;
        let _ = on_progress.send(UpdateProgress { received, total });
    }
    drop(file);

    if let Err(e) = verify_downloaded_file(&part, asset_size, digest.as_deref()) {
        let _ = std::fs::remove_file(&part);
        return Err(e);
    }
    std::fs::rename(&part, &target)?;
    let _ = on_progress.send(UpdateProgress {
        received,
        total: Some(received),
    });
    Ok(DownloadResult {
        path: target.to_string_lossy().into_owned(),
        size: received,
    })
}

/// Übergibt das geladene APK an das Kotlin-Plugin (Signatur-/Paketprüfung,
/// Berechtigungsprüfung, System-Installer). Liefert `needs-permission`,
/// `installer-opened` oder einen Fehler.
#[tauri::command]
pub async fn android_install_update(
    app: tauri::AppHandle,
    version: String,
) -> Result<InstallResult, AppError> {
    let file_name = apk_file_name(&version)?;
    let path: PathBuf = app
        .path()
        .app_cache_dir()
        .map_err(|e| invalid(format!("Cache-Verzeichnis nicht verfügbar: {e}")))?
        .join("updates")
        .join(&file_name);
    if !path.is_file() {
        return Err(invalid(
            "Die heruntergeladene Update-Datei ist nicht mehr vorhanden.",
        ));
    }
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<UpdatesPluginHandle<tauri::Wry>>();
        let result = handle
            .0
            .run_mobile_plugin::<InstallResult>(
                "installApk",
                serde_json::json!({ "path": path.to_string_lossy() }),
            )
            .map_err(|e| match e {
                tauri::plugin::mobile::PluginInvokeError::InvokeRejected(err) => invalid(
                    err.message
                        .unwrap_or_else(|| "Das Update konnte nicht installiert werden.".into()),
                ),
                other => invalid(other.to_string()),
            })?;
        Ok(result)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, path);
        Ok(InstallResult {
            status: "failed".into(),
            message: "Android-Updates sind nur unter Android verfügbar.".into(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versionsvergleich_ist_semantisch() {
        assert!(is_newer_version("0.5.1", "0.5.0"));
        assert!(is_newer_version("v0.6.0", "0.5.9"));
        assert!(is_newer_version("1.0.0", "0.99.99"));
        assert!(!is_newer_version("0.5.0", "0.5.0"));
        assert!(!is_newer_version("0.4.9", "0.5.0"));
        assert!(!is_newer_version("kaputt", "0.5.0"));
        assert_eq!(parse_version("v1.2.3-rc.1"), Some((1, 2, 3)));
        assert_eq!(parse_version("0.5"), Some((0, 5, 0)));
        assert_eq!(parse_version("v"), None);
    }

    #[test]
    fn release_auswertung_waehlt_universal_apk() {
        let json = r#"{
          "tag_name": "v9.9.9",
          "body": "  Hinweise  ",
          "assets": [
            {"name": "other.apk", "browser_download_url": "https://github.com/x/other.apk", "size": 1},
            {"name": "Bible.Study.Notes_9.9.8_universal.apk", "browser_download_url": "https://github.com/x/wrong-version.apk", "size": 2},
            {"name": "Other.App_9.9.9_universal.apk", "browser_download_url": "https://github.com/x/wrong-product.apk", "size": 3},
            {"name": "Bible.Study.Notes_9.9.9_universal.apk", "browser_download_url": "https://github.com/trstnjmn/bible-study-notes/releases/download/v9.9.9/Bible.Study.Notes_9.9.9_universal.apk", "size": 1234, "digest": "sha256:abc"}
          ]
        }"#;
        let res = evaluate_release(json, "0.5.0");
        assert_eq!(res.status, "available");
        assert_eq!(res.version.as_deref(), Some("9.9.9"));
        assert_eq!(res.notes.as_deref(), Some("Hinweise"));
        assert_eq!(res.asset_size, Some(1234));
        assert!(res.asset_url.as_deref().unwrap().ends_with("_universal.apk"));
        assert_eq!(res.digest.as_deref(), Some("sha256:abc"));
    }

    #[test]
    fn release_ohne_apk_und_veraltete_release_und_kaputtes_json() {
        let no_asset = r#"{"tag_name":"v9.9.9","assets":[]}"#;
        let res = evaluate_release(no_asset, "0.5.0");
        assert_eq!(res.status, "failed");
        assert!(res.message.unwrap().contains("kein Android-APK"));

        let same = r#"{"tag_name":"v0.5.0","assets":[]}"#;
        let res = evaluate_release(same, "0.5.0");
        assert_eq!(res.status, "up-to-date");
        assert_eq!(res.version.as_deref(), Some("0.5.0"));

        let res = evaluate_release("kein json", "0.5.0");
        assert_eq!(res.status, "failed");

        let bad_version = r#"{"tag_name":"","assets":[]}"#;
        assert_eq!(evaluate_release(bad_version, "0.5.0").status, "failed");
    }

    #[test]
    fn download_url_nur_https_github() {
        assert!(validate_download_url(
            "https://github.com/trstnjmn/bible-study-notes/releases/download/v1/x.apk"
        ));
        assert!(validate_download_url(
            "https://objects.githubusercontent.com/github-production-release-asset/x"
        ));
        assert!(validate_download_url(
            "https://release-assets.githubusercontent.com/x"
        ));
        assert!(!validate_download_url("http://github.com/x.apk"));
        assert!(!validate_download_url("https://evil.example/x.apk"));
        assert!(!validate_download_url("https://github.com.evil.example/x.apk"));
        assert!(!validate_download_url("https://user@github.com/x.apk"));
        assert!(!validate_download_url("file:///etc/passwd"));
    }

    #[test]
    fn dateiname_lehnt_pfade_ab() {
        assert_eq!(apk_file_name("v1.2.3").unwrap(), "update-1.2.3.apk");
        assert!(apk_file_name("../../etc/passwd").is_err());
        assert!(apk_file_name("1.0/evil").is_err());
        assert!(apk_file_name("").is_err());
        assert!(apk_file_name("..").is_err());
    }

    #[test]
    fn digest_normalisierung() {
        let hex = "a".repeat(64);
        assert_eq!(normalize_digest(&format!("sha256:{}", hex.to_uppercase())), Some(hex.clone()));
        assert_eq!(normalize_digest(&hex), Some(hex));
        assert_eq!(normalize_digest("sha256:xyz"), None);
        assert_eq!(normalize_digest(""), None);
    }

    #[test]
    fn groessen_und_digest_pruefung() {
        let dir = std::env::temp_dir().join(format!("bsn-updates-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("a.apk");
        std::fs::write(&file, b"hallo welt").unwrap();
        assert_eq!(sha256_file(&file).unwrap().len(), 64);
        let digest = format!("sha256:{}", sha256_file(&file).unwrap());
        assert!(verify_downloaded_file(&file, Some(10), Some(&digest)).is_ok());
        assert!(verify_downloaded_file(&file, Some(11), Some(&digest)).is_err());
        assert!(verify_downloaded_file(&file, None, Some(&"0".repeat(64))).is_err());
        assert!(verify_downloaded_file(&file, None, Some("sha256:kaputt")).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn zertifikat_vergleich() {
        assert!(certificates_match("AB12", "ab12"));
        assert!(!certificates_match("AB12", "cd34"));
        assert!(!certificates_match("", ""));
    }
}
