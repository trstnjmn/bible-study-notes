/**
 * Einstellungsbereich als Komponente (Task-Gruppe 5.1–5.6): Navigation,
 * Suche mit Sprung auf die Zielseite, Kompakt-Kartenliste, sofort wirkende
 * und persistierte Einstellungen, Import-/Update-Anbindung und das
 * Löschen aller lokalen Daten.
 *
 * Muster wie AppShell.test.ts: jsdom + Testing Library, Modul-State wird
 * in beforeEach zurückgesetzt, Viewport-Breiten per Resize-Event.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import AppShell from "./AppShell.svelte";
import NoteEditorPane from "./NoteEditorPane.svelte";
import SettingsSection from "./SettingsSection.svelte";
import {
  backend,
  cancelAutosave,
  clearTagsState,
  closeCompactEditor,
  draftFor,
  drafts,
  notes,
  refreshNotes,
  refreshTags,
  requestNavUp,
  selectNote,
  setActiveArea,
  setSearchQuery,
  setIsNewNote,
  tagsState,
  ui,
} from "../lib/state.svelte";
import { docJSONFromText } from "../lib/richtext";
import {
  initSettings,
  resetSettings,
  setBool,
  setSetting,
  settings,
} from "../lib/settings.svelte";
import { appStatus, resetAppStatus } from "../lib/status.svelte";
import { watchLayout } from "../lib/layout.svelte";
import { setUpdatesAdapter } from "../lib/updates";
import { APP_VERSION } from "../lib/version";
import { save as dialogSave } from "@tauri-apps/plugin-dialog";
import { backupExport } from "../lib/api";
import { resetBackupFlow } from "../lib/backupFlow.svelte";

// Task 11: Backup-Flüsse auf Integrationshöhe prüfen — Dateidialog und
// Sicherungs-Befehl simulieren (Detailtests: DataSettings.test.ts).
vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: vi.fn(async () => null),
  save: vi.fn(async () => null),
}));
vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    backupExport: vi.fn(),
    backupImportPreview: vi.fn(),
    backupImportCommit: vi.fn(),
    markdownExport: vi.fn(),
  };
});

// Plattform-Kennung (add-android-build Task 2.3): pro Test steuerbar,
// Standard „desktop“ — alle bestehenden Tests bleiben unverändert.
const platformMocks = vi.hoisted(() => ({ kind: "desktop" as "desktop" | "android" }));
vi.mock("../lib/platform.svelte", () => ({
  platform: () => platformMocks.kind,
}));

const mockedSave = vi.mocked(dialogSave);
const backupExportMock = vi.mocked(backupExport);

/** Setzt die Viewport-Breite und stößt ein Resize-Anlassung aus. */
function setViewport(width: number): void {
  Object.defineProperty(window, "innerWidth", {
    value: width,
    configurable: true,
    writable: true,
  });
  window.dispatchEvent(new Event("resize"));
}

async function seedNote(title: string, body: string): Promise<string> {
  const note = await backend.createNote({
    title,
    bodyText: body,
  });
  await refreshNotes();
  return note.id;
}

/** Die sieben Gruppen in Nav-Reihenfolge (settingsCatalog). */
const GROUP_IDS = [
  "darstellung",
  "bibelstellen",
  "notizen-editor",
  "import",
  "updates",
  "daten",
  "ueber",
] as const;

/** Gruppenseite je Gruppe (Testid der Wurzel der jeweiligen Komponente). */
const GROUP_PAGES: Record<string, string> = {
  darstellung: "appearance-section",
  bibelstellen: "group-bibelstellen",
  "notizen-editor": "group-notizen-editor",
  import: "group-import",
  updates: "group-updates",
  daten: "group-daten",
  ueber: "group-ueber",
};

