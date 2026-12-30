<script lang="ts">
  /**
   * Lösch-Bestätigung (Task 6.2): Notiz erst nach ausdrücklicher
   * Bestätigung entfernen. Optik nach docs/mockups (Modal-Klassen).
   */
  import { ui, notes, cancelDeleteNote, confirmDeleteNote } from "../lib/state.svelte";
  import ActionIcon from "./ActionIcon.svelte";

  let primaryBtn = $state<HTMLButtonElement>();

  const noteTitle = $derived(
    notes.find((n) => n.id === ui.deleteConfirmId)?.title ?? "Diese Notiz",
  );

  $effect(() => {
    if (ui.deleteConfirmId) primaryBtn?.focus();
  });

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape") cancelDeleteNote();
  }

  async function onDelete(): Promise<void> {
    await confirmDeleteNote(); // Bei Fehler bleibt der Dialog offen.
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if ui.deleteConfirmId}
  <div class="modal-scrim" data-testid="delete-dialog">
    <div
      class="import-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-dialog-title"
    >
      <div class="modal-head">
        <div class="modal-icon danger" aria-hidden="true">
          <svg class="ico" viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13" /><path d="M10 11v6M14 11v6" /></svg>
        </div>
        <div>
          <div class="modal-title" id="delete-dialog-title">Notiz löschen?</div>
          <div class="modal-sub" data-testid="delete-dialog-sub">
            „{noteTitle}“ wird endgültig entfernt. Das lässt sich nicht
            rückgängig machen.
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <!-- Mobile-Polish (5.3): m-swap — Desktop „Abbrechen", Mobil X-Icon. -->
        <button
          type="button"
          class="btn btn-outline m-swap"
          aria-label="Abbrechen"
          data-testid="delete-cancel"
          onclick={cancelDeleteNote}
        >
          <ActionIcon name="x" />
          <span class="btn-text">Abbrechen</span>
        </button>
        <span class="spacer"></span>
        <!-- Mobile-Polish (5.2): m-swap — Desktop „Löschen", Mobil Trash-
             Icon; aria-label erhält den Namen bei verstecktem Text. -->
        <button
          type="button"
          class="btn btn-danger m-swap"
          aria-label="Löschen"
          bind:this={primaryBtn}
          data-testid="delete-confirm"
          onclick={onDelete}
        >
          <ActionIcon name="trash" />
          <span class="btn-text">Löschen</span>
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
  .modal-icon.danger {
    background: color-mix(in srgb, var(--danger) 14%, var(--panel));
    color: var(--danger);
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
  .btn-danger {
    background: var(--danger);
    color: #fff;
  }
  .btn-danger:hover {
    background: color-mix(in srgb, var(--danger) 88%, #000);
    color: #fff;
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