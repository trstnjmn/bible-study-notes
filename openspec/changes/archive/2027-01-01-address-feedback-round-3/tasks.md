# Tasks

## 1. Einstellungen: Seitenleiste und Trennzeichen (#39, #32)

- [x] 1.1 `Position der Seitenleiste` vollständig entfernen: `ReaderSidebarSide`,
  `readerSidebarSide` in `SettingsState`/Defaults/Sanitize, `api.ts`-Payload,
  `settingsCatalog.ts`, `SettingsSection.svelte`-Schlüsselliste,
  `BibleSettings.svelte` (Zeile + `SIDES`), Rust-Registry in
  `src-tauri/src/settings.rs`; verify: `npx vitest run` und `cargo test` —
  `BibleSettings` zeigt keine Zeile, Registry-Test/Defaults ohne Schlüssel,
  gespeicherter Alt-Wert `left` bricht das Laden nicht
- [x] 1.2 Seitenleiste fest rechts: in `AppShell.svelte` und
  `ReadingSurface.svelte` alle `reader-left`/`data-side="left"`-Zweige und
  CSS-Regeln entfernen, nur noch `reader-right` setzen; verify: AppShell- und
  ReadingSurface-Tests prüfen, dass die Seitenleiste (auch mit Alt-Wert `left`)
  rechts gerendert wird
- [x] 1.3 Neue Einstellung `insertSuffix` (Default `" "`) anlegen: TS-Typ/
  Default/Sanitize (1–8 Zeichen, sonst Default) in `settings.svelte.ts`,
  Rust-Registry-Validator in `settings.rs` (nicht leer, max. 8 Zeichen,
  ungültig → Default beim Laden), Katalog-Eintrag in `settingsCatalog.ts`,
  Zeile „Trennzeichen nach Bibelstelle" mit Textfeld `maxlength=8`
  (`data-testid="insert-suffix"`) und Schnellwahl „Leerzeichen" / „; " in
  `BibleSettings.svelte`; verify: Vitest für Persistenz/Default/Fallback und
  Rust-Tests für Default, `; `, ungültige Werte, Registry-Anzahl aktualisiert
- [x] 1.4 Tests der Einstellungs-UI und Kataloge anpassen
  (`BibleSettings.test.ts`, `SettingsSection.test.ts`, `settings.test.ts`,
  `settingsCatalog.test.ts`, `ExternalSearch`-unberührt); verify:
  `npx vitest run` grün, keine Referenz auf `readerSidebarSide` mehr in `src/`

## 2. Layout und Erststart (#37, #35)

- [x] 2.1 Navigationsleiste nie oben: in `AppShell.svelte` im `medium`-Layout
  (Desktop) `SidebarNav` statt `TabStrip` rendern, `TabStrip.svelte` und
  Import/Tests dafür entfernen; `layout-medium`-Raster auf zwei Spalten
  `nav main` umstellen und die Reader-Sidebar-Variante für `medium` auf
  `nav main reader` anpassen; `BottomNav` bleibt für `compact` und `mobile`;
  verify: AppShell-Tests — Medium-Desktop zeigt `SidebarNav` (Testid `side-nav`)
  und kein `tab-nav`, Compact zeigt `BottomNav`, Mobile beide Ausrichtungen
  `BottomNav`; bestehende Reader-Sidebar-Tests grün
- [x] 2.2 Erststart auf Bibel-Seite ohne importierte Bibel: Helfer
  `applyStartupArea()` (oder gleichwertig) ergänzen und in `App.svelte` nach
  `refreshAppStatus()` einmalig aufrufen (`!hasBible` → `setActiveArea("bibel")`,
  sonst Notizen); spätere Status-Refreshes dürfen die Navigation nicht ändern;
  verify: Vitest — Start mit `hasBible=false` landet auf `bibel`, mit
  `hasBible=true` auf `notizen`, manueller Wechsel danach bleibt bis zum
  Neustart erhalten

## 3. Import-Seite, NWT-Verwaltung, jw.org (#34, #35, #36)

- [x] 3.1 jw.org-Verlinkungen entfernen: `ImportHint.svelte` auf reinen
  Erklärungstext ohne Button/Link umbauen, `src/lib/importLinks.ts` löschen
  (`NWT_DOWNLOAD_URL`, `WORKBOOK_DOWNLOAD_URL`, `openImportLink`), alle
  Importe/Aufrufer bereinigen; verify: `ImportHint.test.ts` prüft Text ohne
  Link/Button, `grep -rn "www.jw.org" src/components/ImportHint.svelte src/lib/importLinks.ts`
  leer, `npx vitest run` grün
