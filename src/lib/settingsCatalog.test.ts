/**
 * Einstellungskatalog-Suche (Task 5.2): filtering über Titel, Beschreibung
 * und Schlagworte, umlaut-/ß-tolerant, leere Anfrage ohne Treffer.
 */
import { describe, expect, it } from "vitest";
import {
  fold,
  groupLabel,
  groupsBySection,
  searchSettings,
  SETTINGS_CATALOG,
  SETTINGS_GROUPS,
} from "./settingsCatalog";

describe("SETTINGS_GROUPS", () => {
  it("enthält genau die sieben Gruppen der Spec", () => {
    expect(SETTINGS_GROUPS.map((g) => g.id)).toEqual([
      "darstellung",
      "bibelstellen",
      "notizen-editor",
      "import",
      "updates",
      "daten",
      "ueber",
    ]);
  });

  it("groupsBySection bildet die Mockup-Abschnitte ab und verliert nichts", () => {
    const sections = groupsBySection();
    expect(sections.map((s) => s.name)).toEqual(["Darstellung", "Inhalte", "App"]);
    const total = sections.reduce((sum, s) => sum + s.groups.length, 0);
    expect(total).toBe(SETTINGS_GROUPS.length);
  });

  it("blendet unter Android die Updates-Gruppe aus (desktopOnly)", () => {
    const sections = groupsBySection("android");
    // Abschnitte bleiben vollständig — nur die Gruppe fehlt.
    expect(sections.map((s) => s.name)).toEqual(["Darstellung", "Inhalte", "App"]);
    const ids = sections.flatMap((s) => s.groups.map((g) => g.id));
    expect(ids).not.toContain("updates");
    expect(ids.length).toBe(SETTINGS_GROUPS.length - 1);
    // Explizites „desktop“ verhält sich wie der Standard.
    expect(groupsBySection("desktop").flatMap((s) => s.groups.map((g) => g.id))).toContain(
      "updates",
    );
  });
});

describe("searchSettings", () => {
  it("findet „Tippfehler“ in der Bibelstellen-Gruppe", () => {
    const hits = searchSettings("Tippfehler");
    const keys = hits.map((h) => h.key);
    expect(keys).toContain("typoSuggestions");
    expect(keys).toContain("suggestionTriggerLength");
    expect(hits.every((h) => h.group === "bibelstellen")).toBe(true);
  });

  it("ist Groß-/Kleinschreibung und Umlaute tolerant", () => {
    expect(searchSettings("GOOGLE").map((h) => h.key)).toContain("externalSearchEnabled");
    // Umlautlose Eingabe findet das Keyword „grün“ (fold: ü→u).
    expect(searchSettings("grun").map((h) => h.key)).toContain("colorScheme");
    // „ß“-Eingabe findet „Schriftgröße“ (fold: ß→ss).
    expect(searchSettings("schriftgrosse").map((h) => h.key)).toContain("fontSize");
  });

  it("sucht in Beschreibung und Schlagworten, nicht nur im Titel", () => {
    // „Konsultation“ steht nur in einer Beschreibung nicht da — „EPUB“ nur
    // als Stichwort der Import-Zeilen.
    expect(searchSettings("EPUB").map((h) => h.key)).toContain("nwtImport");
    expect(searchSettings("ZIP").map((h) => h.key)).toContain("backupExport");
  });

  it("leere oder reine Leerzeichen-Anfrage liefert keine Treffer", () => {
    expect(searchSettings("")).toEqual([]);
    expect(searchSettings("   ")).toEqual([]);
  });

  it("unbekannte Anfrage liefert keine Treffer", () => {
    expect(searchSettings("xyzqq")).toEqual([]);
  });

  it("deckt alle Katalogzeilen mit einem Gruppennamen ab", () => {
    for (const entry of SETTINGS_CATALOG) {
      expect(groupLabel(entry.group)).toBeTruthy();
      expect(searchSettings(groupLabel(entry.group)).map((h) => h.key)).toContain(entry.key);
    }
  });

  it("blendet unter Android die Updates-Zeilen aus (desktopOnly-Gruppe)", () => {
    // „Updates“ trifft auf Desktop beide Update-Zeilen.
    const desktop = searchSettings("Updates").map((h) => h.key);
    expect(desktop).toContain("autoUpdateCheck");
    expect(desktop).toContain("manualUpdateCheck");
    // Unter Android bleiben keine Zeilen der Updates-Gruppe übrig.
    const android = searchSettings("Updates", "android").map((h) => h.key);
    expect(android).not.toContain("autoUpdateCheck");
    expect(android).not.toContain("manualUpdateCheck");
    // Andere Gruppen bleiben unberührt (GitHub steht auch im Update-Keyword,
    // aber z. B. nicht in der Repository-Zeile… — hier direkt prüfen, dass
    // die Über-Gruppe weiter auffindbar ist).
    expect(searchSettings("Repository", "android").map((h) => h.key)).toContain("repository");
  });

  it("blendet unter Android die Markdown-Export-Zeile aus (desktopOnly-Zeile)", () => {
    // Auf Desktop findet das Stichwort „Markdown“ genau die Export-Zeile.
    const desktop = searchSettings("Markdown").map((h) => h.key);
    expect(desktop).toContain("markdownExport");
    // Unter Android fehlt die Zeile (kein Ordner-Dialog) — die übrigen
    // Daten-Zeilen bleiben auffindbar.
    const android = searchSettings("Markdown", "android").map((h) => h.key);
    expect(android).not.toContain("markdownExport");
    expect(searchSettings("Backup", "android").map((h) => h.key)).toContain("backupExport");
    expect(searchSettings("Backup", "android").map((h) => h.key)).toContain("backupImport");
  });
});

describe("fold", () => {
  it("Faltet Umlaute und ß", () => {
    expect(fold("Vorschläge")).toBe("vorschlage");
    expect(fold("Straße")).toBe("strasse");
    expect(fold("GRÜN")).toBe("grun");
  });
});

describe("Handy: Zeilen ohne Wirkung", () => {
  it("blendet die Seitenleisten-Zeilen nur auf Handys aus", () => {
    const keys = ["readerOpenIn", "readerSidebarSide", "readerSidebarWidth"];
    const tablet = searchSettings("Seitenleiste", "android").map((h) => h.key);
    expect(tablet).toEqual(expect.arrayContaining(keys));
    const phone = searchSettings("Seitenleiste", "android", true).map((h) => h.key);
    for (const key of keys) expect(phone).not.toContain(key);
  });
});
