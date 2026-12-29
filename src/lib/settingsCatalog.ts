/**
 * Katalog der Einstellungsbereiche und ihrer Zeilen (Task 5.2, OpenSpec
 * settings — „Einstellung suchen“).
 *
 * Eine einzige Quelle für die sieben Gruppen (Reihenfolge = Navigation) und
 * für die durchsuchbaren Zeilen (Titel, Beschreibung, Schlagworte). Die Suche
 * faltet Umlaute/ß, damit „Tippfehler“ auch „Vorschläge“-Zeilen findet und
 * umlaut-bewusste Eingaben treffen.
 *
 * Bewusst DOM-frei: reine Daten + reine Funktion, damit ohne jsdom testbar.
 */

export type GroupId =
  | "darstellung"
  | "bibelstellen"
  | "notizen-editor"
  | "import"
  | "updates"
  | "daten"
  | "ueber";

/**
 * Plattform für die Sichtbarkeit von Gruppen (add-android-build): der
 * Update-Bereich existiert nur unter Desktop, weil updater/process-Plugin
 * dort nicht registriert sind. Spiegel der Rust-Kennung `platform_kind`.
 */
export type SettingsPlatform = "desktop" | "android";

/** Abschnitts-Gruppierung der Seitennavigation (Mockup side-labels). */
export type GroupSection = "Darstellung" | "Inhalte" | "App";

export interface SettingsGroup {
  id: GroupId;
  /** Vollständiger Name laut Spec — wird für Suche/Barrierefreiheit genutzt. */
  label: string;
  /** Kurzer Name für enge Schalterflächen (compact). */
  shortLabel: string;
  section: GroupSection;
  /** Wahr für Gruppen, die nur unter Desktop existieren (Updates). */
  desktopOnly?: boolean;
}

/** Die sieben Gruppen in Navigationsschritten (Spec: genau diese sieben). */
export const SETTINGS_GROUPS: SettingsGroup[] = [
  { id: "darstellung", label: "Darstellung", shortLabel: "Darstellung", section: "Darstellung" },
  { id: "bibelstellen", label: "Bibelstellen", shortLabel: "Bibel", section: "Inhalte" },
  { id: "notizen-editor", label: "Notizen & Editor", shortLabel: "Notizen", section: "Inhalte" },
  { id: "import", label: "Import", shortLabel: "Import", section: "Inhalte" },
  { id: "updates", label: "Updates", shortLabel: "Updates", section: "App", desktopOnly: true },
  { id: "daten", label: "Daten & Datenschutz", shortLabel: "Daten", section: "App" },
  { id: "ueber", label: "Über", shortLabel: "Über", section: "App" },
];

/** Eine durchsuchbare Zeile (Einstellung oder Aktion) innerhalb einer Gruppe. */
export interface CatalogEntry {
  group: GroupId;
  /** Einstellungs-Schlüssel (settings.svelte.ts) oder Aktions-Kennung. */
  key: string;
  title: string;
  desc: string;
  keywords: string[];
  /** Wahr für reine Aktions-/Anzeigezeilen (kein Settings-Setter). */
  action?: boolean;
  /**
   * Wahr für Zeilen, die nur unter Desktop existieren (add-android-build):
   * der Markdown-Export braucht den Ordner-Dialog, den es unter Android
   * nicht gibt — die Zeile bleibt verborgen, statt einen Fehler zu zeigen.
   */
  desktopOnly?: boolean;
  /** Wahr für Zeilen ohne Wirkung auf Handys (dort immer Einschub von oben). */
  hiddenOnPhone?: boolean;
}

