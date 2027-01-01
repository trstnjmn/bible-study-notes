# Design

## Context

Die offenen Issues #32, #34–#39 treffen mehrere bestehende Module: die
Import-Seite (`ImportArea.svelte`, `importLinks.ts`), die App-Hülle
(`AppShell.svelte`, `layout.svelte.ts`), den Explorer (`ExplorerPane.svelte`),
das Einfügen von Bibelstellen (`insertion.ts`, `noteEditor.svelte.ts`,
`RichTextEditor.svelte`) sowie die Einstellungs-Registry (TS + Rust). Die
Hinweise aus `redesign-note-explorer` (Drill-down, Mehrfachauswahl,
Bulk-Move) und `mobile-layout` (untere Navigation auf Android) sind bereits
umgesetzt und werden als Grundlage genutzt. Die aktuelle Import-Erkennung
(`detectImportKind` / `startGenericImport`) leitet MWB-Dateien schon heute in
den Arbeitsheft-Pfad um.

## Goals / Non-Goals

**Goals:**
- Alle sieben offenen Issues in einem konsistenten Change umsetzen, mit
  Tests auf Vitest- und Rust-Ebene.
- Bestehende Einstellungs- und Notizdaten bleiben abwärtskompatibel.
- Keine neue Abhängigkeit; Drag and Drop kommt mit Pointer-Events aus.
- Jedes Overlay lässt sich per Außenklick verlassen, ohne bestehende
  Escape-/Abbrechen-Semantik zu verändern.
- Android prüft und lädt Updates selbst über GitHub-Releases und übergibt das
  APK an den System-Installer; Desktop bleibt beim `tauri-plugin-updater`.

**Non-Goals:**
- Kein Umbau des externen Google-Suchdialogs (öffnet `www.google.com`, keinen
  Link auf jw.org).
- Keine Änderung der Datenbankschemata oder der Notizformate.
- Kein Generalumbau des Explorers (Drill-down, Grid/Liste bleiben).
- Kein Entfernen des Paste-Dialogs selbst; nur sein Einstieg auf der
  Import-Seite entfällt.
- Kein stilles Selbst-Update unter Android (vom System nicht erlaubt) und keine
  Play-Store-Anbindung; die Installation bestätigt der System-Installer.
- Kein Umbau der Handy-Einstellungen zu einer durchgehenden Liste; Untermenüs
  bleiben, nur die Klickfläche wächst auf die ganze Karte.

## Decisions

### D1 — Import-Seite: eine Datei-Aktion, Status unten, NWT löschen

- **Aktionen:** Auf der Import-Seite bleiben die NWT-Karte (nur solange keine
  NWT importiert ist) und die kombinierte Karte **„Epub / RTF importieren"**.
  Die Karten „Arbeitsheft (MWB)" und „Text einfügen" werden aus
  `ImportArea.svelte` entfernt. `startMwbImport` bleibt intern bestehen, weil
  `startGenericImport` über `detectImportKind` MWB-Dateien dorthin leitet; der
  Dialog `MwbImportDialog` bleibt erhalten.
- **Paste-Dialog:** `<PasteNoteDialog />` wandert aus `ImportArea.svelte` in
  `AppShell.svelte` (global einmal gerendert), damit der Zugang aus den
  Einstellungen (`ImportSettings.svelte`, öffnet `paste` und wechselt zur
  Import-Seite) weiter funktioniert. Alternative wäre gewesen, den
  Einstellungen-Eintrag ebenfalls zu streichen; das Issue nennt nur die
  Import-Seite.
- **NWT-Status:** Mit importierter NWT wird die Statuszeile (Importdatum +
  Lösch-Aktion) unterhalb der Aktionskarten gerendert; die NWT-Importkarte
  entfällt. Ohne NWT steht die Importkarte oben und der Hinweis
  „Noch nicht importiert" bleibt erreichbar. Der Arbeitsheft-Status bleibt
  Teil des Statussblocks.
