/**
 * Kategorie-Verwaltung (mobile-polish-einschub 5.2): Anlegen (Plus),
 * Umbenennen (Stift), Löschen (Trash) und die Lösch-Bestätigung (Trash)
 * sind m-swap-Buttons — Desktop zeigt den Text, `.app-shell.mobile` das
 * Icon. `aria-label` erhält den accessibility-Namen auf beiden Wegen.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import TagManagerDialog from "./TagManagerDialog.svelte";
import { backend, tagsState, ui } from "../lib/state.svelte";

/** Prüft den m-swap-Vertrag eines Knopfs (Klasse, Icon, Text, aria-label). */
function expectSwap(
  btn: HTMLElement | null,
  icon: string,
  text: string,
  label: string,
): void {
  expect(btn).toBeTruthy();
  expect(btn!.classList.contains("m-swap")).toBe(true);
  expect(btn!.querySelector(`svg[data-icon="${icon}"]`)).toBeTruthy();
  expect(btn!.querySelector(".btn-text")?.textContent).toBe(text);
  expect(btn!.getAttribute("aria-label")).toBe(label);
}

beforeEach(async () => {
  await backend.resetAll();
  ui.tagManagerOpen = true;
  tagsState.list.splice(0, tagsState.list.length);
  tagsState.list.push({ id: "t1", name: "Briefe" });
  tagsState.counts["t1"] = 0;
});

afterEach(() => {
  cleanup();
  ui.tagManagerOpen = false;
  tagsState.list.splice(0, tagsState.list.length);
  delete tagsState.counts["t1"];
});

describe("m-swap-Vertrag (mobile-polish-einschub 5.2)", () => {
  it("Anlegen-Knopf trägt m-swap, Plus-Icon, Text und aria-label", () => {
    render(TagManagerDialog);
    expect(screen.getByTestId("tag-manager-dialog")).toBeTruthy();
    expectSwap(
      screen.getByTestId("tag-create"),
      "plus",
      "Anlegen",
      "Anlegen",
    );
  });

  it("Pro Kategorie: Umbenennen (Stift) und Löschen (Trash)", () => {
    render(TagManagerDialog);
    expectSwap(
      screen.getByTestId("tag-rename-t1"),
      "pen",
      "Umbenennen",
      "Kategorie „Briefe“ umbenennen",
    );
    expectSwap(
      screen.getByTestId("tag-delete-t1"),
      "trash",
      "Löschen",
      "Kategorie „Briefe“ löschen",
    );
  });

  it("Lösch-Bestätigung trägt m-swap, Trash-Icon, Text und aria-label", async () => {
    render(TagManagerDialog);
    await fireEvent.click(screen.getByTestId("tag-delete-t1"));
    expect(screen.getByTestId("tag-delete-confirm")).toBeTruthy();
    expectSwap(
      screen.getByTestId("tag-delete-confirm-btn"),
      "trash",
      "Kategorie löschen",
      "Kategorie löschen",
    );
  });

  it("Fertig-Knopf trägt m-swap, Haken-Icon, Text und aria-label", () => {
    render(TagManagerDialog);
    expectSwap(screen.getByTestId("tag-manager-done"), "check", "Fertig", "Fertig");
  });

  it("Umbenennen-Zeile: Speichern (save) und Abbrechen (x) sind m-swap", async () => {
    render(TagManagerDialog);
    await fireEvent.click(screen.getByTestId("tag-rename-t1"));
    expectSwap(
      screen.getByTestId("tag-rename-save-t1"),
      "save",
      "Speichern",
      "Speichern",
    );
    expectSwap(
      screen.getByTestId("tag-rename-cancel-t1"),
      "x",
      "Abbrechen",
      "Abbrechen",
    );
  });

  it("Lösch-Bestätigung: Abbrechen trägt m-swap, X-Icon, Text und aria-label", async () => {
    render(TagManagerDialog);
    await fireEvent.click(screen.getByTestId("tag-delete-t1"));
    expectSwap(
      screen.getByTestId("tag-delete-cancel"),
      "x",
      "Abbrechen",
      "Abbrechen",
    );
  });
});