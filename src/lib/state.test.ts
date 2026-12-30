/**
 * In-Memory-Backend (state.svelte.ts): Spiegel des Rust-Backends für den
 * redesign-note-explorer. Geprüft wird, dass sich das Memory-Backend wie
 * Rust verhält (Task 3.1): direkter Ordner-Filter statt Subtree, `rootCount`
 * zählt nur notizenlose Notizen, Ordner-Farben mit Hex-Validierung,
 * rekursives vs. „Inhalt behalten“ beim Löschen und die fünf Sammel-Befehle
 * atomar (alles oder nichts) inkl. Zyklus-Ablehnung mit derselben Meldung
 * wie in Rust.
 *
 * Das Backend ist modul-global; jeder Test startet mit frischem Zustand über
 * `resetAll` (leert Notizen, Tags, Ordner und Zähler).
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  backend,
  foldersState,
  refreshFolders,
  refreshNotes,
  ui,
} from "./state.svelte";

/** Frischer Zustand pro Test (Memory-Backend ist modul-global). */
beforeEach(async () => {
  await backend.resetAll(false);
  foldersState.list.splice(0, foldersState.list.length);
  foldersState.rootCount = 0;
  ui.activeFolderId = null;
  ui.searchQuery = "";
  ui.activeTagId = null;
});

/** Fixtur: „Familie“ (Wurzel) → „Briefe“ → „Antworten“; Notizen direkt,
 *  im Kind, im Enkel-Ordner und eine ordnerlose Wurzel-Notiz. */
async function seed(): Promise<{
  familie: string;
  briefe: string;
  antworten: string;
  nFamilie: string;
  nBriefe: string;
  nAntworten: string;
  nWurzel: string;
}> {
  const familie = await backend.folders.create("Familie");
  const briefe = await backend.folders.create("Briefe", familie.id);
  const antworten = await backend.folders.create("Antworten", briefe.id);
  const mk = async (title: string, folderId: string | null) => {
    const n = await backend.createNote({ title, bodyText: `Inhalt ${title}` });
    if (folderId !== null) await backend.setNoteFolder(n.id, folderId);
    return n.id;
  };
  const out = {
    familie: familie.id,
    briefe: briefe.id,
    antworten: antworten.id,
    nFamilie: await mk("n-Familie", familie.id),
    nBriefe: await mk("n-Briefe", briefe.id),
    nAntworten: await mk("n-Antworten", antworten.id),
    nWurzel: await mk("n-Wurzel", null),
  };
  await refreshFolders();
  return out;
}

describe("Direkter Ordner-Filter (Drill-down)", () => {
  it("Ordner-Filter zeigt nur Direkt-Notizen, keine Unterordner", async () => {
    const f = await seed();
    await backend.setNoteFolder(f.nFamilie, f.familie);
    // Bereits in seed gesetzt; hier explizit die Sicht pro Ebene:
    ui.activeFolderId = f.familie;
    await refreshNotes();
    expect(ui.activeFolderId).toBe(f.familie);
    const titles = async (): Promise<string[]> => {
      const rows = await backend.listNotes({
        query: null,
        folder: f.familie,
      });
      return rows.map((n) => n.title).sort();
    };
    expect(await titles()).toEqual(["n-Familie"]);
    // „Briefe“ zeigt nur seine Direkt-Notiz, nicht die von „Antworten“.
    const inBriefe = await backend.listNotes({ query: null, folder: f.briefe });
    expect(inBriefe.map((n) => n.title)).toEqual(["n-Briefe"]);
    // Unbekannter Ordner: Fehler (wie Rust).
    await expect(
      backend.listNotes({ query: null, folder: "gibts-nicht" }),
    ).rejects.toThrow();
  });

  it("Wurzel-Filter (null) liefert alle Notizen", async () => {
    await seed();
    const all = await backend.listNotes({ query: null, folder: null });
    expect(all.length).toBe(4);
  });

  it("Suche ohne Ordner-Filter findet über alle Ordner hinweg", async () => {
    await seed();
    const rows = await backend.listNotes({ query: "antwort", folder: null });
    expect(rows.map((n) => n.title)).toEqual(["n-Antworten"]);
    // Ergebnis trägt die Ordner-Kennung für die Explorer-Beschriftung.
    expect(rows[0].folderId).not.toBeNull();
  });
});

