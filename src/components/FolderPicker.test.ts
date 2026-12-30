/**
 * Ordner-Auswahl (mobile-polish-einschub 5.2): Der „Neuer Ordner …"-Trigger
 * ist ein m-swap-Button — Desktop zeigt den Text, `.app-shell.mobile` das
 * Plus-Icon. `aria-label="Neuer Ordner erstellen"` erhält den Namen, wenn
 * der Text auf Mobil versteckt ist.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import FolderPicker from "./FolderPicker.svelte";
import { backend, foldersState } from "../lib/state.svelte";

beforeEach(async () => {
  await backend.resetAll();
  foldersState.list.splice(0, foldersState.list.length);
  foldersState.rootCount = 0;
});

afterEach(cleanup);

describe("m-swap-Vertrag (mobile-polish-einschub 5.2)", () => {
  it("Neuer-Ordner-Trigger trägt m-swap, Plus-Icon, Text und aria-label", () => {
    render(FolderPicker);
    const btn = screen.getByTestId("picker-new");
    expect(btn.classList.contains("m-swap")).toBe(true);
    expect(btn.querySelector('svg[data-icon="plus"]')).toBeTruthy();
    expect(btn.querySelector(".btn-text")?.textContent).toBe("Neuer Ordner …");
    expect(btn.getAttribute("aria-label")).toBe("Neuer Ordner erstellen");
  });

  it("Neue-Ordner-Zeile: Anlegen (Plus) und Abbrechen (X) sind m-swap", async () => {
    render(FolderPicker);
    await fireEvent.click(screen.getByTestId("picker-new"));
    await screen.findByTestId("picker-new-row");
    const confirm = screen.getByTestId("picker-new-confirm");
    expect(confirm.classList.contains("m-swap")).toBe(true);
    expect(confirm.querySelector('svg[data-icon="plus"]')).toBeTruthy();
    expect(confirm.querySelector(".btn-text")?.textContent).toBe("Anlegen");
    expect(confirm.getAttribute("aria-label")).toBe("Anlegen");
    const cancel = screen.getByTestId("picker-new-cancel");
    expect(cancel.classList.contains("m-swap")).toBe(true);
    expect(cancel.querySelector('svg[data-icon="x"]')).toBeTruthy();
    expect(cancel.querySelector(".btn-text")?.textContent).toBe("Abbrechen");
    expect(cancel.getAttribute("aria-label")).toBe("Abbrechen");
  });
});