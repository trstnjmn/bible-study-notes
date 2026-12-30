# Proposal

## Why

Notizen sind bisher flach organisiert — die Notizliste bietet nur Suche
und Kategorie- (Tag-)Filter. Nutzer wollen Notizen in Ordner und
Unterordner strukturieren und Notizen dorthin verschieben oder kopieren.
Zusätzlich soll beim Import von Inhalten (außer der Bibel) gefragt werden,
in welchen Ordner die neuen Notizen sollen — oder ob dafür ein neuer
Ordner angelegt wird.

## What Changes

- **Ordner-System:** Ordner anlegen, umbenennen und löschen, inklusive
  Unterordner. Jede Notiz gehört zu genau einem Ordner oder zu keinem
  („Alle Notizen" = Wurzel). Löschen eines nicht-leeren Ordners warnt
  mit Anzahl; nach Bestätigung rutschen die Notizen in die Wurzel,
  Unterordner eine Ebene hoch.
- **Ordner-Baum in der Notizliste:** Baum mit Zählern über Suche und
  Kategorie-Filter. Auswahl eines Ordners filtert die Liste auf diesen
  Ordner und seine Unterordner, kombinierbar mit Kategorie-Filter und
  Suche.
- **Verschieben/Kopieren per Kontextmenü:** Rechtsklick (Desktop),
  langes Drücken oder ⋯-Button (Mobil) auf der Notizkarte öffnet
  „Verschieben nach …" / „Kopieren nach …" mit Ordner-Auswahl. Kopieren
  erzeugt ein Duplikat mit neuer ID.
- **Ordner-Frage beim Import:** MWB-, generischer EPUB/RTF- und
  Paste-Import fragen vor dem Commit nach dem Zielordner — bestehende
  Ordner, „Neuer Ordner …", Default „Ohne Ordner". Die Auswahl gilt für
  alle erzeugten Notizen. Der NWT/Bibel-Import bleibt unberührt.
- **Migration v5:** `folders`-Tabelle und `notes.folder_id`.
  Bestehende Notizen bleiben ordnerlos („Ohne Ordner"), kein Datenverlust.

## Capabilities

### New Capabilities

- `note-folders`: Ordner-Hierarchie für Notizen (Anlegen/Umbenennen/
  Löschen, Baum und Zähler, Filterung), Zuordnung von Notizen zu
  Ordnern per Verschieben/Kopieren, Lösch-Verhalten mit Warnung.

### Modified Capabilities

- `content-import`: MWB-, generischer und Paste-Import fragen vor dem
  Commit nach dem Zielordner (Default „Ohne Ordner"). Der NWT-Import
  bleibt unberührt.

## Impact

- **Rust-Backend:** neues Modul `folders` (CRUD, Baum, Zähler, Löschen
  mit Umhängen), Erweiterung von `notes.rs` (Verschieben, Kopieren,
  Liste mit Ordner-Filter), Migration v5 in `db.rs`, neue Tauri-Befehle.
- **Frontend:** `NoteListPane` (Baum, Zähler, Filter-Kombination), neue
  Kontext-Menü- und Ordner-Auswahl-Komponenten,
  `importFlow.svelte.ts` + MWB-/generischer-/Paste-Dialoge
  (Ordner-Auswahl), `state.svelte.ts` (Ordner-Zustand), `api.ts`.
- **Daten:** bestehende Notizen erhalten `folder_id = NULL`; keine
  Breaking Changes. Der Android-Ziel-Platform-Port berücksichtigt die
  Interaktion (langer Druck statt Rechtsklick) im Design.