# adaptive-layout Specification

## Purpose

Bringt die Mobile-Werkzeugleiste in Reihe mit dem Desktop (Leiste über dem
Editor), rückt den Bibelstellen-Einfüge-Knopf ganz links in Akzentfarbe und
macht actions auf Mobilgeräten kompakt als Icons statt als Textlabels.

## Requirements

### Requirement: Editor toolbar above the editor on mobile
On mobile devices the formatting toolbar SHALL be rendered above the note
editor, as it is on desktop, in both orientations. The previous mobile
behavior of pinning the toolbar to the bottom is removed.

#### Scenario: Toolbar position on phone
- **WHEN** a user on a phone opens a note in the editor
- **THEN** the formatting toolbar is shown above the text area

#### Scenario: Toolbar position on tablet
- **WHEN** a user on a tablet opens a note in the editor
- **THEN** the formatting toolbar is shown above the text area

### Requirement: Insert-reference control at the start of the toolbar on mobile
On mobile devices the `Bibelstelle einfügen` button SHALL be the first
control of the formatting toolbar, before the bold control, and SHALL be
visually emphasized in the accent color. The button SHALL keep its text
label at all widths (full label when space allows, shortened label
otherwise) and SHALL NOT become icon-only. On desktop the button
placement and styling are unchanged: it remains at the end of the
toolbar, rendered subtly.

#### Scenario: Button order on mobile
- **WHEN** the formatting toolbar is rendered on a mobile device
- **THEN** the `Bibelstelle einfügen` button appears before the bold
  button in accent color

#### Scenario: Desktop placement unchanged
- **WHEN** the formatting toolbar is rendered on desktop
- **THEN** the `Bibelstelle einfügen` button remains at the end of the
  toolbar with its subtle styling

#### Scenario: Label stays visible
- **WHEN** the toolbar is rendered on a narrow phone screen
- **THEN** the insert button shows a text label (shortened form allowed)
  and is not reduced to an icon alone

### Requirement: Icon-only actions on mobile devices
On mobile devices the actions listed in the mapping scenario SHALL be
rendered as icons with an accessible label instead of text buttons;
desktop SHALL keep the text labels. `Importieren` and `Alle Daten
löschen` SHALL keep their text labels on all devices.

#### Scenario: Action-to-icon mapping
- **WHEN** the mapped actions are rendered on a mobile device
- **THEN** each shows its icon and hides its text: `Löschen`→trash,
  `Umbenennen`→edit/pencil, `Hinzufügen`/`Anlegen`→plus, `Abbrechen`→X,
  `Speichern`→save (floppy), `Fertig`→check, `Einfügen`→plus,
  `Verschieben`→arrow, `Kopieren`→copy, `Alle auswählen`/`Alle abwählen`
  →check, `Weiterlesen`→right arrow

#### Scenario: Mobile icon rendering
- **WHEN** a dialog with an `Abbrechen`/`Speichern` pair is shown on a
  mobile device
- **THEN** the buttons render as X and save icons with accessible labels
  and no visible text

#### Scenario: Desktop keeps text
- **WHEN** the same dialog is shown on desktop
- **THEN** the buttons keep their text labels

#### Scenario: Destructive exceptions
- **WHEN** the `Alle Daten löschen` action is shown on any device
- **THEN** it keeps its text label, while other delete actions show the
  trash icon on mobile
