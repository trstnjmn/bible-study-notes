/**
 * Reine Hinweise bei leerem Import (Issues #22/#34): kein Link/Button auf
 * www.jw.org mehr, nur erklärender Text.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/svelte";
import ImportHint from "./ImportHint.svelte";

afterEach(() => cleanup());

describe("ImportHint (#34)", () => {
  it("zeigt für die NWT einen reinen Erklärungstext ohne Link/Button", () => {
    render(ImportHint, { props: { kind: "bible" } });
    const hint = screen.getByTestId("import-hint-bible");
    expect(hint.textContent).toContain("NWT-EPUB-Datei");
    expect(hint.querySelector("a")).toBeNull();
    expect(hint.querySelector("button")).toBeNull();
    expect(hint.textContent).not.toContain("jw.org");
  });

  it("zeigt für das Arbeitsheft einen reinen Erklärungstext ohne Link/Button", () => {
    render(ImportHint, { props: { kind: "workbook" } });
    const hint = screen.getByTestId("import-hint-workbook");
    expect(hint.textContent).toContain("Arbeitsheft-Notizen");
    expect(hint.querySelector("a")).toBeNull();
    expect(hint.querySelector("button")).toBeNull();
  });
});
