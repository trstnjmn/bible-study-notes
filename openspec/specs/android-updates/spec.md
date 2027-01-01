# android-updates Specification

## Purpose

Lets the Android app check GitHub releases for a newer signed universal APK,
download it after confirmation, and hand it to the Android system package
installer while preserving all local data. Android does not allow silent
self-updates, so the system installer performs the final installation.

## Requirements

### Requirement: Android update check and settings visibility
On Android the Updates settings group and its rows SHALL be visible in
navigation, phone cards, and search as on desktop. The app SHALL check the
latest GitHub release for a newer app version with a universal APK asset,
automatically at start when automatic checking is enabled and manually on
demand, and SHALL report failures without blocking use.

#### Scenario: Updates group visible on Android
- **WHEN** the user opens settings on Android
- **THEN** the Updates group shows its version, automatic-check toggle, and manual check

#### Scenario: Newer release found
- **WHEN** the latest GitHub release has a higher app version and a universal APK asset
- **THEN** the update is offered with its version and release notes

#### Scenario: Up to date or unavailable
- **WHEN** the app is current, offline, or the latest release has no APK asset yet
- **THEN** the check reports the appropriate status or a non-blocking failure and the app stays usable

#### Scenario: Automatic check disabled
- **WHEN** automatic update checking is turned off
- **THEN** the start-up check does not contact GitHub while manual check remains available

### Requirement: Android update installs through the system installer
After explicit confirmation the app SHALL download the offered release's
universal APK to app-private cache with progress, verify that its package name
and signing certificate match the installed app, and open the Android system
package installer. The app SHALL reject mismatched signatures and SHALL preserve
notes, settings, and Bible data across the update.

#### Scenario: Confirmed installation
- **WHEN** the user confirms installing the offered update on Android
- **THEN** the APK downloads with progress and the system installer opens for the update

#### Scenario: Wrong signature rejected
- **WHEN** the downloaded APK is not signed with the installed app's certificate
- **THEN** installation is rejected with a German message and no installer opens

#### Scenario: Failed download
- **WHEN** the download fails or the offered version is no longer available
- **THEN** the app shows a German error with a release link and remains usable

#### Scenario: Data survives the update
- **WHEN** the user completes the system installation over the previous version
- **THEN** the app starts in the new version with all notes, settings, and Bible data intact

### Requirement: Android install permission is handled in flow
On Android, before opening the installer the app SHALL check whether it may
install unknown apps. If the permission is missing, it SHALL open the system
permission screen for the app, explain the next step in German, and launch no
installer until permission is granted and installation is started again.

#### Scenario: Permission missing
- **WHEN** the user starts installation without the install-unknown-apps permission
- **THEN** the permission screen opens with a German explanation and no installer launches

#### Scenario: Permission granted later
- **WHEN** the user returns after granting permission and starts installation again
- **THEN** the downloaded APK is handed to the system installer

### Requirement: Release artifacts support in-place Android updates
Every release SHALL publish the universal APK with a strictly increasing
Android version code and sign it with the same stable release signing key so a
newer version installs over the previous release. Development debug builds MAY
require a manual reinstall because their key differs.

#### Scenario: Newer release installs over previous
- **WHEN** a release with a higher version code is installed over the previous release
- **THEN** Android accepts it as an in-place update and existing data remains usable

#### Scenario: Debug build mismatch is detectable
- **WHEN** an update APK is signed with a different key than the installed debug build
- **THEN** the app rejects it with a German signature message instead of opening the installer
