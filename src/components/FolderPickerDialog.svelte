<script lang="ts">
  import {
    moveNoteToFolder,
    copyNoteToFolder,
    bulkMoveNotes,
    bulkCopyNotes,
    bulkMoveFolders,
  } from "../lib/state.svelte";
  import FolderPicker from "./FolderPicker.svelte";
  import ActionIcon from "./ActionIcon.svelte";

  /**
   * Ordner-Ziel-Auswahl (add-note-folders Task 4.2/5.1) in drei Formen:
   *
   * - Dialog (Standard): vom Kontextmenü („Verschieben/Kopieren nach …“)
   *   geöffnet; bestätigt mit `moveNoteToFolder`/`copyNoteToFolder`, die
   *   Tree + Zähler aktualisieren sich über die State-Aktionen selbst.
   * - Sammel-Dialog (redesign-note-explorer Task 5.3): mit `ids` (+ `kind`)
   *   öffnet die Action-Bar der Mehrfachauswahl; bestätigt ruft
   *   `bulkMoveNotes`/`bulkCopyNotes`/`bulkMoveFolders` mit allen IDs auf
   *   (eine Transaktion). Ein Zyklus-Ziel lehnt das Backend ab — der Fehler
   *   erscheint im Dialog, der bleibt offen. `onConfirmed` meldet den
   *   Erfolg (Host: Auswahl leeren, bei Verschieben navigieren).
   * - Sektion (`section`): eingebettet in die Confirm-Schritte der
   *   Import-Dialoge (MWB/generisch/Paste) unter der Tag-Auswahl — ohne
   *   Modal-Rahmen und ohne eigene Bestätigung (der Import-Commit trägt
   *   die Auswahl).
   *
   * Die Ziel-Auswahl ist eine bindbare Prop: der Host initialisiert sie
   * (beim Verschieben/Kopieren mit dem aktuellen Ordner der Notiz bzw. der
   * aktiven Ansicht, beim Import mit „Ohne Ordner“).
   */
  let {
    selected = $bindable<string | null>(null),
    noteId,
    noteTitle = "",
    ids,
    kind = "notes",
    mode = "move",
    section = false,
    onDone,
    onConfirmed,
  }: {
    selected?: string | null;
    noteId?: string;
    noteTitle?: string;
    /** Sammel-Ziel (Task 5.3): IDs der gewählten Notizen/Ordner. */
    ids?: string[];
    /** Was die `ids` sind — Ordner können nur verschoben werden. */
    kind?: "notes" | "folders";
    mode?: "move" | "copy";
    section?: boolean;
    onDone?: () => void;
    /** Nur bei Erfolg des Sammel-Laufs (Task 5.3). */
    onConfirmed?: () => void;
  } = $props();

  let busy = $state(false);
  let error = $state("");
  let confirmBtn: HTMLButtonElement | undefined = $state();

  const bulkCount = $derived(ids?.length ?? 0);
  const bulk = $derived(bulkCount > 0);

  const title = $derived(
    bulk
      ? kind === "folders"
        ? `${bulkCount} Ordner verschieben`
        : `${bulkCount} Notizen ${mode === "move" ? "verschieben" : "kopieren"}`
      : mode === "move"
        ? `„${noteTitle}“ verschieben`
        : `„${noteTitle}“ kopieren`,
  );

  const sub = $derived(
    bulk
      ? kind === "folders"
        ? "Alle gewählten Ordner werden unter den Zielordner verschoben."
        : mode === "move"
          ? "Alle gewählten Notizen wandern in den Zielordner."
          : "Jede gewählte Notiz erhält dort eine Kopie; die Originale bleiben unverändert."
      : mode === "move"
        ? "Wähle den Zielordner — inkludiert werden auch Unterordner."
        : "Die Kopie landet im gewählten Ordner; das Original bleibt unverändert.",
  );

  // Fokus auf die Bestätigung, sobald der Dialog öffnet.
  $effect(() => {
    if (!section) confirmBtn?.focus();
  });

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape" && !section) onDone?.();
  }

  function onScrimClick(e: MouseEvent): void {
    // Nur Klick auf den Schleier schließen, nicht auf das Modal.
    if (e.target === e.currentTarget) onDone?.();
  }

  async function confirm(): Promise<void> {
    if (busy) return;
    if (bulk && ids) {
      // Sammel-Lauf (Task 5.3): eine Transaktion über alle IDs; ein Zyklus-
      // Ziel lehnt das Backend ab — Fehler erscheinen im Dialog (er bleibt
      // offen), Erfolg meldet `onConfirmed` an den Host.
      busy = true;
      error = "";
      try {
        if (kind === "folders") await bulkMoveFolders([...ids], selected);
        else if (mode === "move") await bulkMoveNotes([...ids], selected);
        else await bulkCopyNotes([...ids], selected);
        onConfirmed?.();
        onDone?.();
      } catch (e) {
        error =
          e instanceof Error ? e.message : "Die Aktion ist fehlgeschlagen.";
      } finally {
        busy = false;
      }
      return;
    }
    if (!noteId) return;
    busy = true;
    error = "";
    try {
      if (mode === "move") await moveNoteToFolder(noteId, selected);
      else await copyNoteToFolder(noteId, selected);
      onDone?.();
    } catch (e) {
      error =
        e instanceof Error ? e.message : "Die Aktion ist fehlgeschlagen.";
    } finally {
      busy = false;
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if section}
  <!-- Import-Form: Sektion unter der Tag-Auswahl (Task 5.1). -->
  <div class="picker-section" data-testid="folder-picker-section">
    <div class="section-head">
      <span class="section-title">Zielordner</span>
      <span class="section-sub">Gilt für alle Notizen dieses Imports.</span>
    </div>
    <FolderPicker bind:selected />
  </div>
{:else}
  <!-- Scrim: Klick außerhalb schließt; Tastatur-Dismiss über Escape
       (svelte:window) und den Abbrechen-Knopf — der Scrim ist nur Komfort. -->
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="modal-scrim" data-testid="folder-picker-dialog" onclick={onScrimClick}>
    <div
      class="import-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="folder-picker-title"
    >
      <div class="modal-head">
        <div class="modal-icon" aria-hidden="true">
          <svg class="ico" viewBox="0 0 24 24">
            <path
              d="M3 8V6a2 2 0 0 1 2-2h4.5a2 2 0 0 1 1.4.6L12.4 6H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"
            />
          </svg>
        </div>
        <div>
          <div class="modal-title" id="folder-picker-title" data-testid="folder-picker-title">
            {title}
          </div>
          <div class="modal-sub" data-testid="folder-picker-sub">
            {sub}
          </div>
        </div>
      </div>
      <div class="modal-body">
        <FolderPicker bind:selected />
        {#if error}
          <p class="action-error" role="alert" data-testid="folder-picker-error">
            {error}
          </p>
        {/if}
      </div>
      <div class="modal-foot">
        <!-- Mobile-Polish (5.3): m-swap — Desktop „Abbrechen", Mobil X-Icon. -->
        <button
          type="button"
          class="btn btn-outline m-swap"
          aria-label="Abbrechen"
          data-testid="folder-picker-cancel"
          onclick={() => onDone?.()}
        >
          <ActionIcon name="x" />
          <span class="btn-text">Abbrechen</span>
        </button>
        <span class="spacer"></span>
        <!-- Mobile-Polish (5.5): m-swap — Desktop „Verschieben“/„Kopieren“,
             Mobil Pfeil-/Kopier-Icon; Label und aria-label folgen dem Modus. -->
        <button
          type="button"
          class="btn btn-primary m-swap"
          bind:this={confirmBtn}
          disabled={busy}
          aria-label={mode === "move" ? "Verschieben" : "Kopieren"}
          data-testid="folder-picker-confirm"
          onclick={confirm}
        >
          <ActionIcon name={mode === "move" ? "arrow" : "copy"} />
          <span class="btn-text">
            {mode === "move" ? "Verschieben" : "Kopieren"}
          </span>
        </button>
      </div>
    </div>
  </div>
{/if}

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
    display: flex;
    align-items: flex-start;
    gap: 13px;
    border-bottom: 1px solid var(--line);
  }
  .modal-icon {
    width: 42px;
    height: 42px;
    border-radius: 12px;
    background: var(--accent-soft);
    color: var(--accent-dark);
    display: grid;
    place-items: center;
    flex: none;
  }
  .modal-icon .ico {
    width: 21px;
    height: 21px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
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
  .modal-body {
    padding: 14px 18px;
  }
  .action-error {
    margin: 8px 4px 0;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--danger);
  }
  .modal-foot {
    padding: 14px 22px 18px;
    display: flex;
    align-items: center;
    gap: 10px;
    border-top: 1px solid var(--line);
    background: var(--panel-2);
  }
  .modal-foot .spacer {
    flex: 1;
  }
  .btn:hover {
    background: var(--panel-3);
    color: var(--text);
  }
  .btn-primary:hover {
    background: color-mix(in srgb, var(--accent) 88%, #000);
    color: #fff;
  }

  /* Import-Sektion (ohne Modal-Rahmen). */
  .picker-section {
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--panel-2);
    padding: 12px 14px;
  }
  .section-head {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin-bottom: 8px;
  }
  .section-title {
    font-size: 0.84375rem;
    font-weight: 750;
  }
  .section-sub {
    font-size: 0.71875rem;
    color: var(--muted);
  }
  @media (max-width: 1023px) {
    .modal-foot .btn {
      min-height: 44px;
      padding: 0 14px;
      border-radius: 10px;
      font-size: 0.8125rem;
    }
  }
</style>