<script lang="ts">
  /**
   * Formatwahl für den Einzel-Notiz-Export (#18, OpenSpec
   * address-feedback-round-2): Klartext, Markdown, Word (.doc),
   * Rich Text (RTF) oder PDF. Nach der Wahl öffnet der Aufrufer den
   * Speicher-Dialog (Desktop-Pfad oder Android-`content://`-URI).
   * Optik nach docs/mockups (Modal-Klassen, Touch-Ziele mobil).
   */
  import type { NoteExportFormat } from "../lib/api";
  import ActionIcon from "./ActionIcon.svelte";

  let {
    onpick,
    oncancel,
  }: {
    onpick: (format: NoteExportFormat) => void;
    oncancel: () => void;
  } = $props();

  const FORMATS: { id: NoteExportFormat; label: string; hint: string }[] = [
    {
      id: "txt",
      label: "Klartext (.txt)",
      hint: "Reiner Text ohne Formatierung",
    },
    {
      id: "md",
      label: "Markdown (.md)",
      hint: "Mit Schlagwörtern und Auszeichnung",
    },
    {
      id: "doc",
      label: "Word (.doc)",
      hint: "Für Word und kompatible Programme",
    },
    {
      id: "rtf",
      label: "Rich Text (RTF)",
      hint: "Formatierung, z. B. für Apple-Programme",
    },
    {
      id: "pdf",
      label: "PDF (.pdf)",
      hint: "Festformatierter Ausdruck (A4)",
    },
  ];

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape") oncancel();
  }

  function onScrimClick(e: MouseEvent): void {
    // Nur Klick auf den Schleier schließen, nicht auf das Modal.
    if (e.target === e.currentTarget) oncancel();
  }
</script>

<svelte:window onkeydown={onKeydown} />

<!-- Scrim: Klick außerhalb schließt; Tastatur-Dismiss über Escape
     (svelte:window) und den Abbrechen-Knopf — der Scrim ist nur Komfort. -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="modal-scrim" data-testid="export-format-dialog" onclick={onScrimClick}>
  <div
    class="import-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="export-format-title"
  >
    <div class="modal-head">
      <div>
        <div class="modal-title" id="export-format-title">Notiz exportieren</div>
        <div class="modal-sub">Wähle das Format für die Export-Datei.</div>
      </div>
    </div>
    <div class="format-list">
      {#each FORMATS as fmt (fmt.id)}
        <button
          type="button"
          class="format-row"
          data-testid={`export-format-${fmt.id}`}
          onclick={() => onpick(fmt.id)}
        >
          <span class="format-label">{fmt.label}</span>
          <span class="format-hint">{fmt.hint}</span>
        </button>
      {/each}
    </div>
    <div class="modal-foot">
      <!-- Mobile-Polish (5.3): m-swap — Desktop „Abbrechen", Mobil X-Icon. -->
      <button
        type="button"
        class="btn btn-outline m-swap"
        aria-label="Abbrechen"
        data-testid="export-format-cancel"
        onclick={oncancel}
      >
        <ActionIcon name="x" />
        <span class="btn-text">Abbrechen</span>
      </button>
    </div>
  </div>
</div>

<style>
  .modal-scrim {
    position: fixed;
    inset: 0;
    background: rgba(24, 31, 26, 0.46);
    z-index: 80;
    display: grid;
    place-items: center;
    padding: 16px;
  }
  .import-modal {
    width: min(440px, 100%);
    background: var(--panel);
    border-radius: 20px;
    box-shadow: 0 24px 70px rgba(15, 22, 17, 0.28);
    overflow: hidden;
  }
  .modal-head {
    padding: 20px 22px 14px;
    border-bottom: 1px solid var(--line);
  }
  .modal-title {
    font-size: 1.125rem;
    font-weight: 800;
    letter-spacing: -0.02em;
  }
  .modal-sub {
    font-size: 0.75rem;
    color: var(--muted);
    margin-top: 3px;
  }
  .format-list {
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .format-row {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    width: 100%;
    padding: 10px 12px;
    border: 1px solid transparent;
    border-radius: 12px;
    background: transparent;
    color: var(--text);
    text-align: left;
    cursor: pointer;
  }
  .format-row:hover {
    background: var(--panel-2);
    border-color: var(--line);
  }
  .format-label {
    font-size: 0.875rem;
    font-weight: 700;
  }
  .format-hint {
    font-size: 0.75rem;
    color: var(--muted);
  }
  .modal-foot {
    padding: 14px 22px 18px;
    display: flex;
    align-items: center;
    border-top: 1px solid var(--line);
    background: var(--panel-2);
  }
  /* Mobil: große Touch-Ziele (Task #20). */
  @media (max-width: 1023px) {
    .format-row {
      min-height: 44px;
    }
    .modal-foot .btn {
      min-height: 44px;
      padding: 0 14px;
      border-radius: 10px;
      font-size: 0.8125rem;
    }
  }
</style>