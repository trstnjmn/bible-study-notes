/**
 * RichTextEditor (Tasks 7.6/7.10): Inline-Markierung erkannter
 * Bibelstellen (an/aus, Ganz-Wörter-Regel), Klick-Aktivierung und der
 * Tippvorschlag-Chip („Meintest du …?“ — Übernehmen ersetzt bewusst nur
 * die Referenz-Spanne, Ignorieren lässt den Text unverändert).
 *
 * Der Vorschlag-Check ist debounced; ein Settings-Toggle stößt ihn nach
 * dem Mount garantiert neu an (der Editor-View ist dann gesetzt).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { tick } from "svelte";
import { TextSelection } from "prosemirror-state";
import RichTextEditor from "./RichTextEditor.svelte";
import { resetSettings, setSetting } from "../lib/settings.svelte";
import type { DocJSON } from "../lib/richtext";

const platformState = vi.hoisted(() => ({
  kind: "desktop" as "desktop" | "android",
}));

vi.mock("../lib/platform.svelte", () => ({
  platform: () => platformState.kind,
}));

/**
 * Editor-Instanz mitschneiden: jsdom kennt keine echte Tastatureingabe,
 * und der Trigger-Check läuft ausschließlich über den Dispatch-Hook des
 * Editors. Die Test-Subklasse zeichnet die gemountete Instanz auf, damit
 * die Tests Transaktionen (`insertText` am Dokumentende) genau so
 * abschicken können wie ein echter Tastenschlag.
 */
const pmCapture = vi.hoisted(() => ({
  view: null as import("prosemirror-view").EditorView | null,
}));

vi.mock("prosemirror-view", async (importOriginal) => {
  const actual = await importOriginal<typeof import("prosemirror-view")>();
  return {
    ...actual,
    EditorView: class extends actual.EditorView {
      constructor(
        place: ConstructorParameters<typeof actual.EditorView>[0],
        props: ConstructorParameters<typeof actual.EditorView>[1],
      ) {
        super(place, props);
        pmCapture.view = this;
      }
    },
  };
});

/** Simulierter Tipp: Text per Transaktion am Dokumentende einfügen. */
function typeAtEnd(text: string): void {
  const view = pmCapture.view;
  if (!view) throw new Error("Editor-View nicht eingefangen");
  const tr = view.state.tr.setSelection(TextSelection.atEnd(view.state.doc));
  tr.insertText(text);
  view.dispatch(tr);
}

function docWithText(text: string): DocJSON {
  return {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  };
}

function refSpans(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".bible-ref"));
}

/** Wartet, bis der Editor gemountet ist (Werkzeugleiste = sicherster Marker). */
async function waitMounted(): Promise<void> {
  await vi.waitFor(() => expect(screen.getByTestId("editor-toolbar")).toBeTruthy());
}

/** Stößt den debounced Vorschlag-Check nach dem Mount neu an. */
function retriggerSuggestionCheck(): void {
  setSetting("typoSuggestions", false);
  setSetting("typoSuggestions", true);
}

beforeEach(() => {
  resetSettings();
  platformState.kind = "desktop";
});

afterEach(() => {
  cleanup();
});

describe("Werkzeugleiste: Einfügen-Icon (Task 4.3)", () => {
  it("zeigt ein Plus-Icon mit deutschem Label „Bibelstelle einfügen“", async () => {
    render(RichTextEditor, { props: { value: docWithText("Text") } });
    await waitMounted();
    const btn = screen.getByTestId("insert-bible-quote");
    expect(btn.getAttribute("aria-label")).toBe("Bibelstelle einfügen");
    expect(btn.getAttribute("title")).toBe("Bibelstelle einfügen");
    // Plus-Glyphe: zwei orthogonale Linien (kein Buch-Symbol mehr).
    const paths = Array.from(btn.querySelectorAll("svg path")).map((p) =>
      p.getAttribute("d"),
    );
    expect(paths).toContain("M12 5v14M5 12h14");
    expect(btn.textContent).toContain("Bibelstelle einfügen");
  });
});

