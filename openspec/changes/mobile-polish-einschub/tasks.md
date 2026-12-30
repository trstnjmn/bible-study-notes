# Tasks

## 1. Einstellungen: Öffnungsart „Einschub oben"

- [x] 1.1 `src/lib/settings.svelte.ts`: `ReaderOpenIn` um `"topsheet"`
  erweitern (Typ + `oneOf`-Validierung; `auto` bleibt als Legacy-Wert
  gültig, Default bleibt `auto`); `src/lib/settingsCatalog.ts`:
  Katalogeintrag für `readerOpenIn` aktualisieren (keine „Automatisch"-
  Erwähnung mehr, Option „Einschub oben" + Keywords „Einschub", „oben",
  „top"); verify: vitest — `setSetting("readerOpenIn", "topsheet")`
  persistiert und übersteht `loadSettings`; `auto` und `topsheet` sind
  gültig, unbekannte Werte fallen auf `auto` zurück; bestehende
  Settings-Tests grün

- [x] 1.2 `src/components/BibleSettings.svelte`: Option „Automatisch"
  aus „Öffnen in" entfernen; Tablet (`isMobile()`, nicht compact):
  Optionen „Einschub oben" (Default, aktiv bei `auto`/ungesetzt),
  „Seitenleiste", „Popup"; Desktop: „Seitenleiste" (Default, aktiv bei
  `auto`/ungesetzt), „Popup"; Handy (`isMobile()` + `layout ===
  "compact"`): die Zeile „Öffnen in" ganz ausblenden (Surface ist erzwungen
  Einschub oben) ebenso wie „Position der Seitenleiste" und „Breite der
  Seitenleiste"; verify: vitest — auf Tablet-Viewport drei Optionen mit
  „Einschub oben" aktiv bei frischem Default, auf Desktop zwei Optionen
  mit „Seitenleiste" aktiv, auf Handy-Viewport ist keine der drei Zeilen
  im DOM

## 2. Lesefläche: Top-Sheet

- [x] 2.1 `src/lib/reading.svelte.ts`: `ReaderSurfaceKind` um
  `"topsheet"` erweitern; `readerSurfaceFor` plattform-/layoutbewusst
  machen — Handy (`isMobile()` + compact, beide Ausrichtungen) immer
  `topsheet` (gespeicherte Wahl ignorieren), Tablet: gespeichertes
  `topsheet` bzw. `auto`/leer → `topsheet`, Desktop: `sidebar`/`popup`
  wie gespeichert, `auto`/leer → `sidebar` (kein layoutabhängiges Popup
  mehr), gespeichertes `topsheet` → `sidebar` (Decision 1);
  verify: vitest (erweiterung von `ReadingSurface.test.ts`
  „Placement-Matrix") — 4×3-Matrix (Option `auto`/`sidebar`/`popup`/
  `topsheet` × Plattform Handy/Tablet/Desktop) mit erwarteter
  Surface-Art, Handy ignoriert alle gespeicherten Werte, Desktop-`auto`
  ergibt `sidebar`

- [x] 2.2 `src/components/ReadingSurface.svelte` +
  `src/components/AppShell.svelte`: Top-Sheet-Presentation —
  full-width, oben verankert, slide-in von oben (`translateY`-Transition,
  `prefers-reduced-motion` respektieren), Schließen wie bei den anderen
  Flächen (Escape/Zurück-Knopf/Scrim); Höhe max. ~45 % Viewport mit
  innerem Scroll; Notizbereich erhält solange das Sheet offen ist einen
  Top-Offset (Signal aus `reading`, z. B. `topsheetHeight`), der die
  Notiz nach unten schiebt statt sie zu verdecken; verify: vitest —
  bei offener Top-Sheet-Surface trägt der Notizbereich einen
  Top-Offset (Style/Klasse) und das Sheet ist full-width oben verankert;
  manueller Check auf 360×640: Notiz bleibt unterhalb des Sheets lesbar

- [x] 2.3 Inline-Referenzen und Picker-Aufrufe laufen durch die neue
  Matrix (`openToolbarPicker`/Reference-Tap öffnen auf Handy das
  Top-Sheet); verify: vitest — Tap auf Inline-Referenz auf Handy-Viewport
  öffnet `data-testid` des Top-Sheets, auf Desktop unverändert
  Seitenleiste/Popup je nach Einstellung

## 3. Tastatur-Erhalt

- [x] 3.1 `dismissMobileKeyboard`-Aufrufe in
  `src/components/ReferencePicker.svelte` (~Zeile 150) und
  `src/components/ReadingSurface.svelte` (~Zeile 91) entfernen;
  `src/lib/mobileKeyboard.ts` bleibt unverändert (Hilfsfunktionen für
  AppShell); verify: vitest — `mobileKeyboard.test.ts` grün,
  `grep -r dismissMobileKeyboard src/components` findet keine
  Komponentenaufrufe mehr

- [x] 3.2 Editor-Fokus-Schutz: beim `pointerdown` außerhalb des
  Editor-Texts setzt der Editor `inputmode="none"`, der nächste Tipp in
  den Text hebt es wieder auf (Mechanismus nach Design Decision 3,
  Referenz: verlorenen Commit `47c36ea`, NICHT cherry-picken);
  verify: vitest — nach `pointerdown` auf die Toolbar trägt das
  Editor-Element `inputmode="none"`, nach Tipp in den Text ist das
  Attribut weg

- [x] 3.3 Querformat-Entflechtung: bei offener Tastatur im Querformat
  rücken Kopfzeile, Werkzeugleiste und untere Navigation zurück
  (`keyboard-open`-Mechanik der AppShell auf Top-Sheet-Kontext
  ausweiten); verify: vitest — AppShell-Test „blendet die untere Leiste
  bei offener Tastatur aus" bleibt grün und greift jetzt auch bei
  offener Top-Sheet-Surface; manueller Check Querformat 640×360 mit
  Tastatur: Einschub und Schreibzeile sichtbar

## 4. Werkzeugleiste: oben + Einfüge-Knopf links

- [x] 4.1 `src/components/NoteEditorPane.svelte` (Zeile ~409):
  `toolbarPlacement`-Prop entfernen, Werkzeugleiste immer oben;
  `toolbar-bottom`-Regeln in `src/editor.css` durch kompakte
  Mobile-Regeln ersetzen (Design Decision 5); `RichTextEditor` erhält
  das `compact`-Signal von `NoteEditorPane`; verify: vitest — auf
  Handy-Viewport sitzt `data-testid="editor-toolbar"` über dem
  Textbereich (DOM-Reihenfolge vor `editor-body`), keine
  `toolbar-bottom`-Klasse mehr im DOM, `editor-root` trägt `compact`

- [x] 4.2 `src/components/RichTextEditor.svelte`: Einfüge-Knopf
  (`insert-bible-quote`) auf Mobil via CSS `order: -1` vor den Fett-
  Button (DOM-Reihenfolge bleibt, Desktop-DOM unverändert);
  Akzentfarbe über `--accent`/`--accent-dark` für die kompakte Variante
  (`.editor-root.compact .insert-bible`, bestehende
  `.toolbar-bottom`-Regeln umgepielt); Label bleibt in allen Breiten
  (`insert-label-full`/`insert-label-short`, kein Icon-only); Desktop:
  Knopf bleibt rechts nach dem Spacer, dezent wie bisher; verify:
  vitest — auf Mobile-Viewport ist `insert-bible-quote` rechnerisch
  vor „Fett" platziert (order) und trägt Akzent-Styles, auf Desktop
  bleibt der Knopf letztes Element nach dem Spacer; Label-Text ist bei
  360px-Breite sichtbar (short-Form erlaubt)

## 5. Icons auf Mobilgeräten

- [x] 5.1 Zentrale Icon-Map `src/lib/icons.ts` (oder
  `components/ActionIcon.svelte`) mit den acht Symbolen (Trash, Stift,
  Plus, X, Speicher, Haken, Pfeil, Kopier) im bestehenden 24×24-Stroke-
  Stil + CSS-Konvention `m-swap` (Desktop: Icon versteckt, Text sichtbar;
  `.app-shell.mobile`: Text versteckt, Icon sichtbar); verify: vitest —
  `ActionIcon`/Map rendert pro Name ein SVG mit `aria-hidden`,
  Styling-Regeln in einer globalen CSS-Datei greifen unter
  `.app-shell.mobile`

- [x] 5.2 Batch 1 — Löschen→Trash, Umbenennen→Stift,
  Hinzufügen/Anlegen→Plus: `FolderTreeMenu.svelte` (Umbenennen/Löschen),
  `FolderPicker.svelte` („Neuer Ordner"), Notiz-Liste/„Neue Notiz
  erstellen" (`BibleArea.svelte` ~Zeile 589) sowie alle Lösch-Buttons
  (`DeleteNoteDialog`, `DeleteFolderDialog` u. a.) auf `m-swap` umstellen;
  verify: vitest — auf Mobile-Viewport tragen diese Buttons `m-swap`-Klasse
  und Icon, Label hat `display:none` (via Klasse), Desktop unverändert;
  `aria-label` unverändert

- [x] 5.3 Batch 2 — Abbrechen→X, Speichern→Speicher, Fertig→Haken,
  Importieren bleibt Text: `ReferencePicker`, `FolderPicker`,
  `FolderPickerDialog`, `DeleteNoteDialog`, `DeleteFolderDialog`,
  `SaveGuardDialog`, `ExternalSearchDialog`, `ExportFormatDialog`,
  `UpdateSettings`, `NoteEditorPane` („Speichern" ~Zeile 317),
  `TagManagerDialog` („Fertig" ~Zeile 256); `GenericImportDialog`
  („Importieren") bleibt Text; verify: vitest — Stichprobe pro Dialog
  (Mobile: Icon sichtbar/Text versteckt; Desktop: Text sichtbar),
  `GenericImportDialog` ohne `m-swap`

- [x] 5.4 Batch 3 — Einfügen→Plus, Verschieben→Pfeil, Kopieren→Kopier,
  Alle auswählen/abwählen→Haken, Weiterlesen→Pfeil rechts:
  `NoteContextMenu.svelte` (`ctx-move`/`ctx-copy`),
  RichTextEditor-Auswahlleiste (`sel-copy`), `MwbImportDialog.svelte`
  („Alle auswählen/abwählen" ~Zeile 132), `BibleArea.svelte`
  („Weiterlesen"-Karte); verify: vitest — diese fünf Actions tragen auf
  Mobile das jeweilige Icon, bestehende `data-testid`-Tests
  (`sel-copy`-Textinhalt) bleiben gültig (Text bleibt im DOM, nur
  visuell versteckt auf Mobile)

- [x] 5.5 Ausnahme prüfen: „Alle Daten löschen" (`DataSettings.svelte`)
  behält auf allen Geräten Text; verify: vitest/grep — kein `m-swap` an
  diesem Button, Text auf Mobile-Viewport sichtbar
  – Zusätzlich (Spec-Mapping, Nutzer-Entscheidung): die in 5.3 nicht
  gelisteten gemappten Buttons konvertiert — 9× „Abbrechen"→X
  (RichTextEditor-Link-Popover, DataSettings ×4, PasteNote, MwbImport,
  NwtImport, AccentPicker) + FolderPickerDialog „Verschieben"/„Kopieren"
  →Pfeil/Kopier-Icon; je DOM-Contract-Test. Bewusst Text:
  „Endgültig löschen" (Bestätigungsschritt der Ausnahme),
  „Text kopieren"/„Teilen" (ReadingSurface — kein exaktes Mapping,
  kein Share-Icon in der Symbol-Map).

- [x] 5.6 Dialog-Rendering-Kontext prüfen: Dialoge, die außerhalb des
  `.app-shell`-Trees landen, erben die `mobile`-Klasse (Root- oder
  Body-Klasse); verify: manueller Check pro Dialog auf Mobile-Viewport —
  Icon anstelle von Text sichtbar
  – Befund: kein Dialog verlässt den Baum — keine der Produktions-
  komponenten nutzt `svelte:portal`/Teleport/Body-Mounting, `App.svelte`
  rendert ausschließlich `<AppShell />`, die `mobile`-Klasse sitzt auf dem
  `.app-shell`-Root und die m-swap-Regeln sind Ahnen-Selektoren. Eine
  Root-/Body-Klasse ist daher nicht nötig. Sicherung:
  `DialogContext.test.ts` (Quell-Scan verbietet Portale/Body-Mounting) +
  E2E-Test in `AppShell.test.ts` (Einschub ist Nachkomme von
  `.app-shell.mobile`). Manueller Viewport-Check pro Dialog bleibt als
  Endprobe auf dem Gerät sinnvoll.

## 6. Integration

- [x] 6.1 Gesamtsuite + Statische Prüfung: `npx vitest run` (alle
  Bestands-Tests grün, keine übersprungenen neuen Fälle), `npm run check`
  (svelte-check 0 Errors), `npm run check:version`; verify: alle drei
  Befehle fehlerfrei, Testanzahl ≥ 592 plus neue Fälle
  – Ergebnis (30.12.2026): 659/659 Tests grün (42 Dateien, 0 übersprungen),
  svelte-check 0 Errors/0 Warnings, Versions-Prüfung bestanden (0.3.0).