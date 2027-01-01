#!/usr/bin/env node
/**
 * Versions-Synchron-Prüfung (OpenSpec task 12.1, erweitert um den
 * Versions-Bug-Fix Dez 2026).
 *
 * Die App-Version muss in allen drei Stellen identisch sein, sonst meldet
 * der Updater falsche Stände oder Release-Artefakte passen nicht zusammen:
 *   1. package.json          (Frontend, Quelle des Define-Werts)
 *   2. src-tauri/Cargo.toml  (Rust-Crate, env!("CARGO_PKG_VERSION"))
 *   3. src-tauri/tauri.conf.json (Bundler + Tauri-App-Version)
 *
 * Zusätzlich prüft checkVersionSource strukturell, dass
 * src/lib/version.ts die Version zur Build-Zeit per `__APP_VERSION__`-
 * Define (vite.config.ts) bezieht und keine Literal-Version hardcodet —
 * genau das war die Root Cause des Bugs, bei dem die Anzeige immer
 * „0.1.0" zeigte und der Updater deshalb dauerhaft „Update verfügbar"
 * meldete.
 *
 * Die reinen Vergleichslogik ist exportiert, damit Tests sie ohne
 * Dateisystem-Zugriff prüfen können (Pass- und Fehlerfälle).
 *
 * Exit-Code 0 = synchron, 1 = Abweichung gefunden.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname.replace(/\/$/, "");

/**
 * Liest die drei Versionen aus bereits eingelesenen Texten.
 * @param {{ pkg: string, cargo: string, tauriConf: string }} texts
 * @returns {{ packageJson: string | null, cargo: string | null, tauriConf: string | null, errors: string[] }}
 */
export function extractVersions({ pkg, cargo, tauriConf }) {
  const errors = [];
  let packageJson = null;
  let tauri = null;
  try {
    packageJson = JSON.parse(pkg).version ?? null;
    if (!packageJson) errors.push("package.json hat kein \"version\"-Feld.");
  } catch {
    errors.push("package.json ist kein gültiges JSON.");
  }
  try {
    tauri = JSON.parse(tauriConf).version ?? null;
    if (!tauri) errors.push("tauri.conf.json hat kein \"version\"-Feld.");
  } catch {
    errors.push("tauri.conf.json ist kein gültiges JSON.");
  }
  // Cargo.toml: erste `version = "…"`-Zeile unter [package] werten.
  let cargoVersion = null;
  const inPackage = cargo.split(/^\[package\]\s*$/m).length > 1;
  if (!inPackage) {
    errors.push("Cargo.toml hat keinen [package]-Abschnitt.");
  } else {
    const section = cargo.split(/^\[package\]\s*$/m)[1].split(/^\[/m)[0];
    const m = section.match(/^version\s*=\s*"([^"]+)"/m);
    if (m) cargoVersion = m[1];
    else errors.push("Cargo.toml [package] hat kein version-Feld.");
  }
  return { packageJson, cargo: cargoVersion, tauriConf: tauri, errors };
}

/**
 * Vergleicht die extrahierten Versionen.
 * @param {ReturnType<typeof extractVersions>} v
 * @returns {string[]} Liste von Abweichungen (leer = synchron).
 */
export function findMismatches(v) {
  const out = [...v.errors];
  const seen = [v.packageJson, v.cargo, v.tauriConf].filter(Boolean);
  const unique = [...new Set(seen)];
  if (unique.length > 1) {
    out.push(
      `Versionen weichen ab: package.json=${v.packageJson}, ` +
        `Cargo.toml=${v.cargo}, tauri.conf.json=${v.tauriConf} — ` +
        `alle drei müssen identisch sein.`,
    );
  }
  return out;
}

/**
 * Strukturelle Prüfung von src/lib/version.ts: Die Version muss zur
 * Build-Zeit per `__APP_VERSION__`-Define (vite.config.ts) kommen; ein
 * hartes Semver-Literal wäre der alte Bug (Anzeige immer „0.1.0").
 * @param {string} versionTs Inhalt von src/lib/version.ts
 * @returns {string[]} Liste von Verstößen (leer = ok).
 */