describe("Tipp-Blase statt Direkt-Picker (Nutzer-Entscheidung Dez 2026)", () => {
  /**
   * Buchname getippt → kleine Blase über dem Wort (kein Direkt-Picker);
   * ihr Knopf öffnet den Picker an der getippten Spanne. Ungültig
   * weitertippen oder Escape lässt die Blase von selbst verschwinden.
   */
  beforeEach(() => {
    pmCapture.view = null;
  });

  it("Beim Tippen eines Buchnamens erscheint die Blase, nicht der Picker", async () => {
    render(RichTextEditor, { props: { value: docWithText("Vergleiche") } });
    await waitMounted();
    typeAtEnd(" Joh");
    await vi.waitFor(() => expect(screen.getByTestId("ref-bubble")).toBeTruthy());
    expect(screen.queryByTestId("ref-picker")).toBeNull();
    // Der Pfeil sitzt auf der Wortmitte (--tail-x aus bubbleStyle) statt
    // starr rechts an der Blase (Nutzer-Feedback Dez 2026).
    expect(
      screen.getByTestId("ref-bubble").getAttribute("style") ?? "",
    ).toContain("--tail-x");
    const btn = screen.getByTestId("ref-bubble-insert");
    expect(btn.textContent).toContain("Bibelstelle hinzufügen");
    // Plus-Glyphe wie der Toolbar-Knopf.
    const paths = Array.from(btn.querySelectorAll("svg path")).map((p) =>
      p.getAttribute("d"),
    );
    expect(paths).toContain("M12 5v14M5 12h14");
  });

  it("Der Blasen-Knopf öffnet den Picker mit der getippten Abfrage", async () => {
    render(RichTextEditor, { props: { value: docWithText("Vergleiche") } });
    await waitMounted();
    typeAtEnd(" Joh");
    await vi.waitFor(() => expect(screen.getByTestId("ref-bubble")).toBeTruthy());
    await fireEvent.click(screen.getByTestId("ref-bubble-insert"));
    expect(screen.queryByTestId("ref-bubble")).toBeNull();
    expect(screen.getByTestId("ref-picker")).toBeTruthy();
    // Abfrage „Joh“ filtert die Buchliste: nur die Johannes-Familie bleibt.
    await vi.waitFor(() =>
      expect(screen.queryByTestId("picker-book-19")).toBeNull(),
    );
    expect(screen.getByTestId("picker-book-43")).toBeTruthy();
  });

  it("Weitertippen auf ein ungültiges Token lässt die Blase von selbst verschwinden", async () => {
    render(RichTextEditor, { props: { value: docWithText("Vergleiche") } });
    await waitMounted();
    typeAtEnd(" Joh");
    await vi.waitFor(() => expect(screen.getByTestId("ref-bubble")).toBeTruthy());
    typeAtEnd("x"); // „Johx“ — kein Büchername beginnt so.
    await vi.waitFor(() => expect(screen.queryByTestId("ref-bubble")).toBeNull());
    expect(screen.queryByTestId("ref-picker")).toBeNull();
  });

  it("Escape lässt die Blase verschwinden; das Token kommt nicht wieder", async () => {
    render(RichTextEditor, { props: { value: docWithText("Vergleiche") } });
    await waitMounted();
    typeAtEnd(" Joh");
    await vi.waitFor(() => expect(screen.getByTestId("ref-bubble")).toBeTruthy());
    // Der Editor lauscht Escape auf `document` (nicht auf `window`).
    await fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("ref-bubble")).toBeNull();
    // Leer-Transaktion: Trigger-Check läuft erneut — das Weggedrückte
    // („Joh“) bleibt wirksam, die Blase schlägt nicht wieder an.
    const view = pmCapture.view;
    if (!view) throw new Error("Editor-View nicht eingefangen");
    view.dispatch(view.state.tr.insertText(""));
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(screen.queryByTestId("ref-bubble")).toBeNull();
  });

  it("Ein fremdes Wort löst keine Blase aus", async () => {
    render(RichTextEditor, { props: { value: docWithText("Gedanke") } });
    await waitMounted();
    typeAtEnd(" Hallo");
    // Deutlich über die 150-ms-Debounce hinaus warten: nichts darf erscheinen.
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(screen.queryByTestId("ref-bubble")).toBeNull();
    expect(screen.queryByTestId("ref-picker")).toBeNull();
  });
});

