# Proposal

## Why

Nach dem Release von v0.5.0 hat der Nutzer die App erneut im Alltag getestet und
sieben offene GitHub-Issues (#32, #34–#39) gesammelt. Sie betreffen das
Einfügen von Bibelstellen, die Navigations- und Import-Oberfläche, den
Bibel-Erststart, jw.org-Verlinkungen sowie Drag-and-Drop im Notiz-Explorer.
Dazu kommen Beobachtungen aus der Geräte-Nutzung: Popups und Modals lassen sich
nicht überall per Außenklick schließen, auf dem Handy öffnen die
Einstellungs-Karten nur über einen schmalen Bereich, und auf Android fehlt ein
Weg für automatische App-Updates. Diese Änderung bündelt alles, damit die App
aufgeräumter, geräteunabhängig navigierbar und im Alltag schneller aktuell
bleibt.

## What Changes

- **Abstand und Zitat-Handling (#32):** Nach jeder eingefügten Bibelstelle wird
  automatisch ein Trennzeichen gesetzt (Standard: ein Leerzeichen), einstellbar
  auf z. B. Semikolon + Leerzeichen oder ein eigenes Zeichen. Wird der Vers-Text
  als Zitat eingefügt, folgt danach automatisch ein leerer Absatz zum
  Weiterschreiben. Eingefügte Zitatblöcke lassen sich per Schaltfläche wieder
  entfernen, ohne die Bibelstelle selbst zu löschen.
- **jw.org-Verlinkungen entfernen (#34):** Alle klickbaren Verlinkungen auf
  www.jw.org entfallen (Import-Hinweise mit Download-Link). Die Hinweise bleiben
  als reiner Informationstext erhalten. Die opt-in-Google-Suche bleibt
  unverändert, da sie keinen Link auf jw.org öffnet.
- **Erststart und NWT-Verwaltung (#35):** Solange keine Bibel importiert ist,
  startet die App auf der Bibel-Seite. Ist die NWT importiert, blendet die
  Import-Seite „Neue Bibel-Datei (NWT)" aus und bietet stattdessen das Löschen
  der importierten NWT an (mit Rückfrage).
- **Import-Seite aufräumen (#36):** Die Karte „Arbeitsheft (MWB)" entfällt, weil
  der gemeinsame Datei-Import MWB-Dateien automatisch erkennt; „Eigene EPUB- oder
  RTF-Datei" heißt künftig „Epub / RTF importieren". Die Karte „Text einfügen"
  verschwindet von der Import-Seite (der Einstellungen-Zugang bleibt erhalten).
  Sind NWT-Daten bereits importiert, erscheinen die zugehörigen Statusmeldungen
  und die Lösch-Aktion ganz unten auf der Seite.
- **Navigationsleiste nie oben (#37):** Die obere Navigationsleiste im mittleren
  Breitenbereich entfällt. Auf Desktop und großen Bildschirmen sitzt die
  Navigation seitlich, auf schmalen Geräten und Mobilgeräten unten.
- **Drag and Drop im Explorer (#38):** Notizen und Ordner lassen sich auf der
  Notizen-Seite per Drag and Drop verschieben — in Ordner hinein oder über die
  Brotkrümel wieder heraus. Mehrfachauswahlen werden gemeinsam verschoben;
  ungültige Ordnerziele (Zyklus) werden abgelehnt.
- **Position der Seitenleiste entfernen (#39):** Die Einstellung „Position der
  Seitenleiste" entfällt; die Bibel-Seitenleiste steht immer rechts. Alte
  gespeicherte Werte werden ignoriert.
- **Außenklick schließt Overlays:** Jedes offene Popup, Modal, Sheet, Menü oder
  Popover schließt beim Klick/Tipp außerhalb seines Inhalts — mit denselben
  Abbruch-Semantiken wie Escape bzw. „Abbrechen". Läuft im Overlay gerade eine
  Operation, bleibt es wie bei Escape geschützt.
- **Handy-Einstellungen mit ganzer Kartenfläche:** Die Kartenliste mit ihren
  Untermenüs bleibt auf dem Handy erhalten. Statt nur Pfeil oder Kopfzeile öffnet
  künftig die gesamte Karte (inklusive Vorschauzeilen) den zugehörigen
  Unterbereich; Zurück führt weiter zur Kartenliste.
- **Android-App-Updates:** Unter Android wird die Updates-Gruppe in den
  Einstellungen sichtbar und prüft wie am Desktop automatisch bzw. manuell die
  neueste GitHub-Release. Ein gefundenes Universal-APK wird nach Bestätigung mit
  Fortschritt geladen, auf gleiche Signatur geprüft und an den Android-System-
  Installer übergeben (Android erlaubt kein stilles Selbst-Update). Fehlt die
  Berechtigung „Unbekannte Apps installieren", führt die App zum Systemdialog;
  Notizen und Einstellungen überleben das Update.

## Capabilities

### New Capabilities

- `reference-insertion`: Verhalten beim Einfügen von Bibelstellen und Zitaten in
  Notizen (Trennzeichen, Folgeabsatz, Zitat entfernen).
- `dialog-dismissal`: Einheitliches Schließen von Dialogen, Sheets, Popups,
  Popovern und Kontextmenüs per Klick/Tipp außerhalb des Inhalts.
- `android-updates`: Update-Prüfung, Download, Berechtigung und Übergabe an den
  Android-System-Installer sowie die Sichtbarkeit der Updates-Einstellungen unter
  Android.

### Modified Capabilities

- `adaptive-layout`: Navigationsleiste seitlich oder unten statt oben; Start auf
  der Bibel-Seite, solange keine Bibel importiert ist.
- `content-import`: Vereinfachte Import-Seite mit automatischer MWB-Erkennung,
  kein Paste-/MWB-Eigenaktion, NWT-Status unten, NWT löschen, keine
  jw.org-Verlinkungen mehr.
- `note-folders`: Drag and Drop zum Verschieben von Notizen und Ordnern.
- `settings`: „Position der Seitenleiste" entfernt (Seitenleiste immer rechts);
  neues Einstellungsfeld für das Trennzeichen nach Bibelstellen; auf dem Handy
  öffnet die ganze Einstellungskarte ihr Untermenü.

## Impact

- **Import:** `ImportArea.svelte`, `ImportHint.svelte`, `importLinks.ts`,
  `ImportArea.test.ts`, `ImportHint.test.ts`; der Paste-Dialog wird global
  erreichbar gehalten (Einstellungen-Zugang).
- **Bibel/NWT:** neuer Rust-Befehl zum Löschen der Bibel-Datenbank inkl.
  API-/Memory-Backend-Spiegel und Status-Aktualisierung; Start-Routing in
  `App.svelte`/Statusmodul; `ImportArea` mit Rückfrage und Lösch-Aktion.
- **Layout:** `AppShell.svelte` (Navigation im medium-Bereich, Grid-Regeln,
  Seitenleiste immer rechts), `TabStrip.svelte` entfällt, `layout`-Tests.
- **Explorer:** `ExplorerPane.svelte` mit Pointer-basiertem Drag and Drop
  (Maus + Touch), Nutzung der bestehenden Bulk-Move-Befehle; Kontextmenü-
  Verschieben bleibt als Alternative erhalten.
- **Editor:** `insertion.ts`, `noteEditor.svelte.ts`, `richtext.ts`,
  `RichTextEditor.svelte` (Zitat entfernen), `settings.svelte.ts`,
  `settingsCatalog.ts`, `src-tauri/src/settings.rs`.
- **Overlays:** Scrim-Handler in `DeleteNoteDialog`, `DeleteFolderDialog`,
  `SaveGuardDialog`, den vier Import-Dialogen, `TagManagerDialog` und
  `ExternalSearchDialog`; bestehende Außenklick-Handler in `AccentPicker`,
  `ReferencePicker`, `ExportFormatDialog`, `FolderPickerDialog`,
  `NewFolderDialog`, `NoteContextMenu`, `FolderTreeMenu`, Explorer-Farb-Popover
  und Editor-Popover bleiben erhalten bzw. werden abgesichert.
- **Handy-Einstellungen:** `SettingsSection.svelte` und
  `settings-controls.css` (ganze `.ms-card` als Klickfläche, Untermenüs und
  Zurück-Navigation bleiben), zugehörige Tests.
- **Android-Updates:** neues Rust-/Kotlin-Modul für Release-Abfrage, APK-Download
  in den Cache und System-Installer-Übergabe; `AndroidManifest.xml`
  (`REQUEST_INSTALL_PACKAGES`, FileProvider-Pfad), `updates.ts` /
  neuer Android-Adapter, `tauriBootstrap.ts`, `App.svelte`,
  `settingsCatalog.ts`, `UpdateSettings.svelte`, `docs/RELEASE.md`;
  `add-android-build` wird angepasst, damit dessen Aussage „kein Update-Bereich
  unter Android" nicht widerspricht. Die direkte `reqwest`-Nutzung ist bereits
  transitiv über `tauri-plugin-updater` im Lockfile; keine neue npm-Abhängigkeit.
- **Tests:** Vitest-Suiten der betroffenen Komponenten, `cargo test`,
  `svelte-check`, `npm run check:content`, `check:version`.
- **Keine Änderung an Notizformaten** (Zitate bleiben bestehende
  `bibleQuote`-Knoten) und keine DB-Schema-Migration.
