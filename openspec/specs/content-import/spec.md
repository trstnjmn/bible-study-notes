# content-import Specification

## Purpose

Erweitert die Importflüsse (MWB, generischer EPUB/RTF, Paste) um die Frage
nach dem Zielordner für die erzeugten Notizen, damit Importierte
direkt strukturiert abgelegt werden können.

## Requirements

### Requirement: Target folder selection on import
The MWB, generic EPUB/RTF, and paste import flows SHALL ask for the target
folder before committing, offering the existing folders, an option to create
a new folder, and the default "Ohne Ordner". The selection SHALL apply to
all notes produced by that import (batch-level, like the existing category
selection). The NWT/Bible import SHALL NOT ask for a folder and SHALL NOT
change behavior.

#### Scenario: MWB import asks for the folder
- **WHEN** the user confirms an MWB import
- **THEN** the confirmation step shows the folder selection with existing folders, "Neuer Ordner …", and "Ohne Ordner" preselected

#### Scenario: New folder during import
- **WHEN** the user picks "Neuer Ordner …" and enters the name `Seminar`
- **THEN** the folder `Seminar` is created and all imported notes are assigned to it

#### Scenario: Selection applies to every imported note
- **WHEN** an import produces five notes and the user selected the folder `Studien`
- **THEN** all five notes belong to `Studien`

#### Scenario: Default keeps notes unfiled
- **WHEN** the user confirms an import without touching the folder selection
- **THEN** the notes are created without a folder ("Ohne Ordner")

#### Scenario: Bible import is unaffected
- **WHEN** the user imports the NWT Bible
- **THEN** no folder question appears and the import behaves exactly as before

### Requirement: Combined EPUB/RTF import with automatic workbook detection
The Import page SHALL offer one file import action labelled
„Epub / RTF importieren" for arbitrary EPUB and RTF files. Workbooks (MWB) SHALL
be detected automatically from the chosen file and SHALL open the workbook week
selection; no separate „Arbeitsheft (MWB)" action SHALL be offered.

#### Scenario: Workbook is detected automatically
- **WHEN** the user picks an MWB workbook through „Epub / RTF importieren"
- **THEN** the app detects the workbook and opens the week selection as before

#### Scenario: No separate workbook action
- **WHEN** the Import page is shown
- **THEN** there is no card labelled „Arbeitsheft (MWB)" and no other separate
  workbook import button

#### Scenario: Generic EPUB or RTF opens document selection
- **WHEN** the user picks a regular EPUB or RTF file through the combined action
- **THEN** the document preview/selection opens as before

### Requirement: Import page action list
The Import page SHALL NOT offer a „Text einfügen" action. The existing paste
dialog SHALL remain reachable from the settings.

#### Scenario: Paste action removed from Import page
- **WHEN** the user opens the Import page
- **THEN** no „Text einfügen" card or button is present

#### Scenario: Paste still available from settings
- **WHEN** the user activates „Text einfügen …" in the settings
- **THEN** the paste dialog opens as before

### Requirement: Imported NWT status at the bottom with delete action
While no Bible is imported, the Import page SHALL show the NWT import action.
Once a Bible is imported, the NWT import action SHALL be hidden and the NWT
status message SHALL appear below the import action cards, together with a
„NWT löschen" action. Deleting the NWT SHALL require confirmation and SHALL
remove only the Bible database (verses and metadata); notes, folders, tags and
settings SHALL remain untouched.

#### Scenario: Imported Bible hides import and shows delete at the bottom
- **WHEN** the Import page is shown on a device with an imported Bible
- **THEN** no „Neue Bibel-Datei (NWT)" action is shown, and the NWT status with
  „NWT löschen" sits below the import actions

#### Scenario: Delete NWT after confirmation
- **WHEN** the user activates „NWT löschen" and confirms
- **THEN** the Bible database is removed, status refreshes to not imported, and
  the notes, folders, tags and settings are unchanged

#### Scenario: Cancel delete keeps the NWT
- **WHEN** the user activates „NWT löschen" and cancels
- **THEN** the Bible database remains imported and usable

#### Scenario: Not imported state shows the NWT action
- **WHEN** no Bible is imported and the Import page is shown
- **THEN** the „Neue Bibel-Datei (NWT)" action is offered

### Requirement: No outbound links to jw.org
The app SHALL NOT contain any clickable link, button or URL that opens
`www.jw.org` or a subdomain. Import hints SHALL remain as plain informational
text without download links. The opt-in external Google search is not a link to
jw.org and remains unchanged.

#### Scenario: Import hint without link
- **WHEN** an import hint for the NWT or workbook is shown
- **THEN** it contains explanatory text and no button or anchor opening jw.org

#### Scenario: No jw.org opener calls remain
- **WHEN** the app's source is searched for jw.org URLs or opener calls to them
- **THEN** no clickable URL to www.jw.org remains in the UI or helpers