describe("Inline-Markierung erkannter Bibelstellen (7.6)", () => {
  it("markiert Referenzen und trägt Buch-/Positions-Attribute", async () => {
    render(RichTextEditor, {
      props: { value: docWithText("Vergleiche Psalm 37:10–12 mit Johannes 3,16.") },
    });
    await vi.waitFor(() => expect(refSpans().length).toBe(2));
    const texts = refSpans().map((el) => el.textContent);
    expect(texts).toContain("Psalm 37:10–12");
    expect(texts).toContain("Johannes 3,16");
    const books = refSpans().map((el) => el.getAttribute("data-ref-book"));
    expect(books).toContain("19"); // Psalm
    expect(books).toContain("43"); // Johannes
  });

  it("„Bibelstellen im Text markieren“ aus blendet aus, an blendet ein", async () => {
    render(RichTextEditor, { props: { value: docWithText("Siehe Psalm 23.") } });
    await vi.waitFor(() => expect(refSpans().length).toBe(1));
    setSetting("highlightReferences", false);
    await vi.waitFor(() => expect(refSpans().length).toBe(0));
    setSetting("highlightReferences", true);
    await vi.waitFor(() => expect(refSpans().length).toBe(1));
  });

  it("Ganz-Wörter-Regel: mitten im Wort beginnt keine Markierung", async () => {
    render(RichTextEditor, { props: { value: docWithText("GrenzfallPsalm 37,10") } });
    await waitMounted();
    // Ein Makrotask reicht, damit der Mount-Deko-Lauf abgeschlossen ist.
    await new Promise((r) => setTimeout(r, 50));
    expect(refSpans().length).toBe(0);
  });

  it("Klick auf eine Markierung meldet das Buch und aktiviert sie", async () => {
    const onActivate = vi.fn();
    render(RichTextEditor, {
      props: {
        value: docWithText("Vergleiche Psalm 37:10 mit Johannes 3,16."),
        onReferenceActivate: onActivate,
      },
    });
    await vi.waitFor(() => expect(refSpans().length).toBe(2));
    const psalm = refSpans().find((el) => el.textContent === "Psalm 37:10");
    expect(psalm).toBeTruthy();
    await fireEvent.click(psalm as HTMLElement);
    expect(onActivate).toHaveBeenCalledTimes(1);
    const arg = onActivate.mock.calls[0][0] as { book: number; from: number; to: number };
    expect(arg.book).toBe(19);
    expect(arg.from).toBe(arg.to); // Editor meldet die Startposition.
    await vi.waitFor(() =>
      expect((psalm as HTMLElement).className).toContain("bible-ref-active"),
    );
  });

  it("externe Dokumentänderung baut die Markierungen neu auf (keine veralteten Spans)", async () => {
    const { rerender } = render(RichTextEditor, {
      props: { value: docWithText("Siehe Psalm 23.") },
    });
    await vi.waitFor(() => expect(refSpans().length).toBe(1));
    expect(refSpans()[0].textContent).toBe("Psalm 23");
    // Neuer Inhalt: alte Deko muss verschwinden, neue erscheinen.
    await rerender({ value: docWithText("Siehe Römer 8.") });
    await vi.waitFor(() => expect(refSpans().length).toBe(1));
    expect(refSpans()[0].textContent).toBe("Römer 8");
    expect(refSpans()[0].getAttribute("data-ref-book")).toBe("45");
  });

  it("Klick ohne Markierung meldet nichts", async () => {
    const onActivate = vi.fn();
    const { container } = render(RichTextEditor, {
      props: { value: docWithText("Nur Text."), onReferenceActivate: onActivate },
    });
    await waitMounted();
    const mount = container.querySelector(".editor-mount") as HTMLElement;
    await fireEvent.click(mount);
    expect(onActivate).not.toHaveBeenCalled();
  });
});