beforeEach(async () => {
  // Resize-Listener sicher registrieren (idempotent) und neu berechnen.
  watchLayout();
  // Modul-State zwischen Tests zurücksetzen (wie AppShell.test.ts).
  setActiveArea("notizen");
  setSearchQuery("");
  ui.listScrollTop = 0;
  selectNote(null);
  closeCompactEditor();
  for (const key of Object.keys(drafts)) delete drafts[key];
  notes.splice(0, notes.length);
  // Auch den Backend-Speicher leeren, sonst sammeln sich Notizen
  // über die Tests (refreshNotes holt sie zurück).
  await backend.resetAll();
  // Tag-Zustand zurücksetzen (überlebt sonst Tests hinweg).
  clearTagsState();
  ui.activeTagId = null;
  // Einstellungen frisch: Defaults aus dem ( geleerten) localStorage.
  resetSettings();
  localStorage.clear();
  await initSettings();
  resetAppStatus();
  setUpdatesAdapter(null);
  // Plattform-Kennung auf Standard zurücksetzen (add-android-build).
  platformMocks.kind = "desktop";
  // Backup-Dialog/-Befehle zurücksetzen (Task 11).
  resetBackupFlow();
  mockedSave.mockReset();
  mockedSave.mockResolvedValue(null);
  backupExportMock.mockReset();
});

afterEach(() => {
  cleanup();
  cancelAutosave(); // Keine hängenden Debounce-Timer über Tests hinweg.
  setViewport(1440);
  setUpdatesAdapter(null);
  vi.restoreAllMocks(); // Spione (z. B. backend.resetAll) zurücknehmen.
});

describe("Navigation und Struktur (Tasks 5.1, 5.2)", () => {
  it("zeigt bei 1440px sieben Gruppen in der Seitennavigation, Darstellung als Vorgabe", () => {
    setViewport(1440);
    render(SettingsSection);
    const root = screen.getByTestId("settings-section");
    expect(root.getAttribute("data-active-group")).toBe("darstellung");
    expect(screen.getByTestId("appearance-section")).toBeTruthy();
    for (const id of GROUP_IDS) {
      expect(screen.getByTestId(`side-${id}`), `side-${id}`).toBeTruthy();
    }
    expect(screen.getByTestId("side-darstellung").getAttribute("aria-current")).toBe("page");
  });

  it("schaltet über die Seitennavigation alle sieben Gruppenseiten", async () => {
    setViewport(1440);
    render(SettingsSection);
    for (const id of GROUP_IDS) {
      await fireEvent.click(screen.getByTestId(`side-${id}`));
      expect(screen.getByTestId(GROUP_PAGES[id]), `Seite ${id}`).toBeTruthy();
      expect(screen.getByTestId("settings-section").getAttribute("data-active-group")).toBe(id);
      expect(screen.getByTestId(`side-${id}`).getAttribute("aria-current")).toBe("page");
    }
  });

  it("„Zurück zu den Notizen“ verlässt den Bereich und erhält Notiz und Entwurf", async () => {
    setViewport(1440);
    const id = await seedNote("Beibehalten", "Inhalt");
    selectNote(id);
    // Entwurf bereits geladen und geändert (Titel + Rich-Text-Dokument).
    const draft = draftFor(id);
    draft.bodyText = "Mein Entwurf";
    draft.bodyJson = docJSONFromText("Mein Entwurf");
    draft.loaded = true;
    draft.dirty = true;
    setActiveArea("einstellungen");
    render(AppShell);
    expect(screen.getByTestId("settings-section")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("settings-back-label"));
    expect(ui.activeArea).toBe("notizen");
    expect(ui.selectedNoteId).toBe(id);
    expect(drafts[id].bodyText).toBe("Mein Entwurf");
    await vi.waitFor(() => {
      expect(screen.getByTestId("editor-body").textContent).toContain("Mein Entwurf");
    });
  });

  it("springt aus der Suche auf die Zielseite und markiert die Zeile", async () => {
    setViewport(1440);
    render(SettingsSection);
    const search = screen.getByTestId("settings-search") as HTMLInputElement;
    search.value = "Tippfehler";
    await fireEvent.input(search);
    expect(screen.getByTestId("settings-search-results")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("search-result-typoSuggestions"));
    await vi.waitFor(() => {
      expect(
        screen.getByTestId("settings-section").getAttribute("data-active-group"),
      ).toBe("bibelstellen");
    });
    expect(screen.getByTestId("group-bibelstellen")).toBeTruthy();
    const row = document.querySelector('[data-testid="setting-row-typoSuggestions"]');
    expect(row?.classList.contains("row-highlight")).toBe(true);
    // Suchfeld wurde geleert, Trefferliste ist verschwunden.
    expect(screen.queryByTestId("settings-search-results")).toBeNull();
    expect((screen.getByTestId("settings-search") as HTMLInputElement).value).toBe("");
  });

  it("zeigt bei leerem Treffer den Hinweis und lässt das Feld bearbeiten", async () => {
    setViewport(1440);
    render(SettingsSection);
    const search = screen.getByTestId("settings-search") as HTMLInputElement;
    search.value = "xyzqq";
    await fireEvent.input(search);
    const empty = screen.getByTestId("settings-search-empty");
    expect(empty.textContent).toContain("xyzqq");
    search.value = "xyzqq 2";
    await fireEvent.input(search);
    expect(screen.getByTestId("settings-search-empty")).toBeTruthy();
    expect((screen.getByTestId("settings-search") as HTMLInputElement).value).toBe("xyzqq 2");
  });
});

