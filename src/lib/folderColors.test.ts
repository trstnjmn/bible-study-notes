/**
 * Palette-Check (redesign-note-explorer, Design D6): jeder Paletten-Ton muss
 * als Punkt auf beiden Basis-Panels mindestens 3:1 Kontrast haben — die
 * Panels sind hell (`BASE_LIGHT.panel`) und dunkel (`BASE_DARK.panel`) und
 * werden NICHT von den Farbschemata eingefärbt (Panel bleibt panel).
 */
import { describe, expect, it } from "vitest";
import { BASE_DARK, BASE_LIGHT, hexContrast } from "./colors";
import { FOLDER_COLORS, isFolderColor } from "./folderColors";

describe("folderColors", () => {
  it("hat zehn eindeutig verschiedene Töne", () => {
    expect(FOLDER_COLORS).toHaveLength(10);
    expect(new Set(FOLDER_COLORS).size).toBe(10);
  });

  it.each(FOLDER_COLORS)("Ton %s erreicht ≥ 3:1 auf beiden Basis-Panels", (hex) => {
    expect(hexContrast(hex, BASE_LIGHT.panel)).toBeGreaterThanOrEqual(3);
    expect(hexContrast(hex, BASE_DARK.panel)).toBeGreaterThanOrEqual(3);
  });

  it("istFolderColor akzeptiert nur exakte Paletten-Töne", () => {
    expect(isFolderColor("#c36d67")).toBe(true);
    expect(isFolderColor("#bb6c92")).toBe(true);
    expect(isFolderColor(null)).toBe(false);
    expect(isFolderColor(undefined)).toBe(false);
    expect(isFolderColor("#C36D67")).toBe(false); // Großbuchstaben nein
    expect(isFolderColor("#ffffff")).toBe(false);
    expect(isFolderColor("red")).toBe(false);
  });
});