- [x] 3.2 Import-Seite vereinfachen: in `ImportArea.svelte` die Karte
  „Arbeitsheft (MWB)" und die Karte „Text einfügen" samt zugehöriger Buttons/
  Handler entfernen, die kombinierte Karte auf „Epub / RTF importieren"
  umbenennen (weiter `startGenericImport`, MWB-Automatik über
  `detectImportKind` bleibt); `<PasteNoteDialog />` aus `ImportArea` in
  `AppShell.svelte` verschieben, damit der Einstellungen-Zugang
  (`ImportSettings.svelte`) weiter öffnet; verify: `ImportArea.test.ts` zeigt
  keine `import-mwb-btn`/`import-paste-btn`, Button-Text
  „Epub / RTF importieren"; Settings-Test „Text einfügen" öffnet Dialog weiter;
  bestehende `detectImportKind`-Routing-Tests grün
- [x] 3.3 NWT löschen im Backend: Rust-Befehl `bible_delete` (Transaktion leert
  `bible_verses` + `bible_meta`, Notizen/Ordner/Tags/Einstellungen bleiben),
  in `lib.rs` registrieren; `bibleDelete()` in `api.ts`; Memory-Backend-Spiegel
  in `state.svelte.ts`; verify: `cargo test` — nach `bible_delete` sind
  Bibel-Tabellen leer, Notiz/Ordner/Tag/Einstellung erhalten, `app_status`
  meldet `hasBible=false` und `bibleImportedAt=null`