describe("Kompakt-Layout (Task 5.1)", () => {
  it("zeigt bei 390px die Kartenliste aller sieben Gruppen", () => {
    setViewport(390);
    render(SettingsSection);
    for (const id of GROUP_IDS) {
      expect(screen.getByTestId(`phone-card-${id}`), `phone-card-${id}`).toBeTruthy();
    }
    expect(document.querySelector(".appbar-title")?.textContent).toBe("Einstellungen");
    // Vorschau-Werte der Darstellungskarte (Mockup: akteller Farbschema-Name).
    expect(screen.getByTestId("phone-card-darstellung").textContent).toContain("Klassisch Grün");
    expect(screen.queryByTestId("settings-back-label")).toBeNull();
  });

  it("führt Karte → Untertext → Zurück → Kartenliste → Zurück → Notizen", async () => {
    setViewport(390);
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("phone-card-bibelstellen"));
    expect(screen.getByTestId("group-bibelstellen")).toBeTruthy();
    expect(screen.queryByTestId("phone-card-bibelstellen")).toBeNull();
    expect(document.querySelector(".appbar-title")?.textContent).toBe("Bibelstellen");
    expect(screen.getByTestId("settings-back").getAttribute("aria-label")).toContain(
      "Bibelstellen",
    );
    await fireEvent.click(screen.getByTestId("settings-back"));
    expect(screen.getByTestId("phone-card-bibelstellen")).toBeTruthy();
    expect(screen.queryByTestId("group-bibelstellen")).toBeNull();
    await fireEvent.click(screen.getByTestId("settings-back"));
    expect(ui.activeArea).toBe("notizen");
  });

  it("die ganze Karte öffnet das Untermenü (Zeile, Mitte, Pfeil, Tastatur)", async () => {
    setViewport(390);
    render(SettingsSection);
    // Klick auf eine Vorschauzeile.
    const card = screen.getByTestId("phone-card-bibelstellen");
    const row = card.querySelector(".ms-row") as HTMLElement;
    expect(row).toBeTruthy();
    expect(card.getAttribute("role")).toBe("button");
    expect(card.getAttribute("tabindex")).toBe("0");
    expect(card.getAttribute("aria-label")).toBe("Bibelstellen");
    await fireEvent.click(row);
    await vi.waitFor(() => expect(screen.getByTestId("group-bibelstellen")).toBeTruthy());
    await fireEvent.click(screen.getByTestId("settings-back"));

    // Klick auf den Pfeil.
    const chev = screen
      .getByTestId("phone-card-bibelstellen")
      .querySelector(".ms-head-chev") as Element;
    await fireEvent.click(chev);
    await vi.waitFor(() => expect(screen.getByTestId("group-bibelstellen")).toBeTruthy());
    await fireEvent.click(screen.getByTestId("settings-back"));

    // Klick auf die Kartenmitte (freie Fläche).
    const mittel = screen
      .getByTestId("phone-card-bibelstellen")
      .querySelector(".ms-head") as HTMLElement;
    await fireEvent.click(mittel);
    await vi.waitFor(() => expect(screen.getByTestId("group-bibelstellen")).toBeTruthy());
    await fireEvent.click(screen.getByTestId("settings-back"));

    // Tastatur Enter und Space.
    const card2 = screen.getByTestId("phone-card-bibelstellen");
    await fireEvent.keyDown(card2, { key: "Enter" });
    await vi.waitFor(() => expect(screen.getByTestId("group-bibelstellen")).toBeTruthy());
    await fireEvent.click(screen.getByTestId("settings-back"));
    await fireEvent.keyDown(screen.getByTestId("phone-card-bibelstellen"), { key: " " });
    await vi.waitFor(() => expect(screen.getByTestId("group-bibelstellen")).toBeTruthy());
  });

  it("Der Nav-Knopf „Einstellungen“ im Untermenü führt zurück zur Kartenliste", async () => {
    setActiveArea("einstellungen");
    setViewport(390);
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("phone-card-bibelstellen"));
    expect(screen.getByTestId("group-bibelstellen")).toBeTruthy();
    // Nav-Knopf im aktiven Bereich: eine Ebene höher → Kartenliste.
    requestNavUp();
    await vi.waitFor(() => {
      expect(screen.getByTestId("phone-card-bibelstellen")).toBeTruthy();
      expect(screen.queryByTestId("group-bibelstellen")).toBeNull();
    });
    // Kartenliste ist die oberste Ebene: der Knopf bleibt ohne Wirkung.
    requestNavUp();
    expect(screen.getByTestId("phone-card-bibelstellen")).toBeTruthy();
    expect(screen.queryByTestId("group-bibelstellen")).toBeNull();
  });

  it("sucht im Kompaktmodus und springt in die Gruppe", async () => {
    setViewport(390);
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("settings-search-toggle"));
    const search = screen.getByTestId("settings-search") as HTMLInputElement;
    search.value = "Tippfehler";
    await fireEvent.input(search);
    expect(screen.getByTestId("settings-search-results")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("search-result-typoSuggestions"));
    await vi.waitFor(() => {
      expect(screen.getByTestId("group-bibelstellen")).toBeTruthy();
    });
    const row = document.querySelector('[data-testid="setting-row-typoSuggestions"]');
    expect(row?.classList.contains("row-highlight")).toBe(true);
  });
});

