<script lang="ts">
  /**
   * Navigations-Guard (Task 6.3): meldet ungespeicherte Änderungen und
   * bietet Speichern/Verwerfen/Abbrechen. Optik nach docs/mockups
   * (common.css: modal-scrim/import-modal/modal-head/modal-foot).
   */
  import { ui, cancelPendingNav, discardPendingNav, savePendingNav } from "../lib/state.svelte";
  import ActionIcon from "./ActionIcon.svelte";

  let primaryBtn = $state<HTMLButtonElement>();

  $effect(() => {
    if (ui.pendingNav) primaryBtn?.focus();
  });

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape" && !ui.savingDraft) cancelPendingNav();
  }

  function onScrimClick(e: MouseEvent): void {
    if (e.target === e.currentTarget && !ui.savingDraft) cancelPendingNav();
  }

  async function onSave(): Promise<void> {
    await savePendingNav(); // Bei Fehler bleibt der Dialog offen.
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if ui.pendingNav}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="modal-scrim" data-testid="save-guard" onclick={onScrimClick}>
    <div
      class="import-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-guard-title"
    >
      <div class="modal-head">
        <div class="modal-icon" aria-hidden="true">
          <svg class="ico" viewBox="0 0 24 24"><path d="M12 9v4m0 4h.01" /><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></svg>
        </div>
        <div>
          <div class="modal-title" id="save-guard-title">Änderungen speichern?</div>
          <div class="modal-sub">
            Diese Notiz enthält ungespeicherte Änderungen.
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <!-- Mobile-Polish (5.3): m-swap — Desktop-Text, Mobil Icon.
             „Verwerfen" bleibt Text (nicht gemappt). -->
        <button
          type="button"
          class="btn btn-outline m-swap"
          aria-label="Abbrechen"
          data-testid="guard-cancel"
          onclick={cancelPendingNav}
        >
          <ActionIcon name="x" />
          <span class="btn-text">Abbrechen</span>
        </button>
        <span class="spacer"></span>
        <button type="button" class="btn btn-danger-ghost" data-testid="guard-discard" onclick={discardPendingNav}>
          Verwerfen
        </button>
        <button
          type="button"
          class="btn btn-primary m-swap"
          aria-label="Speichern"
          bind:this={primaryBtn}
          data-testid="guard-save"
          onclick={onSave}
        >
          <ActionIcon name="save" />
          <span class="btn-text">Speichern</span>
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
  .btn-danger-ghost {
    color: var(--danger);
  }
  .btn-danger-ghost:hover {
    background: color-mix(in srgb, var(--danger) 12%, transparent);
    color: var(--danger);
  }
  .btn-primary {
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: var(--accent-shadow);
  }
  .btn-primary:hover {
    background: var(--accent-dark);
    color: var(--on-accent);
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