describe("Tippvorschlag-Chip (7.10)", () => {
  it("„Johaness 3,16“ ergibt „Meintest du Johannes 3:16?“", async () => {
    render(RichTextEditor, { props: { value: docWithText("Johaness 3,16") } });
    await waitMounted();
    retriggerSuggestionCheck();
    await screen.findByTestId("ref-suggestion");
    expect(screen.getByText("Meintest du Johannes 3:16?")).toBeTruthy();
  });

  it("Übernehmen ersetzt nur die Referenz-Spanne (Kurz-Form „Joh 3:16“)", async () => {
    const onChange = vi.fn();
    render(RichTextEditor, {
      props: { value: docWithText("Johaness 3,16"), onChange },
    });
    await waitMounted();
    retriggerSuggestionCheck();
    await screen.findByTestId("ref-suggestion");
    await fireEvent.click(screen.getByTestId("suggestion-apply"));
    await vi.waitFor(() => {
      const calls = onChange.mock.calls;
      expect(calls.length).toBeGreaterThan(0);
      const json = JSON.stringify(calls.at(-1)?.[0]);
      expect(json).toContain("Joh 3:16");
      expect(json).not.toContain("Johaness");
    });
    // Nach Übernehmen bleibt kein Vorschlag übrig.
    expect(screen.queryByTestId("ref-suggestion")).toBeNull();
  });

  it("Ignorieren lässt den Text unverändert und blendet den Chip aus", async () => {
    const onChange = vi.fn();
    render(RichTextEditor, {
      props: { value: docWithText("Johaness 3,16"), onChange },
    });
    await waitMounted();
    retriggerSuggestionCheck();
    await screen.findByTestId("ref-suggestion");
    await fireEvent.click(screen.getByTestId("suggestion-ignore"));
    expect(screen.queryByTestId("ref-suggestion")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("mit „Tippfehler-Vorschläge“ aus erscheint kein Chip", async () => {
    render(RichTextEditor, { props: { value: docWithText("Johaness 3,16") } });
    await waitMounted();
    retriggerSuggestionCheck();
    setSetting("typoSuggestions", false); // am Ende muss AUS stehen.
    await new Promise((r) => setTimeout(r, 400)); // Debounce abwarten.
    expect(screen.queryByTestId("ref-suggestion")).toBeNull();
  });
});

describe("Cursor bleibt beim Speichern-Rückspiegel stehen (Regression)", () => {
  /**
   * Der Debounced-Autosave spiegelt den gerade getippten Text vom Backend
   * zurück — inhaltlich identisch, aber mit anderer JSON-Schlüsselreihenfolge.
   * Frühere Fassungen haben den Editor-Zustand dadurch neu aufgebaut und den
   * Cursor mitten im Tippen an den Dokumentanfang gesprungen. `applyValue`
   * vergleicht deshalb inhaltlich (kanonische Editor-Form), nicht die rohe
   * JSON-Reihenfolge, und baut den Zustand bei Gleichheit NICHT neu auf.
   */
  it("selbst gleicher Inhalt mit anderer Schlüsselreihenfolge setzt den Cursor nicht zurück", async () => {
    const { rerender } = render(RichTextEditor, {
      props: { value: docWithText("Hallo Welt") },
    });
    await waitMounted();
    const editor = screen.getByTestId("rich-editor");
    // Editor fokussieren und Cursor ans Textende legen (wie beim Tippen).
    editor.focus();
    const textNode = editor.querySelector("p")?.firstChild;
    expect(textNode, "Absetz mit Textknoten").toBeTruthy();
    const range = document.createRange();
    range.setStart(textNode!, "Hallo Welt".length);
    range.setEnd(textNode!, "Hallo Welt".length);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    // An ProseMirror melden, damit die Auswahl in den Zustand wandert.
    document.dispatchEvent(new Event("selectionchange"));
    await new Promise((r) => setTimeout(r, 60));

    // Rückspiegelung: gleicher Inhalt, andere Schlüsselreihenfolge.
    const reordered: DocJSON = {
      content: [{ content: [{ text: "Hallo Welt", type: "text" }], type: "paragraph" }],
      type: "doc",
    };
    await rerender({ value: reordered });
    await new Promise((r) => setTimeout(r, 60));

    // Cursor steht weiter am Textende, nicht am Dokumentanfang.
    const after = window.getSelection();
    expect(after?.anchorNode).toBe(textNode);
    expect(after?.anchorOffset).toBe("Hallo Welt".length);
  });
});

// ---------------------------------------------------------------------------
// Task 4.2: weitere Werkzeugleisten-Bedienungen
// ---------------------------------------------------------------------------

/** Legt die DOM-Auswahl in den ersten Textknoten und meldet sie an PM.
 *  PM übernimmt eine Auswahl nur, wenn der Editor den Fokus hat — daher
 *  zuerst `focus()` (spiegelt den bestehenden Cursor-Regressionstest). */
function setDomSelection(editor: HTMLElement, start: number, end: number): void {
  editor.focus();
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  const textNode = walker.nextNode();
  expect(textNode, "Textknoten im Editor").toBeTruthy();
  const range = document.createRange();
  range.setStart(textNode!, start);
  range.setEnd(textNode!, end);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
}

/** Kurze Pause, damit PM die DOM-Auswahl in den Zustand übernimmt. */
function settle(): Promise<void> {
  return new Promise((r) => setTimeout(r, 60));
}

async function mountEditor(
  text: string,
  onChange = vi.fn(),
): Promise<ReturnType<typeof vi.fn>> {
  render(RichTextEditor, { props: { value: docWithText(text), onChange } });
  await waitMounted();
  return onChange;
}

describe("Werkzeugleiste: Rückgängig/Wiederholen (Task 4.2)", () => {
  it("ohne History sind beide Tasten deaktiviert", async () => {
    await mountEditor("Text");
    expect(screen.getByTestId("btn-undo").getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByTestId("btn-redo").getAttribute("aria-disabled")).toBe("true");
  });

  it("Einrückung ändern, Rückgängig hebt auf, Wiederholen stellt wieder her", async () => {
    const onChange = await mountEditor("Text");
    const editor = screen.getByTestId("rich-editor");
    const para = () => editor.querySelector("p") as HTMLElement;
    setDomSelection(editor, 4, 4);
    await settle();
    await fireEvent.click(screen.getByTestId("btn-indent"));
    expect(para().getAttribute("style") ?? "").toContain("margin-left: 24px");
    expect(screen.getByTestId("btn-undo").getAttribute("aria-disabled")).toBe("false");
    await fireEvent.click(screen.getByTestId("btn-undo"));
    expect(para().getAttribute("style") ?? "").not.toContain("margin-left");
    expect(screen.getByTestId("btn-redo").getAttribute("aria-disabled")).toBe("false");
    await fireEvent.click(screen.getByTestId("btn-redo"));
    expect(para().getAttribute("style") ?? "").toContain("margin-left: 24px");
    expect(onChange).toHaveBeenCalled();
  });
});

describe("Werkzeugleiste: Ausrichtung (Task 4.2)", () => {
  it("zentriert setzt text-align und aria-pressed; links nimmt es zurück", async () => {
    await mountEditor("Text");
    const editor = screen.getByTestId("rich-editor");
    const para = () => editor.querySelector("p") as HTMLElement;
    setDomSelection(editor, 2, 2);
    await settle();
    await fireEvent.click(screen.getByTestId("btn-align-center"));
    expect(para().getAttribute("style") ?? "").toContain("text-align: center");
    expect(screen.getByTestId("btn-align-center").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("btn-align-left").getAttribute("aria-pressed")).toBe("false");
    await fireEvent.click(screen.getByTestId("btn-align-left"));
    expect(para().getAttribute("style") ?? "").not.toContain("text-align");
    expect(screen.getByTestId("btn-align-left").getAttribute("aria-pressed")).toBe("true");
  });
});

describe("Werkzeugleiste: Farbe/Hintergrund/Größe (Task 4.2)", () => {
  it("Textfarbe: Palette öffnet, Swatch setzt den Mark, Standard entfernt ihn", async () => {
    await mountEditor("Farbig");
    const editor = screen.getByTestId("rich-editor");
    setDomSelection(editor, 0, 6);
    await settle();
    await fireEvent.click(screen.getByTestId("btn-text-color"));
    expect(screen.getByTestId("pop-textcolor")).toBeTruthy();
    expect(screen.getByTestId("color-current").textContent).toContain("Standard");
    await fireEvent.click(screen.getByTestId("color-swatch-#ff0000"));
    const span = editor.querySelector("p span") as HTMLElement;
    // jsdom normalisiert Hex im Style-Attribut zu rgb(...); der Mark-Wert
    // selbst bleibt #ff0000 (wird unten über die Palette geprüft).
    expect(span?.getAttribute("style") ?? "").toContain("color: rgb(255, 0, 0)");
    // Erneut öffnen: die aktuelle Farbe wird angezeigt.
    await fireEvent.click(screen.getByTestId("btn-text-color"));
    expect(screen.getByTestId("color-current").textContent).toContain("#ff0000");
    await fireEvent.click(screen.getByTestId("color-clear"));
    expect(editor.querySelector("p span")).toBeNull();
    expect(screen.queryByTestId("pop-textcolor")).toBeNull();
  });

  it("Hintergrundfarbe setzt background-color", async () => {
    await mountEditor("Markiert");
    const editor = screen.getByTestId("rich-editor");
    setDomSelection(editor, 0, 8);
    await settle();
    await fireEvent.click(screen.getByTestId("btn-text-background"));
    await fireEvent.click(screen.getByTestId("color-swatch-#ffff00"));
    const span = editor.querySelector("p span") as HTMLElement;
    expect(span?.getAttribute("style") ?? "").toContain("background-color: rgb(255, 255, 0)");
    expect(screen.queryByTestId("pop-textbackground")).toBeNull();
  });

  it("Schriftgröße 18 px, dann auf Standard zurücksetzen", async () => {
    await mountEditor("Groß");
    const editor = screen.getByTestId("rich-editor");
    setDomSelection(editor, 0, 4);
    await settle();
    await fireEvent.click(screen.getByTestId("btn-text-size"));
    expect(screen.getByTestId("pop-textsize")).toBeTruthy();
    expect(screen.getByTestId("size-current").textContent).toContain("Standard");
    await fireEvent.click(screen.getByTestId("size-swatch-18"));
    const span = editor.querySelector("p span") as HTMLElement;
    expect(span?.getAttribute("style") ?? "").toContain("font-size: 18px");
    await fireEvent.click(screen.getByTestId("btn-text-size"));
    expect(screen.getByTestId("size-current").textContent).toContain("18 px");
    await fireEvent.click(screen.getByTestId("size-clear"));
    expect(editor.querySelector("p span")).toBeNull();
  });

  it("Escape schließt eine offene Palette", async () => {
    await mountEditor("Text");
    const editor = screen.getByTestId("rich-editor");
    setDomSelection(editor, 0, 4);
    await settle();
    await fireEvent.click(screen.getByTestId("btn-text-color"));
    expect(screen.getByTestId("pop-textcolor")).toBeTruthy();
    await fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("pop-textcolor")).toBeNull();
  });
});

describe("Werkzeugleiste: Link (Task 4.2)", () => {
  it("Auswahl wird über das Popover zu einem <a href>", async () => {
    const onChange = await mountEditor("Beispiel");
    const editor = screen.getByTestId("rich-editor");
    setDomSelection(editor, 0, 8);
    await settle();
    await fireEvent.click(screen.getByTestId("btn-link"));
    expect(screen.getByTestId("link-prompt")).toBeTruthy();
    const input = screen.getByTestId("link-href") as HTMLInputElement;
    await fireEvent.input(input, { target: { value: "https://example.org" } });
    await fireEvent.click(screen.getByTestId("link-apply"));
    const a = editor.querySelector("p a") as HTMLElement;
    expect(a?.getAttribute("href")).toBe("https://example.org");
    expect(a?.textContent).toBe("Beispiel");
    expect(screen.queryByTestId("link-prompt")).toBeNull();
    const json = JSON.stringify(onChange.mock.calls.at(-1)?.[0]);
    expect(json).toContain("https://example.org");
  });

  it("Enter im leeren Feld übernimmt den Link (Tastaturpfad)", async () => {
    await mountEditor("Text");
    const editor = screen.getByTestId("rich-editor");
    setDomSelection(editor, 0, 4);
    await settle();
    await fireEvent.click(screen.getByTestId("btn-link"));
    const input = screen.getByTestId("link-href") as HTMLInputElement;
    expect(input.value).toBe("");
    await fireEvent.input(input, { target: { value: "https://a.de" } });
    await fireEvent.keyDown(input, { key: "Enter" });
    const a = editor.querySelector("p a");
    expect(a?.getAttribute("href")).toBe("https://a.de");
    expect(a?.textContent).toBe("Text");
    expect(screen.queryByTestId("link-prompt")).toBeNull();
  });

  it("bestehender Link: Popover zeigt die URL, Entfernen löst ihn", async () => {
    const value: DocJSON = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Link",
              marks: [{ type: "link", attrs: { href: "https://old.de", title: null } }],
            },
          ],
        },
      ],
    };
    render(RichTextEditor, { props: { value } });
    await waitMounted();
    const editor = screen.getByTestId("rich-editor");
    setDomSelection(editor, 0, 4);
    await settle();
    await fireEvent.click(screen.getByTestId("btn-link"));
    const input = screen.getByTestId("link-href") as HTMLInputElement;
    expect(input.value).toBe("https://old.de");
    await fireEvent.click(screen.getByTestId("link-remove"));
    expect(editor.querySelector("p a")).toBeNull();
    expect(screen.queryByTestId("link-prompt")).toBeNull();
  });

  it("leeres Feld: Übernehmen tut nichts, Abbrechen schließt", async () => {
    await mountEditor("Text");
    const editor = screen.getByTestId("rich-editor");
    setDomSelection(editor, 0, 4);
    await settle();
    await fireEvent.click(screen.getByTestId("btn-link"));
    const input = screen.getByTestId("link-href") as HTMLInputElement;
    await fireEvent.input(input, { target: { value: "   " } });
    await fireEvent.click(screen.getByTestId("link-apply"));
    expect(editor.querySelector("p a")).toBeNull();
    expect(screen.getByTestId("link-prompt")).toBeTruthy(); // bleibt offen
    // Mobile-Polish (5.5): m-swap-Vertrag — Desktop „Abbrechen", Mobil X-Icon.
    const cancel = screen.getByTestId("link-cancel");
    expect(cancel.classList.contains("m-swap")).toBe(true);
    expect(cancel.querySelector('svg[data-icon="x"]')).toBeTruthy();
    expect(cancel.querySelector(".btn-text")?.textContent).toBe("Abbrechen");
    expect(cancel.getAttribute("aria-label")).toBe("Abbrechen");
    await fireEvent.click(screen.getByTestId("link-cancel"));
    expect(screen.queryByTestId("link-prompt")).toBeNull();
  });
});
describe("Undo/Redo per Tastenkombination (#24)", () => {
  async function press(editor: HTMLElement, key: string, shift = false): Promise<void> {
    editor.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        ctrlKey: true,
        shiftKey: shift,
        bubbles: true,
        cancelable: true,
      }),
    );
    await tick();
  }

  it("Strg+Z und Strg+Y / Strg+Shift+Z wirken auf Desktop", async () => {
    render(RichTextEditor, { props: { value: docWithText("Erster Satz") } });
    await waitMounted();
    const editor = screen.getByTestId("rich-editor");
    const h1 = screen.getByTestId("fmt-h1");

    await fireEvent.click(h1);
    expect(h1.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("btn-undo").hasAttribute("disabled")).toBe(false);

    await press(editor, "z");
    expect(h1.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("btn-redo").hasAttribute("disabled")).toBe(false);

    await press(editor, "y");
    expect(h1.getAttribute("aria-pressed")).toBe("true");

    await press(editor, "z", true);
    expect(h1.getAttribute("aria-pressed")).toBe("false");
  });

  it("auf Mobile greift die Desktop-Tastenkombination nicht ein", async () => {
    platformState.kind = "android";
    render(RichTextEditor, { props: { value: docWithText("Erster Satz") } });
    await waitMounted();
    const editor = screen.getByTestId("rich-editor");
    const h1 = screen.getByTestId("fmt-h1");

    await fireEvent.click(h1);
    expect(h1.getAttribute("aria-pressed")).toBe("true");
    await press(editor, "z");
    expect(h1.getAttribute("aria-pressed")).toBe("true");
  });
});

