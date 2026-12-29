# Spec Delta

## Purpose

Macht das Kapitel-Raster der Bibel kompakter und breitenadaptiv (Issue #27):
kleinere Kapitel-Buttons, mehr Spalten bei mehr Breite, auf Touch-Geräten
bleiben die Buttons gut antippbar.

## ADDED Requirements

### Requirement: Compact adaptive chapter grid
The chapter grid SHALL render chapter buttons in a compact size and SHALL
adapt the number of columns to the available width: more columns on wider
screens, fewer on narrow screens, so that long chapter lists (e.g. 116 or
176 chapters) stay compact instead of forming long rows of oversized
buttons. On touch devices the chapter buttons SHALL remain comfortably
tappable.

#### Scenario: Wide screen shows more columns
- **WHEN** the chapter view of a book with many chapters is shown on a wide desktop window
- **THEN** the grid uses more, compact columns than on a narrow window

#### Scenario: Narrow screen stacks fewer columns
- **WHEN** the same view is shown on a phone
- **THEN** the columns reduce so that each button stays large enough to tap

#### Scenario: Tap targets on touch devices
- **WHEN** the chapter grid is rendered on a touch device
- **THEN** every chapter button meets a comfortable minimum touch size

### Requirement: Top sheet reader on phones
On Android phones (shorter display edge below 600 CSS px, both orientations)
a Bible reference opened from a note SHALL always appear as a sheet sliding in
from the top that pushes the note down instead of covering it; a stored
sidebar or popup choice SHALL be ignored and the corresponding settings rows
SHALL be hidden. On Android tablets the sheet SHALL be available as an
additional choice next to automatic, sidebar and popup. Desktop is unaffected.

#### Scenario: Keyboard stays open while writing
- **WHEN** the user is typing in a note on a phone and taps a Bible reference
- **THEN** the verse text appears at the top and the keyboard and cursor remain active, also while using the controls of the sheet

#### Scenario: Keyboard was closed
- **WHEN** the user taps a Bible reference while the keyboard is closed
- **THEN** the sheet opens and the keyboard stays closed

#### Scenario: Tablet choice
- **WHEN** the user selects "Einschub oben" on an Android tablet
- **THEN** references open in the top sheet, and sidebar and popup remain selectable