describe("rootCount-Zähler (Badge-Regel)", () => {
  it("zählt nur Notizen ohne Ordner", async () => {
    await seed();
    // 3 Notizen sind eingeordnet, 1 Wurzel-Notiz → rootCount = 1.
    expect(foldersState.rootCount).toBe(1);
  });

  it("passt sich nach Verschieben an", async () => {
    const f = await seed();
    await backend.setNoteFolder(f.nWurzel, f.familie);
    await refreshFolders();
    expect(foldersState.rootCount).toBe(0);
  });
});

describe("Ordner-Farbe", () => {
  it("setzen, setzen mit Großbuchstaben, entfernen", async () => {
    const f = await seed();
    const set = await backend.folders.setColor(f.familie, "#ff0000");
    expect(set.color).toBe("#ff0000");
    // Im Baum sichtbar (Spiegel von folder_tree); der State wird wie in der
    // App erst durch refreshFolders aktualisiert.
    await refreshFolders();
    const node = foldersState.list.find((n) => n.id === f.familie);
    expect(node?.color).toBe("#ff0000");
    // Umbenennen lässt die Farbe unangetastet.
    await backend.folders.rename(f.familie, "Familie 2");
    const still = await backend.folders.list();
    expect(still.nodes.find((n) => n.id === f.familie)?.color).toBe("#ff0000");
    // Entfernen: null.
    const cleared = await backend.folders.setColor(f.familie, null);
    expect(cleared.color).toBeNull();
  });

  it("ungültige Hex-Werte werden abgelehnt (Spiegel von Rust)", async () => {
    const f = await seed();
    for (const bad of ["red", "#gg0000", "#ff00", "#ff00000", "ff0000"]) {
      await expect(backend.folders.setColor(f.familie, bad)).rejects.toThrow(
        "Ungültige Farbe: erwartet #rrggbb.",
      );
    }
    // Gültig bleibt, was Rust akzeptiert.
    await expect(
      backend.folders.setColor(f.familie, "#A1B2C3"),
    ).resolves.toMatchObject({ color: "#A1B2C3" });
  });

  it("neue Ordner starten ohne Farbe; unbekannter Ordner → Fehler", async () => {
    await seed();
    const neu = await backend.folders.create("Neu");
    expect(neu.color).toBeNull();
    await expect(
      backend.folders.setColor("gibts-nicht", "#ff0000"),
    ).rejects.toThrow();
  });
});

describe("Löschen: „Inhalt behalten“ vs. „Inhalt auch löschen“", () => {
  it("„behalten“: Notizen an die Wurzel, Unterordner eine Ebene hoch", async () => {
    const f = await seed();
    const result = await backend.folders.remove(f.briefe, false);
    expect(result).toEqual({
      movedNotes: 1, // n-Briefe → Wurzel
      subfolderNotes: 1, // n-Antworten (in „Antworten“)
      liftedFolders: 1, // „Antworten“ → Kind von „Familie“
      deletedNotes: 0,
    });
    // Notizen sind Wurzel-Notizen geworden.
    const rooted = await backend.listNotes({ query: null, folder: null });
    const titles = rooted.map((n) => n.title).sort();
    expect(titles).toContain("n-Briefe");
    // „Antworten“ hängt jetzt unter „Familie“.
    const tree = await backend.folders.list();
    const antworten = tree.nodes.find((n) => n.id === f.antworten);
    expect(antworten?.parentId).toBe(f.familie);
    expect(antworten?.depth).toBe(1);
  });

  it("„auch löschen“: Subtree rekursiv und endgültig weg", async () => {
    const f = await seed();
    const result = await backend.folders.remove(f.briefe, true);
    // Subtree = n-Briefe (direkt) + n-Antworten (im Kind); die Zahlen
    // folgen der Design-Regel: deletedNotes = subtree_total,
    // subfolderNotes = subtree_total - direct.
    expect(result).toEqual({
      movedNotes: 0,
      subfolderNotes: 1,
      liftedFolders: 0,
      deletedNotes: 2, // n-Briefe + n-Antworten
    });
    // „Briefe“ und „Antworten“ sind weg; „Familie“ bleibt mit n-Familie.
    const tree = await backend.folders.list();
    const names = tree.nodes.map((n) => n.name).sort();
    expect(names).toEqual(["Familie"]);
    const all = await backend.listNotes({ query: null, folder: null });
    expect(all.map((n) => n.title).sort()).toEqual(["n-Familie", "n-Wurzel"]);
  });

  it("Abbruch lässt alles unverändert (kein Backend-Aufruf)", async () => {
    await seed();
    // Der Dialog bricht ab, ohne das Backend zu fassen — hier nur
    // abgesichert, dass ein Nicht-Aufruf nichts verändert.
    const before = await backend.folders.list();
    expect(before.nodes.length).toBe(3);
  });

  it("unbekannter Ordner: Fehler in beiden Varianten", async () => {
    await seed();
    await expect(backend.folders.remove("gibts-nicht", true)).rejects.toThrow();
    await expect(
      backend.folders.remove("gibts-nicht", false),
    ).rejects.toThrow();
  });
});

