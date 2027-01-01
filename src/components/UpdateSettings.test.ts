/**
 * UI-Flüsse der Gruppe „Updates“ (Tasks 12.2–12.4): manueller Check mit
 * Statusmeldung, Fund des stillen Start-Checks, Installations-Fluss mit
 * Bestätigungspanel (inkl. Abbrechen), Fortschrittsanzeige, Erfolgs- und
 * Fehlermeldungen (ungültige Signatur, nicht beschreibbare App-Datei) mit
 * Release-Link. Der Update-Adapter ist ein Stub; lokale Daten
 * (Notizen/Einstellungen) bleiben bei der Installation unberührt.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import UpdateSettings from "./UpdateSettings.svelte";
import { setUpdatesAdapter, RELEASE_URL } from "../lib/updates";
import { resetUpdateFlow, updateFlow } from "../lib/updateFlow.svelte";
import { resetSettings } from "../lib/settings.svelte";
import { backend, notes, refreshNotes } from "../lib/state.svelte";

let openSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  resetUpdateFlow();
  resetSettings();
  notes.splice(0, notes.length);
  setUpdatesAdapter(null);
  openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
});

afterEach(() => {
  cleanup();
  setUpdatesAdapter(null);
  openSpy.mockRestore();
});

/** Stub-Adapter mit verfügbarem Update (synthetische Version). */
function availableAdapter(notes = "Neue Features und Fixes."): {
  check: ReturnType<typeof vi.fn>;
  install: ReturnType<typeof vi.fn>;
} {
  const check = vi.fn(async () => ({
    status: "available" as const,
    version: "9.9.9",
    notes,
  }));
  const install = vi.fn(async () => ({ kind: "installed" as const }));
  setUpdatesAdapter({ check, install });
  return { check, install };
}

/** Manuelle Prüfung auslösen und auf den Fund warten. */
async function checkUntilAvailable(): Promise<void> {
  await fireEvent.click(screen.getByTestId("check-updates"));
  await screen.findByTestId("update-available-row");
}

