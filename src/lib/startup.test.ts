/**
 * Start-Routing-Tests (Issue #35, Task 2.2): Ohne importierte Bibel startet
 * die App auf der Bibel-Seite, sonst auf den Notizen. Der Startbereich wird
 * einmalig beim Start gesetzt (`applyStartupArea` in App.svelte nach
 * `refreshAppStatus`); spätere Status-Refreshes dürfen die Navigation nicht
 * überschreiben — ein manueller Wechsel bleibt bis zum Neustart erhalten.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: mocks.invoke,
  // Browser-Pfad: refreshAppStatus leitet noteCount aus dem In-Memory-Stand
  // ab und ruft kein invoke — so bleibt der Test deterministisch.
  isTauri: async () => false,
}));

import { applyStartupArea } from "./startup";
import { appStatus, refreshAppStatus } from "./status.svelte";
import { setActiveArea, ui } from "./state.svelte";

describe("applyStartupArea (Issue #35)", () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    ui.activeArea = "notizen";
  });

  it("ohne importierte Bibel landet der Start auf der Bibel-Seite", () => {
    appStatus.hasBible = false;
    applyStartupArea();
    expect(ui.activeArea).toBe("bibel");
  });

  it("mit importierter Bibel landet der Start auf den Notizen", () => {
    appStatus.hasBible = true;
    applyStartupArea();
    expect(ui.activeArea).toBe("notizen");
  });

  it("spätere Status-Refreshes ändern die Navigation nicht", async () => {
    appStatus.hasBible = false;
    applyStartupArea();
    expect(ui.activeArea).toBe("bibel");
    // Manueller Wechsel durch den Nutzer (z. B. zu den Einstellungen):
    setActiveArea("einstellungen");
    // Ein späterer refreshAppStatus (Nach import/löschen o. Ä.) darf den
    // Wechsel nicht überschreiben — der Startbereich gilt nur einmalig.
    await refreshAppStatus();
    expect(ui.activeArea).toBe("einstellungen");
  });
});