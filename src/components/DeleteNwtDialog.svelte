<script lang="ts">
  /**
   * Bestätigung für „NWT löschen" (Issue #35): löscht nur die Bibel-Datenbank,
   * Notizen/Ordner/Tags/Einstellungen bleiben. Schließt per Escape,
   * Abbrechen und Außenklick (außer während des Löschens).
   */
  let {
    open,
    busy = false,
    onCancel,
    onConfirm,
  }: {
    open: boolean;
    busy?: boolean;
    onCancel: () => void;
    onConfirm: () => void | Promise<void>;
  } = $props();

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape" && open && !busy) onCancel();
  }
  function onScrimClick(e: MouseEvent): void {
    if (e.target === e.currentTarget && !busy) onCancel();
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="modal-scrim"
    data-testid="delete-nwt-dialog"
    onclick={onScrimClick}
  >
    <div
      class="import-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-nwt-title"
    >
      <div class="modal-head">
        <div class="modal-icon danger" aria-hidden="true">
          <svg class="ico" viewBox="0 0 24 24">
            <path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13" />
            <path d="M10 11v6M14 11v6" />
          </svg>
        </div>
        <div>
          <div class="modal-title" id="delete-nwt-title">NWT löschen?</div>
          <div class="modal-sub">
            Die importierte Bibel-Datenbank wird von diesem Gerät entfernt.
            Notizen, Ordner, Kategorien und Einstellungen bleiben erhalten.
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button
          type="button"
          class="btn btn-outline m-swap"
          data-testid="delete-nwt-cancel"
          disabled={busy}
          onclick={onCancel}
        >
          <span class="btn-text">Abbrechen</span>
        </button>
        <span class="spacer"></span>
        <button
          type="button"
          class="btn btn-danger m-swap"
          data-testid="delete-nwt-confirm"
          disabled={busy}
          onclick={() => void onConfirm()}
        >
          <span class="btn-text">{busy ? "Löscht …" : "NWT löschen"}</span>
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
    padding: 20px 22px 16px;
    display: flex;
    align-items: flex-start;
    gap: 13px;
  }
  .modal-icon {
    width: 42px;
    height: 42px;
    border-radius: 12px;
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
    line-height: 1.45;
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
