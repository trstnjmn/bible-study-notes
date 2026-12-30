# Spec Delta

## Purpose

Macht „Alle Notizen" aus dem Ordner-Filter zu einem echten Datei-Explorer:
Vollfenster statt Seitenleiste, Drill-down-Navigation in Ordner hinein,
Raster-/Listen-Umschalter, Ordner-Farben, Mehrfachauswahl mit Sammel-Aktionen
und ein Lösch-Dialog, der den Inhalt wahlweise rekursiv mitlöschen kann.

## REMOVED Requirements

### Requirement: Folder tree in the note list
**Reason**: Der Ordner-Baum als eigenes Filter-Element über dem Suchfeld wird
durch den Vollfenster-Explorer ersetzt: Ordner werden nicht mehr in einem Baum
über der Liste gefiltert, sondern per Drill-down navigationiert. Das
Anzeige-Verhalten (Struktur, Zähler, leere Ordner sichtbar) geht in den neuen
Anforderungen „Full-window explorer view" und „Navigate into folders" auf.
**Migration**: Keine Datenänderung — der Ordner-Baum bleibt unverändert
bestehen, nur die Darstellung wechselt von Baum zu Explorer.

### Requirement: Filter notes by folder
**Reason**: Die rekursive Filter-Semantik („Ordner plus alle Unterordner")
wird durch die Drill-down-Navigation ersetzt: ein geöffneter Ordner zeigt nur
seine direkten Unterordner und Direkt-Notizen (neue Anforderung „Navigate into
folders"). Die alte Rekursions-Anzeige gab es im Explorer nicht wieder — wer
alle Notizen eines Zweigs sehen will, öffnet die Ordner der Reihe nach.
**Migration**: Keine Datenänderung — `notes.folder_id` bleibt unverändert;
nur die Listen-Abfrage wechselt von „Ordner + Subtree" auf „Ordner direkt".

## MODIFIED Requirements

### Requirement: Deleting a folder with content
Deleting a folder SHALL show a warning dialog naming the notes directly inside
and the notes in its subfolders. The dialog offers two variants, each with
explicit confirmation: (a) „Inhalt behalten" — the folder is deleted, its
notes move to the root, and its subfolders move up one level; (b) „Inhalt auch
löschen" — the folder, its subfolders, and all notes inside them are deleted
recursively and permanently, marked as irreversible. Cancelling leaves
everything unchanged.

#### Scenario: Warning names the counts
- **WHEN** the user deletes a folder containing 5 notes, with a subfolder
  holding 3 notes
- **THEN** the dialog states 5 notes in this folder and 3 notes in subfolders

#### Scenario: Notes and subfolders survive the deletion
- **WHEN** the user confirms the deletion with „Inhalt behalten"
- **THEN** the notes appear under „Alle Notizen" and the subfolder appears as
  a sibling of the deleted folder with its notes intact

#### Scenario: Delete contents too — everything is removed recursively
- **WHEN** the user confirms the deletion with „Inhalt auch löschen"
- **THEN** the folder, its subfolders, and all notes inside them (direct and
  subfolder notes) are deleted and nothing remains of the deleted structure

#### Scenario: Cancelling keeps everything
- **WHEN** the user cancels the warning dialog
- **THEN** the folder, its notes, and its subfolders are unchanged

## ADDED Requirements

### Requirement: Full-window explorer view
The note area SHALL be a file explorer filling the entire content area next to
the area navigation; on desktop the separate list and editor panes merge into
one main area. Opening a note fills the same area with the editor and shows a
back control returning to the explorer at the previously open folder, keeping
scroll position and selection. On mobile the explorer is the single pane and
the editor covers it with the same back control. The reading surface is
unaffected.

#### Scenario: Explorer fills the desktop content area
- **WHEN** the user is in the note area on desktop
- **THEN** the explorer occupies the whole content area next to the
  navigation — no separate list pane and no side-by-side editor

#### Scenario: Editor opens full-window with a way back
- **WHEN** the user opens a note on desktop
- **THEN** the editor fills the main area and shows a back control;
  activating it returns to the explorer at the same folder

#### Scenario: Mobile editor covers the explorer
- **WHEN** the user opens a note on a phone
- **THEN** the editor covers the explorer and the back control returns to it

### Requirement: Navigate into folders
The explorer SHALL navigate into folders (drill-down): selecting a folder
shows its direct subfolders and the notes directly inside it — not those of
subfolders. A back control returns to the parent level; the root „Alle
Notizen" shows root-level folders and the notes without a folder. Folder
entries show their direct note count. A non-empty search field searches all
notes as a flat, folder-labeled list; the tag filter narrows the current
folder's direct notes.

#### Scenario: Navigating into a folder shows only direct contents
- **WHEN** the user opens the folder `Familie`, which contains the subfolder
  `Briefe` with two notes and one note directly
- **THEN** the explorer shows the subfolder `Briefe` and the one direct note —
  the two notes of `Briefe` are not shown

#### Scenario: Back returns to the parent level
- **WHEN** the user is inside `Briefe` and activates the back control
- **THEN** the explorer shows the contents of `Familie`

#### Scenario: Root shows root-level contents
- **WHEN** the user is at „Alle Notizen"
- **THEN** the explorer shows all root-level folders and all notes without a
  folder, and the root count badge shows the number of notes without a folder

#### Scenario: Empty folders are visible
- **WHEN** a folder has no notes
- **THEN** its entry appears in the explorer with count 0 and can still be
  opened

#### Scenario: Search spans all folders
- **WHEN** the user types a search term that matches a note inside a subfolder
- **THEN** the explorer shows a flat result list of all matching notes
  regardless of folder, each labeled with its folder

#### Scenario: Tag filter narrows the current folder
- **WHEN** the user has a folder open and activates the category `Studie`
- **THEN** only the direct notes of the current folder with that category are
  shown

### Requirement: Grid and list view modes
The explorer SHALL render notes as grid cards or as list rows, switchable by
the user. The default SHALL depend on the device: mobile devices default to
the list, large devices to the grid. The user's choice SHALL be stored locally
and override the device default across restarts.

#### Scenario: Toggle switches the rendering
- **WHEN** the user activates the view toggle
- **THEN** the notes are re-rendered immediately as grid cards or list rows

#### Scenario: Device defaults
- **WHEN** the app starts without a stored choice
- **THEN** a phone shows the list and a large device shows the grid

#### Scenario: Choice is remembered
- **WHEN** the user picked the list on a large device and restarts the app
- **THEN** the explorer shows the list

### Requirement: Folder color
Each folder SHALL be assignable a color from a fixed palette via the folder's
context menu, shown as a color dot on the folder's entry (tile or row) in the
explorer and in folder selections. A folder without a color shows no dot; the
color SHALL be removable again. Colors SHALL be stored with the folder and
persist across restarts.

#### Scenario: Assigning a color
- **WHEN** the user assigns a color to a folder via its context menu
- **THEN** the folder's entry shows a dot in that color

#### Scenario: Color persists
- **WHEN** the app restarts after a color was assigned
- **THEN** the color dot is still shown

#### Scenario: Removing the color
- **WHEN** the user removes the color
- **THEN** the dot disappears, and folders that never had a color show none

### Requirement: Multi-selection and bulk actions
The explorer SHALL support selecting multiple notes and folders (touch: long
press or selection mode; large screens: modifier click or selection mode); in
selection mode a tap toggles an item. The action bar offers notes
delete/move/copy and folders delete/move, confirmed in one dialog naming the
counts; bulk folder deletion offers the same two variants as the single
dialog. Cyclic folder moves are rejected. Bulk operations run atomically: all
changes or none.

#### Scenario: Bulk move of notes
- **WHEN** the user selects three notes and moves them to `Archiv`
- **THEN** all three notes are in `Archiv` and gone from their previous
  folders

#### Scenario: Bulk copy leaves originals untouched
- **WHEN** the user copies two notes into a folder
- **THEN** the folder contains two copies and the originals are unchanged

#### Scenario: Bulk folder delete offers both variants
- **WHEN** the user selects two folders with contents and deletes them
- **THEN** the dialog names the totals and offers „Inhalt behalten" and
  „Inhalt auch löschen"; the recursive variant removes everything recursively

#### Scenario: A cycle is rejected
- **WHEN** the user tries to move a folder into its own subfolder
- **THEN** the move is rejected with a message and no folder or note changes

#### Scenario: Cancelling leaves everything unchanged
- **WHEN** the user cancels a bulk action dialog
- **THEN** no item is modified