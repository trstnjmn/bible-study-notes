# Tasks

## 1. Mobile-Signal und Orientierungs-State

- [x] 1.1 `src/lib/layout.svelte.ts` ergänzen: `isMobile`-Ableitung aus `platform_kind() === "android"` und `landscape`-Rune via `matchMedia("(orientation: landscape)")` mit Change-Listener (Cleanup beim Unmount); `layout`-Breakpoints unverändert; verify: vitest mit gemocktem `platform_kind` und `matchMedia` — `isMobile` folgt der Plattform, `landscape` folgt dem MediaQuery, Desktop-Fenster bleiben `isMobile === false`

## 2. Navigation immer unten auf Mobilgeräten

- [x] 2.1 `src/components/AppShell.svelte`: Navigations-Verzweigung auf `isMobile → BottomNav` (beide Ausrichtungen) umstellen; `SidebarNav`/`TabStrip` nur auf Desktop; Immersion-Regeln aus `add-android-build` 7.1 bleiben unberührt; verify: vitest — auf Android-rendern beide Ausrichtungen `BottomNav`, auf Desktop unverändert `SidebarNav`/`TabStrip` je nach Layout; bestehende AppShell-Tests grün

## 3. Notizspalte im Mobil-Querformat

- [x] 3.1 Kompakt-Mechanismus verallgemeinern: auf Android (`isMobile`) gilt in beiden Ausrichtungen die Kompakt-Verzweigung — bei ausgewählter Notiz Liste versteckt + Editor vollbreit, ohne Auswahl Liste vollbreit; Bibel-Bereich ohne Notizspalte vollbreit; Zurück-Kette (`androidBack.svelte.ts`) unverändert; verify: vitest — auf Android im Querformat (Breite im medium-Bereich) mit ausgewählter Notiz rendert der Editor vollbreit ohne Listen-Spalte, Zurück zeigt die volle Liste

## 4. Desktop-Toggle für die Notizspalte

- [x] 4.1 `notesCollapsed`-State in `src/lib/state.svelte.ts` mit localStorage-Persistenz (Muster `panes.svelte.ts`); Toggle-Button im Header der Notizspalte + Rail-Button im kollabierten Zustand; wirkt nur im `expanded`-Layout; verify: vitest — Toggle klappt die Spalte ein/aus, Zustand überlebt Neustart (Storage-Mock), in `medium`/`compact` unsichtbar

## 5. Kapitel-Raster kompakt (#27)

- [x] 5.1 `src/components/BibleArea.svelte`: `.chapter-grid` auf `repeat(auto-fill, 40px)` + `justify-content: center`, gap 6 px; `.ch-btn` quadratisch 40×40 px, Schrift leicht reduziert; `@media (pointer: coarse)` 44×44 px; Fallback 36 px unter 360 px Breite; verify: manuell — 176-Kapitel-Buch auf Desktop (breit und schmal) zeigt mehr, kompaktere Spalten ohne waagerechte Dehnung, auf dem Phone bleiben die Buttons quadratisch und antippbar; bestehende Bibel-Tests grün

## 6. Settings-Zeilen stapeln

- [x] 6.1 `src/settings-controls.css` (≤699px-Query): `.set-row { flex-wrap: wrap; }`, Steuerelemente (`.mini-select`, `.segmented`, Slider-Zeile) `flex: 1 0 100%`, Toggle `flex: none`; `overflow-wrap: normal` + `white-space: nowrap` für `.slider-value` und Segment-Labels innerhalb der Zeile; verify: manuell auf dem Phone — „Eigene Farbe", „Breite der Seitenleiste" und „Vorschläge ab" stapeln untereinander ohne zeichenweisen Umbruch („31 px" intakt), Toggle-Zeilen einzeilig; Desktop-Zeilen unverändert

## 7. Abnahme und Issues schließen

- [ ] 7.1 Manuelle Checkliste auf dem Pixel 4a (Hoch + Quer) und Desktop: Navigation unten in beiden Ausrichtungen, Notizspalte-Verbergen bei Auswahl (Quer), Bibel vollbreit, Kapitel-Raster kompakt auf breitem und schmalem Screen, Settings-Stapelung, Desktop-Toggle; verify: alle Punkte bestanden oder als bekannte Limitation dokumentiert (Tablet-Querformat ggf. offen wie `add-android-build` 7.3)
- [ ] 7.2 Vollständige Prüfung und Commit: vitest, `cargo test`, svelte-check grün; Commit-Nachricht auf Deutsch über `/tmp/opencode/commit-msg.txt` mit Referenz auf #27 und #28; Issues #27/#28 nach Abnahme schließen; Version bleibt 0.2.0; verify: alle Prüfungen bestanden, Issues geschlossen, Working Tree sauber

## 8. Bibelstelle als Einschub von oben (Nutzer-Wunsch Dez 2026)

- [x] 8.1 `isPhone()` (Displaygröße statt Fensterhöhe), Lesefläche `topsheet` mit eigener Rasterzeile, Einstellung `readerOpenIn = "top"` für Tablets, Seitenleisten-Zeilen auf Handys ausgeblendet; verify: vitest + cargo test
- [ ] 8.2 Gerätecheck: Handy hoch + quer (Tastatur bleibt offen, Stelle bleibt sichtbar, Platz im Querformat mit Tastatur), Tablet mit allen vier Optionen
