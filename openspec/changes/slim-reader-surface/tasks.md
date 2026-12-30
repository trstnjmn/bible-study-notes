# Tasks

## 1. Implementierung (bereits erledigt — Stand festhalten)

- [x] 1.1 Quelle-abhängige Platzierung in `readerSurfaceFor`
  (`src/lib/reading.svelte.ts`): Kompakt-Layout + `reading.source === "note"`
  → `popup`, sonst `topsheet`; gespeicherte Wahl auf dem Handy ignoriert.
  Verifikation: `src/lib/reading.svelte.ts:208-219` gelesen,
  `npx vitest run src/components/AppShell.test.ts` grün.
- [x] 1.2 `ReadingSurface.svelte` verschlankt: Kopf (Referenz +
  Einstellungs- + Schließen-Steuerung), Körper (Vers-Text/Hinweis +
  Notiz-Chips), Fuß („Bibelstelle als Zitat einfügen"); Kopieren/Teilen,
  NWT-Pills, Kapitel-Navigation und Positions-Anzeige entfernt.
  Verifikation: `npm run check` = 0 Fehler/0 Warnungen; Grep nach
  `rs-nav`/`nav-arrow`/`reader-pos`/`reader-copy`/`reader-share` im
  Komponenten-Template ohne Treffer.

## 2. Tests an den neuen Inhalts-Vertrag anpassen

- [x] 2.1 Die sechs roten Tests in `src/components/ReadingSurface.test.ts`
  umschreiben oder entfernen, damit sie den neuen Vertrag prüfen:
  „der Einschub trägt Kopf, Inhalt und Aktionsleiste" (erwartet
  `reader-copy`), „zeigt Referenz, Vers-Text und Kapitel-Kontext"
  (erwartet NWT-Tag), „die Position … erscheint („1 von 2")" und
  „ein Chip wechselt die aktive Referenz" (erwarten `reader-pos`),
  „vor/zurück … deaktiviert" und „nächstes Kapitel …" (Kapitel-Navigation).
  Verifikation: `npx vitest run src/components/ReadingSurface.test.ts`
  vollständig grün.
- [x] 2.2 Abdeckung für den neuen Vertrag ergänzen, wo sie fehlt: Kopf zeigt
  Aktiv-Referenz, Vers-Text mit Vers-Nummer, Import-Aufforderung ohne NWT,
  Chip-Wechsel (ohne Positions-Label), Zitat-Einfügen, und dass keine
  Kopier-/Teil-/Nav-/Positions-Steuerung erscheint. Verifikation: die
  neuen/angepassten Tests bestehen in
  `npx vitest run src/components/ReadingSurface.test.ts`.
- [x] 2.3 Veraltete `§`-Kommentare in `ReadingSurface.svelte` und
  `ReadingSurface.test.ts` (verweisen auf „bible-reader §6/§7" bzw. alte
  Anforderung) auf den neuen Spec-Stand („Reading surface placement",
  „Reading surface content") ziehen. Verifikation: Grep nach `§7`/`§6` in
  beiden Dateien ohne veraltete Treffer.

## 3. Mockup nachziehen

- [x] 3.1 `docs/mockups/phone-reader.html` dem neuen Design anpassen
  (Referenz im Kopf, keine Nav-Pfeile, kein „Text kopieren") oder eindeutig
  als veraltet markieren. Verifikation: Mockup zeigt den neuen Zustand oder
  trägt einen deutlichen Vermerk.

## 4. Prüfung und Abschluss

- [x] 4.1 Gesamte Suite und Check grün: `npx vitest run` und `npm run check`
  ohne Fehler/Warnungen. Verifikation: beide Kommandos laufen durch.
- [ ] 4.2 Manuelle Abnahme auf dem Pixel 4a: Notiz-Stelle → Bottom-Sheet-
  Popup, Bibel-Bereich → Top-Einschub, Inhalts-Vertrag sichtbar. (Kann mit
  Task 6.1 aus `redesign-note-explorer` zusammen geprüft werden.)
  Verifikation: Abnahme auf dem Gerät bestätigt.

## Workflow follow-up

- Commit auf Deutsch (untracked `src/components/NewFolderDialog.svelte`
  nicht vergessen; `add-ios-altstore-signing/` ausschließen).
- Change mit `openspec-archive-change` archivieren — das Delta fließt dann
  in `openspec/specs/bible-reader/spec.md`.
- Memory-Eintrag „Phone-„+ Bibelstelle" = Top-Drop-down" aktualisieren
  (Notiz-Stelle = Bottom-Sheet-Popup, Bibel-Bereich = Top-Einschub).