/**
 * Tauri-Bootstrapping (add-android-build Task 2.3): Backend aktivieren,
 * Plattform-Kennung lesen und den plattformpassenden Update-Adapter
 * registrieren — Desktop über tauri-plugin-updater, Android über den
 * GitHub-/System-Installer-Adapter (address-feedback-round-3, D10).
 *
 * Mockt `./api` (platform_kind + tauriBackend + settings-Zugriffe),
 * `./updatesTauri` und `./updatesAndroid`. Die Adapter-Registrierung wird beobachtbar, indem der
 * Stub-Adapter über `checkForUpdates` antwortet (ohne Adapter gilt die App
 * als aktuell).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

// vi.hoisted stellt die Mock-Funktionen vor die (gehobten) vi.mock-Aufrufe.
const mocks = vi.hoisted(() => ({
  platformKind: vi.fn(),
  tauriUpdatesAdapter: vi.fn(),
  androidUpdatesAdapter: vi.fn(),
}));

vi.mock("./api", () => ({
  tauriBackend: { marker: "tauri-backend-stub" },
  platformKind: mocks.platformKind,
  // settings.svelte.ts importiert diese Namen zur Laufzeit; im Bootstrapping-
  // Test werden sie nie aufgerufen, müssen aber existieren.
  settingsGet: vi.fn(),
  settingsSet: vi.fn(),
}));

vi.mock("./updatesTauri", () => ({
  tauriUpdatesAdapter: mocks.tauriUpdatesAdapter,
}));

vi.mock("./updatesAndroid", () => ({
  androidUpdatesAdapter: mocks.androidUpdatesAdapter,
}));

import { backend } from "./state.svelte";
import { bootstrapTauri } from "./tauriBootstrap";
import { checkForUpdates, setUpdatesAdapter } from "./updates";

/** Minimaler Adapter-Stub mit beobachtbarem check(). */
function makeStubAdapter() {
  return {
    check: vi.fn(async () => ({ status: "available" as const, version: "9.9.9" })),
  };
}

beforeEach(() => {
  mocks.platformKind.mockReset();
  mocks.tauriUpdatesAdapter.mockReset();
  mocks.androidUpdatesAdapter.mockReset();
  // Adapter-Zustand der updates.ts zurücksetzen (Modul-State leakt zwischen
  // Tests, da das Modul einmal instanziiert wird).
  setUpdatesAdapter(null);
});

describe("bootstrapTauri", () => {
  it("aktiviert das Tauri-Backend und liest die Plattform-Kennung", async () => {
    mocks.platformKind.mockResolvedValue("desktop");
    mocks.tauriUpdatesAdapter.mockReturnValue(makeStubAdapter());
    await bootstrapTauri();
    expect((backend as { marker?: string }).marker).toBe("tauri-backend-stub");
    expect(mocks.platformKind).toHaveBeenCalledTimes(1);
  });

  it("registriert unter Desktop den Update-Adapter", async () => {
    mocks.platformKind.mockResolvedValue("desktop");
    const stub = makeStubAdapter();
    mocks.tauriUpdatesAdapter.mockReturnValue(stub);
    await bootstrapTauri();
    expect(mocks.tauriUpdatesAdapter).toHaveBeenCalledTimes(1);
    // Der registrierte Adapter ist der Stub: check läuft über ihn.
    const result = await checkForUpdates();
    expect(stub.check).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ status: "available", version: "9.9.9" });
  });

  it("registriert unter Android den Android-Update-Adapter", async () => {
    mocks.platformKind.mockResolvedValue("android");
    const stub = makeStubAdapter();
    mocks.androidUpdatesAdapter.mockReturnValue(stub);
    await bootstrapTauri();
    expect(mocks.tauriUpdatesAdapter).not.toHaveBeenCalled();
    expect(mocks.androidUpdatesAdapter).toHaveBeenCalledTimes(1);
    const result = await checkForUpdates();
    expect(stub.check).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ status: "available", version: "9.9.9" });
  });

  it("bleibt bei fehlgeschlagenem Plattform-Aufruf bei „desktop“", async () => {
    // Browser-Entwurfsbetrieb ohne Tauri-IPC: invoke wirft.
    mocks.platformKind.mockRejectedValue(new Error("kein IPC"));
    const stub = makeStubAdapter();
    mocks.tauriUpdatesAdapter.mockReturnValue(stub);
    await bootstrapTauri();
    // Fallback „desktop“ registriert den Adapter (App bleibt im Browser
    // voll funktionsfähig zur Entwicklung).
    expect(mocks.tauriUpdatesAdapter).toHaveBeenCalledTimes(1);
    await checkForUpdates();
    expect(stub.check).toHaveBeenCalledTimes(1);
  });
});