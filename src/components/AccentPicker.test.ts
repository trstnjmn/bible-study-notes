import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import AccentPicker from "./AccentPicker.svelte";

/**
 * Bedienung des „Eigene Farbe“-Sheets (Task 4.3): Abbrechen verwirft,
 * Übernehmen liefert den Hex-Wert, ungültige Eingaben sperren das Sheet.
 */

afterEach(cleanup);

function renderPicker(
  props: { initial?: string | null } = {},
): { onApply: ReturnType<typeof vi.fn>; onCancel: ReturnType<typeof vi.fn> } {
  const onApply = vi.fn();
  const onCancel = vi.fn();
  render(AccentPicker, { props: { ...props, onApply, onCancel } });
  return { onApply, onCancel };
}

describe("AccentPicker", () => {
  it("Abbrechen verwirft alle Änderungen", async () => {
    const { onApply, onCancel } = renderPicker();
    // Mobile-Polish (5.5): m-swap-Vertrag — Desktop „Abbrechen", Mobil X-Icon.
    const cancel = screen.getByTestId("picker-cancel");
    expect(cancel.classList.contains("m-swap")).toBe(true);
    expect(cancel.querySelector('svg[data-icon="x"]')).toBeTruthy();
    expect(cancel.querySelector(".btn-text")?.textContent).toBe("Abbrechen");
    expect(cancel.getAttribute("aria-label")).toBe("Abbrechen");
    await fireEvent.click(screen.getByTestId("picker-cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onApply).not.toHaveBeenCalled();
  });

  it("Escape schließt das Sheet (onCancel)", async () => {
    const { onApply, onCancel } = renderPicker();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onApply).not.toHaveBeenCalled();
  });

  it("Übernehmen liefert den gewählten Hex-Wert", async () => {
    const { onApply, onCancel } = renderPicker();
    await fireEvent.click(screen.getByTestId("picker-apply"));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0][0]).toBe("#2f7d86"); // Mockup-Standardfarbe
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("ungültiger Hex-Wert wird markiert und übernehmen ist gesperrt", async () => {
    const { onApply } = renderPicker();
    const hex = screen.getByTestId("picker-hex");
    const apply = screen.getByTestId("picker-apply");

    await fireEvent.input(hex, { target: { value: "zzz" } });
    expect(hex.classList.contains("invalid")).toBe(true);
    expect((apply as HTMLButtonElement).disabled).toBe(true);
    await fireEvent.click(apply);
    expect(onApply).not.toHaveBeenCalled();

    // Gültiger Wert hebt die Markierung auf.
    await fireEvent.input(hex, { target: { value: "#9a3f3f" } });
    expect(hex.classList.contains("invalid")).toBe(false);
    expect((apply as HTMLButtonElement).disabled).toBe(false);
    await fireEvent.click(apply);
    expect(onApply).toHaveBeenCalledWith("#9a3f3f");
  });

  it("Palettenpunkt setzt die Farbe sofort ins Hex-Feld", async () => {
    renderPicker();
    await fireEvent.click(screen.getByLabelText("Farbe #9a3f3f wählen"));
    // Svelte schreibt den kontrollierten Wert als Property, nicht Attribut.
    expect(
      (screen.getByTestId("picker-hex") as HTMLInputElement).value,
    ).toBe("#9A3F3F");
  });

  it("initial bestimmt die Startfarbe; ungültig fällt auf den Standard zurück", () => {
    cleanup();
    renderPicker({ initial: "#5d4a86" });
    expect(
      (screen.getByTestId("picker-hex") as HTMLInputElement).value,
    ).toBe("#5D4A86");

    cleanup();
    renderPicker({ initial: "kaputt" });
    expect(
      (screen.getByTestId("picker-hex") as HTMLInputElement).value,
    ).toBe("#2F7D86");
  });

  it("die Live-Vorschau zeigt Hell- und Dunkelpane", () => {
    renderPicker();
    const preview = screen.getByTestId("picker-preview");
    expect(preview.textContent).toContain("Hell");
    expect(preview.textContent).toContain("Dunkel");
  });
});