- [x] 3.4 Import-Seite NWT-Status unten + Lösch-Aktion: in `ImportArea.svelte`
  die NWT-Importkarte ausblenden, sobald `appStatus.hasBible`; NWT-Status
  (Importdatum) mit Schaltfläche „NWT löschen" (`data-testid="delete-nwt-btn"`)
  unterhalb der Aktionskarten rendern; Bestätigungsdialog („Abbrechen"/„NWT
  löschen") analog `DeleteNoteDialog`, nach Bestätigung `bibleDelete()`,
  Lesefläche schließen/leeren, `refreshAppStatus()`, Erfolgsmeldung; verify:
  `ImportArea.test.ts` — mit Bibel keine NWT-Karte, Status+Löschen unter den
  Aktionen, Abbrechen lässt Bibel unverändert, Bestätigen ruft `bibleDelete`,
  Status wird „nicht importiert"; `AppShell.test.ts` für globalen Paste-Dialog
  grün

## 4. Bibelstelle einfügen und Zitate (#32)

- [x] 4.1 Trennzeichen beim Einfügen anwenden: `insertReference` in
  `insertion.ts` hängt `settings.insertSuffix` an den Referenztext an (Trigger-
  Ersetzung, Selektionsersatz, `insertText`); bei Default-Leerzeichen kein
  doppeltes Leerzeichen vor bereits folgendem Whitespace; `reference`-Attribut
  des Zitatknotens bleibt die reine Referenz, `afterPos` zeigt hinter das
  Suffix; Rückgabefeld für den eingefügten Text ergänzen; verify:
  `insertion.test.ts` — Default `" "`, `"; "`, Trigger-Ersetzung, Selektions-
  ersatz, keine Doppelleerzeichen; Rundlauf über `insertBibleReference` in
  `noteEditor.test.ts`
- [x] 4.2 Folgeabsatz beim Zitat-Einfügen: in `insertion.ts` nach dem
  `bibleQuote`-Knoten einen leeren Absatz einfügen und die Selektion dort
  platzieren (statt an das Referenzende); `insertBibleQuote` in `richtext.ts`
  entsprechend angleichen; `BibleArea.createNoteFromSelection` prüfen, dass der
  Folgeabsatz bereits existiert; verify: `insertion.test.ts` und
  `richtext.test.ts` — nach Zitat-Einfügen (Picker, Lesefläche) folgt ein
  leerer Absatz und der Cursor steht darin
- [x] 4.3 Zitat entfernen: `bibleQuote.toDOM` in `richtext.ts` um Knopf
  `button.quote-remove` (`data-quote-remove`, `contenteditable="false"`,
  sichtbares/aria-Label „Zitat entfernen") in der Caption ergänzen; in
  `RichTextEditor.svelte` im bestehenden `onEditorClick` Klick erkennen,
  Knotenposition per `posAtDOM` bestimmen und nur den `bibleQuote`-Knoten
  löschen; normale Blockquotes ohne Kontrolle; verify: `richtext.test.ts` —
  Serialisierung/Parsen erhält den Knopf ohne Schemafehler; Komponenten-/DOM-
  Test klickt „Zitat entfernen", Referenztext bleibt, Undo stellt das Zitat
  wieder her

## 5. Drag and Drop im Explorer (#38)

- [x] 5.1 Drag-Grundmechanik in `ExplorerPane.svelte`: sichtbarer Griff
  (`data-testid="drag-handle-note|folder-…"`, `aria-label="Verschieben"`) an
  Notiz- und Ordnerkarten beider Ansichten; Pointer-Down/Move/Up/Cancel mit
  6-px-Schwelle und `setPointerCapture`, Ghost-Element, Zielerkennung über
  `elementFromPoint` + `data-drop-folder-id`/`data-drop-root` mit
  Hervorhebung; nach Drop `bulkMoveNotes`/`bulkMoveFolders` + Refresh; im
  Suchmodus keine Griffe; verify: `ExplorerPane.test.ts` mit gemockten
  PointerEvents/`elementFromPoint` — Notiz auf Ordner verschiebt, Ordner auf
  Ordner reparentet, Zähler aktualisieren, Abbruch ändert nichts
- [x] 5.2 Drop-Ziele und Mehrfachauswahl: Brotkrümel-Segmente als Ziele
  (inkl. „Alle Notizen" = Wurzel/`null`); gezogenes Mitglied einer aktiven
  Mehrfachauswahl verschiebt alle ausgewählten Notizen bzw. Ordner desselben
  Typs in einem Bulk-Aufruf; verify: `ExplorerPane.test.ts` — Drop auf
  Brotkrümel verschiebt in den Elternordner/Wurzel, Mehrfachauswahl-Notizen
  wandern gemeinsam, Mehrfachauswahl-Ordner wandern gemeinsam
- [x] 5.3 Ungültige Ordnerziele: beim Ziehen eines Ordners alle eigenen
  Nachfahren (aus `foldersState.list`/Parent-Kette) als ungültig markieren,
  Drop ablehnen und Hinweis „Ordner kann nicht in sich selbst verschoben
  werden" (`role="status"`) anzeigen, ohne Backend-Aufruf; verify:
  `ExplorerPane.test.ts` — Ordner auf sich selbst/Nachfahren bewirkt keinen
  Move, Hinweis sichtbar; bestehende Long-Press-/Kontextmenü-Tests grün

## 6. Overlays, Handy-Einstellungen, Android-Updates

- [x] 6.1 Außenklick schließt Overlays: In `DeleteNoteDialog`,
  `DeleteFolderDialog`, `SaveGuardDialog`, `ExternalSearchDialog`,
  `TagManagerDialog`, `NwtImportDialog`, `MwbImportDialog`,
  `GenericImportDialog` und `PasteNoteDialog` den Scrim klickbar machen
  (`onclick` mit `e.target === e.currentTarget`, ruft dieselbe Abbruchfunktion
  wie Escape/Abbrechen); Busy-Sperren (`importFlow.busy`, `busy`,
  laufendes Speichern) beachten; bestehende Scrim-Handler in `AccentPicker`,
  `ReferencePicker`, `ExportFormatDialog`, `FolderPickerDialog`,
  `NewFolderDialog`, `FolderTreeMenu`, `NoteContextMenu`, Explorer-Farb-Popover
  und Editor-Popover prüfen; verify: Vitest je Komponente — Scrim-Klick ruft
  Abbrechen/Close (gleicher Effekt wie Escape), Klick in den Dialog schließt
  nicht, Scrim-Klick während busy schließt nicht; Escape-Tests bleiben grün
- [x] 6.2 Handy-Einstellungen: ganze Karte öffnet Untermenü: in
  `SettingsSection.svelte` die Kartenliste (`phone-card-*`) als ein klickbares
  Ziel umsetzen (Klick auf Kopf, Vorschauzeilen, Pfeil oder Kartenfläche ruft
  `openGroup(id)`; Tastatur `Enter`/`Space`; `role="button"`,
  `tabindex="0"`, `aria-label`), `settings-controls.css` für `cursor:pointer`,
  Trefferfläche und `:active`-Feedback anpassen; Untermenüs, Zurück-/Nav-Up-
  Logik und Suchsprung bleiben; Tablet/Desktop unverändert; verify:
  `SettingsSection.test.ts` — Klick auf Vorschauzeile/Kartenmitte/Pfeil öffnet
  die Gruppe, Zurück führt zur Liste, Suchtreffer öffnet die Gruppe weiterhin,
  Desktop-/Tablet-Tests unverändert grün
- [x] 6.3 Android-Update-Backend: `src-tauri/src/android_updates.rs` mit
  `android_check_update` (GitHub-`releases/latest`, semantischer
  Versionsvergleich, Asset `*_universal.apk`, Notes), `android_download_update`
  (Cache `updates/`, Fortschritt, Größen-/SHA-256-Prüfung soweit von GitHub
  geliefert, Teil-Datei bei Fehler entfernen) und `android_install_update`
  (Paketname-/Signaturvergleich gegen die installierte App,
  `canRequestPackageInstalls`, `ACTION_MANAGE_UNKNOWN_APP_SOURCES`,
  `ACTION_VIEW` auf FileProvider-URI mit Lese-Grant); Kotlin-Plugin in
  `src-tauri/gen/android` analog `UriBridgePlugin`; Manifest um
  `REQUEST_INSTALL_PACKAGES` ergänzen, `file_paths.xml` um
  `<cache-path name="updates" path="updates/"/>`; `reqwest` als direkte
  Rust-Abhängigkeit mit rustls (bereits im Lockfile); verify: `cargo test`
  (Parsing/Asset-Auswahl/Versionsvergleich/Fehlerfälle/Signaturvergleich),
  Android-Build `npx tauri android build` kompiliert
- [x] 6.4 Android-Update-Frontend und Sichtbarkeit: `updatesAndroid.ts`
  implementiert `UpdatesAdapter` über die neuen Befehle und wird in
  `tauriBootstrap.ts` bei `platform() === "android"` registriert;
  `UpdateInstallOutcome`/`UpdateSettings.svelte` um den Berechtigungsfall
  erweitern (Hinweis + „Berechtigung öffnen", danach „Erneut installieren",
  nach Installer-Start Status „Installer geöffnet …"); `settingsCatalog.ts`
  und `SettingsSection.svelte` die Update-Gruppe auch unter Android anzeigen
  (plattformfreigabe statt `desktopOnly`), inkl. Handy-Karte und Suche;
  Auto-Check läuft unter Android nicht blockierend; verify: Vitest —
  Adapter Registrierung je Plattform, Update-Gruppe unter Android sichtbar und
  durchsuchbar, Ablauf „Update verfügbar → bestätigen → Fortschritt →
  Installer geöffnet", Berechtigungsfall; bestehende Desktop-Update-Tests grün
- [x] 6.5 Android-Release und Dokumentation: `tauri.android.versionCode` im
  Release-Workflow aus der Version ableiten (monoton, z. B.
  `major*10000+minor*100+patch`) und `tauri.properties` synchronisieren;
  APK-Asset-Name `Bible.Study.Notes_<version>_universal.apk` im Rust-Check
  verwenden; `docs/RELEASE.md` um Android-Update-Weg und
  `add-android-build`-Spec (Update-Bereich nicht mehr ausblenden) anpassen;
  verify: `npm run check:version`, Workflow-Trockenprüfung, Gerätetest auf dem
  Pixel 4a — ältere Release-APK installieren, Update in der App prüfen, laden,
  Installer bestätigen, neue Version mit erhaltenen Notizen/Einstellungen
  starten; Debug-/Fremd-Key-APK wird mit deutscher Meldung abgelehnt

## 7. Integration und Abnahme

- [x] 7.1 Gesamtprüfung und Dokumentation: `npx vitest run`, `cargo test`,
  `npx svelte-check --tsconfig ./tsconfig.json`, `npm run check:content`,
  `npm run check:version`, Android-Build; Specs/Design bei Abweichungen
  nachziehen; verify: alle Prüfungen grün, keine offenen Validierungswarnungen
  (`openspec validate address-feedback-round-3 --strict`)
- [x] 7.2 Manuelle Prüfung auf Desktop (breit + medium + schmal) und Android:
  Start ohne NWT landet auf Bibel; Import-Seite ohne MWB/Paste, NWT-Status
  unten, NWT löschen mit Rückfrage; Nav nie oben; Drag and Drop von Notiz/Ordner
  inkl. Touch; Zitat einfügen mit Folgeabsatz und entfernen; Trennzeichen
  `; `; alle Dialoge/Popover/Menüs schließen per Außenklick (inkl.
  Bestätigungs- und Importdialoge, auf Android per Tipp); Handy-Einstellungen
  öffnen jede Gruppe per Tipp auf die ganze Karte; Android-Update-Fluss
  (Prüfung, Download, Installer, Daten erhalten); verify: alle Punkte bestanden
  oder als bekannte Limitation notiert, GitHub-Issues #32 und #34–#39 nach
  Abnahme schließen

## Workflow follow-up

- Change nach Abschluss archivieren und die Spec-Deltas in die Haupt-Specs
  übernehmen.
