/**
 * Mobile Tastatur (#21): Blur des aktiven Eingabefelds und native Brücke
 * nur auf Mobile, auf Desktop kein Eingriff.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  platform: vi.fn(() => "desktop" as "desktop" | "android"),
  hideMobileKeyboard: vi.fn(async () => {}),
}));

vi.mock("./platform.svelte", () => ({
  platform: mocks.platform,
}));
vi.mock("./api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./api")>();
  return {
    ...actual,
    hideMobileKeyboard: mocks.hideMobileKeyboard,
  };
});

import { blurActiveInput, dismissMobileKeyboard, holdKeyboardForTap } from "./mobileKeyboard";

beforeEach(() => {
  mocks.platform.mockReturnValue("desktop");
  mocks.hideMobileKeyboard.mockReset();
  mocks.hideMobileKeyboard.mockResolvedValue(undefined);
  document.body.innerHTML = "";
});

describe("holdKeyboardForTap", () => {
  function setup(keyboardOpen: boolean): { editor: Element; ref: Element; text: Element } {
    Object.defineProperty(window.screen, "height", { value: 844, configurable: true });
    Object.defineProperty(window, "innerHeight", {
      value: keyboardOpen ? 520 : 844,
      configurable: true,
      writable: true,
    });
    document.body.innerHTML =
      '<div class="ProseMirror"><p>Text <span class="bible-ref">Psalm 37:10</span></p></div>';
    return {
      editor: document.querySelector(".ProseMirror")!,
      ref: document.querySelector(".bible-ref")!,
      text: document.querySelector("p")!,
    };
  }

  it("sperrt bei geschlossener Tastatur und gibt beim Tipp in den Text frei", () => {
    mocks.platform.mockReturnValue("android");
    const { editor, ref, text } = setup(false);
    holdKeyboardForTap(ref);
    expect(editor.getAttribute("inputmode")).toBe("none");
    holdKeyboardForTap(text);
    expect(editor.hasAttribute("inputmode")).toBe(false);
  });

  it("greift bei offener Tastatur und auf dem Desktop nicht ein", () => {
    mocks.platform.mockReturnValue("android");
    const open = setup(true);
    holdKeyboardForTap(open.ref);
    expect(open.editor.hasAttribute("inputmode")).toBe(false);
    mocks.platform.mockReturnValue("desktop");
    const desktop = setup(false);
    holdKeyboardForTap(desktop.ref);
    expect(desktop.editor.hasAttribute("inputmode")).toBe(false);
  });
});

describe("mobileKeyboard (#21)", () => {
  it("blurrt ein fokussiertes Eingabefeld", () => {
    const input = document.createElement("textarea");
    document.body.append(input);
    input.focus();
    expect(document.activeElement).toBe(input);
    blurActiveInput();
    expect(document.activeElement).not.toBe(input);
  });

  it("auf Desktop bleibt Tastatur und Editor-Fokus unangetastet", () => {
    const input = document.createElement("textarea");
    document.body.append(input);
    input.focus();
    dismissMobileKeyboard();
    expect(document.activeElement).toBe(input);
    expect(mocks.hideMobileKeyboard).not.toHaveBeenCalled();
  });

  it("auf Mobile blurrt es und ruft die native Brücke auf", () => {
    mocks.platform.mockReturnValue("android");
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    dismissMobileKeyboard();
    expect(document.activeElement).not.toBe(input);
    expect(mocks.hideMobileKeyboard).toHaveBeenCalledTimes(1);
  });
});