describe("Sofortige Wirkung und Persistenz (Tasks 5.3, 5.4)", () => {
  it("Schalter in Bibelstellen wirkt sofort und landet im localStorage", async () => {
    setViewport(1440);
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("side-bibelstellen"));
    const toggle = screen.getByTestId("toggle-typoSuggestions");
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    await fireEvent.click(toggle);
    expect(settings.typoSuggestions).toBe(false);
    expect(screen.getByTestId("toggle-typoSuggestions").getAttribute("aria-checked")).toBe("false");
    await vi.waitFor(() => {
      const stored = JSON.parse(localStorage.getItem("bnotes.settings.v1") ?? "{}");
      expect(stored.typoSuggestions).toBe(false);
    });
  });

  it("Breiten-Slider bleibt innerhalb von 240–480 px", async () => {
    setViewport(1440);
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("side-bibelstellen"));
    const slider = screen.getByTestId("sidebar-width") as HTMLInputElement;
    slider.value = "600";
    await fireEvent.input(slider);
    expect(settings.readerSidebarWidth).toBe(480);
    expect(screen.getByTestId("sidebar-width-value").textContent).toBe("480 px");
    slider.value = "100";
    await fireEvent.input(slider);
    expect(settings.readerSidebarWidth).toBe(240);
    expect(screen.getByTestId("sidebar-width-value").textContent).toBe("240 px");
  });

  it("neue Notizen starten ohne Kategorie", async () => {
    setViewport(1440);
    setBool("autosave", false); // Explizites Speichern: Button sichtbar.
    setIsNewNote(true);
    render(NoteEditorPane);
    const title = screen.getByTestId("editor-title") as HTMLInputElement;
    title.value = "Erste Notiz";
    await fireEvent.input(title);
    await fireEvent.click(screen.getByTestId("editor-save"));
    await vi.waitFor(() => {
      expect(notes.length).toBe(1);
    });
    expect(notes[0].tags).toHaveLength(0);
  });

  it("ohne Automatisch speichern erscheint der Hinweis auf ungespeicherte Änderungen", async () => {
    setViewport(1440);
    const id = await seedNote("Hinweis", "Inhalt");
    selectNote(id);
    setBool("autosave", false);
    render(NoteEditorPane);
    // Entwurf wurde aus dem Backend gefüllt — dann editing.
    await vi.waitFor(() => {
      expect(screen.getByTestId("editor-body").textContent).toContain("Inhalt");
    });
    expect(screen.queryByTestId("editor-unsaved")).toBeNull();
    const title = screen.getByTestId("editor-title") as HTMLInputElement;
    title.value = "Hinweis — geändert";
    await fireEvent.input(title);
    const hint = screen.getByTestId("editor-unsaved");
    expect(hint.getAttribute("role")).toBe("status");
    await fireEvent.click(screen.getByTestId("editor-save"));
    await vi.waitFor(() => {
      expect(screen.queryByTestId("editor-unsaved")).toBeNull();
    });
  });

  it("mit Automatisch speichern erscheint der Hinweis nie", async () => {
    setViewport(1440);
    const id = await seedNote("Ohne Hinweis", "Inhalt");
    selectNote(id);
    expect(settings.autosave).toBe(true);
    render(NoteEditorPane);
    await vi.waitFor(() => {
      expect(screen.getByTestId("editor-body").textContent).toContain("Inhalt");
    });
    const title = screen.getByTestId("editor-title") as HTMLInputElement;
    title.value = "Ohne Hinweis — geändert";
    await fireEvent.input(title);
    expect(screen.queryByTestId("editor-unsaved")).toBeNull();
  });

  it("die externe Suche folgt der Auswahl-Werkzeugleiste und bleibt aus", async () => {
    setViewport(1440);
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("side-notizen-editor"));
    // Standard: Werkzeugleiste an, externe Suche aus — Schalter bedienbar.
    expect(screen.getByTestId("toggle-externalSearchEnabled").hasAttribute("disabled")).toBe(false);
    // Read-only-Suchbegriff zeigt das Muster.
    expect(screen.getByTestId("external-search-query").textContent).toContain("site:jw.org");
    await fireEvent.click(screen.getByTestId("toggle-selectionToolbar"));
    expect(settings.selectionToolbar).toBe(false);
    // Ohne Werkzeugleiste sind beide externen Schalter deaktiviert.
    expect(screen.getByTestId("toggle-externalSearchEnabled").hasAttribute("disabled")).toBe(true);
    expect(screen.getByTestId("toggle-externalSearchDirectOpen").hasAttribute("disabled")).toBe(true);
    const row = document.querySelector('[data-testid="setting-row-externalSearchEnabled"]');
    expect(row?.classList.contains("row-disabled")).toBe(true);
    // Wieder an → Schalter sind wieder bedienbar.
    await fireEvent.click(screen.getByTestId("toggle-selectionToolbar"));
    expect(screen.getByTestId("toggle-externalSearchEnabled").hasAttribute("disabled")).toBe(false);
  });

  it("Vorschau vor jedem Import kippt sofort und persistiert", async () => {
    setViewport(1440);
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("side-notizen-editor"));
    const toggle = screen.getByTestId("toggle-importPreview");
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    await fireEvent.click(toggle);
    expect(settings.importPreview).toBe(false);
    expect(screen.getByTestId("toggle-importPreview").getAttribute("aria-checked")).toBe("false");
    await vi.waitFor(() => {
      const stored = JSON.parse(localStorage.getItem("bnotes.settings.v1") ?? "{}");
      expect(stored.importPreview).toBe(false);
    });
  });
});

