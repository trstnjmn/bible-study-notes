/**
 * Externe Suche (Task-Gruppe 9, OpenSpec external-search): Gating der
 * Toolbar-Aktion (nur bei Opt-in + aktiver Werkzeugleiste + Auswahl),
 * Bereinigung des markierten Texts, Bestätigungsdialog (Abbrechen erhält
 * Auswahl und übergibt nichts), „Immer direkt im Browser öffnen"
 * (persistiert, überspringt künftig die Rückfrage) sowie die Fehlerpfade
 * ohne Datenverlust.
 *
 * Die Browser-Übergabe ist gemockt (`externalOpenSearch`); Rust baut die
 * Google-Such-URL und öffnet den Systembrowser (eigene Rust-Tests in
 * src-tauri/src/external.rs).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import RichTextEditor from "./RichTextEditor.svelte";
import { resetSettings, setBool, settings } from "../lib/settings.svelte";
import { externalOpenSearch } from "../lib/api";
import type { DocJSON } from "../lib/richtext";

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    externalOpenSearch: vi.fn(async () => {}),
  };
});

const mockedOpen = vi.mocked(externalOpenSearch);

const SETTINGS_KEY = "bnotes.settings.v1";

function docWithText(text: string): DocJSON {
  return {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  };
}

/** Wartet, bis der Editor gemountet ist (Werkzeugleiste = Marker). */
async function waitMounted(): Promise<void> {
  await vi.waitFor(() => expect(screen.getByTestId("editor-toolbar")).toBeTruthy());
}

/** Erzeugt eine DOM-Auswahl im Editor und meldet sie an. */
function selectEditorText(from: number, to: number): void {
  const body = screen.getByTestId("rich-editor");
  const textNode = body.querySelector("p")?.firstChild;
  expect(textNode, "Absetz mit Textknoten").toBeTruthy();
  const range = document.createRange();
  range.setStart(textNode!, from);
  range.setEnd(textNode!, to);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
}

/** Aktiviert Opt-in + Werkzeugleiste und mountet den Editor. */
async function mountEditorWithSearch(text: string): Promise<void> {
  setBool("externalSearchEnabled", true);
  render(RichTextEditor, { props: { value: docWithText(text) } });
  await waitMounted();
}

beforeEach(() => {
  resetSettings();
  localStorage.clear();
  mockedOpen.mockReset();
  mockedOpen.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
});

describe("Gating der Toolbar-Aktion (9.2)", () => {
  it("ohne Opt-in zeigt die Werkzeugleiste keine Extern-Aktion", async () => {
    render(RichTextEditor, { props: { value: docWithText("Verlass dich auf Jehova") } });
    await waitMounted();
    selectEditorText(0, 7);
    // Re-Render nach selectionchange ist asynchron.
    await screen.findByTestId("selection-toolbar");
    expect(screen.queryByTestId("sel-external-search")).toBeNull();
  });

  it("Auswahl allein löst weder Dialog noch Übergabe aus", async () => {
    await mountEditorWithSearch("Verlass dich auf Jehova");
    selectEditorText(0, 7);
    const button = await screen.findByTestId("sel-external-search");
    expect(button.textContent).toBe("Auf jw.org suchen");
    // Mehrfaches Markieren ohne Aktivierung: nichts passiert.
    selectEditorText(0, 7);
    expect(screen.queryByTestId("external-search-dialog")).toBeNull();
    expect(mockedOpen).not.toHaveBeenCalled();
  });

  it("ohne Auswahl-Werkzeugleiste gibt es keine Extern-Aktion", async () => {
    setBool("selectionToolbar", false);
    setBool("externalSearchEnabled", true);
    render(RichTextEditor, { props: { value: docWithText("Verlass dich auf Jehova") } });
    await waitMounted();
    selectEditorText(0, 7);
    expect(screen.queryByTestId("selection-toolbar")).toBeNull();
    expect(screen.queryByTestId("sel-external-search")).toBeNull();
    expect(mockedOpen).not.toHaveBeenCalled();
  });
});