// ---------------------------------------------------------------------------
// Task 3.2: Editor-Fokus-Schutz — `inputmode="none"`-Trick (Design Decision 3)
// ---------------------------------------------------------------------------

describe("Editor-Fokus-Schutz: inputmode-Sperre (3.2)", () => {
  /** Viewport-Höhe setzen → simuliert Soft-Tastatur auf/zu (`isKeyboardOpen`). */
  function setViewportHeight(px: number): void {
    Object.defineProperty(window, "innerHeight", {
      value: px,
      configurable: true,
      writable: true,
    });
  }

  beforeEach(() => {
    platformState.kind = "android";
    // Tastatur zu: jsdom screen.height=768, Schwelle 768-120=648, 768 ist nicht darunter.
    setViewportHeight(768);
  });

  it("Toolbar-Tap setzt inputmode=none, Tipp in den Text hebt es auf", async () => {
    render(RichTextEditor, { props: { value: docWithText("Hallo Welt") } });
    await waitMounted();
    const editor = screen.getByTestId("rich-editor");

    // Tap außerhalb des Editor-Texts (Werkzeugleiste) → Sperre.
    await fireEvent.pointerDown(screen.getByTestId("editor-toolbar"));
    expect(editor.getAttribute("inputmode")).toBe("none");

    // Nächster Tipp in den Text → Sperre wieder weg.
    await fireEvent.pointerDown(editor.querySelector("p")!);
    expect(editor.hasAttribute("inputmode")).toBe(false);
  });

  it("Tipp auf eine fertige Bibelstelle hält die Tastatur zu (Sperre)", async () => {
    render(RichTextEditor, {
      props: { value: docWithText("Psalm 37:10 lesen") },
    });
    await vi.waitFor(() => expect(refSpans().length).toBe(1));
    const editor = screen.getByTestId("rich-editor");

    await fireEvent.pointerDown(refSpans()[0]);
    expect(editor.getAttribute("inputmode")).toBe("none");
  });

  it("bei offener Tastatur bleibt das Attribut weg (kein Wettlauf)", async () => {
    // Tastatur offen: Viewport schrumpft deutlich unter die Displayhöhe.
    setViewportHeight(400);
    render(RichTextEditor, { props: { value: docWithText("Hallo Welt") } });
    await waitMounted();
    const editor = screen.getByTestId("rich-editor");

    await fireEvent.pointerDown(screen.getByTestId("editor-toolbar"));
    expect(editor.hasAttribute("inputmode")).toBe(false);
  });

  it("auf Desktop greift die Sperre nicht", async () => {
    platformState.kind = "desktop";
    render(RichTextEditor, { props: { value: docWithText("Hallo Welt") } });
    await waitMounted();
    const editor = screen.getByTestId("rich-editor");

    await fireEvent.pointerDown(screen.getByTestId("editor-toolbar"));
    expect(editor.hasAttribute("inputmode")).toBe(false);
  });
});