describe("Import- und Update-Anbindung (Task 5.5)", () => {
  it("führt die Import-Aktionen in den Import-Bereich", async () => {
    setViewport(1440);
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("side-import"));
    for (const testid of ["goto-nwt-import", "goto-workbook-import", "goto-paste-text"]) {
      setActiveArea("einstellungen");
      await fireEvent.click(screen.getByTestId(testid));
      expect(ui.activeArea, testid).toBe("import");
    }
  });

  it("meldet bei der manuellen Prüfung den Status und blockiert nie", async () => {
    setViewport(1440);
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("side-updates"));
    // Ohne Adapter gilt die App als aktuell.
    await fireEvent.click(screen.getByTestId("check-updates"));
    await vi.waitFor(() => {
      expect(screen.getByTestId("update-status").textContent).toContain("neueste Version");
    });
    // Ein Fehler bleibt eine Meldung, nie ein Blocker.
    setUpdatesAdapter({
      check: async () => {
        throw new Error("offline");
      },
    });
    await fireEvent.click(screen.getByTestId("check-updates"));
    await vi.waitFor(() => {
      expect(screen.getByTestId("update-status").textContent).toContain("fehlgeschlagen");
    });
    expect(screen.getByTestId("update-status").classList.contains("err")).toBe(true);
  });

  it("zeigt die installierte Version und kippt die automatische Prüfung", async () => {
    setViewport(1440);
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("side-updates"));
    expect(screen.getByTestId("app-version").textContent).toBe(APP_VERSION);
    const toggle = screen.getByTestId("toggle-autoUpdateCheck");
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    await fireEvent.click(toggle);
    expect(settings.autoUpdateCheck).toBe(false);
    expect(screen.getByTestId("toggle-autoUpdateCheck").getAttribute("aria-checked")).toBe("false");
    await vi.waitFor(() => {
      const stored = JSON.parse(localStorage.getItem("bnotes.settings.v1") ?? "{}");
      expect(stored.autoUpdateCheck).toBe(false);
    });
  });
});

