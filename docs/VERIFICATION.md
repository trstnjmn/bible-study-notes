# Verifikationsaufnahme v0.1.0 (Task-Gruppe 13)

Stand: 28. Dezember 2026, Commit-Stand `777aaff` und nachfolgende Group-13-
Änderungen. Diese Aufnahme dokumentiert die Integrationsverifikation
(Task-Gruppe 13) der OpenSpec-Änderung `build-linux-notes-app`. Alle Prüfungen
liefen lokal; es waren keine realen Publikationsinhalte oder Nutzerdaten
im Spiel.

## 13.1 Test-Suiten und Repo-Reinheit

| Prüfung | Ergebnis |
| --- | --- |
| Frontend (`npx vitest run`) | 25 Dateien, **372 Tests bestanden** |
| Rust (`cargo test` in `src-tauri/`) | **105 Tests bestanden** |
| `git ls-files` nach `.epub`/`.rtf`/`.jwpub`/`Examples/` | leer — sauber |
| `npm run check:content` | bestanden |
| `npm run check:version` | bestanden (0.1.0 in allen drei Dateien) |
| `npx svelte-check --threshold error` | 0 Fehler, 0 Warnungen |

## 13.2 Lokaler AppImage-Build

- **Build:** `npx tauri build --bundles appimage` →
  `src-tauri/target/release/bundle/appimage/Bible Study Notes_0.1.0_amd64.AppImage`
  (100.83 MiB), Release-Profil, Frontend via `beforeBuildCommand` eingebettet.
  Ein harmloser `dead_code`-Warnhinweis in `src-tauri/src/epub.rs`
  (ungelesene Felder von `NwtStaged`) — kein Fehler.
- **Inhalts-Prüfung** (AppImage entpackt, `find`-Scan über den gesamten
  SquashFS-Baum): **kein** `Examples/`, **keine** `*.epub`/`*.rtf`/`*.jwpub`-Dateien,
  **keine** vorgebaute Bibel-Datenbank (`*.db`, `*.sqlite*`, `*.wal`), keine
  Publikationsquelldateien. Enthalten sind nur das App-Binary, Frontend-Ressourcen
  und die WebKitGTK-Laufzeitbibliotheken.
- **Start-Verifikation** (unter `Xvfb :99`, 1280×800, extrahiertes AppRun):
  - Prozess lief durchgehend (> 25 s, von `timeout` mit Exit 124 beendet),
  - Backend initialisiert: SQLite-Datenbank im App-Datenverzeichnis angelegt
    (`~/.local/share/de.trstnjmn.biblestudynotes/bible-study-notes.db`),
  - GTK-Fenster gemappt: Xlib-Enumeration fand das Fenster mit dem Titel
    „Bible Study Notes“,
  - kein Fehler in `stderr` (nur zwei harmlose GTK-Modul-Warnungen über
    optionale GNOME-Zubehör-Module).
- **Einschränkung der Umgebung:** Die visuelle WebKit-Darstellung ließ sich
  unter Xvfb nicht festhalten (kein GPU-/Compositor-Pfad; Screenshots bleiben
  einfarbig). Das ist eine Eigenschaft der Headless-Umgebung, kein Befund an
  der App. Die Sichtprüfung aller Masken bleibt bewusst ein User-Schritt
  (Task 4.5) bzw. lässt sich durch Doppelklick auf dem Desktop nachholen.

## 13.3 End-to-End-Smoke-Test (synthetische Fixtures)

**Fixtures:** Die Rust-Tests erzeugen synthetische EPUB-Zipse im Speicher
(`src-tauri/src/epub.rs`: `build_epub`, `synthetic_full_nwt` — 14 Tests inkl.
Zwei-Phasen-Staging und Commit). Die Frontend-Tests laufen gegen Fake-Adapter
(keine echten Dateien, keine Endpunkte). Es wurde kein realer Publikationsinhalt
verwendet (gesichert durch `npm run check:content`).

**Fluss-Abdeckung** (alle 372 Frontend- und 105 Rust-Tests grün, siehe 13.1):

