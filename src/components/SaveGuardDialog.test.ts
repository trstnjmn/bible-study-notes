/**
 * Navigations-Guard (mobile-polish-einschub 5.3): Abbrechen (X) und
 * Speichern (Speicher-Icon) sind m-swap-Knöpfe — Desktop zeigt den Text,
 * `.app-shell.mobile` das Icon. „Verwerfen" ist nicht gemappt und bleibt
 * auf allen Geräten Text. jsdom wendet app.css nicht an; die Swap-Regeln
 * selbst prüft ActionIcon.test (Quellen-Check).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/svelte";
import SaveGuardDialog from "./SaveGuardDialog.svelte";
import { ui } from "../lib/state.svelte";

beforeEach(() => {
  ui.pendingNav = {
    area: "notizen",
    noteId: null,
    newNote: true,
    closeEditor: false,
  };
});

afterEach(() => {
  cleanup();
  ui.pendingNav = null;
});

describe("m-swap-Vertrag (mobile-polish-einschub 5.3)", () => {
  it("Abbrechen trägt m-swap, X-Icon, Text und aria-label", () => {
    render(SaveGuardDialog);
    expect(screen.getByTestId("save-guard")).toBeTruthy();
    const btn = screen.getByTestId("guard-cancel");
    expect(btn.classList.contains("m-swap")).toBe(true);
    expect(btn.querySelector('svg[data-icon="x"]')).toBeTruthy();
    expect(btn.querySelector(".btn-text")?.textContent).toBe("Abbrechen");
    expect(btn.getAttribute("aria-label")).toBe("Abbrechen");
  });

  it("Speichern trägt m-swap, Speicher-Icon, Text und aria-label", () => {
    render(SaveGuardDialog);
    const btn = screen.getByTestId("guard-save");
    expect(btn.classList.contains("m-swap")).toBe(true);
    expect(btn.querySelector('svg[data-icon="save"]')).toBeTruthy();
    expect(btn.querySelector(".btn-text")?.textContent).toBe("Speichern");
    expect(btn.getAttribute("aria-label")).toBe("Speichern");
  });

  it("Verwerfen bleibt Text ohne m-swap und ohne Icon", () => {
    render(SaveGuardDialog);
    const btn = screen.getByTestId("guard-discard");
    expect(btn.classList.contains("m-swap")).toBe(false);
    expect(btn.querySelector("svg")).toBeNull();
    expect(btn.textContent).toBe("Verwerfen");
  });
});