describe("Daten & Datenschutz (Task 5.5)", () => {
  it("zeigt Speicherstand, Privacy-Hinweis und die Löschliste", async () => {
    setViewport(1440);
    await seedNote("Eine", "Inhalt");
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("side-daten"));
    expect(screen.getByTestId("storage-note-count").textContent).toContain("1 Notiz");
    expect(screen.getByTestId("storage-bible-state").textContent).toContain("Nicht vorhanden");
    // Whitespace normalisieren: der Fließtext bricht im Quelltext um.
    const datenText = (screen.getByTestId("group-daten").textContent ?? "").replace(/\s+/g, " ");
    expect(datenText).toContain("keine Telemetrie");
    await fireEvent.click(screen.getByTestId("delete-all"));
    const panel = screen.getByTestId("delete-confirm-panel");
    for (const item of [
      "Notizen",
      "Einstellungen",
      "Arbeitsheft-Notizen",
      "Lesestatus",
    ]) {
      expect(panel.textContent, item).toContain(item);
    }
    // Ohne importierte Bibel gibt es keine Rückfrage dazu (Task 3.1) …
    expect(screen.queryByTestId("delete-bible-option")).toBeNull();
    // … und ohne Kategorien zeigt die Kategorie-Löschung ihren Leerzustand (Task 3.2).
    expect(screen.getByTestId("group-daten").textContent).toContain(
      "Keine Kategorien vorhanden",
    );
  });

  it("Abbrechen behält Notizen und Einstellungen", async () => {
    setViewport(1440);
    await seedNote("Bleiben", "Inhalt");
    setBool("autosave", false);
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("side-daten"));
    await fireEvent.click(screen.getByTestId("delete-all"));
    expect(screen.getByTestId("delete-confirm-panel")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("delete-cancel"));
    expect(screen.queryByTestId("delete-confirm-panel")).toBeNull();
    expect(notes.length).toBe(1);
    expect(settings.autosave).toBe(false);
  });

  it("Endgültig löschen setzt alles zurück und meldet den frischen Zustand", async () => {
    setViewport(1440);
    await seedNote("Weg", "Inhalt");
    setBool("autosave", false);
    setSetting("readerSidebarWidth", 400);
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("side-daten"));
    await fireEvent.click(screen.getByTestId("delete-all"));
    await fireEvent.click(screen.getByTestId("delete-confirm"));
    await vi.waitFor(() => {
      expect(screen.getByTestId("delete-done")).toBeTruthy();
    });
    expect(notes.length).toBe(0);
    expect(settings.autosave).toBe(true);
    expect(settings.readerSidebarWidth).toBe(312);
    expect(Object.keys(drafts).length).toBe(0);
    expect(localStorage.getItem("bnotes.settings.v1")).toBeNull();
    // Ohne importierte Bibel entfällt der Bibel-Teilsatz der Meldung.
    expect(screen.getByTestId("delete-done").textContent).toContain("frischen Zustand");
  });

  it("der Backup-Export-Knopf startet den Sicherungs-Export", async () => {
    setViewport(1440);
    mockedSave.mockResolvedValue("/tmp/Notizen-Sicherung.bnotes");
    backupExportMock.mockResolvedValue({
      noteCount: 2,
      path: "/tmp/Notizen-Sicherung.bnotes",
    });
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("side-daten"));
    await fireEvent.click(screen.getByTestId("backup-export"));
    const message = await screen.findByTestId("data-action-message");
    expect(message.textContent).toContain("2 Notizen");
  });
});

