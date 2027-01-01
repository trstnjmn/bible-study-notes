# note-folders Specification

## Purpose

Strukturiert Notizen in einen optionalen Ordner-Baum mit Unterordnern:
Ordner anlegen, umbenennen und löschen, Notizen per Kontextmenü in Ordner
verschieben oder kopieren, die Notizliste nach Ordner filtern.

## Requirements

### Requirement: Folder hierarchy
The app SHALL let users create folders and subfolders to arbitrary depth,
rename folders, and delete folders. Each note belongs to at most one folder;
a note without a folder belongs to the implicit root ("Alle Notizen").
Folder names SHALL be unique within the same parent, compared
case- and diacritic-insensitively.

#### Scenario: Create a subfolder
- **WHEN** the user creates a folder `Briefe` inside the folder `Familie`
- **THEN** `Briefe` appears as a child of `Familie` in the folder tree

#### Scenario: Duplicate name in the same parent is rejected
- **WHEN** the user renames a folder to a name that already exists under the same parent (ignoring case and umlauts, e.g. `briefe`)
- **THEN** the rename is rejected and the existing name is offered as a conflict hint

#### Scenario: Same name under different parents is allowed
- **WHEN** the user creates a folder `Notizen` inside `Familie` while a folder `Notizen` already exists at the root
- **THEN** both folders exist side by side

### Requirement: Folder tree in the note list
The note list SHALL show a folder tree above the search field and category
filter. The tree SHALL include the root "Alle Notizen" and SHALL show, for
every folder, the number of notes it contains directly and recursively.

#### Scenario: Tree reflects folder structure
- **WHEN** the user has folders `Familie` (with child `Briefe`) and one note in `Briefe`
- **THEN** the tree shows `Familie` with count 1 and `Briefe` with count 1, and `Alle Notizen` with the total count of all notes

#### Scenario: Empty folders are visible
- **WHEN** the user creates a folder with no notes
- **THEN** the folder appears in the tree with count 0 and can still be selected

### Requirement: Filter notes by folder
Selecting a folder in the tree SHALL filter the note list to that folder and
all its subfolders. The folder filter SHALL combine with the existing search
field and category (tag) filter.

#### Scenario: Selecting a parent folder shows subfolder notes
- **WHEN** the user selects the folder `Familie` that contains `Briefe` with two notes and one note directly
- **THEN** the list shows all three notes

#### Scenario: Folder filter combines with search
- **WHEN** the user selects a folder and types a search term
- **THEN** only notes that are in the folder (or its subfolders) AND match the search term are shown

#### Scenario: Returning to the root clears the folder filter
- **WHEN** the user selects "Alle Notizen"
- **THEN** the list shows all notes regardless of folder

### Requirement: Move note to folder
The user SHALL be able to move a note to any folder or back to the root via a
context menu on the note card, opened by right-click (desktop), long-press
(mobile), or the card's overflow (⋯) button. The context menu SHALL offer
"Verschieben nach …" with a folder selection. Moving SHALL reassign the
note's folder; the note keeps its title, content, and categories.

#### Scenario: Move via context menu
- **WHEN** the user opens the context menu of a note that sits in `Arbeit` and picks `Briefe` in the folder selection
- **THEN** the note is shown when filtering for `Briefe`, no longer appears under `Arbeit`, and the counts of both folders update

#### Scenario: Move back to root
- **WHEN** the user moves a note from `Briefe` to "Ohne Ordner"
- **THEN** the note no longer appears under `Briefe` and its folder is empty

### Requirement: Copy note to folder
The user SHALL be able to copy a note to any folder or to the root via the
same context menu ("Kopieren nach …"). Copying SHALL create a duplicate with
a new identity (new UUID), the same title, content, and formatting, and the
same categories. The original note SHALL remain unchanged.

#### Scenario: Copy duplicates the note
- **WHEN** the user copies a note tagged `Studie` into the folder `Archiv`
- **THEN** `Archiv` contains two notes: the original (still in its old folder) and the copy with the same title, content, and the tag `Studie`

#### Scenario: Original is untouched
- **WHEN** the copy is created
- **THEN** the original note's folder, title, and content are unchanged

### Requirement: Deleting a folder with content
Deleting a folder SHALL always show a warning dialog that names the number of
notes directly inside the folder and the number of notes in its subfolders.
After confirmation, the folder SHALL be deleted, its notes SHALL move to the
root ("Alle Notizen"), and its subfolders SHALL move up one level (becoming
children of the deleted folder's parent). The warning SHALL require explicit
confirmation before anything is deleted.

#### Scenario: Warning names the counts
- **WHEN** the user deletes a folder containing 5 notes, with a subfolder holding 3 notes
- **THEN** the dialog states 5 notes in this folder and 3 notes in subfolders

#### Scenario: Notes and subfolders survive the deletion
- **WHEN** the user confirms the deletion
- **THEN** the notes appear under "Alle Notizen" and the subfolder appears as a sibling of the deleted folder with its notes intact

#### Scenario: Cancelling keeps everything
- **WHEN** the user cancels the warning dialog
- **THEN** the folder, its notes, and its subfolders are unchanged

### Requirement: Drag and drop moves notes and folders
In the note explorer, notes and folders SHALL be draggable with pointer input
(mouse and touch) and droppable onto folder entries and breadcrumb segments.
Dropping an item onto a folder moves it into that folder; dropping onto a
breadcrumb moves it into that breadcrumb's folder (`Alle Notizen` = root).
Dragging a selected item moves the whole current selection of the same kind.
The context-menu move remains available and cancelling a drag changes nothing.

#### Scenario: Drag a note into a subfolder
- **WHEN** the user drags a note card onto the folder `Briefe` and drops it
- **THEN** the note belongs to `Briefe`, disappears from the current level and
  the folder counts update

#### Scenario: Drag a folder to another folder
- **WHEN** the user drags the folder `Briefe` onto the folder `Familie`
- **THEN** `Briefe` becomes a child of `Familie` and the tree/navigation shows
  it inside `Familie`

#### Scenario: Drag to breadcrumb root
- **WHEN** the user drags a note or folder onto the `Alle Notizen` breadcrumb
  and drops it
- **THEN** the item moves to the root level (no folder / root parent)

#### Scenario: Multi-selection moves together
- **WHEN** multiple notes are selected and the user drags one of them onto a
  folder
- **THEN** all selected notes move into that folder in one action

#### Scenario: Cancelled drag leaves everything unchanged
- **WHEN** the user aborts a drag before dropping
- **THEN** no note or folder changes its folder

### Requirement: Invalid folder drop rejected
Dropping a folder onto itself or one of its descendants SHALL be rejected
without any change, with a visible hint explaining why it is not allowed.

#### Scenario: Folder dropped onto its own child
- **WHEN** the user drags a folder onto a folder inside it and drops it
- **THEN** the move is rejected, nothing changes, and a hint explains the
  invalid target