- **NWT löschen:** Neuer Rust-Befehl `bible_delete` (in `bible.rs` oder
  `data.rs`, in `lib.rs` registriert), der in einer Transaktion
  `bible_verses` und `bible_meta` leert. Notizen, Ordner, Tags, Einstellungen
  und Lesestatus bleiben unangetastet. Frontend: `bibleDelete()` in `api.ts`,
  Memory-Backend-Spiegel (setzt `hasBible`/`bibleImportedAt` zurück, leert die
  Bibel-Seiten), API-Wrapper, Rückfrage-Dialog im Stil der bestehenden
  Lösch-Bestätigungen (wie `DeleteNoteDialog`: „Abbrechen" / „NWT löschen").
  Nach Bestätigung `refreshAppStatus()`, Bibel-Lesefläche schließen/leeren und
  Statusmeldung setzen. Die bestehende Route eines `reset_all` bleibt
  unverändert.

### D2 — Navigationsleiste: seitlich oder unten, nie oben

`AppShell.svelte` verzweigt künftig:
- `mobile || layout === "compact"` → `<BottomNav />`
- sonst (`medium` und `expanded` auf Desktop) → `<SidebarNav />`

`TabStrip.svelte` wird gelöscht (inkl. Import und Test-Erwartungen). Das
Medium-Raster bekommt wie `expanded` zwei Spalten `var(--nav-w) 1fr` mit den
Bereichen `nav main`; die Reader-Sidebar-Varianten für `medium` werden auf
`nav main reader` (bzw. `nav reader main` entfällt, da die Leseseite immer
rechts ist, siehe D3) angepasst. `reader-top` bleibt für mobile Top-Sheets
unberührt. Die Sidebar bleibt im `expanded`-Layout einklappbar; im `medium`
wird `collapsed` weiterhin nur für `expanded` ausgewertet (Seitenleiste dort
in voller Breite).

Alternative: auf `medium` ebenfalls die untere Leiste nutzen. Dagegen spricht,
dass 600–1023 px auf Desktop genug Platz für eine Seitenspalte bietet und die
bisherige Icon-/Label-Darstellung von `BottomNav` für Einzelpane-Phones
optimiert ist.

### D3 — Seitenleiste immer rechts (#39)

Die Einstellung `readerSidebarSide` wird vollständig entfernt:
- TS: Typ `ReaderSidebarSide`, Feld in `SettingsState`, Default, Sanitize,
  `api.ts`-Payload, `settingsCatalog.ts`-Eintrag, `SettingsSection`-Key-Liste,
  `BibleSettings`-Zeile und `SIDES`-Liste.
- Rust: Registry-Eintrag in `settings.rs` und die zugehörigen Tests.
- UI/CSS: `AppShell` setzt nur noch `reader-right`; die `reader-left`-Regeln
  und `.rs-sidebar[data-side="left"]` in `ReadingSurface.svelte` entfallen.
- Altbestand: Ein gespeicherter Wert `readerSidebarSide=left` in der
  SQLite-`settings`-Tabelle wird ignoriert (Schlüssel nicht mehr in der
  Registry); keine Migration nötig.

### D4 — Trennzeichen und Zitat-Handling (#32)

- **Neue Einstellung `insertSuffix`** (String, Default `" "`): in TS
  `SettingsState`/Defaults/Sanitize (gültig: 1–8 Zeichen, sonst Default),
  in Rust-Registry als String-Validierer (max. 8 Zeichen, nicht leer; ungültig
  → Validierungsfehler beim Setzen, beim Laden greift der Default),
  `settingsCatalog`-Eintrag und eine Zeile in `BibleSettings` mit
  Text-Eingabefeld (`maxlength=8`, `data-testid="insert-suffix"`) sowie
  Schnellwahl-Buttons „Leerzeichen" und „; " (Semikolon + Leerzeichen).
