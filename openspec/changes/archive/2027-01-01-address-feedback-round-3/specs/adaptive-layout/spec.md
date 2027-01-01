# Spec Delta

## ADDED Requirements

### Requirement: Navigation bar is never placed on top
The primary navigation SHALL never be rendered as a top bar. On desktop
platforms at medium and expanded widths (at least 600 px) it SHALL be a
sidebar; on compact desktop widths (below 600 px) and on mobile devices in
both orientations it SHALL be a bottom bar. The former top tab strip for the
medium layout is removed.

#### Scenario: Medium desktop window uses a sidebar
- **WHEN** the app runs on desktop in a window between 600 px and 1023 px wide
- **THEN** the primary navigation is rendered at the side, not on top

#### Scenario: Narrow desktop window uses bottom navigation
- **WHEN** the app runs on desktop in a window narrower than 600 px
- **THEN** the primary navigation is rendered at the bottom

#### Scenario: Mobile keeps bottom navigation
- **WHEN** the app runs on a mobile device in portrait or landscape
- **THEN** the primary navigation is rendered at the bottom and never on top

### Requirement: Startup on Bible area while no Bible is imported
On app startup, once the local status has been loaded, the app SHALL open on
the Bible area if no Bible is imported, and SHALL open on the notes area if a
Bible is imported. Later manual navigation SHALL NOT be overridden while the
app is running.

#### Scenario: First start without a Bible
- **WHEN** the app starts on a device without an imported Bible
- **THEN** the active area after startup is the Bible area

#### Scenario: Start with an imported Bible
- **WHEN** the app starts on a device with an imported Bible
- **THEN** the active area after startup is the notes area

#### Scenario: Manual navigation stays untouched
- **WHEN** the app is already running without a Bible and the user navigates
  to the notes area
- **THEN** the app stays on the notes area until the next startup