describe("Sammel-Löschen von Ordnern", () => {
  it("rekursive Variante liefert dieselben Zahlen wie einfach rekursiv", async () => {
    const f = await seed();
    // Auswahl: „Briefe“ (mit Kind „Antworten“) + Wurzel-Notiz-Ordner…
    const extra = await backend.folders.create("Extra");
    await backend.createNote({ title: "n-Extra", bodyText: "x" }).then((n) =>
      backend.setNoteFolder(n.id, extra.id),
    );
    const result = await backend.folders.bulkRemove(
      [f.briefe, extra.id],
      true,
    );
    // Subtree: briefe (1) + antworten (1) + extra (1) = 3 Notizen.
    expect(result.deletedNotes).toBe(3);
    expect(result.movedNotes).toBe(0);
    expect(result.liftedFolders).toBe(0);
    const tree = await backend.folders.list();
    expect(tree.nodes.map((n) => n.name).sort()).toEqual(["Familie"]);
  });

  it("Überlappung (Ordner + Unterordner) zählt nicht doppelt", async () => {
    const f = await seed();
    const result = await backend.folders.bulkRemove(
      [f.briefe, f.antworten],
      false,
    );
    // Blätter-zuerst: „Antworten“ zuerst (Blatt: Notiz → Wurzel), dann
    // „Briefe“ (Notiz → Wurzel). Kein angehobener Ordner wird doppelt
    // gezählt; beide Notizen landen auf der Wurzel.
    expect(result.movedNotes).toBe(2);
    expect(result.deletedNotes).toBe(0);
    const tree = await backend.folders.list();
    expect(tree.nodes.map((n) => n.name)).toEqual(["Familie"]);
    const all = await backend.listNotes({ query: null, folder: null });
    const byTitle = Object.fromEntries(all.map((n) => [n.title, n]));
    expect(byTitle["n-Briefe"].folderId).toBeNull();
    expect(byTitle["n-Antworten"].folderId).toBeNull();
    expect(byTitle["n-Familie"].folderId).toBe(f.familie);
  });

  it("alles oder nichts: unbekannter Ordner ändert nichts", async () => {
    const f = await seed();
    await expect(
      backend.folders.bulkRemove([f.briefe, "gibts-nicht"], true),
    ).rejects.toThrow();
    const tree = await backend.folders.list();
    expect(tree.nodes.length).toBe(3);
    const all = await backend.listNotes({ query: null, folder: null });
    expect(all.length).toBe(4);
  });

  it("leere Auswahl: No-op", async () => {
    const result = await backend.folders.bulkRemove([], true);
    expect(result).toEqual({
      movedNotes: 0,
      subfolderNotes: 0,
      liftedFolders: 0,
      deletedNotes: 0,
    });
  });
});