- **Einfügen:** `insertReference` in `insertion.ts` hängt `settings.insertSuffix`
  an den eingefügten Referenztext an (nach Trigger-Ersetzung, Selektionsersatz
  und einfachem `insertText`). Der `reference`-Attributwert des Zitatknotens
  bleibt die reine formatierte Referenz ohne Suffix; `afterPos` wird über das
  Mapping hinter dem Suffix bestimmt. `formatted` im Rückgabewert bleibt die
  reine Referenz; ein neues Feld `insertedText` (oder `suffix`) dokumentiert
  den eingefügten Text für Tests. Kein `trigger`-Sonderfall nötig, da das
  Suffix immer angehängt wird; ein doppeltes Leerzeichen wird vermieden, indem
  bei Default-Leerzeichen und bereits folgendem Whitespace nicht erneut
  angehängt wird (nur für Suffix `" "`).
- **Folgeabsatz beim Zitat:** Nach dem `bibleQuote`-Knoten wird ein leerer
  Paragraph eingefügt und die Selektion in diesen gesetzt (statt wie bisher
  an das Ende der Referenz). `insertBibleQuote` in `richtext.ts` (für die
  Einfügung über die Lesefläche/den Picker) erhält dasselbe Verhalten;
  `BibleArea.createNoteFromSelection` hat den Absatz bereits.
- **Zitat entfernen:** Im `bibleQuote`-DOM wird in der Caption ein Knopf
  `button.quote-remove` (Label „Zitat entfernen", `data-quote-remove`,
  `contenteditable="false"`) ergänzt. Der bestehende `onEditorClick` in
  `RichTextEditor.svelte` erkennt Klicks darauf, ermittelt die Position des
  umgebenden `blockquote` per `view.posAtDOM` und löscht nur diesen Knoten
  (`tr.delete(pos, pos + node.nodeSize)`). Damit greift die History (Undo) und
  Referenztext sowie umgebende Absätze bleiben einfach stehen. Alternative
  wäre ein NodeView gewesen; der Klick-Handler ist kleiner und funktioniert in
  jsdom-Tests ohne Layout.

### D5 — Erststart (#35)

Nach `refreshAppStatus()` in `App.svelte` wird einmalig beim Start geprüft:
`if (!appStatus.hasBible) setActiveArea("bibel")`. Die Prüfung liegt nicht in
`refreshAppStatus` selbst, damit spätere Status-Refreshes (z. B. nach einem
Import oder Löschen der NWT) die aktuelle Navigation nicht überschreiben.
Testbar über einen exportierten Helfer `applyStartupArea()` (oder direkt im
App-Test mit gemocktem Status).

### D6 — jw.org-Verlinkungen (#34)

`ImportHint.svelte` verliert die Link-Schaltfläche und zeigt nur noch den
Erklärungstext. `src/lib/importLinks.ts` (URL-Konstanten + `openImportLink`)
wird gelöscht; Aufrufer/Tests werden angepasst. `NWT_DOWNLOAD_URL` und
`WORKBOOK_DOWNLOAD_URL` kommen nirgends sonst vor. Der externe Google-Dialog
(`external.rs`, `ExternalSearchDialog.svelte`) bleibt unverändert, weil er
`https://www.google.com/search?...` öffnet und keinen Link auf jw.org
darstellt; erwähnt wird nur der Suchbegriff `site:jw.org`.

### D7 — Drag and Drop im Explorer (#38)

- **Mechanik:** Pointer-Events (`pointerdown` mit `setPointerCapture`,
  Schwellwert 6 px, `pointermove`, `pointerup`, `pointercancel`) statt HTML5
  DnD, damit Maus und Touch (Android-WebView) gleich funktionieren. Gestartet
  wird an einem sichtbaren Griff (`drag-handle`, `aria-label="Verschieben"`)
  an Notiz- und Ordnerkarten/Zeilen, damit Scrollen und Long-Press-Kontextmenü
  nicht kollidieren. Während des Ziehens zeigt ein schwebendes Ghost-Element
  das gezogene Element; das Ziel unter dem Zeiger wird per
  `document.elementFromPoint` über `data-drop-folder-id` / `data-drop-root`
  ermittelt und hervorgehoben.
