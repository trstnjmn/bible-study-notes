<script lang="ts">
  /**
   * Bestätigung vor dem Browser-Übergabe der externen Suche
   * (Task 9.3, OpenSpec external-search; Mockup search-phone-confirm.html).
   *
   * Zeigt den resultierenden Suchbegriff `site:jw.org <markierter Text>`,
   * den Datenschutz-Hinweis (Text wird an Google gesendet, nur der
   * Standardbrowser öffnet, keine jw.org-Inhalte werden gespeichert oder
   * abgerufen) sowie die Option „Immer direkt im Browser öffnen“.
   *
   * Abbrechen lässt die Auswahl unverändert; die eigentliche Übergabe
   * macht der Eltern-Editor über `externalOpenSearch` (Systembrowser).
   */
  import { cleanSelectionText } from "../lib/externalSearch";
  import ActionIcon from "./ActionIcon.svelte";

  let {
    /** Roher markierter Text (wird für die Vorschau bereinigt). */
    text,
    /** Fehlermeldung bei gescheiterter Browser-Übergabe („" = keiner"). */
    error = "",
    /** Übergabe läuft: Buttons deaktivieren (kein Doppel-Öffnen). */
    busy = false,
    onCancel,
    onConfirm,
  }: {
    text: string;
    error?: string;
    busy?: boolean;
    onCancel: () => void;
    onConfirm: (always: boolean) => void;
  } = $props();

  /** „Immer direkt im Browser öffnen" — wird bei Bestätigung persistiert. */
  let alwaysOpen = $state(false);
  let primaryBtn = $state<HTMLButtonElement>();

  /** Bereinigter Suchtext (Trim + Leerzeichen-Zusammenfassung). */
  const cleaned = $derived(cleanSelectionText(text));

  $effect(() => {
    // Der Dialog ist beim Mounten offen: Primäraktion fokussieren.
    primaryBtn?.focus();
  });

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape" && !busy) onCancel();
  }

  function onScrimClick(e: MouseEvent): void {
    if (e.target === e.currentTarget && !busy) onCancel();
  }
</script>

<svelte:window onkeydown={onKeydown} />

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="search-scrim"
  data-testid="external-search-dialog"
  onclick={onScrimClick}