describe("UpdateSettings (Tasks 12.2–12.4)", () => {
  it("zeigt nach der manuellen Prüfung den Fund mit Release-Hinweisen", async () => {
    availableAdapter("Kleine Korrekturen.");
    render(UpdateSettings);
    await checkUntilAvailable();
    expect(screen.getByTestId("update-available-row").textContent).toContain("9.9.9");
    expect(screen.getByTestId("update-notes").textContent).toContain("Kleine Korrekturen.");
  });

  it("zeigt einen Fund des stillen Start-Checks ohne manuelle Prüfung", async () => {
    updateFlow.autoResult = { status: "available", version: "8.8.8" };
    render(UpdateSettings);
    const row = await screen.findByTestId("update-available-row");
    expect(row.textContent).toContain("Beim Start gefunden");
  });

  it("breakt die Installation auf Wunsch ab, ohne herunterzuladen", async () => {
    const { install } = availableAdapter();
    render(UpdateSettings);
    await checkUntilAvailable();
    await fireEvent.click(screen.getByTestId("update-install"));
    await screen.findByTestId("update-install-confirm");
    // Mobile-Polish (5.3): m-swap — Desktop „Abbrechen", Mobil X-Icon.
    const cancelBtn = screen.getByTestId("update-install-cancel-btn");
    expect(cancelBtn.classList.contains("m-swap")).toBe(true);
    expect(cancelBtn.querySelector('svg[data-icon="x"]')).toBeTruthy();
    expect(cancelBtn.querySelector(".btn-text")?.textContent).toBe("Abbrechen");
    expect(cancelBtn.getAttribute("aria-label")).toBe("Abbrechen");
    await fireEvent.click(screen.getByTestId("update-install-cancel-btn"));
    await vi.waitFor(() => {
      expect(screen.queryByTestId("update-install-confirm")).toBeNull();
    });
    expect(install).not.toHaveBeenCalled();
  });

  it("installiert nach Bestätigung und meldet den Abschluss", async () => {
    const { check, install } = availableAdapter();
    // Eine Notiz als Datenbestand, der die Installation nichts anhaben
    // darf (Task 12.3: Erhaltung der lokalen Daten).
    await backend.createNote({
      title: "Bleibt erhalten",
      bodyText: "Synthetischer Testinhalt.",
    });
    await refreshNotes();
    render(UpdateSettings);
    await checkUntilAvailable();
    await fireEvent.click(screen.getByTestId("update-install"));
    await fireEvent.click(screen.getByTestId("update-install-confirm-btn"));
    const done = await screen.findByTestId("update-install-result");
    expect(done.getAttribute("role")).toBe("status");
    expect(done.textContent).toContain("Installation abgeschlossen");
    expect(check).toHaveBeenCalledTimes(1);
    expect(install).toHaveBeenCalledWith("9.9.9", expect.any(Function));
    // Lokale Daten bleiben unberührt: die Notiz ist noch da.
    expect(notes).toHaveLength(1);
  });

  it("zeigt den Download-Fortschritt während der Installation", async () => {
    let resolveInstall: () => void = () => {};
    setUpdatesAdapter({
      check: async () => ({ status: "available" as const, version: "9.9.9" }),
      install: vi.fn(async (_version, onProgress) => {
        onProgress?.({ received: 50, total: 100 });
        await new Promise<void>((resolve) => {
          resolveInstall = resolve;
        });
        return { kind: "installed" as const };
      }),
    });
    render(UpdateSettings);
    await checkUntilAvailable();
    await fireEvent.click(screen.getByTestId("update-install"));
    await fireEvent.click(screen.getByTestId("update-install-confirm-btn"));
    const bar = await screen.findByTestId("update-progress");
    expect(bar.getAttribute("aria-valuenow")).toBe("50");
    resolveInstall();
    await screen.findByTestId("update-install-result");
  });

  it("lehnt eine ungültige Signatur ab und bietet den Release-Link an", async () => {
    setUpdatesAdapter({
      check: async () => ({ status: "available" as const, version: "9.9.9" }),
      install: async () => {
        throw new Error("Invalid signature");
      },
    });
    render(UpdateSettings);
    await checkUntilAvailable();
    await fireEvent.click(screen.getByTestId("update-install"));
    await fireEvent.click(screen.getByTestId("update-install-confirm-btn"));
    const err = await screen.findByTestId("update-install-result");
    expect(err.getAttribute("role")).toBe("alert");
    expect(err.textContent).toContain("Signatur ist ungültig");
    const link = screen.getByTestId("update-release-link");
    await fireEvent.click(link);
    // Der Weg führt über den dynamischen Plugin-Import und dessen
    // Ablehnung im Browser — daher auf den Aufruf warten.
    await vi.waitFor(() => {
      expect(openSpy).toHaveBeenCalledWith(RELEASE_URL, "_blank", "noopener");
    });
  });

  it("meldet bei nicht beschreibbarer App-Datei den Release-Link", async () => {
    setUpdatesAdapter({
      check: async () => ({ status: "available" as const, version: "9.9.9" }),
      install: async () => {
        throw new Error("AppImage is not writable");
      },
    });
    render(UpdateSettings);
    await checkUntilAvailable();
    await fireEvent.click(screen.getByTestId("update-install"));
    await fireEvent.click(screen.getByTestId("update-install-confirm-btn"));
    const err = await screen.findByTestId("update-install-result");
    expect(err.textContent).toContain("nicht beschreibbar");
    expect(screen.getByTestId("update-release-link")).toBeTruthy();
  });

  it("ein fehlgeschlagener manueller Check bleibt eine Meldung, kein Blocker", async () => {
    setUpdatesAdapter({
      check: async () => {
        throw new Error("offline");
      },
    });
    render(UpdateSettings);
    await fireEvent.click(screen.getByTestId("check-updates"));
    const status = await screen.findByTestId("update-status");
    expect(status.textContent).toContain("fehlgeschlagen");
    // Kein Fund, kein Installations-Knopf.
    expect(screen.queryByTestId("update-available-row")).toBeNull();
  });

  it("Android: meldet „Installer geöffnet“ nach Download und Installer-Start", async () => {
    setUpdatesAdapter({
      check: async () => ({ status: "available" as const, version: "9.9.9" }),
      install: vi.fn(async (_version, onProgress) => {
        onProgress?.({ received: 10, total: 10 });
        return {
          kind: "installer-opened" as const,
          message: "Installer geöffnet — Installation dort bestätigen.",
        };
      }),
    });
    render(UpdateSettings);
    await checkUntilAvailable();
    await fireEvent.click(screen.getByTestId("update-install"));
    await fireEvent.click(screen.getByTestId("update-install-confirm-btn"));
    const done = await screen.findByTestId("update-install-result");
    expect(done.getAttribute("role")).toBe("status");
    expect(done.textContent).toContain("Installer geöffnet");
    expect(screen.queryByTestId("update-release-link")).toBeNull();
  });

  it("Android: zeigt bei fehlender Berechtigung Hinweis und Aktionen, danach Installer", async () => {
    let calls = 0;
    const install = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return {
          kind: "needs-permission" as const,
          message:
            "Bitte erlaube „Unbekannte Apps installieren“ für Bible Study Notes und tippe danach auf „Erneut installieren“.",
        };
      }
      return {
        kind: "installer-opened" as const,
        message: "Installer geöffnet — Installation dort bestätigen.",
      };
    });
    setUpdatesAdapter({
      check: async () => ({ status: "available" as const, version: "9.9.9" }),
      install,
    });
    render(UpdateSettings);
    await checkUntilAvailable();
    await fireEvent.click(screen.getByTestId("update-install"));
    await fireEvent.click(screen.getByTestId("update-install-confirm-btn"));
    const alert = await screen.findByTestId("update-install-result");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain("Unbekannte Apps installieren");
    expect(screen.getByTestId("update-permission-open").textContent).toContain(
      "Berechtigung öffnen",
    );
    const retry = screen.getByTestId("update-install-retry");
    expect(retry.textContent).toContain("Erneut installieren");
    await fireEvent.click(retry);
    const done = await screen.findByTestId("update-install-result");
    expect(done.textContent).toContain("Installer geöffnet");
    expect(install).toHaveBeenCalledTimes(2);
  });

  it("meldet bei gleicher/älterer Manifest-Version „aktuell“ (Task 12.2)", async () => {
    setUpdatesAdapter({
      check: async () => ({ status: "up-to-date" as const, version: "0.1.0" }),
    });
    render(UpdateSettings);
    await fireEvent.click(screen.getByTestId("check-updates"));
    const status = await screen.findByTestId("update-status");
    expect(status.textContent).toContain("neueste Version");
    expect(status.classList.contains("ok")).toBe(true);
    expect(screen.queryByTestId("update-available-row")).toBeNull();
  });
});