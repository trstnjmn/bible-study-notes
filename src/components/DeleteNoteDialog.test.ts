/**
 * Notiz-Lösch-Bestätigung (mobile-polish-einschub 5.2): Der Bestätigungs-
 * Knopf ist ein m-swap-Button — Desktop zeigt den Text „Löschen“,
 * `.app-shell.mobile` das Trash-Icon. `.btn-text` trägt den Text,
 * `aria-label` erhält den accessibility-Namen auf beiden Wegen (jsdom
 * wendet app.css nicht an; die Swap-Regeln selbst prüft ActionIcon.test).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/svelte";
import DeleteNoteDialog from "./DeleteNoteDialog.svelte";
import {
  backend,
  notes,
  refreshNotes,
  requestDeleteNote,
  ui,
} from "../lib/state.svelte";

beforeEach(async () => {
  await backend.resetAll();
  notes.splice(0, notes.length);
  ui.deleteConfirmId = null;
});

afterEach(() => {
  cleanup();
  ui.deleteConfirmId = null;
});

describe("m-swap-Vertrag (mobile-polish-einschub 5.2)", () => {
  it("Löschen-Knopf trägt m-swap, Trash-Icon, Text und aria-label", async () => {
    const n = await backend.createNote({ title: "Synthetisch", bodyText: "t" });
    await refreshNotes();
    requestDeleteNote(n.id);
    render(DeleteNoteDialog);
    expect(screen.getByTestId("delete-dialog")).toBeTruthy();
    const btn = screen.getByTestId("delete-confirm");
    expect(btn.classList.contains("m-swap")).toBe(true);
    expect(btn.querySelector('svg[data-icon="trash"]')).toBeTruthy();
    expect(btn.querySelector(".btn-text")?.textContent).toBe("Löschen");
    expect(btn.getAttribute("aria-label")).toBe("Löschen");
  });

  it("Abbrechen-Knopf trägt m-swap, X-Icon, Text und aria-label", async () => {
    const n = await backend.createNote({ title: "Synthetisch", bodyText: "t" });
    await refreshNotes();
    requestDeleteNote(n.id);
    render(DeleteNoteDialog);
    const btn = screen.getByTestId("delete-cancel");
    expect(btn.classList.contains("m-swap")).toBe(true);
    expect(btn.querySelector('svg[data-icon="x"]')).toBeTruthy();
    expect(btn.querySelector(".btn-text")?.textContent).toBe("Abbrechen");
    expect(btn.getAttribute("aria-label")).toBe("Abbrechen");
  });
});