export function checkVersionSource(versionTs) {
  const errors = [];
  if (!/__APP_VERSION__/.test(versionTs)) {
    errors.push(
      "src/lib/version.ts bezieht APP_VERSION nicht aus __APP_VERSION__ (Vite-Define aus package.json).",
    );
  }
  if (/APP_VERSION[^=\n]*=\s*"\d/.test(versionTs)) {
    errors.push(
      "src/lib/version.ts hardcodet eine Literal-Version — die Version kommt zur Build-Zeit aus package.json.",
    );
  }
  return errors;
}

/**
 * Android-Versions-Prüfung: `tauri.properties` (gitignoret; die Tauri-CLI
 * schreibt sie zur Build-Zeit aus `tauri.conf.json`) muss, falls vorhanden,
 * zur App-Version passen — `versionName` direkt, `versionCode` nach der
 * Tauri-Formel `major*1000000 + minor*1000 + patch`. Eine veraltete lokale
 * Kopie (z. B. 0.3.0/3000 bei App-Version 0.5.0) ist genau die Abweichung,
 * die diese Prüfung fangen soll. Fehlt die Datei (frischer Checkout), gilt
 * die Prüfung als bestanden — die CLI erzeugt sie beim Android-Bau.
 * @param {{ version: string | null, properties: string | null }} input
 * @returns {string[]} Liste von Verstößen (leer = ok).
 */
export function checkAndroidProperties({ version, properties }) {
  const errors = [];
  if (properties == null) return errors;
  const name =
    /tauri\.android\.versionName\s*=\s*([^\r\n]+)/.exec(properties)?.[1]?.trim() ??
    null;
  const code =
    /tauri\.android\.versionCode\s*=\s*([^\r\n]+)/.exec(properties)?.[1]?.trim() ??
    null;
  if (name !== version) {
    errors.push(
      `tauri.properties: versionName=${name ?? "fehlt"}, erwartet ${version} — ` +
        `veraltete lokale Kopie? Die Tauri-CLI synchronisiert die Datei beim ` +
        `Android-Bau aus tauri.conf.json.`,
    );
  }
  const m = version ? /^(\d+)\.(\d+)\.(\d+)$/.exec(version) : null;
  if (m) {
    const expected = String(
      Number(m[1]) * 1000000 + Number(m[2]) * 1000 + Number(m[3]),
    );
    if (code !== expected) {
      errors.push(
        `tauri.properties: versionCode=${code ?? "fehlt"}, erwartet ${expected} ` +
          `(Formel major*1000000 + minor*1000 + patch, wie die Tauri-CLI).`,
      );
    }
  }
  return errors;
}

/** CLI-Einstieg: liest die echten Dateien und meldet Abweichungen. */
function main() {
  const texts = {
    pkg: readFileSync(join(ROOT, "package.json"), "utf8"),
    cargo: readFileSync(join(ROOT, "src-tauri", "Cargo.toml"), "utf8"),
    tauriConf: readFileSync(join(ROOT, "src-tauri", "tauri.conf.json"), "utf8"),
  };
  const versionSrc = readFileSync(
    join(ROOT, "src", "lib", "version.ts"),
    "utf8",
  );
  // tauri.properties ist gitignoret — fehlt sie, überspringt die Prüfung.
  let properties = null;
  try {
    properties = readFileSync(
      join(ROOT, "src-tauri", "gen", "android", "app", "tauri.properties"),
      "utf8",
    );
  } catch {
    // Datei fehlt (frischer Checkout): Tauri-CLI erzeugt sie beim Bau.
  }
  const versions = extractVersions(texts);
  const mismatches = [
    ...findMismatches(versions),
    ...checkVersionSource(versionSrc),
    ...checkAndroidProperties({ version: versions.packageJson, properties }),
  ];
  if (mismatches.length > 0) {
    console.error("Versions-Prüfung FEHLGESCHLAGEN:");
    for (const m of mismatches) console.error("  - " + m);
    process.exit(1);
  }
  console.log(`Versions-Prüfung bestanden: alle Stellen auf ${versions.packageJson}.`);
}

// Nur als CLI ausführen, wenn direkt aufgerufen (nicht bei Import in Tests).
if (process.argv[1] && process.argv[1].endsWith("version-sync.mjs")) {
  main();
}