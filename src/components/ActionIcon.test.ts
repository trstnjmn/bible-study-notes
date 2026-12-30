/**
 * ActionIcon + zentrale Icon-Map (mobile-polish-einschub 5.1):
 * jedes der zehn Symbole rendert als dekoratives SVG (`aria-hidden`,
 * 24×24-ViewBox, Klasse `ico`), und die globalen `m-swap`-Swap-Regeln
 * liegen in app.css (jsdom wendet keine Styles an — Quelle-Check nach
 * dem etablierten Muster).
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/svelte";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ActionIcon from "./ActionIcon.svelte";
import { ACTION_ICONS } from "../lib/icons";

afterEach(cleanup);

const ICON_NAMES = [
  "trash",
  "pen",
  "plus",
  "x",
  "save",
  "check",
  "arrow",
  "copy",
  "palette",
  "folder-plus",
] as const;

describe("ActionIcon / Icon-Map (mobile-polish-einschub 5.1)", () => {
  it("die Map führt genau die zehn Symbole", () => {
    expect(Object.keys(ACTION_ICONS).sort()).toEqual([...ICON_NAMES].sort());
  });

  describe.each(ICON_NAMES)("Symbol „%s“", (name) => {
    it("rendert ein dekoratives 24×24-SVG im .ico-Stil", () => {
      render(ActionIcon, { props: { name } });
      const svg = document.querySelector("svg[data-icon]");
      expect(svg).toBeTruthy();
      expect(svg!.getAttribute("data-icon")).toBe(name);
      expect(svg!.getAttribute("aria-hidden")).toBe("true");
      expect(svg!.getAttribute("viewBox")).toBe("0 0 24 24");
      expect(svg!.classList.contains("ico")).toBe(true);
      // Inhalt stammt aus der zentralen Map: die Pfad-Daten überleben
      // das {@html}-Parsing (jsdom serialisiert Self-Closing-Tags
      // anders, daher Vergleich über die `d`-Attribute).
      const firstPath = ACTION_ICONS[name].match(/d="([^"]+)"/);
      expect(firstPath).toBeTruthy();
      expect(svg!.innerHTML).toContain(firstPath![1]);
      expect(svg!.innerHTML).toMatch(/<(path|rect|circle)/);
    });
  });

  it("m-swap-Swap-Regeln liegen global in app.css", () => {
    // Quelle-Check (Muster: AppShell.test.ts): Desktop versteckt das
    // Icon, `.app-shell.mobile` versteckt den Text und zeigt das Icon.
    const appCss = readFileSync(resolve(process.cwd(), "src/app.css"), "utf-8");
    expect(appCss).toMatch(/\.m-swap \.ico \{\s*display: none;\s*\}/);
    expect(appCss).toMatch(
      /\.app-shell\.mobile \.m-swap \.btn-text \{\s*display: none;\s*\}/,
    );
    expect(appCss).toMatch(
      /\.app-shell\.mobile \.m-swap \.ico \{\s*display: inline-block;\s*\}/,
    );
  });
});