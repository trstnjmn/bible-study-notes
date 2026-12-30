# Design

## Context

Die Lesefläche ist im Code bereits umgebaut (Nutzer-Entscheidung Dez 2026
während der Mobile-Polish-Welle): `readerSurfaceFor` in
`src/lib/reading.svelte.ts` und die verschlankte `ReadingSurface.svelte`.
Der Haupt-Spec `openspec/specs/bible-reader/spec.md`, sechs Tests in
`src/components/ReadingSurface.test.ts` und das Mockup
`docs/mockups/phone-reader.html` beschreiben dagegen noch den alten Zustand.
Dieser Change bringt Spec, Tests und Mockup mit dem implementierten Stand in
Deckung — er ändert keinen weiteren Code. Motivation: siehe `proposal.md`.

## Goals / Non-Goals

**Goals:**

- Haupt-Spec `bible-reader` beschreibt die tatsächlich geltende
  Platzierungs- und Inhaltsregel (Source of Truth korrigieren).
- Die sechs roten Tests prüfen den neuen Inhalts-Vertrag statt der
  entfernten Funktionen; Suite wird wieder grün.
- Das Phone-Mockup folgt dem neuen Design (oder ist eindeutig als veraltet
  markiert).

**Non-Goals:**

- Keine weiteren UI- oder Verhaltensänderungen an der Lesefläche.
- Keine Änderung an `note-folders`/Explorer (eigener Change
  `redesign-note-explorer`) oder an den Einstellungs-Werten (`readerOpenIn`
  bleibt, wird auf dem Handy wie zuvor ignoriert).
- Kein Umbau des Tastatur-Erhalts (gilt unverändert für alle Flächen).

## Decisions

**1. Platzierung auf dem Handy nach Quelle statt „immer Top-Sheet".**
`readerSurfaceFor` gibt im Kompakt-Layout `popup`, wenn
`reading.source === "note"` (Inline-Klick oder Chip in der Notiz), sonst
`topsheet`. Begründung: Beim Schreiben einer Notiz bleibt die Tastatur offen;
das Bottom-Sheet sitzt über der Tastatur, der Top-Einschub schiebt die Notiz
nach unten und ist für das Bibel-Stöbern reserviert. Gespeicherte Wahl wird
auf dem Handy weiterhin ignoriert (unverändert zu mobile-polish-einschub).
Alternative „alle Stellen = Top-Sheet" wurde verworfen, weil sie dem
Bestätigten widerspricht; „vom Nutzer wählbar" auch, weil die Handy-Fläche
bisher bewusst nicht konfigurierbar ist.

**2. Ein Inhalts-Vertrag über alle Flächen.**
Sidebar, Popup und Top-Sheet teilen dieselbe `content()`-Snippets: Kopf
(Aktiv-Referenz + Einstellungs- + Schließen-Steuerung), Körper (Vers-Text
bzw. Ersatz-Hinweis + Chips der Notiz-Referenzen), Fuß („Bibelstelle als
Zitat einfügen"). Entfernt wurden Kopieren/Teilen, NWT-Übersetzungs-Pills,
Kapitel-Navigation (vor/zurück + Position „1 von 2") und die Fußnote —
bewusste Verschlankung durch den Nutzer; die Referenz sitzt jetzt im
kompaken Kopf.

**3. REMOVED + ADDED statt MODIFIED.**
OpenSpec 2.4.1 erlaubt in einem MODIFIED-Block das Entfernen von Szenarien
nicht (`validate`/`archive` weisen „Phone always uses the top sheet" als
verloren aus). Da dieses Szenario faktisch falsch ist, wird die alte
Anforderung entfernt und durch „Reading surface placement" ersetzt.
Alternative „MODIFIED unter Behalten des alten Szenarios" wäre widersprüchlich
(Name sagt „always top sheet", Inhalt sagt Popup).

**4. Namenswechsel der Platzierungs-Anforderung ist unkritisch.**
Kein Code oder Test referenziert „Top-sheet reading surface on mobile
devices" beim Namen (nur veraltete `§`-Kommentare in
`ReadingSurface.svelte`/`ReadingSurface.test.ts`). Die neuen Kommentare
werden beim Anpassen der Tests mitgezogen.

## Risks / Trade-offs

- [Suite bleibt rot, bis die 6 Tests angepasst sind] → Anpassung ist Aufgabe
  in `tasks.md`; bis dahin explizit communicieren, nicht „fertig" behaupten.
- [Mockup `phone-reader.html` zeigt altes Design] → aktualisieren oder als
  veraltet markieren (Aufgabe); sonst irreführende Referenz.
- [Entfernte Kopier-/Teil-Funktion fehlt Nutzer] → bewusste Produkt-
  Entscheidung; Zitat-Einfügen bleibt. Bei Bedarf würde ein späterer Change
  die Fläche wieder erweitern.
- [`§`-Referenzen in Code-Kommentaren werden durch Namenswechsel ungültig]
  → beim Angepasstwerden der Tests mitkorrigieren (nicht blockierend).

## Migration Plan

Der Code ist bereits produktiv (auf dem Gerät im Test). Dieser Change ist im
Wesen Doku-Abgleich: Spec-Delta wird beim Archivieren in den Haupt-Spec
übernommen; Tests und Mockup werden nachgezogen. Rollback bei Problemen:
`git revert` des ReadingSurface-Umbaus — das Spec-Delta ist dennoch
dokumentativ und unabhängig davon gültig.