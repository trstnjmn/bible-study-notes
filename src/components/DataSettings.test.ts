/**
 * Gruppe „Daten & Datenschutz“ (Task 11, OpenSpec data-transfer):
 * `.bnotes`-Export über den Dateidialog, Import mit Validierungs-
 * Zusammenfassung (neu/vorhanden/neuer), Zusammenführen und Ersetzen mit
 * ausdrücklicher Bestätigung (inkl. Abbrechen), Fehlermeldungen bei
 * ungültiger Datei und fehlgeschlagenem Commit (Rollback: Panel bleibt
 * offen) sowie der Markdown-Export aller Notizen.
 *
 * Dialog und Backup-Befehle sind gemockt (synthetische Daten, keine
 * echten Publications-Inhalte).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import DataSettings from "./DataSettings.svelte";
import { open, save } from "@tauri-apps/plugin-dialog";
import { backend, refreshNotes, tagsState } from "../lib/state.svelte";
import { resetSettings } from "../lib/settings.svelte";
import { resetAppStatus } from "../lib/status.svelte";
import { backupFlow, resetBackupFlow } from "../lib/backupFlow.svelte";
import {
  backupExport,
  backupImportCommit,
  backupImportPreview,
  markdownExport,
  type BackupImportPreview,
} from "../lib/api";

// Dateidialog und Backup-Befehle simulieren (synthetische Daten).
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
// Plattform-Kennung mockbar (add-android-build): der Markdown-Export-
// Eintrag ist Desktop-only und unter Android unsichtbar.
const platformMocks = vi.hoisted(() => ({ kind: "desktop" as "desktop" | "android" }));
vi.mock("../lib/platform.svelte", () => ({
  platform: () => platformMocks.kind,
}));

const mockedOpen = vi.mocked(open);
const mockedSave = vi.mocked(save);
const exportMock = vi.mocked(backupExport);
const previewMock = vi.mocked(backupImportPreview);
const commitMock = vi.mocked(backupImportCommit);
const markdownMock = vi.mocked(markdownExport);

/** Synthetische Import-Vorschau (Zählung gegen den lokalen Stand). */
const PREVIEW: BackupImportPreview = {
  previewId: "prev-backup-test",
  noteCount: 5,
  newCount: 3,
  existingCount: 2,
  newerCount: 1,
  appVersion: "0.1.0",
  exportedAt: "2026-01-02T10:00:00.000Z",
};

/** Simuliert, dass der Dateidialog den gewählten Pfad liefert. */
function chooseFile(path: string): void {
  mockedOpen.mockResolvedValue(path);
}

/** Mountet die Datenschutz-Gruppe. */
async function mountGroup(): Promise<void> {
  render(DataSettings);
  await screen.findByTestId("group-daten");
}

/** Klickt „Importieren“ und wartet auf die Zusammenfassung. */
async function importWithPreview(): Promise<void> {
  chooseFile("/tmp/synthetisch.bnotes");
  previewMock.mockResolvedValue(PREVIEW);
  await fireEvent.click(screen.getByTestId("backup-import"));
  await screen.findByTestId("backup-summary");
}

beforeEach(async () => {
  resetSettings();
  localStorage.clear();
  resetBackupFlow();
  resetAppStatus();
  platformMocks.kind = "desktop";
  await backend.resetAll();
  await refreshNotes();
  mockedOpen.mockReset();
  mockedOpen.mockResolvedValue(null);
  mockedSave.mockReset();
  mockedSave.mockResolvedValue(null);
  exportMock.mockReset();
  previewMock.mockReset();
  commitMock.mockReset();
  markdownMock.mockReset();
});

afterEach(() => {
  cleanup();
  resetBackupFlow();
  vi.restoreAllMocks();
});

