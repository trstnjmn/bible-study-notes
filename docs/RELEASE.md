# Releases und automatische Updates

Diese Datei beschreibt, wie Releases erzeugt, signiert und veröffentlicht
werden und wie die automatische Update-Prüfung der App funktioniert.
Die Pipeline selbst liegt unter `.github/workflows/release.yml`.

> **Nicht-Zugehörigkeit:** Bible Study Notes ist ein unabhängiges,
> persönlich genutztes Werkzeug ohne Verbindung zu einem Verlag oder einer
> Organisation. Release-Texte halten sich bewusst neutral.

## Überblick

- Ein Tag der Form `v*.*.*` (z. B. `v0.2.0`) löst die Release-Pipeline aus.
- Der Workflow prüft in dieser Reihenfolge: Frontend-Tests,
  Inhalts-Reinheits-Prüfung, Versions-Synchronität, Übereinstimmung von Tag
  und App-Version, Rust-Tests. Schlügt eine Prüfung fehl, wird **nicht**
  gebaut und **nichts** veröffentlicht.
- Danach baut `tauri-action` das Linux-x64-AppImage. **Wichtig:** Die
  Update-Artefakte werden nur erzeugt, wenn **beides** gesetzt ist —
  `bundle.createUpdaterArtifacts: true` in `src-tauri/tauri.conf.json`
  **und** die privaten Signier-Schlüssel als Umgebungsvariablen. Fehlt
  die Einstellung, gebaut nur ein unsigniertes AppImage ohne `latest.json`
  und `.sig` (der Update-Check findet dann nichts). Mit beiden wird der
  Build signieren; `includeUpdaterJson` lädt zusätzlich `latest.json` hoch.
- Danach läuft der Job `android` (erst nach dem `release`-Job, damit die
  Release existiert): er baut das Universal-Release-APK mit den ABIs
  **aarch64** und **armv7** und hängt es per `gh release upload` unter
  dem Namen `Bible.Study.Notes_<Version>_universal.apk` an dieselbe
  Release an — analog zum AppImage-Namen des Bundlers, nicht der
  generische Gradle-Name `app-universal-release.apk`.
- Veröffentlicht wird als GitHub-Release mit allen Artefakten: AppImage,
  Signaturdatei, `latest.json` und das Android-APK.

## Update-Endpunkt der App

Die App prüft Update-Checks ausschließlich gegen

```text
https://github.com/trstnjmn/bible-study-notes/releases/latest/download/latest.json
```

eingetragen in `src-tauri/tauri.conf.json` (`plugins.updater.endpoints`).
Der Public-Key für die Signatur-Verifikation ist ebenfalls dort eingebettet
(`plugins.updater.pubkey`).

## Signierschlüssel erzeugen und lagern

Das Schlüsselpaar wird **einmalig** erzeugt und lebt außerhalb des Repos:

```bash
# Einmalige Erzeugung (schon erfolgt); schreibt privaten + öffentlichen Schlüssel.
npx tauri signer generate -w ~/.config/bible-study-notes/tauri-signing.key
```

- **Privater Schlüssel + Passwort:** nur lokal unter
  `~/.config/bible-study-notes/tauri-signing.key` bzw.
  `tauri-signing-password.txt` (Rechte `600`) und als GitHub-Actions-Secrets.
  Niemals committen, niemals teilen.
- **Öffentlicher Schlüssel:** wird als Base64-Text in
  `src-tauri/tauri.conf.json` eingebettet (`plugins.updater.pubkey`). Der
  Wert muss exakt dem Inhalt von `tauri-signing.key.pub` entsprechen.

Die Secrets in GitHub hinterlegen (einmalig; ein Token mit Secret-Recht
oder die Weboberfläche unter *Settings → Secrets and variables → Actions*):

```bash
gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.config/bible-study-notes/tauri-signing.key
gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --body "$(cat ~/.config/bible-study-notes/tauri-signing-password.txt)"
```

Wichtig: Das Passwort ohne abschließendes Zeilenende setzen
(`--body "$(cat …)"` entfernt das Zeilenende, das `echo` anhängt); das
Tauri-CLI liest beim Signieren eine Zeile ohne Zeilenende.

## Android-Release

Der Android-Zweig der Pipeline (Job `android` in `release.yml`) baut ein
Universal-Release-APK mit den ABIs `aarch64` und `armv7` — das deckt
reale Geräte ab, x86/Emulatoren bleiben raus — und hängt es an die
GitHub-Release, die der `release`-Job zuvor erzeugt hat. Der Build
erzeugt zusätzlich ein AAB; hochgeladen wird nur das APK (AAB dient der
Play-Store-Distribution, zum Sideloading unbrauchbar).

### Signierung

Der Release-APK wird mit einem persönlichen Signier-Keystore signiert
(einmalig erzeugt, lebt außerhalb des Repos — analog zum Desktop-Schlüssel):