>
  <div
    class="search-sheet"
    role="dialog"
    aria-modal="true"
    aria-labelledby="external-search-title"
  >
    <div class="sheet-grabber" aria-hidden="true"></div>

    <div class="sheet-title-row">
      <div class="title-main">
        <div class="sheet-title" id="external-search-title">Im Browser suchen?</div>
        <div class="sheet-sub">Externe Google-Suche auf www.jw.org</div>
      </div>
      <button
        type="button"
        class="sheet-close"
        aria-label="Schließen"
        disabled={busy}
        onclick={onCancel}
      >
        <svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>

    <div class="search-query-box">
      <span class="search-query-icon" aria-hidden="true">
        <svg class="ico ico-sm" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 5 5" /></svg>
      </span>
      <span class="query-main">
        <span class="search-query-label">Google-Suchbegriff</span>
        <span class="search-query-text" data-testid="external-search-query-text">
          site:jw.org <b>{cleaned}</b>
        </span>
      </span>
      <svg class="ico ico-sm query-out" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
    </div>

    <div class="search-note">
      Die App öffnet dafür deinen <b>Standardbrowser</b>. Der markierte Text wird als
      Suchanfrage an <b>Google</b> gesendet – Inhalte von jw.org werden dabei weder in
      der App gespeichert noch automatisch abgerufen.
    </div>

    <label class="search-confirm-box" data-testid="external-search-always-box">
      <input
        type="checkbox"
        class="search-check-input"
        data-testid="external-search-always"
        bind:checked={alwaysOpen}
        disabled={busy}
      />
      <span class="search-check" aria-hidden="true">
        <svg class="ico ico-sm" viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
      </span>
      <span class="confirm-main">
        <span class="search-confirm-title">Immer direkt im Browser öffnen</span>
        <span class="search-confirm-sub">Nicht mehr nachfragen · jederzeit in den Einstellungen änderbar</span>
      </span>
    </label>

    {#if error}
      <div class="search-error" role="alert" data-testid="external-search-error">
        {error}
      </div>
    {/if}

    <div class="sheet-actions">
      <!-- Mobile-Polish (5.3): m-swap — Desktop „Abbrechen", Mobil X-Icon. -->
      <button
        type="button"
        class="btn btn-outline m-swap"
        aria-label="Abbrechen"
        data-testid="external-search-cancel"
        disabled={busy}
        onclick={onCancel}
      >
        <ActionIcon name="x" />
        <span class="btn-text">Abbrechen</span>
      </button>
      <button
        type="button"
        class="btn btn-primary"
        bind:this={primaryBtn}
        data-testid="external-search-confirm"
        disabled={busy}
        onclick={() => onConfirm(alwaysOpen)}
      >
        <svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
        Im Browser öffnen
      </button>
    </div>
  </div>
</div>

<style>
  /* Scrim + Sheet (Mockup search-phone-confirm: unten auf dem Phone,
     zentrierte Karte ab Desktop-Breite). */
  .search-scrim {
    position: fixed;
    inset: 0;
    background: rgba(25, 32, 27, 0.28);
    z-index: 80;
  }
  .search-sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 81;
    max-width: 480px;
    margin: 0 auto;
    background: var(--panel);
    border-radius: 24px 24px 0 0;
    box-shadow: 0 -14px 40px rgba(25, 32, 27, 0.18);
    padding: 10px 16px 16px;
    max-height: 100%;
    overflow-y: auto;
  }
  @media (min-width: 600px) {
    .search-sheet {
      bottom: auto;
      top: 50%;
      transform: translateY(-50%);
      border-radius: 20px;
      box-shadow: 0 24px 70px rgba(15, 22, 17, 0.28);
      padding: 18px 20px 20px;
    }
    .sheet-grabber {
      display: none;
    }
  }
  .sheet-grabber {
    width: 38px;
    height: 4px;
    border-radius: 99px;
    background: var(--line-strong);
    margin: 0 auto 11px;
  }
  .sheet-title-row {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    margin-bottom: 11px;
  }
  .title-main {
    flex: 1;
    min-width: 0;
  }
  .sheet-title {
    font-size: 1rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--text);
  }
  .sheet-sub {
    font-size: 0.6875rem;
    color: var(--muted);
    margin-top: 1px;
  }
  .sheet-close {
    flex: none;
    width: 30px;
    min-height: 30px;
    border-radius: 9px;
    border: 0;
    background: none;
    color: var(--muted);
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .sheet-close:hover {
    background: var(--panel-2);
    color: var(--text);
  }
  .ico {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .ico-sm {
    width: 15px;
    height: 15px;
  }
  /* Suchbegriff-Box (Mockup .search-query-box). */
  .search-query-box {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 13px;
    border: 1px solid var(--line);
    background: var(--panel-2);
    margin-bottom: 10px;
  }
  .search-query-icon {
    flex: none;
    width: 30px;
    height: 30px;
    border-radius: 9px;
    background: var(--accent-soft);
    color: var(--accent-dark);
    display: grid;
    place-items: center;
  }
  .query-main {
    flex: 1;
    min-width: 0;
    display: block;
  }
  .search-query-label {
    display: block;
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .search-query-text {
    display: block;
    font-size: 0.8125rem;
    font-weight: 650;
    color: var(--text);
    margin-top: 1px;
    overflow-wrap: anywhere;
  }
  .search-query-text b {
    font-weight: 800;
    color: var(--accent-dark);
  }
  .query-out {
    flex: none;
    color: var(--muted);
  }
  .search-note {
    font-size: 0.71875rem;
    line-height: 1.5;
    color: var(--muted);
    margin-bottom: 11px;
  }
  .search-note b {
    color: var(--text);
    font-weight: 700;
  }
  /* „Immer direkt öffnen" (Mockup .search-confirm-box). */
  .search-confirm-box {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 11px;
    border-radius: 13px;
    border: 1px solid var(--line);
    background: var(--panel-2);
    cursor: pointer;
    position: relative;
  }
  .search-check-input {
    position: absolute;
    opacity: 0;
    width: 21px;
    height: 21px;
    margin: 10px 0 0 11px;
    cursor: pointer;
  }
  .search-check {
    flex: none;
    width: 21px;
    height: 21px;
    border-radius: 6px;
    border: 1.5px solid var(--line-strong);
    background: var(--panel);
    display: grid;
    place-items: center;
    color: transparent;
    margin-top: 1px;
  }
  .search-check-input:checked + .search-check {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
  }
  .search-check-input:focus-visible + .search-check {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .confirm-main {
    flex: 1;
    min-width: 0;
    display: block;
  }
  .search-confirm-title {
    display: block;
    font-size: 0.78125rem;
    font-weight: 700;
    color: var(--text);
  }
  .search-confirm-sub {
    display: block;
    font-size: 0.65625rem;
    color: var(--muted);
    margin-top: 1px;
  }
  .search-error {
    margin-top: 10px;
    padding: 9px 11px;
    border-radius: 11px;
    border: 1px solid color-mix(in srgb, var(--danger) 40%, var(--line));
    background: color-mix(in srgb, var(--danger) 10%, var(--panel));
    color: var(--danger);
    font-size: 0.71875rem;
    font-weight: 600;
    line-height: 1.45;
  }
  .sheet-actions {
    display: flex;
    gap: 8px;
    margin-top: 12px;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 15px;
    border-radius: 13px;
    font-weight: 650;
    font-size: 0.8125rem;
    white-space: nowrap;
    border: 0;
    cursor: pointer;
  }
  .btn:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .sheet-actions .btn-outline {
    flex: 0.8;
    border: 1px solid var(--line-strong);
    background: var(--panel);
    color: var(--text);
  }
  .sheet-actions .btn-primary {
    flex: 1.25;
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: var(--accent-shadow);
  }
</style>