describe("Bestätigungsdialog (9.3)", () => {
  it("zeigt Begriffs-Vorschau mit bereinigtem Text und übergibt bereinigt", async () => {
    await mountEditorWithSearch("Verlass   dich  auf Jehova");
    selectEditorText(0, "Verlass   dich  auf Jehova".length);
    await fireEvent.click(await screen.findByTestId("sel-external-search"));

    const dialog = await screen.findByTestId("external-search-dialog");
    expect(dialog).toBeTruthy();
    expect(screen.getByText("Im Browser suchen?")).toBeTruthy();
    expect(screen.getByText("Externe Google-Suche auf www.jw.org")).toBeTruthy();
    // query-text: „site:jw.org " + bereinigter Text im <b>.
    expect(screen.getByTestId("external-search-query-text").textContent).toBe(
      "site:jw.org Verlass dich auf Jehova",
    );
    // Noch keine Übergabe, nur die Rückfrage.
    expect(mockedOpen).not.toHaveBeenCalled();

    await fireEvent.click(screen.getByTestId("external-search-confirm"));
    expect(mockedOpen).toHaveBeenCalledTimes(1);
    expect(mockedOpen).toHaveBeenCalledWith("Verlass dich auf Jehova");
    // Nach Erfolg ist der Dialog zu.
    await vi.waitFor(() =>
      expect(screen.queryByTestId("external-search-dialog")).toBeNull(),
    );
  });

  it("Abbrechen übergibt nichts und erhält die Auswahl", async () => {
    await mountEditorWithSearch("eine Hoffnung");
    selectEditorText(0, "eine Hoffnung".length);
    await fireEvent.click(await screen.findByTestId("sel-external-search"));
    await screen.findByTestId("external-search-dialog");

    // Mobile-Polish (5.3): m-swap — Desktop „Abbrechen", Mobil X-Icon.
    const cancel = screen.getByTestId("external-search-cancel");
    expect(cancel.classList.contains("m-swap")).toBe(true);
    expect(cancel.querySelector('svg[data-icon="x"]')).toBeTruthy();
    expect(cancel.querySelector(".btn-text")?.textContent).toBe("Abbrechen");
    expect(cancel.getAttribute("aria-label")).toBe("Abbrechen");

    await fireEvent.click(screen.getByTestId("external-search-cancel"));
    expect(screen.queryByTestId("external-search-dialog")).toBeNull();
    expect(mockedOpen).not.toHaveBeenCalled();
    // Auswahl-Werkzeugleiste bleibt sichtbar → Markierung besteht.
    expect(screen.getByTestId("selection-toolbar")).toBeTruthy();
  });

  it("Escape bricht ab, ohne die Auswahl zu verlieren", async () => {
    await mountEditorWithSearch("eine Hoffnung");
    selectEditorText(0, "eine Hoffnung".length);
    await fireEvent.click(await screen.findByTestId("sel-external-search"));
    await screen.findByTestId("external-search-dialog");

    await fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("external-search-dialog")).toBeNull();
    expect(screen.getByTestId("selection-toolbar")).toBeTruthy();
    expect(mockedOpen).not.toHaveBeenCalled();
  });

  it("Bestätigen ohne „Immer öffnen“ fragt beim nächsten Mal wieder", async () => {
    await mountEditorWithSearch("eine Hoffnung");
    selectEditorText(0, "eine Hoffnung".length);
    await fireEvent.click(await screen.findByTestId("sel-external-search"));
    await screen.findByTestId("external-search-dialog");
    await fireEvent.click(screen.getByTestId("external-search-confirm"));
    await vi.waitFor(() =>
      expect(screen.queryByTestId("external-search-dialog")).toBeNull(),
    );
    expect(settings.externalSearchDirectOpen).toBe(false);

    // Zweite Aktivierung: erneut die Rückfrage.
    selectEditorText(0, "eine Hoffnung".length);
    await fireEvent.click(await screen.findByTestId("sel-external-search"));
    await screen.findByTestId("external-search-dialog");
    await fireEvent.click(screen.getByTestId("external-search-confirm"));
    await vi.waitFor(() => expect(mockedOpen).toHaveBeenCalledTimes(2));
  });

  it("„Immer direkt im Browser öffnen“ persistiert und überspringt künftig", async () => {
    await mountEditorWithSearch("eine Hoffnung");
    selectEditorText(0, "eine Hoffnung".length);
    await fireEvent.click(await screen.findByTestId("sel-external-search"));
    await screen.findByTestId("external-search-dialog");

    const checkbox = screen.getByTestId("external-search-always") as HTMLInputElement;
    await fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);

    await fireEvent.click(screen.getByTestId("external-search-confirm"));
    await vi.waitFor(() =>
      expect(screen.queryByTestId("external-search-dialog")).toBeNull(),
    );
    expect(mockedOpen).toHaveBeenCalledTimes(1);
    // Einstellung sofort wirksam und persistiert.
    expect(settings.externalSearchDirectOpen).toBe(true);
    const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
    expect(stored.externalSearchDirectOpen).toBe(true);

    // Nächste Aktivierung: ohne Dialog direkt.
    selectEditorText(0, "eine Hoffnung".length);
    await fireEvent.click(screen.getByTestId("sel-external-search"));
    expect(screen.queryByTestId("external-search-dialog")).toBeNull();
    await vi.waitFor(() => expect(mockedOpen).toHaveBeenCalledTimes(2));
  });

  it("Direct-Open aus den Einstellungen öffnet ohne Rückfrage", async () => {
    setBool("externalSearchEnabled", true);
    setBool("externalSearchDirectOpen", true);
    render(RichTextEditor, { props: { value: docWithText("eine Hoffnung") } });
    await waitMounted();
    selectEditorText(0, "eine Hoffnung".length);
    await fireEvent.click(await screen.findByTestId("sel-external-search"));
    expect(screen.queryByTestId("external-search-dialog")).toBeNull();
    await vi.waitFor(() => expect(mockedOpen).toHaveBeenCalledWith("eine Hoffnung"));
  });
});