| Fluss aus Task 13.3 | Abdeckung |
| --- | --- |
| First-Run-Aufforderung | `BibleArea`, `ReadingSurface`, `ReferencePicker`: „Import-Aufforderung“ statt Inhalte, Führung in den Import |
| NWT-Vorschau/Import | `ImportArea`: Dateidialog, validierte Vorschau, Ersetzungswarnung, transaktionaler Commit, Rollback, Kompakt-Bestätigung |
| MWB-Vorschau + Subset/Titel | `ImportArea`: Wochen vorausgewählt, nur Auswahl wird importiert, Titelfallback bei leerem editierten Titel |
| Paste-Fallback | `ImportArea`: `sourceKind: "paste"`, Absätze erhalten, Abbrechen verwirft, Zwischenablage vorbefüllen |
| Rich-Text-Notizbearbeitung | `RichTextEditor`, `NoteEditorPane`, `noteEditor`: Formatierung, Strg+S, Autosave, Kategorie |
| Tippfehler annehmen/ignorieren | `RichTextEditor`: „Johaness 3,16“→„Meintest du Johannes 3:16?“, Übernehmen/Ignorieren, Abschalt-Schalter |
| Picker-Flüsse | `ReferencePicker`: mehrdeutig/eindeutig, Direktsprung, Tap-Einzelseite, Ziehen aufwärts/abwärts, Zitat-Override, „Jedes Mal fragen“ |
| Inline-Referenz in Seitenleiste/Popup | `NoteEditorPane` (Klick öffnet Lesefläche, Index) + `ReadingSurface` (Seitenleiste/Popup/Bottom-Sheet, Fokus-Rückkehr) |
| Bibel-Überblick/Suche/langes Kapitel/Einfügen | `BibleArea` (39/27 Bücher, Psalm 119 mit 176 Versen, Suche + Snippet-Highlights, Einfüge-Brücke) + `insertion.test.ts` |
| Externe Suche | `ExternalSearch` (Opt-in aus, Bestätigung, „Immer direkt“, Fehlerpfade) + `external.rs` (8 Rust-Tests: `site:jw.org`-URL, Prozent-Codierung, Umlaute/ß, Allowlist) |
| Farben: klassisch/custom/dark/system | `AppearanceSection`, `AccentPicker`, `colors.test.ts`, `theme.test.ts` (6 Schemata, custom Akzent, System-Modus folgt `applySystemPreference`) |
| Autosave aus: speichern/verwerfen/abbrechen | `NoteEditorPane` + `AppShell`: Hinweis bei ungespeicherten Änderungen, alle drei Pfade |
| Backup Merge/Ersetzen + Markdown-Export | `DataSettings`: Zusammenführen mit Zählung, Rollback, Ersetzen mit Rückfrage, Export in gewähltes Verzeichnis |
| Resizing 390/768/1024/1440 | `AppShell` (compact/medium/expanded) + `layout.test.ts` (Grenzen 599/600, 1023/1024, 1440) |

**Ergebnis:** Jeder in Task 13.3 genannte Fluss hat automatisierte Tests; die
kompletten Suiten sind grün. Der reale App-Start (13.2) bestätigt zusätzlich,
dass die gebündelte App startet und ihre Datenstruktur anlegt.

## 13.4 Update-Verhalten

`src/lib/updates.test.ts` (14 Tests) und `src/components/UpdateSettings.test.ts`
(9 Tests), alle mit Fake-Adaptern — **kein Kontakt zu echten Endpunkten oder
Nutzerdaten**:

- **Offline:** stiller Start-Check bleibt still (kein Fund, kein Blocker);
  manueller Check zeigt „fehlgeschlagen“ als Meldung, ohne Blocker.
- **Gemockte Release-Metadaten:** neuere Version → Fund mit Release-Hinweisen;
  gleiche/ältere Version → „neueste Version“; stiller Start-Check speichert
  Fund ohne UI; Check aus → keine Prüfung.
- **Ungültige Signatur:** wird abgelehnt, Release-Link angeboten, keine
  Installation.
- **Nicht beschreibbare App-Datei:** Meldung mit Release-Link.
- **Real-App-Start (13.2):** die App lief durchgehend ohne Fehler. Der stille
  Start-Check richtet sich nur an den öffentlichen GitHub-Releases-Feed
  (kein Nutzerdaten-Endpunkt) und ist per Design nicht blockierend. Da Task
  13.4 die Ergebnisse „ohne Kontakt zu echten Nutzerdaten-Endpunkten“
  verlangt, ist die Mock-Abdeckung oben der maßgebliche Nachweis; auf
  Observierung im Live-Betrieb wurde verzichtet.

## 13.5 README / Release-Hinweise

