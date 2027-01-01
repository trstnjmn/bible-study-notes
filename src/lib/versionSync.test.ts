/**
 * Tests für die Versions-Synchron-Prüfung (Task 12.1): die exportierte
 * Logik aus scripts/version-sync.mjs wird mit synthetischen Texten geprüft —
 * Syncopeffekt und jede Abweichungsart einzeln.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkAndroidProperties,
  checkVersionSource,
  extractVersions,
  findMismatches,
} from "../../scripts/version-sync.mjs";
import { APP_VERSION } from "./version";

const PKG = (v: string) => JSON.stringify({ name: "bible-study-notes", version: v });
const TAURI = (v: string) => JSON.stringify({ productName: "Bible Study Notes", version: v });
const CARGO = (v: string) =>
  `[package]\nname = "bible-study-notes"\nversion = "${v}"\nedition = "2021"\n\n[dependencies]\nserde = "1"\n`;

describe("Versions-Synchron-Prüfung (Task 12.1)", () => {
  it("identische Versionen gelten als synchron", () => {
    const v = extractVersions({ pkg: PKG("1.2.3"), cargo: CARGO("1.2.3"), tauriConf: TAURI("1.2.3") });
    expect(v.errors).toEqual([]);
    expect(findMismatches(v)).toEqual([]);
    expect(v.packageJson).toBe("1.2.3");
    expect(v.cargo).toBe("1.2.3");
    expect(v.tauriConf).toBe("1.2.3");
  });

  it("eine abweichende Version wird gemeldet", () => {
    const v = extractVersions({ pkg: PKG("1.2.3"), cargo: CARGO("1.2.4"), tauriConf: TAURI("1.2.3") });
    const mismatches = findMismatches(v);
    expect(mismatches).toHaveLength(1);
    expect(mismatches[0]).toContain("1.2.3");
    expect(mismatches[0]).toContain("1.2.4");
  });

  it("fehlendes version-Feld in package.json wird gemeldet", () => {
    const v = extractVersions({
      pkg: JSON.stringify({ name: "x" }),
      cargo: CARGO("1.0.0"),
      tauriConf: TAURI("1.0.0"),
    });
    expect(v.packageJson).toBeNull();
    expect(findMismatches(v).some((m) => m.includes("package.json"))).toBe(true);
  });

  it("ungültiges JSON wird als Fehler gemeldet", () => {
    const v = extractVersions({ pkg: "{kein json", cargo: CARGO("1.0.0"), tauriConf: TAURI("1.0.0") });
    expect(v.errors.some((e) => e.includes("package.json"))).toBe(true);
    expect(findMismatches(v).length).toBeGreaterThan(0);
  });

  it("Cargo.toml ohne [package]-Abschnitt wird gemeldet", () => {
    const v = extractVersions({
      pkg: PKG("1.0.0"),
      cargo: "[workspace]\nmembers = []\n",
      tauriConf: TAURI("1.0.0"),
    });
    expect(v.cargo).toBeNull();
    expect(findMismatches(v).some((m) => m.includes("[package]"))).toBe(true);
  });

  it("die echten Projektdateien sind synchron (Smoke-Test)", () => {
    // Vitest startet im Projektroot; jsdom liefert kein file: URL für
    // import.meta.url, deshalb explizit über process.cwd() auflösen.
    const root = process.cwd();
    const pkg = readFileSync(join(root, "package.json"), "utf8");
    const cargo = readFileSync(join(root, "src-tauri", "Cargo.toml"), "utf8");
    const tauriConf = readFileSync(join(root, "src-tauri", "tauri.conf.json"), "utf8");
    const v = extractVersions({ pkg, cargo, tauriConf });
    expect(findMismatches(v)).toEqual([]);
  });

  it("version.ts nutzt den Define und hardcodet keine Literal-Version (Smoke-Test)", () => {
    const versionSrc = readFileSync(
      join(process.cwd(), "src", "lib", "version.ts"),
      "utf8",
    );
    expect(checkVersionSource(versionSrc)).toEqual([]);
  });
});

describe("checkAndroidProperties (Task 6.5, address-feedback-round-3)", () => {
  const PROPS = (name: string, code: string) =>
    `tauri.android.versionName=${name}\ntauri.android.versionCode=${code}\n`;

  it("fehlende Datei (frischer Checkout) gilt als bestanden", () => {
    expect(checkAndroidProperties({ version: "0.5.0", properties: null })).toEqual([]);
  });

  it("passende versionName und versionCode gelten als ok", () => {
    expect(checkAndroidProperties({ version: "0.5.0", properties: PROPS("0.5.0", "5000") })).toEqual([]);
  });

  it("veraltete versionName wird gemeldet", () => {
    const errors = checkAndroidProperties({ version: "0.5.0", properties: PROPS("0.3.0", "3000") });
    expect(errors.some((e) => e.includes("versionName=0.3.0") && e.includes("0.5.0"))).toBe(true);
  });

  it("versionCode folgt der Tauri-Formel major*1000000 + minor*1000 + patch", () => {
    expect(checkAndroidProperties({ version: "0.5.0", properties: PROPS("0.5.0", "500") })).toEqual([
      expect.stringContaining("versionCode=500"),
    ]);
    // 0.5.0 -> 5000, 1.2.34 -> 1002034, 10.0.0 -> 10000000.
    expect(checkAndroidProperties({ version: "1.2.34", properties: PROPS("1.2.34", "1002034") })).toEqual([]);
    expect(checkAndroidProperties({ version: "10.0.0", properties: PROPS("10.0.0", "10000000") })).toEqual([]);
  });

  it("fehlender versionCode wird gemeldet", () => {
    const errors = checkAndroidProperties({ version: "0.5.0", properties: "tauri.android.versionName=0.5.0\n" });
    expect(errors.some((e) => e.includes("versionCode=fehlt"))).toBe(true);
  });

  it("die echte tauri.properties (falls vorhanden) ist synchron (Smoke-Test)", () => {
    const path = join(process.cwd(), "src-tauri", "gen", "android", "app", "tauri.properties");
    let properties: string | null;
    try {
      properties = readFileSync(path, "utf8");
    } catch {
      properties = null; // gitignoret: fehlt sie, ist die Prüfung bewusst ein No-op
    }
    const pkg = JSON.parse(
      readFileSync(join(process.cwd(), "package.json"), "utf8"),
    ) as { version: string };
    expect(checkAndroidProperties({ version: pkg.version, properties })).toEqual([]);
  });
});

describe("checkVersionSource (Versions-Bug-Fix Dez 2026)", () => {
  const GUT = [
    "/** Kommentar. */",
    "declare const __APP_VERSION__: string;",
    "",
    "export const APP_VERSION: string = __APP_VERSION__;",
    "",
  ].join("\n");

  it("Define-Bezug ohne Literal gilt als ok", () => {
    expect(checkVersionSource(GUT)).toEqual([]);
  });

  it("eine hardcodierte Literal-Version wird gemeldet", () => {
    // Der alte Bug-Stand verstößt gegen beide Regeln (kein Define,
    // dafür ein Literal); gemeldet werden beide.
    const alt = 'export const APP_VERSION = "0.1.0";\n';
    const errors = checkVersionSource(alt);
    expect(errors.some((e) => e.includes("Literal-Version"))).toBe(true);
  });

  it("fehlender Define wird gemeldet", () => {
    const alt = "export const APP_VERSION: string = process?.env?.X ?? \"1\";\n";
    const errors = checkVersionSource(alt);
    expect(errors.some((e) => e.includes("__APP_VERSION__"))).toBe(true);
  });

  it("APP_VERSION entspricht der Version in package.json (Define-Bezug)", () => {
    // Vitest erhält denselben Define wie der Build (vite.config.ts liest
    // package.json); fehlt der Define, wirft der Import schon einen
    // ReferenceError. Diese Assertion fängt jede Diveranz ab.
    const pkg = JSON.parse(
      readFileSync(join(process.cwd(), "package.json"), "utf8"),
    ) as { version: string };
    expect(APP_VERSION).toBe(pkg.version);
  });
});