describe("Fehlerpfad ohne Datenverlust (9.5)", () => {
  const errorText =
    "Der Standardbrowser konnte nicht geöffnet werden: kein Standardbrowser gefunden";

  it("gescheiterte Übergabe zeigt die Fehlermeldung im offenen Dialog", async () => {
    mockedOpen.mockRejectedValue(new Error(errorText));
    await mountEditorWithSearch("eine Hoffnung");
    selectEditorText(0, "eine Hoffnung".length);
    await fireEvent.click(await screen.findByTestId("sel-external-search"));
    await screen.findByTestId("external-search-dialog");

    await fireEvent.click(screen.getByTestId("external-search-confirm"));
    const error = await screen.findByTestId("external-search-error");
    expect(error.textContent).toBe(errorText);
    // Dialog bleibt offen (Erneut-Versuch oder Abbrechen möglich),
    // Auswahl und Notiz bleiben unverändert.
    expect(screen.getByTestId("external-search-dialog")).toBeTruthy();
    expect(screen.getByTestId("selection-toolbar")).toBeTruthy();
    expect(screen.getByTestId("rich-editor").textContent).toContain("eine Hoffnung");

    // Abbrechen räumt den Fehler zustandslos ab.
    await fireEvent.click(screen.getByTestId("external-search-cancel"));
    expect(screen.queryByTestId("external-search-error")).toBeNull();
    expect(screen.getByTestId("selection-toolbar")).toBeTruthy();
  });

  it("gescheitertes Direct-Open zeigt ein Banner, ohne die Notiz zu ändern", async () => {
    mockedOpen.mockRejectedValue(new Error(errorText));
    setBool("externalSearchEnabled", true);
    setBool("externalSearchDirectOpen", true);
    render(RichTextEditor, { props: { value: docWithText("eine Hoffnung") } });
    await waitMounted();
    selectEditorText(0, "eine Hoffnung".length);
    await fireEvent.click(await screen.findByTestId("sel-external-search"));

    const banner = await screen.findByTestId("external-search-banner");
    expect(banner.textContent).toBe(errorText);
    expect(screen.queryByTestId("external-search-dialog")).toBeNull();
    expect(screen.getByTestId("rich-editor").textContent).toBe("eine Hoffnung");
    expect(screen.getByTestId("selection-toolbar")).toBeTruthy();
  });
});