- **README** enthält alle geforderten Angaben: Nicht-Zugehörigkeitshinweis,
  Datenschutz (nur lokal, keine Telemetrie, keine Inhalts-Downloads), externe
  Suche (Opt-in, standardmäßig aus, nur Systembrowser), Hinweis auf mögliche
  Änderungen der Nutzungsbedingungen, persönliche nicht-kommerzielle Nutzung.
- **Kommandos geprüft** (alle vorhanden und passend): `npm run dev/build/check/
  check:content/check:version`, `cargo test/check`, `npm run tauri dev/build`,
  `scripts/setup-linux-deps.sh`, `pkg-config`-Probe.
- **Settings-Werte geprüft:** `externalSearchEnabled: false` (standardmäßig
  aus), `autoUpdateCheck: true` (standardmäßig an), Suchbegriff
  `site:jw.org` schreibgeschützt — deckungsgleich mit README und
  Einstellungen-UI.
- **Git-Review:** `git status`/`git diff` vor Tag `v0.1.0` und bei dieser
  Aufnahme — keine getrackten `Examples/`-Dateien, keine generierten Artefakte
  (AppImage liegt unter `target/`, ist gitignored).

## Nachtrag: Visuelle Nachprüfung der Darstellung unter Xvfb

Nach der obigen Aufnahme gelang die **fensterspezifische Bildfestellung**
(`import -window <id>`) plus **XTEST-Eingaben** (Maus/Tastatur via
`FakeInput`). Damit ließ sich die laufende App endlich echt pixelig prüfen —
die bereits in 13.2 beschriebene Einschränkung (einfarbige Root-Fenster-
Screenshots) war eine Fehlinterpretation: Das Root-Fenster bleibt leer, das
App-Fenster selbst enthält aber korrekte Pixels.

**Methode:** Extrahiertes AppRun unter `Xvfb :99` (1440×1100), Fenster an
(0,0) verankert (sonst versetzen Root- und Fensterkoordinaten bei
Zentrierung), Klicks/Tasten via XTEST, Capture pro Fenster; Hell/Dunkel
vorgesetzt per `themeMode` in der Settings-DB. Nur synthetische Testnotiz,
keine Publikationsinhalte, kein Netzwerk, keine echten Nutzerdaten.

**Geprüfte Darstellung** (Screenshot-Sichtung, beide Modi):

| Ansicht / Layout | Hell | Dunkel |
| --- | --- | --- |
| Notizen-Liste, expanded 1280 (Sidebar-Navi, 3 Spalten) | ✓ | ✓ |
| Notizen-Liste, medium 768 (Tab-Strip, 2 Spalten) | ✓ | — |
| Notizen-Liste, kompakt 390 (Bottom-Bar, 1 Spalte) | ✓ | — |
| Editor 1280 (Toolbar, Titel, Kategorie, Statuszeile) | ✓ (leer) | ✓ (leer) |
| Editor kompakt 390 (Toolbar + Bottom-Bar, Zurück-Pfeil) | — | ✓ |
| Einstellungen 1280 (Gruppen, Hell/Dunkel/System, 6 Schemata, Typografie) | ✓ | ✓ |

**Damit visuell bestätigt:** 3.1 (Breakpoints 390/768/1280 rendern),
3.2 (Bottom-Bar / Tab-Strip / Sidebar-Navi je Layout), 3.3 (1/2/3-Spalten),
4.5 teilweise (Kernansichten in Hell **und** Dunkel, drei Breiten). Der
Fokus-Ring (3.4) ist als grüne Umrandung auf fokussierten Bedienelementen
sichtlich.

**Headless nicht erreichbar — verbleibende User-Schritte:** Lesepopup/-
seitenleiste (benötigt importierte Bibel-DB), Akzent-Farbwähler,
Selection-Toolbar (erfordert Textauswahl), Suchergebnisse (erfordert Notizen),
Dialoge; sowie echtes Touch-, Keyboard- und Softkeyboard-Verhalten (3.4/3.6).

## Bewusst offene User-Schritte

- **3.4 / 3.6 / 4.5:** Die Kern-Darstellung ist nun headless pixelgeprüft
  (Nachtrag oben). Verbleiben: echte Touch-/Keyboard-/Softkeyboard-Checks und
  die nicht headless erreichbaren Masken (Lesefläche, Farbwähler,
  Selection-Toolbar, Suche, Dialoge) auf echtem Gerät bzw. Browser — bewusst
  nicht abgehakt.
- **GitHub-Secrets setzen + Release-Run erneut ausführen** (`docs/RELEASE.md`).