```bash
# Einmalige Erzeugung (schon erfolgt); Passwort per openssl rand -base64 24
# in android-release-password.txt (Rechte 600) ablegen.
/usr/lib/jvm/java-17-temurin-jdk/bin/keytool -genkeypair -v \
  -keystore ~/.config/bible-study-notes/android-release.keystore \
  -alias bible-study-notes -keyalg RSA -keysize 4096 -validity 10000 \
  -dname "CN=Bible Study Notes, OU=Personal, O=Personal, C=DE"
```

Die Gradle-Signatur-Konfiguration (`src-tauri/gen/android/app/build.gradle.kts`)
liest drei Umgebungsvariablen und fällt auf den Debug-Schlüssel zurück,
wenn sie fehlen oder der Pfad nicht existiert — der Debug-Fallback ist nur
für lokale Test-Builds da, ein echtes Release braucht den persönlichen
Schlüssel (der Android-Job bricht deshalb ohne Secrets ab):

- `BIBLE_ANDROID_KEYSTORE` — Pfad zur Keystore-Datei
- `BIBLE_ANDROID_KEY_ALIAS` — Key-Alias
- `BIBLE_ANDROID_KEY_PASSWORD` — Passwort für Store **und** Key (gleiches
  Passwort beim Erzeugen gesetzt)

GitHub-Secrets hinterlegen (einmalig):

```bash
base64 -w0 ~/.config/bible-study-notes/android-release.keystore | \
  gh secret set BIBLE_ANDROID_KEYSTORE_BASE64
gh secret set BIBLE_ANDROID_KEY_ALIAS --body "bible-study-notes"
gh secret set BIBLE_ANDROID_KEY_PASSWORD \
  --body "$(cat ~/.config/bible-study-notes/android-release-password.txt)"
```

Der Workflow dekodiert `BIBLE_ANDROID_KEYSTORE_BASE64` zur Build-Zeit in
eine Temp-Datei unter `$RUNNER_TEMP` und setzt `BIBLE_ANDROID_KEYSTORE`
auf diesen Pfad.

### Wichtig: Signaturwechsel auf Geräten

Ein Release-APK lässt sich **nicht** über eine bestehende Debug-
Installation installieren (unterschiedliche Signatur): `adb install -r`
schlägt fehl. Wer vorher Debug-Builds auf dem Gerät hatte, muss die App
zuerst deinstallieren — dabei gehen Notizen und Einstellungen auf dem
Gerät verloren. Vorher über den Export (z. B. PDF oder Markdown) sichern!

### Lokaler Android-Build

```bash
JAVA_HOME=/usr/lib/jvm/java-17-temurin-jdk \
npx tauri android build --target aarch64 armv7
```

`npm run tauri …` frisst Kommando-Zeilen-Flags (npm-Config); stattdessen
`npx tauri` direkt aufrufen. Ohne gesetzte `BIBLE_ANDROID_*`-Variablen
entsteht ein Debug-signierter Build; das Release-APK liegt unter
`src-tauri/gen/android/app/build/outputs/apk/universal/release/`.

Für schnelle Kotlin-Compile-Prüfungen ohne Vollbuild: die Gradle-Tasks
sind flavor-spezifisch — `:app:compileDebugKotlin` ist ambig (Kandidaten
`compileArmDebugKotlin`, `compileUniversalDebugKotlin` u. a.). Und ohne
`ANDROID_HOME` (oder `local.properties`) bricht Gradle mit „SDK location
not found" ab:

```bash
JAVA_HOME=/usr/lib/jvm/java-17-temurin-jdk ANDROID_HOME=~/Android/Sdk \
  sh -c 'cd src-tauri/gen/android && ./gradlew :app:compileUniversalDebugKotlin'
```

### In-App-Updates auf Android

Die App prüft auf Android selbst nach Updates (Einstellungen → Updates;
derselbe Auto-Check wie am Desktop) und lädt das neue APK in den
App-Cache (`cacheDir/updates/update-<version>.apk`, erst `.part`, dann
umbenannt). Der Update-Weg läuft über Rust (`android_updates.rs`) und das
Kotlin-Plugin `UpdatesPlugin` (`gen/android/.../UpdatesPlugin.kt`):