- **Ziele:** Ordner-Einträge (jeweils mit `data-drop-folder-id`) und die
  Brotkrümel-Segmente (inkl. „Alle Notizen" = `null`). Ablegen einer Notiz
  auf einem Ordner → `bulkMoveNotes([id], folderId)`; Ordner → `bulkMoveFolders`.
  Bei aktiver Mehrfachauswahl und gezogenem Mitglied werden alle ausgewählten
  Notizen bzw. Ordner derselben Art bewegt (bestehende Bulk-Befehle, atomar).
- **Zyklus:** Das Backend lehnt einen Zyklus bereits ab; die UI markiert
  Nachfahren des gezogenen Ordners während des Ziehens als ungültig und zeigt
  beim Drop eine Fehlermeldung („Ordner kann nicht in sich selbst verschoben
  werden"), ohne den Zustand zu ändern.
- **Suche:** In der flachen Suchansicht bleibt DnD deaktiviert (keine
  Ordner-Ziele sichtbar, Treffer sind global); die Griffe werden dort
  ausgeblendet.
- **Unterstützung:** `ExplorerPane.svelte` (Handles, Drop-Ziele, Ghost,
  Aufräumen bei `pointercancel`/Unmount), Styles in derselben Datei;
  `refreshNotes()`/`refreshFolders()` nach erfolgreichem Move; bestehende
  Kontextmenü-Aktion bleibt als Tastatur-/Alternativweg erhalten.
- **Tests:** Vitest mit synthetischen PointerEvents und `elementFromPoint`-
  Mock; `bulkMove`-Aufrufe am Memory-Backend prüfen (Notiz moved, Ordner
  reparentet, Mehrfachauswahl, Zyklus abgelehnt, Abbruch ohne Änderung).

### D8 — Außenklick schließt jedes Overlay

- **Gemeinsames Muster:** Alle modalen Overlays legen bereits einen eigenen
  Scrim-Layer über die Seite (`.modal-scrim`, `.search-scrim`,
  `.picker-scrim`, `.sheet-scrim`, `.ctx-scrim`). Sie erhalten einen
  `onclick`-Handler, der nur reagiert, wenn `event.target === event.currentTarget`
  (Klick auf den Scrim selbst, nicht auf Inhalte, die dorthin blubbern) und
  die Abbruchaktion aufruft — dieselbe Funktion, die auch Escape und
  „Abbrechen" nutzen. Klicks innerhalb des Inhalts schließen nichts.
- **Betroffene Komponenten (neu):** `DeleteNoteDialog` (`onCancel`),
  `DeleteFolderDialog` (`onCancel`), `SaveGuardDialog` (Verwerfen/Abbrechen wie
  Escape), `ExternalSearchDialog` (`onCancel`), `TagManagerDialog`
  (`closeTagManager`, sofern keine laufende Aktion), `NwtImportDialog`,
  `MwbImportDialog`, `GenericImportDialog` (`closeImportDialog`),
  `PasteNoteDialog` (`onCancel`) — jeweils mit bestehendem `data-testid` am
  Scrim, damit Tests den Klick auslösen können. Bereits vorhanden und nur zu
  prüfen/abzusichern: `AccentPicker` (`.sheet-scrim`),
  `ReferencePicker` (`.picker-scrim`), `ExportFormatDialog`,
  `FolderPickerDialog`, `NewFolderDialog`, `FolderTreeMenu`,
  `NoteContextMenu`, Explorer-Farb-Popover (`folder-color-scrim`) und die
  Editor-Popover (`onOutsideMousedown` in `RichTextEditor.svelte`).
- **Busy-Guard:** Wo Escape/Abbrechen während einer laufenden Operation
  gesperrt sind, gilt das auch für den Außenklick: Import-Dialoge prüfen
  `importFlow.busy`, der externe Suchdialog `busy`, Ordner-/Tag-Aktionen ihren
  jeweiligen `busy`-Zustand. `DeleteNoteDialog`/`DeleteFolderDialog` haben
  keinen Busy-Zustand (Löschen ist ein einziger Aufruf und schließt danach).
  `SaveGuardDialog` schließt beim Außenklick wie „Verwerfen" nur, wenn kein
  Speichern läuft.
- **Feuerprobe:** Klick auf „Busy"-Buttons oder Text außerhalb des Dialogs darf
  den Scrim nicht auslösen; `target === currentTarget` verhindert das.
- **Kein Pointer-Down:** Bewusst `click` statt `pointerdown`, damit ein
  Drag/Scroll, das im Dialog beginnt und außerhalb endet, ihn nicht versehentlich
  schließt.
- **Tests:** Je Komponente ein Vitest-Fall „Klick auf Scrim schließt / ruft
  gleiche Abbruchfunktion wie Escape", „Klick in den Dialog schließt nicht",
  bei den vier Busy-Fällen „Klick auf Scrim während busy schließt nicht".
  Bestehende Escape-Tests bleiben unverändert.

### D9 — Handy-Einstellungen: ganze Karte öffnet das Untermenü

- **Verhalten:** Die Kartenliste (`.ms-card`) und die Gruppen-Untermenüs
  (`phoneGroup`) bleiben vollständig erhalten. Die Karte ist künftig ein
  einzelnes klickbares Element (bzw. der bestehende Kopf-Button deckt mit
  einem umschließenden Klick-Handler die gesamte Karte ab): Klick/Tipp auf
  Kopf, Vorschauzeile, Chevron oder freie Fläche der Karte ruft
  `openGroup(group.id)`, also `phoneGroup = id`, `activeGroup = id`,
  Suche schließen und Scroll zurücksetzen. Innerhalb der Karte liegen auf dem
  Handy keine eigenen Buttons/Links, sodass keine verschachtelten Klickziele
  entstehen; die Vorschauzeilen bleiben reine Anzeige.
- **Umsetzung:** In `SettingsSection.svelte` wird der bisherige
  `.ms-head-btn`-/Zeilen-Klickpfad durch einen Klick- und
  Tastatur-Handler auf `.ms-card` ersetzt (`role="button"`,
  `tabindex="0"`, `aria-label` mit Gruppenname, `Enter`/`Space` öffnen), die
  `phone-card-*`-Testids bleiben am Container; CSS in `settings-controls.css`
  gibt der Karte `cursor: pointer`, `:active`-Feedback und entfernt die
  Begrenzung des Trefferbereichs auf den Pfeil. Akzente/abgeleitete
  Barrierefreiheit (`aria-expanded` bleibt entbehrlich, da die Karte in die
  Unteransicht wechselt).
- **Grenze:** Nur die Handy-Ansicht (`phone = isMobile() && compact`) ist
  betroffen. Tablet/Desktop (`compact` auf schmalem Desktop-Fenster) behalten
  die bisherige Seiten-/Gruppen-Navigation ohne Kartenuntermenüs.
- **Zurück/Nav-Up:** Unverändert — Zurück-Pfeil, Escape-artiges Nav-Up und
  Zurück-Taste führen von der Gruppe zur Kartenliste; die bestehende
  `phoneGroup`-Logik inklusive Suche (Treffer in Gruppe springt direkt in die
  Gruppe) bleibt.
- **Tests:** `SettingsSection.test.ts` erweitert: Tipp auf Vorschauzeile,
  auf die Kartenmitte und auf den Pfeil öffnet die Gruppe; Zurück führt zur
  Liste; Suchtreffer öffnet weiterhin die Gruppe; Desktop/Tablet-Verhalten
  unverändert. Bestehende Tests, die nur den Pfeil klicken, werden auf die
  Karte umgestellt.

### D10 — Android-App-Updates über GitHub-Release und System-Installer

- **Warum eigener Weg:** `tauri-plugin-updater`/`-process` unterstützen Android
  nicht (Design von `add-android-build`); Android erlaubt zudem kein stilles
  Selbst-Update. Die Release-Pipeline veröffentlicht bereits ein signiertes
  Universal-APK (`Bible.Study.Notes_<version>_universal.apk`). Die App nutzt
  GitHub Releases direkt.
- **Backend (Rust + Kotlin):** Neues Modul `src-tauri/src/android_updates.rs`
  (nur unter `#[cfg(target_os = "android")]` aktiv, Desktop-Stub für Tests).
  Befehle:
  - `android_check_update` — holt `https://api.github.com/repos/trstnjmn/bible-study-notes/releases/latest`
    (HTTP-Client `reqwest` mit rustls, bereits transitiv über den Updater im
    Lockfile; als direkte Abhängigkeit nur für Android bzw. mit gleicher
    Feature-Menge), liest `tag_name` und das Asset mit Endung
    `_universal.apk`, vergleicht semantisch mit der installierten Version
    (`version` aus dem Build/`tauri.android.versionName`), liefert
    `{ status, version, notes, assetUrl, assetSize }` mit denselben Status wie
    `UpdateCheckResult` plus `downloading`/Fehler. Netzwerkfehler, Rate-Limit
    oder fehlendes Asset → `failed`/`unavailable`, nie ein Absturz. Release-
    Hinweise (`body`) werden wie am Desktop gekürzt/angezeigt.
  - `android_download_update` — lädt das APK mit Fortschritt (Chunks) nach
    `cacheDir/updates/update-<version>.apk`, prüft gemeldete Größe (falls
    vorhanden) und SHA-256 des Assets aus der Release-API, wenn GitHub
    `digest` liefert; bereinigt alte APKs im `updates/`-Ordner. Abbruch/
    Fehler löscht die Teil-Datei.
  - `android_install_update` — öffnet den Android-System-Installer für die
    geladene Datei über `FileProvider` (`${applicationId}.fileprovider`,
    `file_paths.xml` um `<cache-path name="updates" path="updates/"/>`
    erweitern) und `ACTION_VIEW`/`application/vnd.android.package-archive` mit
    `FLAG_GRANT_READ_URI_PERMISSION | FLAG_ACTIVITY_NEW_TASK`. Vorher:
    - **Signaturprüfung:** PackageManager der installierten App und
      `PackageManager.getPackageArchiveInfo(path, GET_SIGNING_CERTIFICATES)`
      vergleichen Paketname `de.trstnjmn.biblestudynotes` und
      Signaturzertifikat (SHA-256); bei Abweichung deutscher Fehler
      („Die Update-Signatur ist ungültig …") und kein Installer.
    - **Berechtigung:** `canRequestPackageInstalls()` prüfen; fehlt sie,
      liefert der Befehl `needsPermission` und öffnet
      `ACTION_MANAGE_UNKNOWN_APP_SOURCES` mit `package:`-URI für die eigene
      App. Nach Rückkehr startet der Nutzer die Installation erneut; die
      bereits geladene Datei bleibt im Cache und wird wiederverwendet.
  - Kotlin-Erweiterung in `MainActivity.kt` (oder einer neuen
    `UpdatePlugin.kt` in `de.trstnjmn.biblestudynotes`, analog `UriBridgePlugin`)
    für die Intent-/PackageManager-Aufrufe; Rust ruft sie über die bestehende
    Plugin-Brücke (`uri_bridge`-Muster, JNI/`run_mobile_plugin`). Die
    Manifest-Berechtigung `android.permission.REQUEST_INSTALL_PACKAGES` wird
    ergänzt. Kein `FileProvider`-Umbau nötig, nur der `updates`-Pfad.
- **Frontend:** Neuer Adapter `src/lib/updatesAndroid.ts` implementiert
  `UpdatesAdapter` (`check` → `android_check_update`; `install` →
  `android_download_update` mit Fortschritt + `android_install_update`),
  registriert in `tauriBootstrap.ts` wenn `platform() === "android"`.
  `UpdateInstallOutcome` wird um `{ kind: "needs-permission"; message: string }`
  oder eine erweiterte Fehlermeldung ergänzt; `UpdateSettings.svelte` zeigt
  bei `needsPermission` den deutschen Hinweis mit Knopf „Berechtigung öffnen"
  (statt reinem Fehler) und nach Rückkehr „Erneut installieren". Die
  bestehende UI (Version, Auto-Check-Schalter, manuelle Prüfung,
  Bestätigungszeile, Fortschritt, Release-Link) wird wiederverwendet; on
  Android öffnet der Installer asynchron, der Status wechselt nach Aufruf zu
  „Installer geöffnet — Installation dort bestätigen" (kein `installed`-Erfolg
  vorgeben, da der Nutzer abbrechen kann).
- **Sichtbarkeit:** `settingsCatalog.ts`: `desktopOnly` für `updates` durch
  `unsupported: []`/`android`-fähig ersetzen (Feld ggf. in `desktopOnly`
  umbenennen oder auf `platforms: ["desktop","android"]` umstellen; alle
  Konsumenten in `SettingsSection.svelte` und Tests anpassen). Die
  Update-Gruppe erscheint damit in der Android-Navigation, der Handy-Karte und
  der Suche. `tauriBootstrap.test.ts` erwartet Adapter auch unter Android.
- **Autostart:** Der bestehende Auto-Check beim Start (`autoCheckUpdates` in
  den Einstellungen) läuft auch auf Android; Fehler bleiben still/nicht
  blockierend wie am Desktop.
- **Versionierung/Release:** `tauri.android.versionCode` muss pro Release
  monoton steigen (Release-Workflow setzt ihn aus der Version, z. B.
  `major*10000+minor*100+patch`; aktuell `0.3.0`/`3000` ist veraltet und wird
  auf die App-Version synchronisiert). Signiert wird weiter mit demselben
  persönlichen Key (Release-Workflow/`add-android-build`), sodass das neue APK
  über die alte Installation passt; Debug-Builds mit anderem Key werden von
  der Signaturprüfung mit klarer Meldung abgelehnt. `docs/RELEASE.md` und
  `.github/workflows/release.yml` (Version-Code setzen, Asset-Name/Doku)
  werden angepasst; das APK-Asset bleibt `Bible.Study.Notes_<version>_universal.apk`.
- **Sicherheit:** Download nur über HTTPS von `github.com`/`objects.githubusercontent.com`
  (Redirects erlaubt, Ziel-Host validiert), APK nur im app-privaten Cache,
  Dateiname aus der geprüften Version statt aus der URL; kein Ausführen ohne
  System-Installer-Bestätigung.
- **TLS-Wurzelzertifikate auf Android (Geräte-Fix):** `reqwest` 0.13 mit
  `rustls-no-provider` compiliert auf Android immer `rustls-platform-verifier`;
  ohne JVM-Initialisierung panic't `Verifier::new` mit „Expect
  rustls-platform-verifier to be initialized" (auf dem Pixel 4a als SIGABRT beim
  Auto-Update-Check beobachtet). Entscheidung: gebündelte
  Mozilla-Wurzelzertifikate aus `webpki-root-certs = "1"`
  (`TLS_SERVER_ROOT_CERTS`, fertiges X.509-DER) per
  `reqwest::tls::Certificate::from_der` bauen und über `.tls_certs_only(roots)`
  übergeben — der einzige Android-sichere Pfad in reqwest 0.13.5 (letzter
  `else`-Zweig → `with_root_certificates`, Platform-Verifier umgangen,
  Ring-Provider bleibt via `install_default()` aktiv). Verworfen:
  `rustls-native-certs` (kein Android-Support), `webpki-roots` 0.26
  (kaputter Semver-Shim) bzw. 1.0 (nur TrustAnchor-API, keine DER-Zertifikate),
  vollständige `rustls-platform-verifier`-Init (Gradle-Maven + Kotlin + JNI
  unverhältnismäßig schwer). Geräte-verifiziert: stabiler Prozess, HTTPS-
  Request gegen die GitHub-API komplett (netstats ~100 KB empfangen).
- **Tests:** Rust-Tests für Versions-/Asset-Auswahl, `latest`-Parsing,
  Fehlerfälle, Download-Größen-/Digest-Check (mit lokalem HTTP-Server oder
  injizierbarem Client), Signatur-/Paketnamen-Vergleich (JVM-loser Pfad bzw.
  Kotlin-Unit-Test, soweit im Repo üblich), Frontend-Vitest für
  Adapterregistrierung unter Android, Sichtbarkeit der Gruppe, Ablauf
  inkl. `needsPermission`; Gerätetest auf dem Pixel 4a mit echtem Release-APK.

## Risks / Trade-offs

- **Medium-Layout-Umbau:** Grid-Regeln für `medium` + Reader-Sidebar müssen
  sauber zusammenspielen; viele bestehende AppShell-Tests erwarten `TabStrip`
  → Tests gezielt auf `SidebarNav`/`BottomNav` umstellen.
- **Pointer-DnD und Scrollen:** Ein zu früh startender Drag blockiert
  Touch-Scrolling; deshalb Griff-Start + Schwellwert. Auf schmalen Screens
  müssen die Griffe ausreichend groß (44 px Touch-Ziel) und nicht mit dem
  Long-Press-Menü kollidieren.
- **Neue Rust-Einstellung:** Registry-Anzahl und Tests (`registry_has_all_
  documented_settings`, Defaults) müssen mitgezogen werden; alte gespeicherte
  `insertSuffix`-Werte sind noch nicht vorhanden (Default greift).
- **NWT löschen:** Offene Lesefläche/Referenzen nach dem Löschen könnten
  verwaist wirken; nach Bestätigung wird die Lesefläche geschlossen bzw. der
  Bibel-Bereich auf den leeren Zustand aktualisiert.
- **Suffix bei Trigger-Ersetzung:** Wenn direkt nach dem Trigger weitere
  Zeichen folgen, entsteht ggf. ein Leerzeichen vor vorhandenem Text — das
  entspricht der Anforderung (Trennzeichen direkt nach der Stelle).
- **Außenklick vs. Drag:** Da Scrims auf `click` statt `pointerdown` hören,
  bleibt Drag-and-Drop im Explorer unberührt; ein Klick, der auf dem Scrim
  beginnt und im Dialog endet, schließt nicht (Zielprüfung).
- **Android-Update-Rechte:** `REQUEST_INSTALL_PACKAGES` ist eine sensible
  Berechtigung, aber für selbst verteilte APKs der einzige Weg; die App fragt
  sie nur im Update-Fluss an und erklärt den Schritt auf Deutsch. GitHub-API
  ohne Token hat ein Rate-Limit (60 Anfragen/Stunde pro IP) — für manuelle und
  tägliche Auto-Checks ausreichend; bei 403 wird ein nicht blockierender
  Fehler gezeigt.
- **Add-android-build-Konflikt:** Dessen Spec sagte „Update-Bereich unter
  Android ausgeblendet". Das wird dort auf „Updater-/Process-Plugin nur
  Desktop" reduziert; Android-Updates sind Gegenstand von `android-updates`
  in diesem Change.

## Migration Plan

1. Keine DB-Schema-Migration. Die Rust-Registry verliert `readerSidebarSide`
   und gewinnt `insertSuffix`; alte `settings`-Zeilen bleiben liegen und werden
   ignoriert. Backup-Import bleibt unberührt.
2. UI- und Backend-Änderungen werden in der Reihenfolge Specs/Tasks umgesetzt;
   Rollback ist ein normaler `git revert` des Change-Commits (keine
   irreversiblen Datenänderungen; ein evtl. gelöschtes NWT muss neu importiert
   werden).