## Nachtrag 2026-12-28: Import-Checks gegen echte Dateien

Zwei Import-Fehler wurden an den echten Referenzdateien
(`Examples/`, lokal und gitignored — gemäß Content-Regeln nicht im Repo
verlinkt) festgestellt und behoben; verifiziert mit einem temporären,
nicht eingecheckten `#[ignore]`-Test, die Logik selbst ist durch
synthetische Fixture-Tests abgedeckt:

- **Arbeitsheft (MWB):** Echtes Kapitel-EPUB markiert Wochen durch
  Datums-Range-Überschriften („4.-10. Januar“, „29. März–4. April“), nicht
  durch „Woche N“. `detect_week` erkennt jetzt zusätzlich Range-Überschriften
  (Text beginnt mit Ziffer + deutscher Monatsname); Range-Wochen bekommen
  fortlaufende IDs und den Titel aus `<title>` (gemischte Schreibweise,
  nicht Versalien). Einleitungs- und Sonderseiten (z. B. Gedächtnismahl-
  programm) werden nicht als Wochen gewertet. Ergebnis: beide echten Dateien
  (Januar–Februar und März–Mai) je 8 Wochen, monatsübergreifende Ranges
  korrekt, `-extracted`-Seiten ignoriert.
- **NWT:** Die echte Combined-Volume-Datei trägt Buch-/Kapitel-Titel in
  Editions-Schreibweisen, die vom Katalog abwichen („Ruth“, „1./2. Chronika“,
  „Esther“, „Epheser“). Fünf Aliase ergänzt (`ruth`, `chronika`-Varianten,
  `esther`, `epheser`). Ergebnis: 66 Bücher, 1189 Kapitel, 31078 Verse —
  vollständige Validierung und Zwischenablage bestanden.

Tests: `cargo test` 107 bestanden (darunter neue Range-/Alias-Tests),
Frontend unverändert (372), `npm run check:content` bestanden.

## Nachtrag 2026-12-29: Mobiles Editor-Layout auf echtem Gerät

Der Kompakt-Editor auf Phones nutzte nur rund die halbe Pane-Höhe: die
Sticky-Werkzeugleiste klemmte am Boden des Inhalts statt am Pane-Boden,
darunter blieb Totspace (Nutzer-Screenshot, Dez 2026). Ursache:
`.editor-root` wurde in der Flex-Spalte `.editor-inner` nicht gestreckt,
`position: sticky; bottom: 0` klebte daher an der Inhaltshöhe. Fix per
CSS: `.editor-root.toolbar-bottom` und dessen `.editor-mount` wachsen in
den freien Pane-Rest; das Desktop-Layout (`toolbarPlacement="top"`) ist
unberührt.

Zudem schrumpfte die App beim Öffnen der Softtastatur nicht: ab
targetSdk 35 erzwingt Edge-to-Edge, dass `adjustResize` das Fenster nicht
mehr verkleinert; die Tastatur kommt nur als IME-Inset an und verdeckte
den Editor-Unterbau. `MainActivity` setzt den unteren Margin der WebView
(das Content-View der Activity, wry: `setContentView(webView)`) auf die
Tastaturhöhe, mit Animations-Callback, damit die App der Tastatur-
Animation folgt statt zu springen. Padding geht nicht (die WebView
ignoriert Padding für Web-Inhalt, dokumentiert in der Klassenkommentar-
Historie). Der Web-Inhalt läuft um: Viewport schrumpft, Werkzeugleiste
und Bottom-Nav bleiben über der Tastatur.

Geräte-Verifikation auf einem Xiaomi 2405CRPFDG („dizi", Android 16 /
API 36), release-signierter APK (per `adb install -r` über v0.3.0
installiert, Daten erhalten): Editor öffnet in voller Pane-Höhe mit
Toolbar unten am Pane; Tastatur schrumpft die App, Eingabezeile und
Toolbar komplett sichtbar; nach dem Zuschlagen der Tastatur volle Höhe
zurück. Suite 590/590, `svelte-check` 0 Fehler, Kotlin-Compile
(`compileUniversalDebugKotlin`) sauber. Die Test-Notiz wurde auf dem
Gerät danach wieder gelöscht.
## Nachtrag 2027-01-01: Android-Update-Fluss und Touch-Prüfungen (Pixel 4a)