- **Asset-Auswahl:** erwartet wird exakt `Bible.Study.Notes_<version>_universal.apk`
  (productName „Bible Study Notes" mit Punkten, dazu Version und Ziel) —
  kein anderer Treffer auf `_universal.apk` wird eingezogen.
- **Prüfung:** Größe und optional der SHA-256-Digest aus dem Release-Asset
  werden vor der Installation geprüft; nur HTTPS-Links von GitHub-Domains.
- **Installation:** der System-Installer wird über einen FileProvider
  (`de.trstnjmn.biblestudynotes.fileprovider`) geöffnet; dafür ist
  `REQUEST_INSTALL_PACKAGES` nötig — fehlt die Berechtigung, zeigt die
  Update-Seite einen „Berechtigung öffnen"-Knopf und nach der Installation
  einen „Erneut installieren"-Knopf.

### versionCode und versionName

Die Tauri-CLI leitet beim Android-Bau `tauri.properties`
(`src-tauri/gen/android/app/tauri.properties`, gitignoret) aus der
`tauri.conf.json` ab: `versionName` = App-Version, `versionCode` nach der
Formel **`major*1000000 + minor*1000 + patch`** (0.5.0 → 5000). Damit die
Codes pro Release monoton steigen, prüft der Android-Job nach dem Bau mit
`aapt dump badging`, dass das APK genau die aus dem Tag abgeleitete
Nummer trägt — ein niedrigerer Code würde von Geräten mit höherer
Installation abgelehnt. `npm run check:version` prüft zusätzlich die
lokale (falls vorhandene) `tauri.properties` gegen die App-Version.

### Launcher-Icon

Die Android-Launcher-Icons liegen unter `src-tauri/icons/android/` — mit
`tauri icon` aus `src-tauri/icons/icon.png` erzeugt, also dasselbe Motiv
wie das Linux-AppImage (adaptives Icon über
`mipmap-anydpi-v26/ic_launcher.xml`, Hintergrundfarbe passgenau zum
Tile-Grün `#2E7D32`). **Achtung:** `tauri android build` synchronisiert
diese Ordner **nicht** automatisch nach `gen/android` — nach jeder
Icon-Änderung die fünf `mipmap-*`-Ordner, `mipmap-anydpi-v26/` und
`values/ic_launcher_background.xml` manuell dorthin spiegeln.

## Version angleichen und Release taggen

1. Version in **allen drei** Dateien gleichzeitig angleichen:
   `package.json`, `src-tauri/Cargo.toml` (`[package] version`),
   `src-tauri/tauri.conf.json` (`version`).
2. Prüfen (muss beide Richtungen abdecken — gleiche Werte bestehen,
   ein Abweichungslauf schlägt fehl):

   ```bash
   npm run check:version
   ```

3. Committen, Tag setzen und pushen:

   ```bash
   git add -A && git commit -m "Release v0.2.0"
   git tag v0.2.0
   git push origin main --tags
   ```

4. Die Pipeline vergleicht den Tag automatisch mit der App-Version
   (`package.json`); bei Abweichung bricht der Job ab, bevor gebaut wird.

## Erstinstallation (manuelles AppImage)

1. AppImage von der Release-Seite laden
   (https://github.com/trstnjmn/bible-study-notes/releases/latest).
2. Ausführbar machen und starten:

   ```bash
   chmod +x Bible.Study.Notes_*.AppImage
   ./Bible.Study.Notes_*.AppImage
   ```

3. Die Bibel-Datenbank entsteht **auf dem Gerät** erst durch den Import
   einer selbst bereitgestellten EPUB-Datei (siehe README). Es ist keine
   Bibel gebündelt; es werden keine Inhalte von jw.org geladen.

Ab der zweiten Installation übernimmt der Update-Check: Einstellungen →
Updates → „Prüfen“ (manuell) bzw. die automatische Prüfung beim Start
(einstellbar, standardmäßig an). Installation nur nach ausdrücklicher
Bestätigung; danach startet die App neu. Notizen, Einstellungen und die
Bibel-Datenbank bleiben bei jeder Installation unangetastet.

## Fehlerfälle in der App

- **Ungültige Signatur:** Das Update wird abgelehnt, die App meldet den
  Fehler und bietet die Release-Seite an. Es wird nichts installiert.
- **Nicht beschreibbare App-Datei** (z. B. AppImage auf schreibgeschütztem
  Medium): Meldung mit Link zur Release-Seite — dort manuell laden und
  ersetzen.
- **Offline/Netzwerkfehler:** Die manuelle Prüfung meldet den Fehlschlag
  als Meldung; die App bleibt voll nutzbar. Der stille Start-Check bleibt
  bei Fehlern komplett silent.

## Einschränkung: Verlust des privaten Schlüssels

Geht der private Schlüssel oder das Passwort verloren, lassen sich **keine
signierten Updates** mehr erzeugen. Bestehende Installationen laufen weiter
(ihr eingebetteter Public-Key bleibt gültig), können aber keine Updates
mehr empfangen. Ein neu erzeugtes Schlüsselpaar würde eine **manuelle
Neuinstallation** aller Geräte erzwungen, weil die App nur den einmal
eingebetteten Public-Key akzeptiert. Datenverlust gibt es dabei nicht:
Notizen und die Bibel-Datenbank liegen lokal im App-Datenverzeichnis.

## Checkliste vor jedem Release

Befehle, die der Workflow `release.yml` in derselben Reihenfolge fährt:

```bash
npm ci
npx vitest run          # Frontend-Tests
npm run check:content   # Inhalts-Reinheit
npm run check:version   # Versions-Synchronität (package/Cargo/tauri.conf)
# Tag-Passung zur App-Version wird im Workflow automatisch geprüft
(cd src-tauri && cargo test)
```

Danach: Tag setzen und pushen (Abschnitt „Version angleichen und
Release taggen“).