describe("Backup-Export (11.1)", () => {
  it("„Exportieren“ fragt den Zielpfad ab und meldet die Notizenanzahl", async () => {
    mockedSave.mockResolvedValue("/tmp/Notizen-Sicherung.bnotes");
    exportMock.mockResolvedValue({
      noteCount: 3,
      path: "/tmp/Notizen-Sicherung.bnotes",
    });
    await mountGroup();

    await fireEvent.click(screen.getByTestId("backup-export"));
    expect(mockedSave).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultPath: "Notizen-Sicherung.bnotes",
        filters: [{ name: "bnotes-Sicherung", extensions: ["bnotes"] }],
      }),
    );
    expect(exportMock).toHaveBeenCalledWith("/tmp/Notizen-Sicherung.bnotes");

    const message = await screen.findByTestId("data-action-message");
    expect(message.textContent).toContain("3 Notizen");
    expect(message.getAttribute("role")).toBe("status");
  });

  it("Abbruch im Dialog tut nichts", async () => {
    await mountGroup();
    await fireEvent.click(screen.getByTestId("backup-export"));
    expect(exportMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("data-action-message")).toBeNull();
  });

  it("Fehler beim Schreiben erscheint als Fehlermeldung", async () => {
    mockedSave.mockResolvedValue("/tmp/verwehrt.bnotes");
    exportMock.mockRejectedValue("Der Zielpfad ist nicht beschreibbar.");
    await mountGroup();

    await fireEvent.click(screen.getByTestId("backup-export"));
    const message = await screen.findByTestId("data-action-message");
    expect(message.textContent).toContain("Der Zielpfad ist nicht beschreibbar.");
    expect(message.getAttribute("role")).toBe("alert");
    // Schließen-Räume die Meldung ab.
    await fireEvent.click(screen.getByLabelText("Meldung schließen"));
    expect(screen.queryByTestId("data-action-message")).toBeNull();
  });
});

describe("Backup-Import: Vorschau und Zusammenführen (11.2/11.3)", () => {
  it("zeigt nach der Prüfung die Zusammenfassung mit Zählung", async () => {
    await mountGroup();
    await importWithPreview();

    expect(mockedOpen).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: [{ name: "bnotes-Sicherung", extensions: ["bnotes"] }],
      }),
    );
    expect(previewMock).toHaveBeenCalledWith("/tmp/synthetisch.bnotes");
    expect(screen.getByTestId("backup-summary").textContent).toContain(
      "5 Notizen enthalten",
    );
    expect(screen.getByTestId("backup-count-new").textContent).toContain("3 neu");
    expect(screen.getByTestId("backup-count-existing").textContent).toContain(
      "2 bereits vorhanden",
    );
    expect(screen.getByTestId("backup-count-newer").textContent).toContain(
      "1 mit neuerer Bearbeitung",
    );
    expect(screen.getByTestId("backup-summary-meta").textContent).toContain(
      "App 0.1.0",
    );
    // Bis zur Entscheidung wird nichts geschrieben.
    expect(commitMock).not.toHaveBeenCalled();
  });

  it("„Abbrechen“ verwirft die Vorschau ohne Schreibvorgang", async () => {
    await mountGroup();
    await importWithPreview();
    // Mobile-Polish (5.5): m-swap-Vertrag — Desktop „Abbrechen", Mobil X-Icon.
    const cancel = screen.getByTestId("backup-cancel");
    expect(cancel.classList.contains("m-swap")).toBe(true);
    expect(cancel.querySelector('svg[data-icon="x"]')).toBeTruthy();
    expect(cancel.querySelector(".btn-text")?.textContent).toBe("Abbrechen");
    expect(cancel.getAttribute("aria-label")).toBe("Abbrechen");
    await fireEvent.click(screen.getByTestId("backup-cancel"));

    expect(screen.queryByTestId("backup-summary")).toBeNull();
    expect(backupFlow.preview).toBeNull();
    expect(commitMock).not.toHaveBeenCalled();
  });

  it("„Zusammenführen“ committet und meldet Ergänzungen/Aktualisierungen", async () => {
    await mountGroup();
    await importWithPreview();
    commitMock.mockResolvedValue({ inserted: 3, updated: 1, settingsRestored: 0 });

    await fireEvent.click(screen.getByTestId("backup-merge"));
    expect(commitMock).toHaveBeenCalledWith("prev-backup-test", "merge");

    await vi.waitFor(() =>
      expect(screen.queryByTestId("backup-summary")).toBeNull(),
    );
    const message = screen.getByTestId("data-action-message");
    expect(message.textContent).toContain("3 Notizen ergänzt");
    expect(message.textContent).toContain("1 Notiz aktualisiert");
  });

  it("ungültige Datei zeigt den Fehler, ohne Zusammenfassung", async () => {
    chooseFile("/tmp/kaputt.bnotes");
    previewMock.mockRejectedValue(
      "Die Datei ist keine gültige .bnotes-Sicherung.",
    );
    await mountGroup();

    await fireEvent.click(screen.getByTestId("backup-import"));
    const message = await screen.findByTestId("data-action-message");
    expect(message.textContent).toContain(
      "Die Datei ist keine gültige .bnotes-Sicherung.",
    );
    expect(screen.queryByTestId("backup-summary")).toBeNull();
    expect(commitMock).not.toHaveBeenCalled();
  });

  it("gescheiterter Commit hält die Zusammenfassung offen (Rollback)", async () => {
    await mountGroup();
    await importWithPreview();
    commitMock.mockRejectedValue(new Error("Der Commit ist fehlgeschlagen."));

    await fireEvent.click(screen.getByTestId("backup-merge"));
    const message = await screen.findByTestId("data-action-message");
    expect(message.textContent).toContain("Der Commit ist fehlgeschlagen.");
    // Erneuter Versuch bleibt möglich.
    expect(screen.getByTestId("backup-summary")).toBeTruthy();
    expect(screen.getByTestId("backup-merge")).toBeTruthy();
  });
});

