# bible-reader Specification

## Purpose

Bringt den auf Mobilgeräten verloren gegangenen Einschub von oben zurück
(Top-Drop-down statt verdeckender Lesefläche) und stellt sicher, dass beim
Öffnen einer Bibelstelle der Tastatur-Zustand erhalten bleibt.

## Requirements

### Requirement: Top-sheet reading surface on mobile devices
A Bible reference opened from a note SHALL be available on mobile devices
as a sheet that slides in from the top of the screen and pushes the note
content down instead of covering it. On phones the top sheet SHALL be the
only opening surface and a stored sidebar or popup choice SHALL be
ignored. On tablets the top sheet SHALL be offered as an additional
choice next to sidebar and popup and SHALL be the default. Desktop
SHALL NOT show a top sheet.

#### Scenario: Phone always uses the top sheet
- **WHEN** a user on a phone taps a Bible reference in a note, regardless
  of the stored opening preference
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
