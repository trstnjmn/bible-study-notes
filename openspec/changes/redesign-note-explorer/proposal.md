# Proposal

## Why

Die Ordner-Funktion (archiviert als `add-note-folders`, seit v0.3.0 im
Betrieb auf Desktop und Pixel 4a) organisiert Notizen in einen Ordner-Baum —
aber der Baum sitzt als *Filter* in der schmalen Notizen-Spalte: Ein Klick auf
einen Ordner filtert die Liste nur auf „Ordner + alle Unterordner", man kommt
niemals „in" einen Ordner. Die Navigation ist weitläufig, der Kontext geht
verloren, und Sammel-Aktionen gibt es nicht: Zwanzig Notizen zu verschieben
bedeutet zwanzig Kontextmenü-Durchläufe. Beim Löschen eines Ordners rutschen
seine Inhalte nur an die Wurzel — einem sicheren Weg, einen Ordner samt Inhalt
zu verwerfen, steht nichts gegenüber.

Die Explore-Phase (Dez 2026) hat bestätigt: „Alle Notizen" soll ein echter
Datei-Explorer werden — Vollfenster statt Seitenleiste, Drill-down-Navigation,
Ordner-Farben, Mehrfachauswahl mit Sammel-Aktionen, Raster-/Listen-Umschalter
und der Lösch-Dialog mit Option „Inhalt auch löschen".

## What Changes

- **Vollfenster-Explorer:** Der Notizen-Bereich wird zum Datei-Explorer, der
  den gesamten Inhaltsbereich füllt (Navigation bleibt für den Bereichswechsel
  erhalten). Die bisherige Desktop-Anordnung „Liste + Editor nebeneinander"
  weicht dem Explorer; ein Notiz-Öffner füllt denselben Bereich und kennt einen
  Zurück-Knopf zurück in den Explorer (Bestätigte Explore-Entscheidung; die
  Lesefläche bleibt unberührt).
- **Drill-down-Navigation:** Ein Klick auf einen Ordner navigiert *hinein*:
  der Explorer zeigt die direkten Unterordner und die direkt darin liegenden
  Notizen. Zurück geht über den Zurück-Knopf/Brotkrümel zur Eltern-Ebene. Die
  bisherige Filter-Semantik („Ordner + alle Unterordner") wird entfernt und
  durch die Direkt-Inhalts-Sicht ersetzt (siehe Impact).
- **Raster-/Listen-Umschalter:** Notizen erscheinen als Raster-Karten oder als
  Listen-Zeilen, umschaltbar. Default: Handy = Liste, Großgeräte = Raster; die
  Wahl wird lokal gemerkt und überschreibt den Geräte-Default.
- **Ordner-Farben:** Jeder Ordner kann eine Farbe aus einer festen Palette
  bekommen (Auswahl im Ordner-Menü, Anzeige als Farb-Punkt auf Kachel/Zeile).
  Dafür kommt Spalte `color` in die `folders`-Tabelle (Migration v6, additiv).
- **Mehrfachauswahl + Sammel-Aktionen:** Mehrere Notizen und Ordner wählbar
  (Touch: langer Druck; Großbild: Auswahl-Modus bzw. Modifikator-Klick).
  Notizen: Löschen/Verschieben/Kopieren; Ordner: Löschen/Verschieben
  (Umhängen, mit Zyklus-Schutz). Sammel-Aktionen laufen atomar in einer
  Bestätigung (neue Rust-Befehle, eine Transaktion).
- **Ordner löschen mit „Inhalt auch löschen":** Der Lösch-Dialog bietet zwei
  Varianten: Inhalte behalten (bisheriges Verhalten: Notizen zur Wurzel,
  Unterordner eine Ebene hoch) oder Inhalte rekursiv und endgültig mitlöschen
  (explizite Gegenaktion, da nicht umkehrbar). Geänderte Requirement.

## Impact

- **Betroffene Specs:** `note-folders` — zwei entfernte Requirements
  („Folder tree in the note list" und „Filter notes by folder", ersetzt durch
  Explorer bzw. Drill-down), eine geänderte (Löschen mit Inhalts-Option) und
  fünf neue (Vollfenster-Ansicht, Drill-down-Navigation, Raster/Liste,
  Ordner-Farben, Mehrfachauswahl).
- **Betroffener Code:** Rust (`db.rs` Migration v6, `folders.rs`,
  `notes.rs`/Listen-Query, Bulk-Befehle), Frontend-State (`state.svelte.ts` +
  Memory-Backend-Spiegel, neues Modul `explorer.svelte.ts`), Komponenten
  (neu: `ExplorerPane`; umbaut: Notizen-Bereich in `AppShell`,
  `DeleteFolderDialog`; ersetzt: `FolderTree` + `NoteListPane`), Tests.
- **Migration v6:** additiv (`folders.color`), verlustfrei; v5-Fixtures behalten
  ihre Ordner, `color = NULL`.
- **Layout-Umstellung Desktop:** die drei Pane (Navigation | Liste | Editor)
  werden zu Navigation | Explorer/Editor (Vollfenster). Bewusste, bestätigte
  Entscheidung der Explore-Phase; die Lesefläche (Seitenleiste/Popup/Einschub)
  funktioniert unverändert darauf.
- **Keine neuen Backend-Einstellungen:** views-Modus und Auswahl leben lokal
  (localStorage, Accessor-Muster wie `sidebar.svelte.ts`; das bisherige
  `panes.svelte.ts` entfällt mit dem Drei-Pane-Layout). Versions-Sprung
  erfolgt separat im Release, nicht in diesem Change.