describe("Backup-Import: Ersetzen mit Bestätigung (11.3)", () => {
  it("„Ersetzen …“ fragt ausdrücklich nach; Abbrechen kehrt zurück", async () => {
    await mountGroup();
    await importWithPreview();

    await fireEvent.click(screen.getByTestId("backup-replace-choice"));
    const confirm = screen.getByTestId("backup-replace-confirm");
    expect(confirm.textContent).toContain("ersetzen");
    expect(confirm.textContent).toContain("Bibel-Datenbank bleibt erhalten");
    expect(commitMock).not.toHaveBeenCalled();

    // Mobile-Polish (5.5): m-swap-Vertrag — Desktop „Abbrechen", Mobil X-Icon.
    const replaceCancel = screen.getByTestId("backup-replace-cancel");
    expect(replaceCancel.classList.contains("m-swap")).toBe(true);
    expect(replaceCancel.querySelector('svg[data-icon="x"]')).toBeTruthy();
    expect(replaceCancel.querySelector(".btn-text")?.textContent).toBe(
      "Abbrechen",
    );
    expect(replaceCancel.getAttribute("aria-label")).toBe("Abbrechen");

    await fireEvent.click(screen.getByTestId("backup-replace-cancel"));
    expect(screen.queryByTestId("backup-replace-confirm")).toBeNull();
    expect(screen.getByTestId("backup-summary")).toBeTruthy();
    expect(commitMock).not.toHaveBeenCalled();
  });

  it("bestätigtes Ersetzen stellt Notizen und Einstellungen wieder her", async () => {
    await mountGroup();
    await importWithPreview();
    commitMock.mockResolvedValue({ inserted: 5, updated: 0, settingsRestored: 4 });

    await fireEvent.click(screen.getByTestId("backup-replace-choice"));
    await fireEvent.click(screen.getByTestId("backup-replace-confirm-btn"));
    expect(commitMock).toHaveBeenCalledWith("prev-backup-test", "replace");

    await vi.waitFor(() =>
      expect(screen.queryByTestId("backup-replace-confirm")).toBeNull(),
    );
    const message = screen.getByTestId("data-action-message");
    expect(message.textContent).toContain("5 Notizen wiederhergestellt");
    expect(message.textContent).toContain("4 Einstellungen übernommen");
    expect(message.textContent).toContain("Bibel-Datenbank bleibt erhalten");
  });
});