describe("Zitat entfernen (Issue #32)", () => {
  it("löscht nur den Zitatblock, Referenz bleibt, Undo stellt das Zitat wieder her", async () => {
    const value: DocJSON = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Ps 37:10 " }],
        },
        {
          type: "bibleQuote",
          attrs: { reference: "Ps 37:10", translation: "NWT", style: "block" },
          content: [
            { type: "paragraph", content: [{ type: "text", text: "Synthetischer Vers." }] },
          ],
        },
        {
          type: "paragraph",
          content: [{ type: "text", text: "Danach" }],
        },
      ],
    };
    render(RichTextEditor, { props: { value } });
    await waitMounted();
    expect(screen.getByTestId("rich-editor").textContent).toContain("Ps 37:10");
    const btn = screen.getByTestId("rich-editor").querySelector("button.quote-remove") as HTMLButtonElement;
    expect(btn).toBeTruthy();
    await fireEvent.click(btn);
    await tick();
    const editor = screen.getByTestId("rich-editor");
    expect(editor.querySelector("blockquote[data-quote-reference]")).toBeNull();
    expect(editor.textContent).toContain("Ps 37:10");
    expect(editor.textContent).toContain("Danach");
    // Undo über die Werkzeugleiste stellt das Zitat wieder her.
    await fireEvent.click(screen.getByTestId("btn-undo"));
    await tick();
    expect(editor.querySelector("blockquote[data-quote-reference]")).toBeTruthy();
    expect(editor.textContent).toContain("Synthetischer Vers.");
  });

  it("normale Blockquotes haben keinen Entfernen-Knopf", async () => {
    render(RichTextEditor, { props: { value: docWithText("Text") } });
    await waitMounted();
    const editor = screen.getByTestId("rich-editor");
    // Zitat per Werkzeugleiste einfügen.
    const quoteBtn = screen.getByTestId("fmt-quote");
    await fireEvent.click(quoteBtn);
    await tick();
    expect(editor.querySelector("blockquote")).toBeTruthy();
    expect(editor.querySelector(".quote-remove")).toBeNull();
  });
});
