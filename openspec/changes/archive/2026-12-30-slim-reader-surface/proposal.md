# Proposal

## Why

Der Haupt-Spec `bible-reader` beschreibt zwei Zustände, die es so nicht
mehr gibt. Erstens verlangt er „On phones the top sheet SHALL be the only
opening surface" — im Code (`readerSurfaceFor`, `src/lib/reading.svelte.ts`)
öffnet aber seit der Nutzer-Entscheidung Dez 2026 eine aus der **Notiz**
geöfnete Stelle auf dem Handy als **Bottom-Sheet-Popup**, der Top-Einschub
ist dem **Bibel-Bereich** vorbehalten. Zweitens hat der Nutzer die Lesefläche
radikal verschlankt: Referenz sitzt jetzt im kompakten Kopf, entfernt wurden
Kopieren/Teilen-Leiste, NWT-Übersetzungs-Pills, Kapitel-Navigation
(vor/zurück + Position „1 von 2") und die Fußnote. Solange der Spec das
Gegenteil sagt, ist er keine zutreffende Source of Truth; die sechs roten
Tests in `ReadingSurface.test.ts` und das Mockup `phone-reader.html`
dokumentieren ebenfalls nur noch den alten Zustand.

## What Changes

- **Ersetzte Anforderung** „Top-sheet reading surface on mobile devices"
  wird entfernt und durch „Reading surface placement" ersetzt: Auf dem Handy
  hängt die Fläche von der Quelle ab — Notiz-Stelle → Bottom-Sheet-Popup,
  Bibel-Bereich → Top-Einschub (schiebt die Notiz nach unten). Gespeicherte
  Wahl wird auf dem Handy weiterhin ignoriert; Tablet- und Desktop-Verhalten
  bleiben unverändert. (Ersetzung statt MODIFIED, weil das alte Szenario
  „Phone always uses the top sheet" factual falsch ist und ein MODIFIED-Block
  keine Szenarien entfernen darf.)
- **Neue Anforderung** „Reading surface content": einheitlicher, schlanker
  Inhalt über alle Flächen — Kopf (Aktiv-Referenz + Einstellungs- +
  Schließen-Steuerung), Vers-Text bzw. Ersatz-Hinweis, Chips der
  Notiz-Referenzen, Fuß-Aktion „Bibelstelle als Zitat einfügen". Ausdrücklich
  ohne Kopieren/Teilen, Übersetzungs-Tag, Kapitel-Navigation und
  Positions-Anzeige.
- **BREAKING** (Nutzer-sichtbar, bewusst): Kopieren-, Teilen-,
  Kapitel-Navigations- und Positions-Funktionen der Lesefläche entfallen.
- Keine API-, Persistenz- oder Einstellungs-Änderung (`readerOpenIn` bleibt,
  wird auf dem Handy wie zuvor ignoriert); der Tastatur-Erhalt gilt
  unverändert für alle Flächen.

## Capabilities

### New Capabilities

_(keine — es ändert sich das Verhalten einer bestehenden Capability)_

### Modified Capabilities

- `bible-reader`: Die Platzierungs-Anforderung für mobile Leseflächen
  wird von „Handy = immer Top-Sheet" („Top-sheet reading surface on mobile
  devices") ersetzt durch „Handy = quelle-abhängig (Notiz → Popup,
  Bibel-Bereich → Top-Sheet)" („Reading surface placement"); zusätzlich wird
  die Inhaltsstruktur der Lesefläche neu festgeschrieben („Reading surface
  content").

## Impact

- `src/lib/reading.svelte.ts` — `readerSurfaceFor` (bereits implementiert).
- `src/components/ReadingSurface.svelte` — verschlankte Lesefläche
  (bereits implementiert).
- `src/components/ReadingSurface.test.ts` — sechs Tests prüfen die
  entfernten Funktionen und müssen an den neuen Inhalt angepasst werden.
- `docs/mockups/phone-reader.html` — zeigt noch Nav-Pfeile/„Text kopieren";
  muss dem neuen Design folgen oder als veraltet markiert werden.
- Betrifft weder den Bibel-Browser noch die Ordner-/Explorer-Funktion
  (`note-folders`, eigener Change `redesign-note-explorer`).