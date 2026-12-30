# Design

## Context

Siehe proposal.md — Why. constraints aus dem Bestand:

- **Layout heute:** `AppShell.svelte` kennt drei Layouts (`layout.svelte.ts`:
  compact < 600px, medium 600–1023px, expanded ≥ 1024px). Expanded fährt das
  Grid `"nav list div editor"` (Liste + Trenner + Editor nebeneinander),
  medium `"nav list"` + Editor, compact Einzelpane + untere Leiste. Der
  Editor-über-Liste-Zustand heißt `ui.compactEditorOpen` (Setter: `selectNote`
  setzt es bereits; Zurück: `requestCloseCompactEditor` mit
  Ungesichert-Guard).
- **Ordner heute:** `FolderTree.svelte` (geflachte Liste mit Depth-Einrückung,
  ⋯-Menü: Umbenennen/Löschen/Neuer Unterordner) sitzt über dem Suchfeld in
  `NoteListPane.svelte`; Auswahl setzt `ui.activeFolderId`, die Liste filtert
  **rekursiv** (`note_list` mit Unterordnern, Spec „Filter notes by folder").
  Zähler: `FolderNode.noteCount` (direkt) + `totalCount` (rekursiv),
  `rootCount` = alle Notizen.
- **Migrationen:** `db.rs` mit `PRAGMA user_version`, `SCHEMA_Vn`-Konstanten,
  transactional; v5 hat `folders` (Unique-Index pro Parent,
  `parent_id … ON DELETE RESTRICT`) + `notes.folder_id … ON DELETE SET NULL`.
  `SCHEMA_VERSION = 5`.
- **Lösch-Dialog:** `DeleteFolderDialog.svelte` kennt nur die „Inhalt bleibt"-
  Variante (Notizen → Wurzel, Unterordner eine Ebene hoch); Rust liefert
  `FolderDeleteResult { moved_notes, subfolder_notes, lifted_folders }`.
- **Lokale UI-Präferenzen:** Muster `panes.svelte.ts` / `sidebar.svelte.ts` —
  modul-private `$state` + Accessor-Funktionen, `localStorage` mit
  `try/catch`, `init*()`/`reset*()`/`unload*()` für Tests. **Keine**
  Backend-Settings für UI-Präferenzen.
- **Farbwerkzeuge:** `colors.ts` hat OKLCH-Konvertierung (`srgbToOklch`,
  `oklchToSrgb`), Kontrastprüfung (`hexContrast`) und `mixHex` — die Palette
  kann sich darauf stützen.
- **Svelte-5-Runes-Regel:** exportierte `$state`-Werte werden eigenschaftsweise
  mutiert oder über Accessor-Funktionen geführt (Kopf von
  `state.svelte.ts` / `panes.svelte.ts`).
- **Memory-Backend:** `state.svelte.ts` spiegelt das Rust-Backend
  (`memoryBackend`, u. a. `folders.list/create/rename/remove`); jede neue
  Backend-Fähigkeit muss dort mitziehen, sonst laufen Tests ohne Tauri nicht.

## Goals / Non-Goals

**Goals:**

- „Alle Notizen" als Vollfenster-Explorer: Drill-down in Ordner hinein,
  Zurück per Brotkrümel/Knopf, Editor füllt denselben Bereich (Desktop und
  Mobil gleiches Zurück-Muster).
- Raster-/Listen-Umschalter mit Geräte-Default (Handy = Liste, Großgerät =
  Raster), Wahl lokal gemerkt.
- Ordner-Farben aus fester Palette, persistiert (Migration v6, additiv).
- Mehrfachauswahl (Notizen + Ordner) mit Sammel-Aktionen
  (Löschen/Verschieben/Kopieren), atomar in einer Transaktion.
- Lösch-Dialog mit zwei Varianten: „Inhalt behalten" (bisheriges Verhalten)
  oder „Inhalt auch löschen" (rekursiv, endgültig).
- Migration v6 verlustfrei: v5-Bestände behalten Ordner und Notizen,
  `color = NULL`.

**Non-Goals:**

- Kein Drag & Drop (bewusst verworfen, wie bei `add-note-folders`).
- Keine Ordner-Sortierung/reihenfolge, keine Ordner-Icons, keine
  Unterordner-Tiefe-Limits.
- Keine neuen Backend-Settings: Views-Modus, Auswahl und aktueller Ordner
  bleiben lokal bzw. UI-State.
- Lesefläche (Seitenleiste/Popup/Einschub), Importflüsse und Tag-System
  bleiben unverändert (`FolderPickerDialog` wird nur wiederverwendet).
- Kein Versions-Sprung in diesem Change (Release macht das).

## Decisions

### D1: Layout — ein Hauptbereich statt Liste + Editor

Das Grid für **expanded und medium** wird zu `nav | main`:

```css
.layout-expanded, .layout-medium {
  grid-template-columns: var(--nav-w) 1fr;
  grid-template-areas: "nav main";
}
```

`main` zeigt im Notizen-Bereich entweder den Explorer oder den Editor —
umschalten über den bestehenden `ui.compactEditorOpen`-Mechanismus
(`selectNote` setzt ihn schon; `requestCloseCompactEditor` führt den Guard).
Der Editor bekommt im Vollfenster einen Zurück-Knopf (wie im compact-Modus).
Compact/Mobil bleiben im Grundaufbau (Einzelpane + untere Leiste); dort
liegt der Explorer ohnehin als Einzelpane vor und der Editor deckt ihn.

Folgen: `PaneDivider.svelte` und der Einklapp-Toggle
(`ui.notesCollapsed` + `toggleNotesCollapsed`) entfallen im Notizen-Bereich;
`panes.svelte.ts` (Listenbreite) hat keine Nutzer mehr und wird **gelöscht**
(mit `panes.test.ts`); `sidebar.svelte.ts` bleibt (Navigation bleibt).
`--list-w` und die Listenbreite raus; die Leseflächen-Breite
(`--reader-w`) unberührt.

### D2: Explorer-State — neues Modul `explorer.svelte.ts`

Der Explorer-Zustand liegt in einem neuen Modul nach dem Accessor-Muster
(`panes.svelte.ts`), damit `state.svelte.ts` nicht weiter wächst:

- `viewMode: "grid" | "list"` — localStorage
  `bnotes.explorer.viewMode.v1`; Default über `isMobile()` (Handy = list,
  sonst grid); gespeicherte Wahl überschreibt den Default.
- `selection: Set<string>` + `selectionMode: boolean` —
  `toggleSelect(id)`, `isSelected(id)`, `clearSelection()`,
  `enterSelectionMode()`; Auswahl wird beim Ordner-Wechsel/Navigation geleert.

Der **aktuelle Ordner** bleibt `ui.activeFolderId` in `state.svelte.ts`
(`setActiveFolder` + `refreshFolders` mit Fallback auf die Wurzel existieren
schon). Der Brotkrümel wird aus `foldersState.list` über die
`parentId`-Kette abgeleitet (keine eigener Pfad-Stack nötig —
`activeFolderId` + Parent-Kette ist der Pfad).

### D3: Schema — Migration v6, `folders.color`

```sql
-- v6: Ordner-Farben (redesign-note-explorer). Rein additiv.
ALTER TABLE folders ADD COLUMN color TEXT;
```

`SCHEMA_VERSION = 6`. Rust-Structs `Folder`/`FolderNode` bekommen
`color: Option<String>` (`#[serde(rename_all)]` wie üblich). Neuer Befehl
`folder_set_color(id, color: Option<String>)`: validiert `#rrggbb`
(7 Zeichen, hex) oder `NULL` (Farbe entfernen); die **Palette** wird nur im
Frontend erzwungen, das Backend speichert jeden gültigen Hex-Wert.
`FolderNode` behält `noteCount`/`totalCount` bei; die Explorer-Badges zeigen
den **Direkt-Zähler** (`noteCount`) — Regel: „Badge = was beim Öffnen sichtbar
ist".

### D4: Listen-Filter — direkt statt rekursiv, Suche global

`note_list` mit `folder_id` filtert **nur** den Ordner selbst
(`WHERE folder_id = ?1`, kein Subtree-Join) — Drill-down-Sicht. Die globale
Suche nutzt den bestehenden Query-Pfad **ohne** Ordner-Filter
(`listNotes({ query, tag })`); das Ergebnis trägt `folderId`, das Explorer
über `foldersState` beschriftet. Der Tag-Filter wirkt im Drill-down auf die
Direkt-Notizen des aktuellen Ordners, in der Suche global.

`rootCount` ändert seine Bedeutung: **Notizen ohne Ordner** (statt aller
Notizen) — konsistent zur Badge-Regel aus D3 (`folder_tree` in Rust und
`memoryBackend.folders.list` müssen gleichziehen; bestehende Tests anpassen).

### D5: Rekursives Löschen — `folder_delete(id, deleteContents)`

Der bestehende Befehl bekommt einen Parameter. Variante „Inhalt behalten"
bleibt unverändert (Notizen → NULL, Unterordner hoch, RESTRICT-Regel).
Variante „Inhalt auch löschen": Subtree-Sammlung (rekursiv über `parent_id`),
dann in **einer Transaktion** Notizen aus dem Subtree löschen
(`DELETE FROM notes WHERE folder_id IN (subtree)` — das `ON DELETE SET NULL`
greift hier nicht, wir löschen selbst), danach Ordner **bottom-up**
(Kinder vor Eltern, weil `parent_id … ON DELETE RESTRICT`).
`FolderDeleteResult` bekommt `deleted_notes: i64` (0 bei „behalten");
der Warntext steht vor der Bestätigung ohnehin im Dialog.

### D6: Sammel-Aktionen — fünf neue Befehle, je eine Transaktion

| Befehl | Wirkung | Schutz |
| --- | --- | --- |
| `notes_bulk_move(ids, folderId)` | alle Notizen umhängen | Ziel-Ordner existiert |
| `notes_bulk_copy(ids, folderId)` | Duplikate anlegen (wie `note_duplicate`) | Original unverändert |
| `notes_bulk_delete(ids)` | Notizen löschen | — |
| `folders_bulk_move(ids, newParentId)` | Ordner umhängen | **Zyklus-Check:** Ziel darf nicht selbst oder Nachfahre eines gezogenen Ordners sein — sonst Fehler mit den betroffenen Ordner-Namen, Transaktion rollt zurück |
| `folders_bulk_delete(ids, deleteContents)` | wie D5, für mehrere Ordner | — |

Alle oder nichts (eine `conn.transaction()` pro Befehl; ein Fehler → kompletter
Rollback). Registrierung in `lib.rs`, Spiegel im `Backend`-Interface +
`memoryBackend` (inkl. Zyklus-Ablehnung und Zyklus-Check-Logik, die im
Memory-Backend die gleiche Fehlermeldung trägt).

### D7: Farben — feste Palette in `folderColors.ts`

Neues Modul `src/lib/folderColors.ts`: `FOLDER_COLORS` — 10 Hex-Werte, über
`colors.ts`-OKLCH gewählt (L ≈ 0.60–0.70, mittlere Chroma, gut unterscheidbare
Töne), die in hellem und dunklem theme als Punkt sichtbar sind (kein Text auf
Farbe, deshalb kein Kontrast-Problem; `hexContrast` gegen beide Themes als
Hürde im Test). Anzeige: 10px-Punkt auf Kachel/Zeile + Farbwähler im
Ordner-⋯-Menü (Swatch-Reihe + „Keine Farbe").

### D8: Auswahl-Bedienung — ein Muster für alle Geräte

- **Selection-Mode-Schalter** im Explorer-Header (alle Geräte): an → Tap
  schaltet Auswahl; aus → Tap öffnet/navigiert.
- **Desktop:** `Ctrl/Cmd`+Klick schaltet Auswahl direkt (ohne Mode),
  Rechtsklick bleibt Kontextmenü.
- **Touch:** langer Druck (~500 ms, wie bisher der Kontextmenü-Trigger) startet
  den Selection-Mode und wählt das Item; im Selection-Mode togglt Tap.
- Action-Bar:mobil unten (wie `BottomNav`-Höhe), Desktop über der Liste;
  zeigt Anzahl + Aktionen + „Abbrechen". Aktionen: Notizen → Löschen/Verschieben/
  Kopieren; Ordner → Löschen/Verschieben. Nach jeder Aktion:
  `refreshFolders` + `refreshNotes`, Auswahl leeren, bei Verschieben in den
  Zielordner navigieren.

### D9: Lösch-Dialog — zwei Varianten, auch für den Bulk-Fall

`DeleteFolderDialog.svelte` nimmt `ids: string[]` an (Einzelfall = ein Element)
und zeigt:

- Variante A „Inhalt behalten" (Default): Notizen → Wurzel, Unterordner hoch.
- Variante B „Inhalt auch löschen": rekursiv + endgültig, danger-Optik,
  als irreversibel gekennzeichnet.

Zahlen: bei mehreren Ordnern aggregiert (Direkt-Notizen, Unterordner-Notizen,
Anzahl Ordner). Bestätigung ruft `folders_bulk_delete(ids, variante)` bzw.
`folder_delete(id, variante)` auf; Fehler lassen den Dialog offen (bestehendes
Muster). Bulk-Verschieben/Kopieren von Ordner/Notizen nutzt den bestehenden
`FolderPickerDialog` (ein Ziel für alle Ausgewählten).

### D10: Komponenten-Umbau

- **Neu:** `ExplorerPane.svelte` — Brotkrümel/Zurück, Ordner-Einträge
  (Kachel/Zeile: Farb-Punkt, Direkt-Zähler, ⋯-Menü mit Umbenennen/Farbe/
  Löschen/Neuer Unterordner), Notiz-Einträge (Grid oder Liste), Suchfeld
  (nicht leer = globale flache Suche mit Ordner-Beschriftung), Kategorie-Filter,
  Views-Toggle, Selection-Mode + Action-Bar.
- **Entfernt:** `NoteListPane.svelte` und `FolderTree.svelte` (Inhalte gehen in
  `ExplorerPane` auf; `NoteContextMenu`, `FolderPickerDialog`,
  `DeleteNoteDialog` werden wiederverwendet/erweitert).
- **Umbaut:** `AppShell.svelte` (D1), `DeleteFolderDialog.svelte` (D9).

## Risks / Trade-offs

- **Desktop verliert Liste + Editor nebeneinander** (bewusste
  Explore-Entscheidung): Notizen öffnen kostet jetzt einen Klick zurück.
  Kompensiert über den Zurück-Knopf mit erhaltener Scrollposition/Auswahl.
- **Such-Semantik ändert sich:** statt „Ordner + Unterordner rekursiv filtern"
  durchsucht gefülltes Suchfeld **alle** Notizen (flach, mit Ordner-Label).
  Bewusst gewählt: eine Suche, die nur den aktuellen Ordner trifft, wäre im
  Drill-down surprising; die alte rekursive Filterwirkung gab es über das
  Öffnen eines Ordners ohnehin nicht mehr.
- **`rootCount`-Semantik-Änderung** (alle Notizen → notizen ohne Ordner):
  Badge wechselt sichtbar; Rust, Memory-Backend und Tests müssen synchron
  ziehen (Task 2.1/3.1).
- **Fünf neue Bulk-Befehle** vergrößern die Backend-Oberfläche; Atomicität über
  Transaktionen + Zyklus-Check im Server-Code, nicht nur im UI.
- **`panes.svelte.ts`-Löschen** berührt `AppShell.test.ts` — Tests mitreißen
  (Task 4.2), statt toter Code + tote Tests zu bleiben.

## Migration Plan

1. Migration v6 ist rein additiv (`ALTER TABLE folders ADD COLUMN color TEXT`)
   — keine Backfills, keine Datenumänge; v5-Fixtures behalten Ordner + Notizen
   mit `color = NULL`.
2. Rust-Tests: Migrations-Test auf v5-Fixture (Ordner erhalten, Version 6,
   idempotent) + frische DB (Task 1.1).
3. Frontend ohne Schema-Kopplung: `color` ist optional, UI zeigt keinen Punkt
   bei `NULL` — Altdaten verhalten sich unchanged bis eine Farbe gesetzt wird.

## Open Questions

Keine offen — die streitigen Punkte (Vollfenster statt Seitenleiste,
Drill-down, Suche über alle Ordner, Badge-Regel) sind in D1/D4/D8 festgelegt
und waren Teil der bestätigten Explore-Entscheidungen (Dez 2026).