export const SETTINGS_CATALOG: CatalogEntry[] = [
  // --- Darstellung (theme.svelte.ts; Suche öffnet nur die Gruppe) ---------
  {
    group: "darstellung",
    key: "themeMode",
    title: "Erscheinungsbild",
    desc: "Hell und Dunkel verwenden dasselbe Farbschema. „System“ folgt dem Gerät.",
    keywords: ["Design", "Modus", "hell", "dunkel", "system", "erscheinungsbild"],
  },
  {
    group: "darstellung",
    key: "colorScheme",
    title: "Klassische Farben",
    desc: "Sechs klassische Farbschemata, gelten für Hell und Dunkel.",
    keywords: ["Farbe", "Farbschema", "grün", "blau", "rot", "gold", "violett", "anthrazit", "klassisch"],
  },
  {
    group: "darstellung",
    key: "customAccent",
    title: "Eigene Farbe",
    desc: "Eigenen Akzent mit Farbrad, Palette oder Hex-Wert festlegen.",
    keywords: ["Akzent", "Farbe", "eigen", "benutzerdefiniert", "hex", "Farbrad"],
  },
  {
    group: "darstellung",
    key: "fontSize",
    title: "Schriftgröße",
    desc: "Gilt für die gesamte App sowie Notizen und Bibeltext.",
    keywords: ["Schrift", "Größe", "Pixel", "px", "Text", "Lesbarkeit", "app-weit"],
  },
  {
    group: "darstellung",
    key: "fontFamily",
    title: "Schriftart",
    desc: "System, Sans-Serif oder Serif.",
    keywords: ["Schrift", "Schriftart", "Sans", "Serif", "System"],
  },
  {
    group: "darstellung",
    key: "lineSpacing",
    title: "Zeilenabstand",
    desc: "Eng, Normal oder Weit.",
    keywords: ["Zeilenabstand", "Abstand", "eng", "normal", "weit", "Zeilen"],
  },

  // --- Bibelstellen ---------------------------------------------------------
  {
    group: "bibelstellen",
    key: "readerOpenIn",
    title: "Öffnen in",
    desc: "Wie Bibelstellen geöffnet werden: automatisch, Seitenleiste oder Popup.",
    keywords: ["Öffnen", "Seitenleiste", "Popup", "Einschub", "Bibelstelle", "Reader", "anzeigen"],
    hiddenOnPhone: true,
  },
  {
    group: "bibelstellen",
    key: "readerSidebarSide",
    title: "Position der Seitenleiste",
    desc: "Wo die Bibel-Seitenleiste erscheint: rechts oder links.",
    keywords: ["Seitenleiste", "Position", "rechts", "links", "Seite"],
    hiddenOnPhone: true,
  },
  {
    group: "bibelstellen",
    key: "readerSidebarWidth",
    title: "Breite der Seitenleiste",
    desc: "Breite der Bibel-Seitenleiste in Pixeln (240–480).",
    keywords: ["Seitenleiste", "Breite", "Größe", "Pixel", "Schiebregler"],
    hiddenOnPhone: true,
  },
  {
    group: "bibelstellen",
    key: "highlightReferences",
    title: "Bibelstellen im Text markieren",
    desc: "Bibelstellen in Notizen hervorheben; Antippen öffnet die Stelle.",
    keywords: ["markieren", "hervorheben", "Bibelstelle", "Text", "Farbe"],
  },
  {
    group: "bibelstellen",
    key: "directOnUniqueMatch",
    title: "Bei eindeutigem Treffer direkt weiter",
    desc: "Springt ohne Rückfrage direkt zur eindeutigen Bibelstelle.",
    keywords: ["direkt", "Treffer", "weiter", "springen", "eindeutig"],
  },
  {
    group: "bibelstellen",
    key: "insertDefault",
    title: "Standard beim Einfügen",
    desc: "Was beim Einfügen einer Bibelstelle eingefügt wird.",
    keywords: ["einfügen", "Standard", "Zitat", "Stelle", "Beim Einfügen"],
  },
  {
    group: "bibelstellen",
    key: "quoteStyle",
    title: "Zitat-Stil",
    desc: "Wie Zitate in Notizen dargestellt werden: Block, Kursiv oder Absatz.",
    keywords: ["Zitat", "Stil", "Darstellung", "Block", "Kursiv", "Absatz"],
  },
  {
    group: "bibelstellen",
    key: "referenceFormat",
    title: "Referenz-Format",
    desc: "Kurz oder lang — gilt für neue Einfügungen.",
    keywords: ["Referenz", "Format", "kurz", "lang", "Buch", "Vers"],
  },
  {
    group: "bibelstellen",
    key: "typoSuggestions",
    title: "Tippfehler-Vorschläge",
    desc: "Nur Vorschlag bei ähnlichen Bibelstellen, nie Auto-Korrektur.",
    keywords: ["Tippfehler", "Vorschläge", "Korrektur", "Schreibfehler", "ähnlich"],
  },
  {
    group: "bibelstellen",
    key: "suggestionTriggerLength",
    title: "Vorschläge ab",
    desc: "Ab wie vielen Buchstaben Vorschläge erscheinen (3, 4 oder 5).",
    keywords: ["Vorschläge", "Buchstaben", "Schwelle", "Tippfehler", "ab"],
  },
  {
    group: "bibelstellen",
    key: "wholeWordsOnly",
    title: "Nur ganze Wörter",
    desc: "Vorschläge nur bei ganzen Wörtern, nicht mitten im Wort.",
    keywords: ["ganze", "Wörter", "Wörtern", "Teilwörter"],
  },

  // --- Notizen & Editor -----------------------------------------------------
  {
    group: "notizen-editor",
    key: "selectionToolbar",
    title: "Auswahl-Werkzeugleiste",
    desc: "Eigene Werkzeugleiste bei markiertem Text (inkl. externer Suche).",
    keywords: ["Auswahl", "Werkzeugleiste", "Toolbar", "Selektion", "markieren"],
  },
  {
    group: "notizen-editor",
    key: "externalSearchEnabled",
    title: "Auf jw.org suchen (Google)",
    desc: "Markierten Text extern im Browser suchen. Nur mit Einverständnis.",
    keywords: ["jw.org", "Google", "extern", "Suche", "Browser", "web"],
  },
  {
    group: "notizen-editor",
    key: "externalSearchDirectOpen",
    title: "Immer direkt öffnen",
    desc: "Ohne Zwischenansicht direkt im Browser öffnen.",
    keywords: ["direkt", "öffnen", "Browser", "extern"],
  },
  {
    group: "notizen-editor",
    key: "externalSearchQuery",
    title: "Suchbegriff",
    desc: "site:jw.org + markierter Text (schreibgeschützt).",
    keywords: ["Suchbegriff", "site:jw.org", "Suchanfrage", "extern"],
    action: true,
  },
  {
    group: "notizen-editor",
    key: "autosave",
    title: "Automatisch speichern",
    desc: "Änderungen automatisch sichern; sonst explizit speichern (Strg+S).",
    keywords: ["speichern", "Automatisch", "autosave", "sichern", "Strg+S"],
  },
  {
    group: "notizen-editor",
    key: "importPreview",
    title: "Vorschau vor jedem Import",
    desc: "Zeigt vor dem Import eine Vorschau; ohne sie folgt eine Kompakt-Bestätigung.",
    keywords: ["Vorschau", "Import", "Bestätigung"],
  },

  // --- Import ---------------------------------------------------------------
  {
    group: "import",
    key: "nwtImport",
    title: "NWT importieren",
    desc: "Liest die selbst bereitgestellte NWT-Datei ein und baut die lokale Bibel-Datenbank.",
    keywords: ["NWT", "importieren", "Bibel", "Datenbank", "EPUB"],
    action: true,
  },
  {
    group: "import",
    key: "workbookImport",
    title: "Arbeitsheft importieren",
    desc: "Importiert ein Arbeitsheft-EPUB als strukturierte Notizen.",
    keywords: ["Arbeitsheft", "importieren", "EPUB", "Notizen"],
    action: true,
  },
  {
    group: "import",
    key: "pasteText",
    title: "Text einfügen",
    desc: "Fügt unformatierten Text (auch aus RTF/JWPUB) als Notiz ein.",
    keywords: ["Text", "einfügen", "RTF", "JWPUB", "Pasten"],
    action: true,
  },
  {
    group: "import",
    key: "importPreview",
    title: "Vorschau vor jedem Import",
    desc: "Zeigt vor dem Import eine Vorschau; ohne sie folgt eine Kompakt-Bestätigung.",
    keywords: ["Vorschau", "Import", "Bestätigung"],
  },

  // --- Updates --------------------------------------------------------------
  {
    group: "updates",
    key: "autoUpdateCheck",
    title: "Automatisch nach Updates suchen",
    desc: "Beim Start und regelmäßig im Hintergrund auf Updates prüfen.",
    keywords: ["Updates", "automatisch", "suchen", "Release", "GitHub"],
  },
  {
    group: "updates",
    key: "manualUpdateCheck",
    title: "Nach Updates suchen",
    desc: "Manuelle Prüfung mit Statusmeldung (prüft, aktuell, Update verfügbar).",
    keywords: ["Updates", "suchen", "manuell", "prüfen", "Version"],
    action: true,
  },

  // --- Daten & Datenschutz ----------------------------------------------------
  {
    group: "daten",
    key: "backupExport",
    title: "Backup exportieren (.bnotes)",
    desc: "Sichert Notizen als .bnotes; ohne Bibel-Datenbank und Original-EPUBs.",
    keywords: ["Backup", "Sicherung", "exportieren", "bnotes", "ZIP"],
    action: true,
  },
  {
    group: "daten",
    key: "backupImport",
    title: "Backup importieren",
    desc: "Stellt Notizen aus einer .bnotes-Datei wieder her.",
    keywords: ["Backup", "Sicherung", "importieren", "wiederherstellen", "bnotes"],
    action: true,
  },
  {
    group: "daten",
    key: "markdownExport",
    title: "Notizen als Markdown exportieren",
    desc: "Exportiert Notizen als Markdown-Dateien.",
    keywords: ["Markdown", "exportieren", "Notizen", "MD"],
    action: true,
    // Ordner-Dialog gibt es unter Android nicht (design.md: „no folder
    // picker") — Zeile wird dort ausgeblendet, nicht falsch gemeldet.
    desktopOnly: true,
  },
  {
    group: "daten",
    key: "deleteAll",
    title: "Alle lokalen Daten löschen",
    desc: "Entfernt Notizen, Einstellungen, Arbeitsheft-Notizen, Bibel-Datenbank und Lesestatus.",
    keywords: ["löschen", "Daten", "zurücksetzen", "alle", "Remove"],
    action: true,
  },

  // --- Über ------------------------------------------------------------------
  {
    group: "ueber",
    key: "version",
    title: "Version",
    desc: "Aktuelle App-Version.",
    keywords: ["Version", "App", "Build"],
    action: true,
  },
  {
    group: "ueber",
    key: "license",
    title: "Lizenz",
    desc: "Nutzungsbedingungen und Lizenzhinweise.",
    keywords: ["Lizenz", "Nutzung", "Rechtliches"],
    action: true,
  },
  {
    group: "ueber",
    key: "repository",
    title: "Projekt-Repository",
    desc: "Quellcode und Issue-Tracker auf GitHub.",
    keywords: ["Repository", "GitHub", "Quellcode", "Quelle"],
    action: true,
  },
];

