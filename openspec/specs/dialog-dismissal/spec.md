# dialog-dismissal Specification

## Purpose

Makes every open dialog, modal, sheet, popup, and context menu dismissible by
clicking or tapping outside its content, so users are never trapped by an
overlay and outside clicks behave like Escape or the cancel action.

## Requirements

### Requirement: Outside click closes every overlay
Clicking or tapping outside the content of an open overlay SHALL close it using
the same cancel semantics as its Escape key or cancel action. This SHALL apply
to confirmation, import, save-guard, category, export, folder, color, search
confirmation, reference picker, style popover, and context-menu overlays on all
layouts. A click inside the overlay content SHALL NOT dismiss it.

#### Scenario: Backdrop click on a modal
- **WHEN** a modal dialog is open and the user clicks the dimmed area outside it
- **THEN** the dialog closes as if cancel was chosen and no destructive action runs

#### Scenario: Click inside the dialog
- **WHEN** the user clicks a control or empty area inside the open dialog
- **THEN** the dialog stays open unless that control intentionally closes it

#### Scenario: Context menu or popover
- **WHEN** a context menu, color popover, reference picker, or editor popover is open and the user clicks outside it
- **THEN** the overlay closes

#### Scenario: Phone touch
- **WHEN** a phone user taps outside an open sheet or dialog
- **THEN** the overlay closes

### Requirement: Running operations block backdrop dismissal
While an operation inside an overlay is running and its Escape key and cancel
action are blocked, clicking outside SHALL NOT close that overlay either. This
includes running import commits, external-search launch, and folder actions.
Read-only confirmations and menus SHALL close on outside click as usual.

#### Scenario: Import commit running
- **WHEN** an import commit is running and the user clicks outside the import dialog
- **THEN** the dialog stays open until the commit finishes

#### Scenario: External search launching
- **WHEN** the external search is launching and the user clicks outside the dialog
- **THEN** the dialog stays open