describe("Präzises Löschen (address-user-feedback Tasks 3.1–3.2)", () => {
  /** Whitespace normalisieren: Panels brechen im Quelltext um. */
  function norm(el: HTMLElement): string {
    return (el.textContent ?? "").replace(/\s+/g, " ");
  }

  it("fragt vor „Alle Daten löschen“ nach der Bibel und behält sie auf Nein", async () => {
    setViewport(1440);
    appStatus.hasBible = true;
    await seedNote("Bleibt nicht", "Inhalt");
    const spy = vi.spyOn(backend, "resetAll");
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("side-daten"));
    await fireEvent.click(screen.getByTestId("delete-all"));
    // Rückfrage sichtbar und standardmäßig auf „Nein“.
    const toggle = screen.getByTestId("delete-bible-toggle") as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(norm(screen.getByTestId("delete-bible-hint"))).toContain("bleibt");
    await fireEvent.click(screen.getByTestId("delete-confirm"));
    await vi.waitFor(() => {
      expect(screen.getByTestId("delete-done")).toBeTruthy();
    });
    expect(spy).toHaveBeenCalledWith(false);
    // Notizen sind weg, die Bibel bleibt erhalten und nutzbar.
    expect(notes.length).toBe(0);
    expect(appStatus.hasBible).toBe(true);
    expect(screen.getByTestId("storage-bible-state").textContent).toContain("Vorhanden");
    expect(norm(screen.getByTestId("delete-done"))).toContain(
      "bleibt auf diesem Gerät erhalten",
    );
  });

  it("löscht die Bibel mit, wenn „Auch die Bibel-Datenbank löschen?“ bestätigt wird", async () => {
    setViewport(1440);
    appStatus.hasBible = true;
    await seedNote("Weg", "Inhalt");
    const spy = vi.spyOn(backend, "resetAll");
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("side-daten"));
    await fireEvent.click(screen.getByTestId("delete-all"));
    await fireEvent.click(screen.getByTestId("delete-bible-toggle"));
    expect(norm(screen.getByTestId("delete-bible-hint"))).toContain("neu importiert");
    await fireEvent.click(screen.getByTestId("delete-confirm"));
    await vi.waitFor(() => {
      expect(screen.getByTestId("delete-done")).toBeTruthy();
    });
    expect(spy).toHaveBeenCalledWith(true);
    expect(appStatus.hasBible).toBe(false);
    expect(norm(screen.getByTestId("delete-done"))).toContain("neu importiert");
  });

  it("„Notizen mit Kategorie löschen“ entfernt nur die kategorisierten Notizen", async () => {
    setViewport(1440);
    const studium = await backend.createTag("Studie");
    const vortrag = await backend.createTag("Vortrag");
    await backend.createNote({
      title: "Studie 1",
      bodyText: "a",
      tagIds: [studium.id],
    });
    await backend.createNote({
      title: "Studie 2",
      bodyText: "b",
      tagIds: [studium.id, vortrag.id],
    });
    await backend.createNote({ title: "Ohne Kategorie", bodyText: "c" });
    await refreshNotes();
    await refreshTags();
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("side-daten"));
    // Zähler laufen im Auswahlmenü mit.
    const select = screen.getByTestId("tag-delete-select") as HTMLSelectElement;
    expect(select.textContent).toContain("Studie (2)");
    expect(select.textContent).toContain("Vortrag (1)");
    await fireEvent.change(select, { target: { value: studium.id } });
    await fireEvent.click(screen.getByTestId("tag-delete-ask"));
    // Bestätigung nennt Kategorie und Anzahl (Spec: notes — Delete notes by tag).
    expect(norm(screen.getByTestId("tag-delete-confirm-title"))).toContain(
      "2 Notizen mit Kategorie „Studie“ löschen?",
    );
    await fireEvent.click(screen.getByTestId("tag-delete-confirm-btn"));
    await vi.waitFor(() => {
      expect(screen.getByTestId("tag-delete-done")).toBeTruthy();
    });
    // Nur die Notiz ohne Kategorie bleibt („Studie 2“ trug beide Tags);
    // die Kategorie selbst besteht weiter.
    expect(notes.map((n) => n.title)).toEqual(["Ohne Kategorie"]);
    expect(norm(screen.getByTestId("tag-delete-done"))).toContain(
      "2 Notizen mit Kategorie „Studie“ gelöscht.",
    );
    expect(tagsState.list.map((t) => t.name)).toEqual(["Studie", "Vortrag"]);
  });

  it("Abbrechen bei der Kategorie-Löschung behält alle Notizen", async () => {
    setViewport(1440);
    const tag = await backend.createTag("Studie");
    await backend.createNote({
      title: "Eine",
      bodyText: "a",
      tagIds: [tag.id],
    });
    await refreshNotes();
    await refreshTags();
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("side-daten"));
    await fireEvent.change(screen.getByTestId("tag-delete-select"), {
      target: { value: tag.id },
    });
    await fireEvent.click(screen.getByTestId("tag-delete-ask"));
    expect(screen.getByTestId("tag-delete-confirm-panel")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("tag-delete-cancel"));
    expect(screen.queryByTestId("tag-delete-confirm-panel")).toBeNull();
    expect(notes.length).toBe(1);
  });
});

