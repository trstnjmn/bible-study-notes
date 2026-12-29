/**
 * Layout-Modul (OpenSpec tasks 3.1 + mobile-layout Task 1.1).
 *
 * Der Mobile-Signal-Teil mockt `./api` (platform_kind) wie platform.test.ts.
 * Die Orientierungs-Rune hängt an einem echten matchMedia-Listener: jsdom
 * stellt `window.matchMedia` zwar bereit, doch die Tests steuern es über
 * `vi.stubGlobal` mit einem Fake, um Change-Events deterministisch auszulösen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  platformKind: vi.fn(),
}));

vi.mock("./api", () => ({
  platformKind: mocks.platformKind,
}));

import { initPlatform } from "./platform.svelte";
import {
  currentLayout,
  isMobile,
  isPhone,
  landscape,
  layoutForWidth,
  watchLandscape,
  watchLayout,
} from "./layout.svelte";

describe("layoutForWidth (Task 3.1 Breakpoints)", () => {
  it("ordnet 390px dem compact-Layout zu", () => {
    expect(layoutForWidth(390)).toBe("compact");
  });

  it("ordnet 599px noch compact zu (Grenzwert)", () => {
    expect(layoutForWidth(599)).toBe("compact");
  });

  it("ordnet 600px und 768px dem medium-Layout zu", () => {
    expect(layoutForWidth(600)).toBe("medium");
    expect(layoutForWidth(768)).toBe("medium");
  });

  it("ordnet 1023px noch medium und 1024px expanded zu (Grenzwerte)", () => {
    expect(layoutForWidth(1023)).toBe("medium");
    expect(layoutForWidth(1024)).toBe("expanded");
  });

  it("ordnet 1440px dem expanded-Layout zu", () => {
    expect(layoutForWidth(1440)).toBe("expanded");
  });
});

// --- Mobile-Signal und Orientierung (mobile-layout Task 1.1) ---------------

describe("isMobile (mobile-layout Task 1.1)", () => {
  beforeEach(async () => {
    mocks.platformKind.mockReset();
    mocks.platformKind.mockResolvedValue("desktop");
    await initPlatform();
  });

  it("ist ohne Android-Kennung false (Browser-Standard „desktop“)", () => {
    expect(isMobile()).toBe(false);
  });

  it("folgt der Plattform: „android“ aus dem Rust-Kern macht isMobile true", async () => {
    mocks.platformKind.mockResolvedValue("android");
    await initPlatform();
    expect(isMobile()).toBe(true);
  });

  it("ein schmales Desktop-Fenster bleibt isMobile === false", () => {
    // 390 px ergäben das compact-Layout — das Mobil-Verhalten darf trotzdem
    // nicht greifen (Szenario „Desktop window is unaffected“). Plattform ist
    // im beforeEach auf „desktop“ gesetzt.
    Object.defineProperty(window, "innerWidth", {
      value: 390,
      configurable: true,
      writable: true,
    });
    watchLayout();
    expect(currentLayout()).toBe("compact");
    expect(isMobile()).toBe(false);
    // Viewport auf den jsdom-Standard zurücksetzen, damit nachfolgende Tests
    // nicht verunreinigt werden.
    Object.defineProperty(window, "innerWidth", {
      value: 1024,
      configurable: true,
      writable: true,
    });
    watchLayout();
  });
});

describe("landscape (mobile-layout Task 1.1)", () => {
  type MqListener = (event: MediaQueryListEvent) => void;

  interface FakeMq {
    /** Simuliert eine Orientierungsänderung und benachrichtigt die Listener. */
    flip(next: boolean): void;
    /** Wie viele Change-Listener aktuell registriert sind. */
    listenerCount(): number;
  }

  /** Setzt `window.matchMedia` auf einen steuerbaren Fake (vi.stubGlobal). */
  function stubMatchMedia(initial: boolean): FakeMq {
    const listeners = new Set<MqListener>();
    const mq = {
      matches: initial,
      media: "(orientation: landscape)",
      onchange: null,
      addEventListener: (_type: string, fn: MqListener) => {
        listeners.add(fn);
      },
      removeEventListener: (_type: string, fn: MqListener) => {
        listeners.delete(fn);
      },
      dispatchEvent: (_event: Event) => true,
    };
    vi.stubGlobal("matchMedia", () => mq);
    return {
      listenerCount: () => listeners.size,
      flip: (next: boolean) => {
        mq.matches = next;
        for (const fn of [...listeners]) {
          fn({ matches: next } as MediaQueryListEvent);
        }
      },
    };
  }

  /**
   * Watcher-Cleanups, die afterEach garantiert aufruft (doppelte Aufrufe sind
   * über das `released`-Flag der Cleanup-Funktion idempotent). So kann eine
   * fehlgeschlagene Assertion nicht dazu führen, dass ein Watcher
   * zurück bleibt und nachfolgende Tests den Fake nicht mehr synchronisiert
   * erhalten.
   */
  let cleanups: Array<() => void> = [];

  function track(cleanup: () => void): () => void {
    cleanups.push(cleanup);
    return cleanup;
  }

  afterEach(() => {
    for (const cleanup of cleanups) cleanup();
    cleanups = [];
    vi.unstubAllGlobals();
  });

  it("ohne matchMedia ist watchLandscape ein No-op", () => {
    vi.stubGlobal("matchMedia", undefined);
    const before = landscape();
    const cleanup = track(watchLandscape());
    expect(() => cleanup()).not.toThrow();
    // Ohne MediaQuery ändert sich die Rune nicht (bleibt beim Import-Stand).
    expect(landscape()).toBe(before);
  });

  it("folgt dem MediaQuery und aktualisiert live per Change-Listener", () => {
    const mq = stubMatchMedia(false);
    track(watchLandscape());
    expect(landscape()).toBe(false);
    mq.flip(true);
    expect(landscape()).toBe(true);
    mq.flip(false);
    expect(landscape()).toBe(false);
  });

  it("startet synchron mit dem aktuellen Stand des MediaQuery", () => {
    stubMatchMedia(true);
    track(watchLandscape());
    expect(landscape()).toBe(true);
  });

  it("entfernt den Listener, wenn der letzte Watcher abbricht (Cleanup beim Unmount)", () => {
    const mq = stubMatchMedia(true);
    const cleanup = track(watchLandscape());
    expect(mq.listenerCount()).toBe(1);
    cleanup();
    expect(mq.listenerCount()).toBe(0);
    // Ohne Listener bleibt die Rune trotz Änderung stehen.
    mq.flip(false);
    expect(landscape()).toBe(true);
  });

  it("ist referenzgezählt: ein Watcher kann den Listener nicht für andere entfernen", () => {
    const mq = stubMatchMedia(false);
    const cleanupA = track(watchLandscape());
    const cleanupB = track(watchLandscape());
    expect(mq.listenerCount()).toBe(1);
    cleanupA();
    expect(mq.listenerCount()).toBe(1);
    mq.flip(true);
    expect(landscape()).toBe(true);
    cleanupB();
    expect(mq.listenerCount()).toBe(0);
    mq.flip(false);
    expect(landscape()).toBe(true);
  });
});

