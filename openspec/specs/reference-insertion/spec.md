# reference-insertion Specification

## Purpose

Regelt das Einfügen von Bibelstellen und Vers-Zitaten in Notizen: ein
Trennzeichen nach der Stelle, ein Folgeabsatz nach einem Zitat und die
Möglichkeit, ein eingefügtes Zitat wieder zu entfernen.

## Requirements

### Requirement: Separator after inserted reference
Whenever the app inserts a Bible reference into the editor — from the picker,
the toolbar insert control, the reading surface or the Bible area — it SHALL
append the configured separator immediately after the reference text. The
default separator is a single space. The separator SHALL follow the reference
even when the inserted reference replaced a typed trigger fragment.

#### Scenario: Default space after reference
- **WHEN** the user inserts `Johannes 3:16` with the default separator
- **THEN** the editor contains `Johannes 3:16 ` with a trailing space so the
  next typed word does not stick to the reference

#### Scenario: Custom semicolon separator
- **WHEN** the user configured the separator `; ` and inserts `Psalm 23:1`
- **THEN** the editor contains `Psalm 23:1; ` after the inserted reference

#### Scenario: Picker replaces trigger and still adds separator
- **WHEN** the user typed `Johaness 3` and confirms `Johannes 3:16` in the picker
- **THEN** the trigger fragment is replaced by `Johannes 3:16 ` including the
  configured separator

### Requirement: Trailing paragraph after inserted quote
When verse text is inserted as a quote — regardless of whether it came from the
picker, the reading surface or the Bible area — the app SHALL place an empty
paragraph after the quote block and put the caret into that paragraph so the
user can continue writing normally.

#### Scenario: Quote insertion leaves a writable paragraph
- **WHEN** the user inserts `Johannes 3:16` with verse text as a quote
- **THEN** the quote block is followed by an empty paragraph and the caret sits
  in that paragraph, ready for further typing

#### Scenario: Reference picker quote insertion
- **WHEN** the user inserts a reference with „Vers-Text als Zitat einfügen"
  checked in the picker
- **THEN** the inserted quote block is followed by an empty paragraph with the
  caret in it

### Requirement: Remove inserted quote
An inserted `bibleQuote` block SHALL offer a visible control labelled
„Zitat entfernen" that deletes only the quote block. The reference text and
surrounding content SHALL remain unchanged, and the removal SHALL be undoable.

#### Scenario: Remove quote keeps reference
- **WHEN** the user activates „Zitat entfernen" on an inserted quote whose
  reference text sits before the block
- **THEN** the quote block disappears, the reference text and the rest of the
  note remain intact, and undo restores the quote

#### Scenario: Normal text quote has no remove control
- **WHEN** the editor shows a regular blockquote created with the toolbar
- **THEN** it does not show the Bible-quote remove control