describe("Markdown-Export (11.5)", () => {
  it("exportiert alle Notizen in das gewählte Verzeichnis", async () => {
    chooseFile("/tmp/export");
    markdownMock.mockResolvedValue({ fileCount: 2, dir: "/tmp/export" });
    await mountGroup();

    await fireEvent.click(screen.getByTestId("markdown-export"));
    expect(mockedOpen).toHaveBeenCalledWith(
      expect.objectContaining({ directory: true }),
    );
    expect(markdownMock).toHaveBeenCalledWith("/tmp/export", null);

    const message = await screen.findByTestId("data-action-message");
    expect(message.textContent).toContain("2 Markdown-Dateien");
  });

  it("Fehler beim Schreiben erscheint als Fehlermeldung", async () => {
    chooseFile("/tmp/verwehrt");
    markdownMock.mockRejectedValue("Das Zielverzeichnis wurde nicht gefunden.");
    await mountGroup();

    await fireEvent.click(screen.getByTestId("markdown-export"));
    const message = await screen.findByTestId("data-action-message");
    expect(message.textContent).toContain(
      "Das Zielverzeichnis wurde nicht gefunden.",
    );
    expect(message.getAttribute("role")).toBe("alert");
  });

  it("blendet die Zeile unter Android aus (kein Ordner-Dialog)", async () => {
    platformMocks.kind = "android";
    await mountGroup();

    // Weder Zeile noch Button vorhanden — Backup exportieren/importieren
    // bleiben unter Android erhalten (add-android-build).
    expect(screen.queryByTestId("setting-row-markdownExport")).toBeNull();
    expect(screen.queryByTestId("markdown-export")).toBeNull();
    expect(screen.getByTestId("backup-export")).toBeTruthy();
    expect(screen.getByTestId("backup-import")).toBeTruthy();
  });
});

describe("Kategorie-Löschung (mobile-polish-einschub 5.2)", () => {
  beforeEach(() => {
    tagsState.list.splice(0, tagsState.list.length);
    tagsState.list.push({ id: "t1", name: "Briefe" });
    tagsState.counts["t1"] = 0;
  });

  afterEach(() => {
    tagsState.list.splice(0, tagsState.list.length);
    delete tagsState.counts["t1"];
  });

  it("Löschen-Knopf trägt m-swap, Trash-Icon, Text und aria-label", async () => {
    await mountGroup();
    const btn = screen.getByTestId("tag-delete-ask");
    expect(btn.classList.contains("m-swap")).toBe(true);
    expect(btn.querySelector('svg[data-icon="trash"]')).toBeTruthy();
    expect(btn.querySelector(".btn-text")?.textContent).toBe("Löschen …");
    expect(btn.getAttribute("aria-label")).toBe("Löschen");
  });

  it("Bestätigung: tag-delete-cancel trägt m-swap, X-Icon, Text und aria-label", async () => {
    await mountGroup();
    await fireEvent.change(screen.getByTestId("tag-delete-select"), {
      target: { value: "t1" },
    });
    await fireEvent.click(screen.getByTestId("tag-delete-ask"));
    expect(screen.getByTestId("tag-delete-confirm-panel")).toBeTruthy();
    // Mobile-Polish (5.5): m-swap-Vertrag — Desktop „Abbrechen", Mobil X-Icon.
    const cancel = screen.getByTestId("tag-delete-cancel");
    expect(cancel.classList.contains("m-swap")).toBe(true);
    expect(cancel.querySelector('svg[data-icon="x"]')).toBeTruthy();
    expect(cancel.querySelector(".btn-text")?.textContent).toBe("Abbrechen");
    expect(cancel.getAttribute("aria-label")).toBe("Abbrechen");
    await fireEvent.click(cancel);
    expect(screen.queryByTestId("tag-delete-confirm-panel")).toBeNull();
  });
});

describe("Ausnahme „Alle Daten löschen“ (mobile-polish-einschub 5.5)", () => {
  it("delete-all bleibt auf allen Geräten Text — kein m-swap, kein Icon", async () => {
    await mountGroup();
    const btn = screen.getByTestId("delete-all");
    expect(btn.classList.contains("m-swap")).toBe(false);
    expect(btn.querySelector("svg")).toBeNull();
    expect(btn.textContent?.trim()).toBe("Alle Daten löschen");
  });

  it("Bestätigung: delete-cancel trägt m-swap, X-Icon, Text und aria-label", async () => {
    await mountGroup();
    await fireEvent.click(screen.getByTestId("delete-all"));
    expect(screen.getByTestId("delete-confirm-panel")).toBeTruthy();
    // Mobile-Polish (5.5): m-swap-Vertrag — Desktop „Abbrechen", Mobil X-Icon.
    const cancel = screen.getByTestId("delete-cancel");
    expect(cancel.classList.contains("m-swap")).toBe(true);
    expect(cancel.querySelector('svg[data-icon="x"]')).toBeTruthy();
    expect(cancel.querySelector(".btn-text")?.textContent).toBe("Abbrechen");
    expect(cancel.getAttribute("aria-label")).toBe("Abbrechen");
    await fireEvent.click(cancel);
    expect(screen.queryByTestId("delete-confirm-panel")).toBeNull();
  });
});