/** Displaygröße in CSS-Pixeln (unterscheidet Handy und Tablet). */
function setScreen(width: number, height: number): void {
  Object.defineProperty(window.screen, "width", { value: width, configurable: true });
  Object.defineProperty(window.screen, "height", { value: height, configurable: true });
  window.dispatchEvent(new Event("resize"));
  watchLayout();
}

describe("isPhone", () => {
  afterEach(async () => {
    mocks.platformKind.mockResolvedValue("desktop");
    await initPlatform();
  });

  it("erkennt Handys in beiden Ausrichtungen, Tablets nicht", async () => {
    mocks.platformKind.mockResolvedValue("android");
    await initPlatform();
    setScreen(390, 844);
    expect(isPhone()).toBe(true);
    setScreen(844, 390);
    expect(isPhone()).toBe(true);
    setScreen(1280, 800);
    expect(isPhone()).toBe(false);
  });

  it("die Tastatur macht aus einem Tablet kein Handy", async () => {
    mocks.platformKind.mockResolvedValue("android");
    await initPlatform();
    setScreen(1280, 800);
    const before = window.innerHeight;
    Object.defineProperty(window, "innerHeight", { value: 380, configurable: true, writable: true });
    window.dispatchEvent(new Event("resize"));
    expect(isPhone()).toBe(false);
    Object.defineProperty(window, "innerHeight", { value: before, configurable: true, writable: true });
  });

  it("ist auf dem Desktop nie wahr", async () => {
    mocks.platformKind.mockResolvedValue("desktop");
    await initPlatform();
    setScreen(390, 844);
    expect(isPhone()).toBe(false);
  });
});
