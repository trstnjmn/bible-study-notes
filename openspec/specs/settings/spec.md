# settings Specification

## Purpose

Ersetzt die Auto-Option in „Öffnen in" durch pro Geräte passende Defaults
(Handy/Tablet: Einschub oben, Desktop: Seitenleiste) und blendet auf
Handys wirkungslose Zeilen aus.

## Requirements

### Requirement: Per-device opening-surface defaults without automatic
The `Öffnen in` setting SHALL NOT offer an `Automatisch` option. On
tablets it SHALL offer `Einschub oben` (default), `Seitenleiste` and
`Popup`. On desktop it SHALL offer `Seitenleiste` (default) and `Popup`.
On phones the opening surface SHALL be fixed to the top sheet, the
`Öffnen in` row SHALL be hidden, and the row that has no effect on
phones (`Breite der Seitenleiste`) SHALL be hidden. The choice SHALL take
effect immediately and persist.

#### Scenario: Tablet default
- **WHEN** a tablet user opens the settings without having chosen an
  opening surface
- **THEN** `Öffnen in` shows `Einschub oben` as the active option and
  references open in the top sheet

#### Scenario: Tablet selects another surface
- **WHEN** a tablet user selects `Seitenleiste` or `Popup`
- **THEN** references open in the selected surface and the choice
  persists after restart

#### Scenario: Desktop default
- **WHEN** a desktop user opens the settings without having chosen an
  opening surface
- **THEN** `Öffnen in` shows `Seitenleiste` as the active option and
  references open in the sidebar, also in narrow windows

#### Scenario: Desktop selects popup
- **WHEN** a desktop user selects `Popup`
- **THEN** references open in the popup and the choice persists

#### Scenario: Phone rows hidden
- **WHEN** a phone user opens the `Bibelstellen` settings
- **THEN** the `Öffnen in` and `Breite der Seitenleiste` rows are not shown
  and references open in the top sheet

### Requirement: Legacy automatic value resolves to the device default
A stored `readerOpenIn` value of `auto`, written by earlier versions,
SHALL remain loadable without error and SHALL resolve to the current
device's default: top sheet on phones and tablets, sidebar on desktop.

#### Scenario: Stored auto from an earlier version
- **WHEN** the app loads a stored setting with the value `auto`
- **THEN** no error occurs and the device default surface is used

#### Scenario: Invalid value
- **WHEN** a stored value is neither `auto`, `sidebar`, `popup` nor
  `topsheet`
- **THEN** the app falls back to `auto` and remains usable

### Requirement: Sidebar fixed to the right
The `Position der Seitenleiste` setting SHALL NOT exist on any device or
layout. The reading sidebar SHALL always appear on the right side of the main
area. A legacy stored value of `left` SHALL load without error and be ignored.

#### Scenario: Setting row removed
- **WHEN** a desktop or tablet user opens the `Bibelstellen` settings
- **THEN** no `Position der Seitenleiste` row or control is shown

#### Scenario: Legacy left value is ignored
- **WHEN** the app loads an earlier stored setting with sidebar side `left`
- **THEN** no error occurs and an opened sidebar appears on the right

#### Scenario: Sidebar always right
- **WHEN** the sidebar is opened on desktop or tablet
- **THEN** it is rendered to the right of the main area

### Requirement: Configurable separator after inserted Bible references
The settings SHALL offer a row `Trennzeichen nach Bibelstelle` where the user
can enter the text appended after an inserted reference. The default SHALL be a
single space; values up to 8 characters such as `; ` (semicolon + space) SHALL
be accepted and persisted. Empty or longer input SHALL fall back to the default
single space. The setting SHALL take effect for the next insertion.

#### Scenario: Default separator
- **WHEN** the user has not changed the separator
- **THEN** the row shows a single space as value and insertions append one space

#### Scenario: Semicolon plus space
- **WHEN** the user enters `; ` and restarts the app
- **THEN** the setting is persisted and the next inserted reference is followed
  by `; `

#### Scenario: Invalid value falls back
- **WHEN** the stored separator is empty or longer than 8 characters
- **THEN** the app loads a single space as separator without error

### Requirement: Phone settings card opens its submenu from the whole card
On phones, settings SHALL keep the grouped card list and their group submenus.
Tapping a group card SHALL open that group's submenu, and the back action SHALL
return to the card list. The tap target for opening SHALL cover the whole card
— heading, preview rows, and chevron — rather than only the chevron or header.
Desktop and tablet navigation SHALL remain unchanged.

#### Scenario: Preview row opens the group
- **WHEN** a phone user taps a preview row inside a settings card
- **THEN** that card's group submenu opens

#### Scenario: Heading or chevron opens the group
- **WHEN** a phone user taps the heading or chevron of a settings card
- **THEN** that card's group submenu opens

#### Scenario: Back returns to the card list
- **WHEN** a phone user taps back in a group submenu
- **THEN** the grouped card list is shown again

#### Scenario: Desktop navigation unchanged
- **WHEN** settings are opened on desktop or tablet
- **THEN** the sidebar still selects one group at a time as before
