# Proposal

## Why

Nach Android möchte die Nutzerin die App auch auf ihrem eigenen
iPhone/iPad nutzen. Für die private Nutzung ist **kein** kostenpflichtiges
Apple-Developer-Abo (99 €/Jahr) nötig — eine normale, gratis Apple-ID
reicht. Allerdings begrenzt Apple gratis Zertifikate hart auf **7 Tage**,
nach denen die App neu signiert werden muss. Von Hand alle 7 Tage neu zu
signieren ist nicht zumutbar; **AltStore** (gemeinsam mit AltServer auf dem
Mac) automatisiert diese Erneuerung, sodass die App nach einmaliger
Installation ohne Eingreifen läuft. Da die Nutzerin einen Mac besitzt,
laufen Build (Xcode) und AltServer lokal — damit entfällt auch der
unzuverlässige GitHub-macOS-Runner (der iOS-CI-Job scheiterte wiederholt an
der Kapazität; unsignierte CI-Builds sind auf echten Geräten ohnehin nicht
installierbar).

## What Changes

- **iOS-Build-Kette**: `tauri ios init` auf dem Mac erzeugt das
  Xcode-Projekt (`src-tauri/gen/apple`); der Release-`.ipa` wird lokal
  gebaut und mit der gratis Apple-ID (Personal Team) signiert.
- **AltStore-Automatisierung (Kern)**: AltStore auf dem iOS-Gerät +
  AltServer auf dem Mac (gleiches WLAN) erneuern die App automatisch
  bevor die 7-Tage-Frist abläuft — kein manuelles Re-Signieren.
  SideStore bleibt als Alternative im Blick (teils ohne Computer
  erneuernd, aber fummeliger).
- **iOS-Plattform-Anpassungen**: Parallel zu Android (`mobile-platform`):
  eine Datei-Brücke für den iOS-Zugriff ist nötig, falls
  `tauri-plugin-dialog` URIs liefert, die `std::fs` nicht lesen kann;
  Auto-Update (`tauri-plugin-updater`/`tauri-plugin-process`) ist über
  `#[cfg(desktop)]` bereits ausgeschlossen, die Update-Oberfläche wird
  unter iOS verborgen. Welche Anpassungen tatsächlich nötig sind, wird
  bei der Implementierung verifiziert.
- **Geräte-Abnahme**: Installation per AltStore auf dem iPhone/iPad und
  funktionale Prüfung der Kernfunktionen (Notizen, Editor, Import,
  Bibellesen, Einstellungen, Backup) sowie der automatischen Erneuerung.
- **Dokumentation**: Der private Installationsweg (gratis Apple-ID,
  AltStore, 7-Tage-Frist + Auto-Erneuerung) wird dokumentiert.
- Keine Änderung am Desktop-Verhalten, am Datenformat oder an der
  bestehenden Release-Pipeline (Linux/Windows/Android bleiben).

## Capabilities

### New Capabilities

- `ios-platform`: Verhalten der App als installierbare iOS-App auf dem
  eigenen Gerät — lokaler Build + Signierung mit gratis Apple-ID,
  AltStore-Auto-Erneuerung (kein manuelles 7-Tage-Re-Signieren),
  Plattformausschlüsse (Updater) und Funktionsparity. Parallel zu
  Androids `mobile-platform`.

### Modified Capabilities

Keine. Das Desktop-Verhalten bleibt unverändert; die Haupt-Specs sind
noch leer (bis die vorherigen Changes archiviert sind), ein Delta auf
nicht existierende Anforderungen wäre voreilig — die iOS-Mechanik gehört
zur neuen Capability `ios-platform`.

## Impact

- `src-tauri/src/lib.rs`: iOS-Plugin-Registrierung prüfen (Updater/Process
  sind bereits `#[cfg(desktop)]`); ggf. eine iOS-Datei-Brücke in
  `epub`-Import und `backup_export` einbinden.
- `src-tauri/src/uri_bridge.rs`, `platform.rs`: iOS-spezifische Teile
  parallel zu Android (`#[cfg(target_os = "ios")]`), soweit nötig.
- `src-tauri/gen/apple`: wird auf dem Mac via `tauri ios init` erzeugt
  (Einchecken-Entscheidung analog zu `gen/android` im Design klären).
- Dokumentation: iOS-Installationsanleitung (neu oder Erweiterung).
- Nutzer-Umgebung (nicht im Repo): Mac mit Xcode, AltStore auf dem
  iPhone/iPad, AltServer auf dem Mac, gratis Apple-ID.
- Keine neuen npm-Abhängigkeiten (Tauri-CLI ist vorhanden); keine Änderung
  an `check:content` oder den Inhalts-Guards.