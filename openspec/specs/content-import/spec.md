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
