# bible-reader Specification

## Purpose

Bringt den auf Mobilgeräten verloren gegangenen Einschub von oben zurück
(Top-Drop-down statt verdeckender Lesefläche) und stellt sicher, dass beim
Öffnen einer Bibelstelle der Tastatur-Zustand erhalten bleibt.

## Requirements

### Requirement: Keyboard state preserved when opening a reference
Opening a Bible reference SHALL NOT change the state of the on-screen
keyboard on mobile devices. An open keyboard and the caret position in
the editor SHALL remain active while the reading surface is open and
while its controls are used. A closed keyboard SHALL stay closed. This
replaces the previous behavior that dismissed the keyboard when a
reference was opened.

#### Scenario: Keyboard stays open while writing
- **WHEN** the user is typing in a note on a mobile device and taps a
  Bible reference
- **THEN** the reading surface opens, the keyboard and the caret remain
  active, also while the user operates the surface's controls

#### Scenario: Keyboard was closed
- **WHEN** the user taps a Bible reference while the keyboard is closed
- **THEN** the reading surface opens and the keyboard stays closed

#### Scenario: Applies to every opening surface
- **WHEN** a reference is opened in the top sheet, the sidebar or the
  popup
- **THEN** the keyboard behavior is the same in all three: preserved if
  open, closed if closed

### Requirement: Reading surface placement
A Bible reference opened on a mobile device SHALL appear as a sheet. On phones
the surface depends on the reference's source: one opened from a note SHALL
appear as a bottom-sheet popup, one opened from the Bible area SHALL appear as
a top sheet that slides in from the top and pushes the note content down. A
stored sidebar or popup choice SHALL be ignored on phones. On tablets the top
sheet SHALL be offered next to sidebar and popup and SHALL be the default.
Desktop SHALL NOT show a top sheet.

#### Scenario: Phone opens a note reference as a bottom sheet
- **WHEN** a user on a phone opens a Bible reference from a note
  (inline click or note-reference chip), regardless of the stored
  opening preference
- **THEN** the verse text appears in a bottom-sheet popup

#### Scenario: Phone opens a Bible-area reference as a top sheet
- **WHEN** a user on a phone opens a Bible reference from the Bible area
- **THEN** the verse text appears in a sheet sliding in from the top and
  the note is pushed down instead of covered

#### Scenario: Tablet default is the top sheet
- **WHEN** a user on a tablet opens a Bible reference without changing the
  opening preference
- **THEN** the verse text appears in the top sheet

#### Scenario: Tablet keeps all choices
- **WHEN** the user selects sidebar or popup on a tablet
- **THEN** references open in the selected surface and the top sheet
  remains selectable

#### Scenario: Desktop surfaces
- **WHEN** the app runs on desktop
- **THEN** references open in the sidebar (default) or the popup if
  selected, with no top sheet

### Requirement: Reading surface content
The reading surface SHALL present the same compact content on every surface:
a header with the active reference label, a settings control and a close
control; the verse text of the active reference or a fallback hint; a row of
note-reference chips when the open note contains references; and a footer
action that inserts the verse as a quote into the note. The surface SHALL NOT
offer copy or share actions, a translation tag, chapter navigation or a
position indicator.

#### Scenario: Header shows the active reference
- **WHEN** the reading surface opens
- **THEN** the header shows the formatted active reference together with
  a settings control and a close control

#### Scenario: Verse text with verse number
- **WHEN** a reference with verse text is loaded
- **THEN** the surface shows the verse number followed by the verse text

#### Scenario: Missing Bible shows an import prompt
- **WHEN** the NWT Bible is not imported
- **THEN** the surface shows an import prompt instead of the verse text

#### Scenario: Note-reference chips switch the active reference
- **WHEN** the open note contains references and the user taps a chip
- **THEN** the surface shows that reference and the tapped chip becomes
  the active one

#### Scenario: Quote insertion
- **WHEN** the user activates „Bibelstelle als Zitat einfügen"
- **THEN** the verse is inserted into the note as a quote

#### Scenario: No secondary actions or navigation
- **WHEN** the reading surface is open
- **THEN** it shows no copy or share buttons, no translation tag, no
  chapter-navigation controls and no position indicator