describe("Sammel-Verschieben von Ordnern (Zyklus-Check)", () => {
  it("Zyklus wird abgelehnt — mit derselben Meldung wie Rust", async () => {
    const f = await seed();
    // „Familie“ unter ihren eigenen Unterordner „Briefe“:
    await expect(
      backend.folders.bulkMove([f.familie], f.briefe),
    ).rejects.toThrow(
      `Verschieben abgelehnt: Ordner „${f.familie}“ kann nicht unter einen eigenen Unterordner verschoben werden.`,
    );
    // Auch zwei Ebenen tiefer („Antworten“) und unter sich selbst.
    await expect(
      backend.folders.bulkMove([f.familie], f.antworten),
    ).rejects.toThrow();
    await expect(
      backend.folders.bulkMove([f.briefe], f.briefe),
    ).rejects.toThrow();
    // Struktur unverändert: „Familie“ bleibt Wurzel.
    const tree = await backend.folders.list();
    const familie = tree.nodes.find((n) => n.id === f.familie);
    expect(familie?.parentId).toBeNull();
    expect(familie?.depth).toBe(0);
  });

  it("gültiges Verschieben hängt um; None = Wurzel", async () => {
    const f = await seed();
    const neu = await backend.folders.create("Neu");
    await backend.folders.bulkMove([f.briefe], neu.id);
    let tree = await backend.folders.list();
    expect(tree.nodes.find((n) => n.id === f.briefe)?.parentId).toBe(neu.id);
    // Zurück auf die Wurzel.
    await backend.folders.bulkMove([f.briefe], null);
    tree = await backend.folders.list();
    expect(tree.nodes.find((n) => n.id === f.briefe)?.parentId).toBeNull();
  });

  it("unbekannter Ordner oder Ziel: Fehler ohne Änderung", async () => {
    const f = await seed();
    await expect(
      backend.folders.bulkMove(["gibts-nicht"], null),
    ).rejects.toThrow();
    await expect(
      backend.folders.bulkMove([f.briefe], "gibts-nicht"),
    ).rejects.toThrow();
    const tree = await backend.folders.list();
    expect(tree.nodes.find((n) => n.id === f.briefe)?.parentId).toBe(
      f.familie,
    );
  });

  it("leere Auswahl: No-op", async () => {
    await expect(backend.folders.bulkMove([], null)).resolves.toBeUndefined();
  });
});

describe("Sammel-Aktionen für Notizen (atomar)", () => {
  it("bulkMoveNotes: alle oder nichts", async () => {
    const f = await seed();
    const ziel = await backend.folders.create("Ziel");
    const changed = await backend.bulkMoveNotes(
      [f.nFamilie, f.nBriefe],
      ziel.id,
    );
    expect(changed).toBe(2);
    const inZiel = await backend.listNotes({ query: null, folder: ziel.id });
    expect(inZiel.map((n) => n.title).sort()).toEqual(["n-Briefe", "n-Familie"]);
    // Eine unbekannte Notiz → keine Änderung.
    await expect(
      backend.bulkMoveNotes([f.nAntworten, "gibts-nicht"], ziel.id),
    ).rejects.toThrow();
    const nochDa = await backend.listNotes({
      query: null,
      folder: f.antworten,
    });
    expect(nochDa.map((n) => n.title)).toEqual(["n-Antworten"]);
    // Unbekanntes Ziel → Fehler.
    await expect(
      backend.bulkMoveNotes([f.nWurzel], "gibts-nicht"),
    ).rejects.toThrow();
    // Leere Liste: No-op.
    expect(await backend.bulkMoveNotes([], ziel.id)).toBe(0);
  });

  it("bulkCopyNotes: Kopien mit neuer ID, Originale unverändert", async () => {
    const f = await seed();
    const ziel = await backend.folders.create("Kopie-Ziel");
    const copies = await backend.bulkCopyNotes(
      [f.nFamilie, f.nWurzel],
      ziel.id,
    );
    expect(copies.length).toBe(2);
    for (const c of copies) {
      expect(c.id).not.toBe(f.nFamilie);
      expect(c.id).not.toBe(f.nWurzel);
      expect(c.folderId).toBe(ziel.id);
    }
    // Originale liegen unverändert in ihren Ordnern.
    const inZiel = await backend.listNotes({ query: null, folder: ziel.id });
    expect(inZiel.length).toBe(2);
    const alt = await backend.listNotes({ query: null, folder: f.familie });
    expect(alt.map((n) => n.title)).toEqual(["n-Familie"]);
    // Alles oder nichts: unbekannte Notiz → keine Kopien.
    await expect(
      backend.bulkCopyNotes([f.nFamilie, "gibts-nicht"], ziel.id),
    ).rejects.toThrow();
    const nach = await backend.listNotes({ query: null, folder: ziel.id });
    expect(nach.length).toBe(2);
  });

  it("bulkDeleteNotes: alle oder nichts", async () => {
    const f = await seed();
    await expect(
      backend.bulkDeleteNotes([f.nFamilie, "gibts-nicht"]),
    ).rejects.toThrow();
    // Beide sind noch da.
    let all = await backend.listNotes({ query: null, folder: null });
    expect(all.length).toBe(4);
    const removed = await backend.bulkDeleteNotes([f.nFamilie, f.nBriefe]);
    expect(removed).toBe(2);
    all = await backend.listNotes({ query: null, folder: null });
    expect(all.map((n) => n.title).sort()).toEqual(["n-Antworten", "n-Wurzel"]);
    // Leere Liste: No-op.
    expect(await backend.bulkDeleteNotes([])).toBe(0);
  });
});