/** Faltet für umlaut-/ß-tolerante Treffersuche. */
export function fold(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replaceAll("ß", "ss");
}

/** groupsBySection: Gruppen sortiert nach Abschnitts-Gruppierung (Nav-Reihenfolge).
 *  `platform` filtert die Desktop-Gruppen („Updates") unter Android heraus
 *  (add-android-build Task 2.3); Standard ist „desktop". */
export function groupsBySection(
  platform: SettingsPlatform = "desktop",
): { name: GroupSection; groups: SettingsGroup[] }[] {
  const order: GroupSection[] = ["Darstellung", "Inhalte", "App"];
  return order.map((name) => ({
    name,
    groups: SETTINGS_GROUPS.filter(
      (g) => g.section === name && (platform === "desktop" || !g.desktopOnly),
    ),
  }));
}

export function groupLabel(id: GroupId): string {
  return SETTINGS_GROUPS.find((g) => g.id === id)?.label ?? id;
}

/**
 * Durchsucht Titel, Beschreibung, Schlagworte und Gruppenname. Leere Anfrage
 * liefert keine Treffer (UI zeigt dann den Inhalt, nicht die Trefferliste).
 * `platform` blendet Zeilen desktop-only Gruppen unter Android aus
 * (add-android-build Task 2.3) und Zeilen, die selbst `desktopOnly` sind
 * (Markdown-Export braucht den Ordner-Dialog, der unter Android fehlt).
 * `phone` blendet die auf Handys wirkungslosen Zeilen aus.
 */
export function searchSettings(
  query: string,
  platform: SettingsPlatform = "desktop",
  phone = false,
): CatalogEntry[] {
  const q = fold(query.trim());
  if (!q) return [];
  return SETTINGS_CATALOG.filter((entry) => {
    if (platform !== "desktop" && entry.desktopOnly) return false;
    if (phone && entry.hiddenOnPhone) return false;
    const group = SETTINGS_GROUPS.find((g) => g.id === entry.group);
    if (platform !== "desktop" && group?.desktopOnly) return false;
    const haystack = fold(
      [entry.title, entry.desc, ...entry.keywords, groupLabel(entry.group)].join(" "),
    );
    return haystack.includes(q);
  });
}