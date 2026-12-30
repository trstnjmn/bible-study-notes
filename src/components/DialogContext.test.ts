/**
 * Dialog-Rendering-Kontext (mobile-polish-einschub 5.6): Die m-swap-Regeln
 * in app.css sind Ahnen-Selektoren (`.app-shell.mobile .m-swap …`) und
 * greifen nur für Nachkommen des `.app-shell`-Roots — auf dem die
 * `mobile`-Klasse sitzt. Dieser Sicherungstest verbietet Portale und
 * Body-Mounting in Produktionskomponenten: Verlässt eine Komponente den
 * Baum, verliert sie auf Mobil die `mobile`-Klasse und der Icon-Swap
 * würde nicht mehr wirken (Task 5.6).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/** Sammelt rekursiv alle Produktions-Komponenten unter `src/`. */
function collectSvelteSources(dir: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSvelteSources(full));
    } else if (entry.name.endsWith(".svelte")) {
      out.push([full, readFileSync(full, "utf-8")]);
    }
  }
  return out;
}

const SRC = resolve(process.cwd(), "src");

describe("Dialog-Rendering-Kontext (mobile-polish-einschub 5.6)", () => {
  it("keine Produktionskomponente nutzt Portale oder Body-Mounting", () => {
    // Nur Mounting-Mechanismen zählen (Portal, Teleport, createRoot,
    // Body-Anhängen); geometrisches Lesen von document.body ist harmlos.
    const escape =
      /svelte:portal|<Teleport\b|createRoot\(|document\.body\.(append|insert|replace)/;
    const offenders = collectSvelteSources(SRC)
      .filter(([, src]) => escape.test(src))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });

  it("App.svelte rendert ausschließlich die AppShell — keine Dialoge außerhalb des .app-shell-Baums", () => {
    const appSrc = readFileSync(join(SRC, "App.svelte"), "utf-8");
    // Vorlagen-Teil nach dem </script>: Kommentare und Whitespace
    // ignorieren, dann muss exakt <AppShell /> stehen.
    const template = appSrc
      .split("</script>")
      .slice(1)
      .join("</script>")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/\s+/g, " ")
      .trim();
    expect(template).toBe("<AppShell />");
  });
});