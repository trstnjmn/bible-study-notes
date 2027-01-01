# Spec Delta

## Purpose

Covers the behaviour of the app as an installable iOS app on the user's own
iPhone/iPad: local build and signing with a free Apple ID, automatic renewal
via AltStore so that no manual 7-day re-signing is needed, exclusion of
platform-specific features, and functional parity with the other platforms.

## ADDED Requirements

### Requirement: Installable iOS app with a free Apple ID
The app SHALL build on macOS as an installable iOS build and SHALL install
and start on a personal iPhone or iPad using only a free Apple ID (Personal
Team). No paid Apple Developer account (99 €/year) SHALL be required for
this private installation.

#### Scenario: First install on the personal device
- **WHEN** the user builds the iOS app on their Mac, signs it with a free
  Apple ID, and installs it on their iPhone/iPad
- **THEN** the app starts and is usable without a paid developer account

### Requirement: Stays usable without manual re-signing
The app SHALL remain usable beyond the 7-day validity of the free Apple ID
certificate without the user re-signing it by hand. Renewal SHALL happen
automatically — via AltStore together with AltServer on the same network —
so the installed app keeps launching after the initial certificate window.

#### Scenario: App survives the 7-day certificate window
- **GIVEN** the app was installed with a free Apple ID certificate
- **WHEN** the 7-day validity elapses while AltStore and AltServer are
  available (Mac on, same Wi‑Fi)
- **THEN** the app has been re-signed automatically and still starts and
  works without any user action

### Requirement: Desktop-only plugins are excluded on iOS
The app SHALL NOT register `tauri-plugin-updater` or `tauri-plugin-process`
on iOS. The update check SHALL NOT run on iOS, and the update section SHALL
be hidden there.

#### Scenario: Settings on iOS
- **WHEN** the user opens the settings on iOS
- **THEN** no update section or update status is shown

### Requirement: Core functionality works on iOS
Apart from the declared exclusions, the app's features SHALL remain
available and work on iOS to the same extent as on the other platforms:
notes CRUD, rich-text editor, tags/categories, search, Bible reading with
NWT import and reference engine, settings, and backup export/import.

#### Scenario: Core loop on the device
- **WHEN** the user uses the installed app on their iPhone/iPad
- **THEN** they can create and edit notes, import a publication, read the
  Bible, and export/import a backup without errors