Geräte-Verifikation der OpenSpec-Änderung `address-feedback-round-3` auf
einem Pixel 4a (seriell `09241JEC229713`, Android 13, `adb` via USB).
Auf dem Gerät lief der lokale Release-Build 0.5.0 mit TLS-Fix
(`webpki-root-certs` + `tls_certs_only`); als Update-Kandidat diente das
veröffentlichte 0.5.0-APK (`Bible.Study.Notes_0.5.0_universal.apk`), als
„ältere Version" ein lokaler 0.4.9-Build (versionCode 4009, per
`adb install -r -d`).

**Geprüft und bestanden auf dem Gerät:**

- Update-Erkennung: der 0.4.9-Build fand beim Start per GitHub-API
  (HTTPS über Ring + WebPki-Wurzeln) das veröffentlichte 0.5.0 und zeigte
  „Version 0.5.0 ist verfügbar" inkl. Release-Notes; der manuelle Check auf
  0.5.0 meldete „Du nutzt die neueste Version (0.5.0)."
- Bestätigungsdialog vor dem Download („Version 0.5.0 herunterladen und an
  den System-Installer übergeben? Notizen und Einstellungen bleiben
  erhalten.") mit Abbrechen (X auf Mobil) und „Installieren".
- Signatur-Ablehnung (der gerätetestbare Sicherheitspfad): nach
  „Installieren" lud der Client das veröffentlichte APK in den Cache; das
  Kotlin-Plugin verglich Paketname und Signatur gegen die installierte App
  und lehnte ab — Meldung „Die Update-Signatur ist ungültig — das Update
  wurde nicht installiert." (rot, `role="alert"`) mit „Release-Seite
  öffnen"; der System-Installer startete **nicht**, die App blieb auf
  0.4.9. Ursache des Mismatches ist gewollt: lokaler Build signiert mit
  Debug-Key `a53ee0c1…`, veröffentlichte Releases mit Release-Key
  `d6d256b8…`.
- Außenklick: der „NWT löschen"-Dialog (Dialogmitte) schloss per Tipp auf
  den Scrim; der AccentPicker-Sheet per X und per Innen-Tipp.
- Einstellungs-Karten als ganze Klickfläche: Tipp auf die Kartenfläche
  (z. B. „Darstellung") öffnet das Untermenü; Zurück führt zur Liste.
- Import-Seite ohne NWT-Import-Karte und ohne MWB-/„Text einfügen"-Karte,
  mit „Epub / RTF importieren", NWT-Status unten und „NWT löschen" mit
  Rückfrage-Dialog.
- Einstellungen ohne „Position der Seitenleiste"; die UPDATES-Gruppe ist
  auf dem Handy sichtbar (Auto-Check-Toggle, „Prüfen").

**Limitationen (dokumentiert, nicht ein Fehler):**

- Der Happy-Path (Installer-Bestätigung → neue Version startet mit
  erhaltenen Daten) ist mit veröffentlichten Artefakten nicht testbar:
  0.3.0/0.4.1/0.5.0 enthalten die Update-UI nicht, und ein lokaler Build
  mit Release-Key ist ohne den Release-Keystore nicht möglich. Abgedeckt
  durch Unit-Tests (`certificates_match`, `evaluate_release`,
  Ablauf-/Berechtigungspfaden) plus den hier gerätetestbaren
  Ablehnungspfad; der vollständige Pfad wird ab dem nächsten Release mit
  Update-UI erneut geprüft.
- Der obere Streifen (~200 px) ist unter Android System-Geste für
  Pull-down reserviert; Tipps dort erreichen die WebView nicht (beim
  AccentPicker-Sheet blieb der sichtbare Scrim-Ausschnitt genau dort).
  Kein Code-Fehler — auf Desktop ist die Scrim-Fläche groß genug;
  Dialoge mit Mitte-Bildschirm verhalten sich korrekt.
- Der 0.4.9-Testbuild überschrieb die autogenerated `tauri.properties`
  (0.4.9/4009); nach dem Zurücksetzen der Version auf 0.5.0 wurde die
  Datei auf 0.5.0/5000 zurückgesetzt, `npm run check:version` ist grün.

**Suiten zum Dokumentationszeitpunkt:** Vitest 773/773, `cargo test` 205,
`svelte-check` 0 Fehler/0 Warnungen, `check:content` und `check:version`
grün, Android-Release-Build (aarch64+armv7) kompiliert.

## Nachtrag 2027-01-01 (zweiter Teil): Desktop-Manualprüfung breit/medium/schmal

Die Desktop-Prüfung von Task 7.2 lief nicht über die Fenstermanipulation des
Tauri-Fensters (unter KDE Wayland ließ sich die Fensterbreite nicht zuverlässig
auf die Config-Werte bringen), sondern deterministisch über den Vite-Dev-Server
der App plus Headless-Chrome mit exakter Viewport-Breite (1440, 900 und 500 px)
und über CDP gesteuerte echten Mausklicks (`Input.dispatchMouseEvent`);
Beleg-Screenshots `/tmp/opencode/cdp-*.png`, Prüf-Skript
`/tmp/opencode/desk-test.py` (15/15 bestanden).

**Layout (Screenshots desk-b/-m/-c.png bzw. cdp-01):**

- expanded (1440 px): Sidebar-Navigation links, drei Bereiche, kein Top-Nav.
- medium (900 px): schmale Icon-Sidebar links — Spec „Navigation bar is never
  placed on top" erfüllt (kein Top-Tab-Strip).
- compact (500 px): untere Navigationsleiste, kein Top-Nav.
- Start ohne importierte Bibel landet im Bibel-Bereich (adaptive-layout-Spec).
- Keine Abschneidungen/Überlappungen in allen drei Breiten.

**Interaktionen (CDP, echte Mausklicks):**

- Einstellungen: Seitenerliste öffnet „Updates“ und „Darstellung“ als
  Untermenüs; Desktop nutzt wie geplant die Seitenliste, die Karten als ganze
  Klickfläche sind das Handy-Verhalten (gerätetestiert, siehe Erster Nachtrag).
- AccentPicker-Sheet („Eigene Farbe“): öffnet; Klick auf den Scrim links außen
  schließt es (Scrim ist Geschwister-Element des Sheets, `onclick={onCancel}`).
- Import-Seite: ohne MWB-/„Text einfügen“-Karte, mit „Epub / RTF importieren“;
  der Knopf „Datei wählen …“ öffnet den nativen File-Picker, erst danach der
  Import-Dialog — im Browser-Modus (ohne Tauri) nicht erreichbar. Das
  Scrim-Schließen der Modal-Dialoge ist deckungsgleich zum gerätetestierten
  NWT-Löschen-Dialog (`modal-scrim`, Tipp auf den Scrim) und per Unit-Test
  abgedeckt; der Import-Dialog selbst wurde auf dem Gerät bzw. in den Tests
  des Import-Flusses geprüft.

**Hinweis Browser-Modus:** Ohne Tauri läuft die App im Design-Modus mit
In-Memory-Daten (kein NWT-Import, keine Notizen aus der Datenbank); die
Prüfung von Layout und Overlay-Dismissal ist davon unberührt, die
Datenpfade wurden auf dem Gerät bzw. per Suite geprüft.

## Nachtrag 2027-01-01 (dritter Teil): Issues #41 und #42

**#41 Bibelstelle mit Komma („Hes 9:5, 6“):** Das Komma zählt als „und“.
Die Lesefläche zeigt jetzt jeden Vers der Referenz als eigenen Block
(`verseSegments` statt nur `segments[0]`), der Kopf führt alle Segmente
(„… 9:5, 6“), und „Bibelstelle als Zitat einfügen“ übernimmt den kompletten
Körper. Geprüft per Unit-Tests (`ReadingSurface.test.ts`, 3 neue Fälle);
die Suite steht bei 776/776, svelte-check 0/0.

**#42 Schwebender Button über der Bibelstelle:** Ursache war der Top-Sheet
(Handy erzwungen / Tablet-Default): das ganze Sheet scrollte, während der
Body `overflow: visible` hatte — bei langem Vers-Text lief der Text aus dem
geschrumpften Body-Kasten und der (transparent hinterlegte) Footer-Button
lag über dem Text. Der Body scrollt jetzt innerhalb des Sheets
(`overflow-y: auto`, Sheet `overflow: hidden`) wie schon beim Popup-Sheet;
Kopf und Button bleiben fixiert.

## Nachtrag 2027-01-01 (vierter Teil): Issue #45

**Popup schließen nach „Bibelstelle als Zitat einfügen“:** Nach erfolgreichem
Einfügen schließt die Lesefläche jetzt sofort (`closeReader()`); der
Bestätigungs-Toast („Zitat in Notiz eingefügt.“) entfällt — das eingefügte
Zitat in der Notiz ist selbst die Rückmeldung. Geprüft per Unit-Test
(`ReadingSurface.test.ts`); Suite 776/776, svelte-check 0/0.
