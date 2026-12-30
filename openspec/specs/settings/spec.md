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
`Öffnen in` row SHALL be hidden, and the rows that have no effect on
phones (`Position der Seitenleiste`, `Breite der Seitenleiste`) SHALL be
hidden. The choice SHALL take effect immediately and persist.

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
- **THEN** the `Öffnen in`, `Position der Seitenleiste` and
  `Breite der Seitenleiste` rows are not shown and references open in
  the top sheet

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
