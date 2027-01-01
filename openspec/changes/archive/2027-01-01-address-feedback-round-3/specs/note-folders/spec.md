# Spec Delta

## ADDED Requirements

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
