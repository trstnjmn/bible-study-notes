/**
 * Ordner-Farben (redesign-note-explorer, Design D6): eine feste Palette aus
 * zehn Tönen — keine freie Farbwahl, damit die Punkte in Listen/Raster
 * gleich stark wirken. Gewählt in OKLCH (L = 0.63, C = 0.11) mit
 * gleichmäßigen Hue-Abständen; die Hex-Werte sind der gerasterte Repräsentant.
 *
 * Kontrast: alle zehn Töne erreichen ≥ 3:1 gegen beide Basis-Panels
 * (`BASE_LIGHT.panel` hell, `BASE_DARK.panel` dunkel) — geprüft in
 * folderColors.test.ts über `hexContrast` (die Testdatei importiert
 * `BASE_LIGHT`/`BASE_DARK` direkt aus `colors.ts`).
 */

/** Die Palette in Reihenfolge (Warm → Kalt → zurück, gleichmäßig um den Kreis). */
export const FOLDER_COLORS = [
  "#c36d67", // rot
  "#be7449", // orange
  "#a8832e", // gold
  "#819341", // oliv
  "#4b9d6b", // grün
  "#009d9e", // türkis
  "#3893c2", // blau
  "#7683cb", // indigo
  "#a274b7", // violett
  "#bb6c92", // pink
] as const;

export type FolderColor = (typeof FOLDER_COLORS)[number];

/**
 * Validiert einen gespeicherten Ordner-Farbwert: nur exakt ein Paletten-Ton
 * gilt als gesetzt. Alles andere (inkl. `null`) heißt „keine Farbe".
 */
export function isFolderColor(v: unknown): v is FolderColor {
  return typeof v === "string" && (FOLDER_COLORS as readonly string[]).includes(v);
}