describe("Über (Task 5.5)", () => {
  it("zeigt Name, Version, Lizenz, Repository und den Unabhängigkeits-Hinweis", async () => {
    setViewport(1440);
    render(SettingsSection);
    await fireEvent.click(screen.getByTestId("side-ueber"));
    const ueber = screen.getByTestId("group-ueber");
    expect(ueber.textContent).toContain("Bible Study Notes");
    expect(screen.getByTestId("about-version").textContent).toBe(APP_VERSION);
    expect(ueber.textContent).toContain("Lizenz");
    const link = screen.getByTestId("repo-link") as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("https://github.com/trstnjmn/bible-study-notes");
    // Whitespace normalisieren: der Hinweis bricht im Quelltext um.
    const noticeText = (screen.getByTestId("non-affiliation-notice").textContent ?? "").replace(/\s+/g, " ");
    expect(noticeText).toContain("nicht mit dem Watch Tower Bible and Tract Society");
    expect(noticeText).toContain("Jehovas Zeugen");
  });
});
describe("Plattform-Gating von Gruppen und Zeilen (add-android-build Task 2.3)", () => {
  it("zeigt unter Desktop alle sieben Gruppen", () => {
    setViewport(1440);
    render(SettingsSection);
    for (const id of GROUP_IDS) {
      expect(screen.getByTestId(`side-${id}`)).toBeTruthy();
    }
  });

  it("zeigt unter Android die Updates-Gruppe in der Seitennavigation", () => {
    platformMocks.kind = "android";
    setViewport(1440);
    render(SettingsSection);
    expect(screen.getByTestId("side-updates")).toBeTruthy();
    for (const id of GROUP_IDS) {
      expect(screen.getByTestId(`side-${id}`)).toBeTruthy();
    }
  });

  it("zeigt unter Android die Updates-Karte im Compact-Layout", async () => {
    platformMocks.kind = "android";
    setViewport(390);
    render(SettingsSection);
    expect(screen.getByTestId("phone-card-updates")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("phone-card-updates"));
    await vi.waitFor(() => expect(screen.getByTestId("group-updates")).toBeTruthy());
    expect(screen.getByTestId("app-version")).toBeTruthy();
  });

  it("findet unter Android die Update-Zeilen in der Suche", async () => {
    platformMocks.kind = "android";
    setViewport(1440);
    render(SettingsSection);
    const search = screen.getByTestId("settings-search") as HTMLInputElement;
    search.value = "Updates";
    await fireEvent.input(search);
    expect(screen.getByTestId("search-result-autoUpdateCheck")).toBeTruthy();
    expect(screen.getByTestId("search-result-manualUpdateCheck")).toBeTruthy();
  });

  it("zeigt in der Compact-Kartenvorschau unter Android die Löschen-Zeile statt des Markdown-Exports", () => {
    platformMocks.kind = "android";
    setViewport(390);
    render(SettingsSection);
    const card = screen.getByTestId("phone-card-daten");
    // Die Markdown-Export-Zeile ist Desktop-only (kein Ordner-Dialog unter
    // Android); die dritte Vorschau-Zeile rückt dafür auf.
    expect(card.textContent).not.toContain("Notizen als Markdown exportieren");
    expect(card.textContent).toContain("Alle lokalen Daten löschen");
    cleanup();
    // Unter Desktop bleibt die Reihenfolge unverändert (Export als dritte Zeile).
    platformMocks.kind = "desktop";
    setViewport(390);
    render(SettingsSection);
    expect(screen.getByTestId("phone-card-daten").textContent).toContain(
      "Notizen als Markdown exportieren",
    );
  });

  it("findet unter Android keine Markdown-Export-Zeile in der Suche", async () => {
    platformMocks.kind = "android";
    setViewport(1440);
    render(SettingsSection);
    const search = screen.getByTestId("settings-search") as HTMLInputElement;
    search.value = "Markdown";
    await fireEvent.input(search);
    expect(screen.getByTestId("settings-search-empty")).toBeTruthy();
  });
});
