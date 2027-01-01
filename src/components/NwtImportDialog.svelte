<script lang="ts">
  /**
   * NWT-Import-Dialog (Task 10.3, OpenSpec content-import): zeigt die
   * validierte Vorschau (Metadaten, erkannten Umfang, Ersetzungswarnung)
   * oder — bei deaktivierter Vorschau-Einstellung — die Kompakt-
   * Bestätigung mit Dateityp und Umfang. Geschrieben wird erst nach
   * „Importieren"; „Abbrechen" lässt alle Daten unverändert.
   */
  import {
    importFlow,
    closeImportDialog,
    confirmNwtImport,
    formatCount,
  } from "../lib/importFlow.svelte";
  import ActionIcon from "./ActionIcon.svelte";

  let primaryBtn = $state<HTMLButtonElement>();

  const open = $derived(
    importFlow.dialog === "nwt-preview" || importFlow.dialog === "nwt-confirm",
  );
  const compact = $derived(importFlow.dialog === "nwt-confirm");
  const preview = $derived(importFlow.nwtPreview);

  /** Erkannte Umfangszeile: „66 Bücher · 1.189 Kapitel · 31.078 Verse". */
  const scope = $derived.by(() => {
    const p = preview;
    if (!p) return "";
    return `${formatCount(p.bookCount)} Bücher · ${formatCount(
      p.chapterCount,
    )} Kapitel · ${formatCount(p.verseCount)} Verse`;
  });

  $effect(() => {
    if (open) primaryBtn?.focus();
  });

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape" && !importFlow.busy) closeImportDialog();
  }

  function onScrimClick(e: MouseEvent): void {
    if (e.target === e.currentTarget && !importFlow.busy) closeImportDialog();
  }

  function formatDate(iso: string | null): string {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString("de-DE", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if preview && open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="modal-scrim" data-testid="nwt-dialog" onclick={onScrimClick}>
    <div
      class="import-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nwt-dialog-title"
    >
      <div class="modal-head">
        <div class="modal-icon" aria-hidden="true">
          <svg class="ico" viewBox="0 0 24 24">
            <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" />
            <path d="M4 19a2 2 0 0 1 2-2h13" />
          </svg>
        </div>
        <div>
          <div class="modal-title" id="nwt-dialog-title">NWT-Import</div>
          <div class="modal-sub">
            {#if compact}
              Bitte bestätigen, bevor die Bibel-Datenbank geschrieben wird.
            {:else}
              Prüfung abgeschlossen — bitte vor dem Import bestätigen.
            {/if}
          </div>
        </div>
      </div>

      <div class="modal-body">
        {#if compact}
          <!-- Kompakt-Bestätigung (Vorschau aus): Dateityp + Umfang. -->
          <p class="compact-summary" data-testid="nwt-compact-summary">
            NWT-EPUB · {scope}
          </p>
        {:else}
          <dl class="meta" data-testid="nwt-meta">
            <div class="meta-row">
              <dt>Titel</dt>
              <dd data-testid="nwt-meta-title">{preview.title ?? "unbekannt"}</dd>
            </div>
            <div class="meta-row">
              <dt>Sprache</dt>
              <dd data-testid="nwt-meta-language">
                {preview.language ?? "unbekannt"}
              </dd>
            </div>
            <div class="meta-row">
              <dt>Ausgabe</dt>
              <dd data-testid="nwt-meta-year">{preview.year ?? "unbekannt"}</dd>
            </div>
          </dl>
          <p class="scope" data-testid="nwt-scope">{scope}</p>
        {/if}

        {#if preview.existingBible}
          <p class="warn" data-testid="nwt-replace-warning" role="status">
            Eine vorhandene Bibel-Datenbank wird ersetzt{formatDate(
              preview.existingImportedAt,
            )
              ? ` (zuletzt importiert am ${formatDate(preview.existingImportedAt)})`
              : ""}.
          </p>
        {/if}

        {#if importFlow.error}
          <p class="error" data-testid="dialog-error" role="alert">
            {importFlow.error}
          </p>
        {/if}

        {#if importFlow.busy}
          <!-- Fortschritt während des Commits (Spec: „shows progress"). -->
          <div
            class="progress"
            data-testid="nwt-progress"
            role="progressbar"
            aria-label="Bibel-Datenbank wird importiert"
          ><i></i></div>
          <p class="busy-text" data-testid="nwt-busy-text">Import läuft …</p>
        {/if}
      </div>

      <div class="modal-foot">
        <!-- Mobile-Polish (5.5): m-swap — Desktop „Abbrechen“, Mobil X-Icon. -->
        <button
          type="button"
          class="btn btn-outline m-swap"
          aria-label="Abbrechen"
          data-testid="nwt-cancel"
          disabled={importFlow.busy}
          onclick={closeImportDialog}
        >
          <ActionIcon name="x" />
          <span class="btn-text">Abbrechen</span>
        </button>
        <span class="spacer"></span>
        <button
          type="button"
          class="btn btn-primary"
          bind:this={primaryBtn}
          data-testid="nwt-import-confirm"
          disabled={importFlow.busy}
          onclick={confirmNwtImport}
        >
          Importieren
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
    width: min(480px, 100%);
    max-height: calc(100vh - 32px);
    overflow-y: auto;
    background: var(--panel);
    border-radius: 20px;
    box-shadow: 0 24px 70px rgba(15, 22, 17, 0.28);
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
    padding: 16px 22px;
    display: grid;
    gap: 12px;
  }
  .meta {
    margin: 0;
    display: grid;
    gap: 6px;
  }
  .meta-row {
    display: flex;
    gap: 10px;
    align-items: baseline;
  }
  .meta-row dt {
    flex: none;
    width: 72px;
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--muted);
  }
  .meta-row dd {
    margin: 0;
    font-size: 0.84375rem;
    overflow-wrap: anywhere;
  }
  .scope {
    margin: 0;
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--accent-soft);
    color: var(--accent-dark);
    font-size: 0.875rem;
    font-weight: 750;
    text-align: center;
  }
  .compact-summary {
    margin: 0;
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--accent-soft);
    color: var(--accent-dark);
    font-size: 0.875rem;
    font-weight: 750;
    text-align: center;
  }
  .warn {
    margin: 0;
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--gold);
    border: 1px solid var(--gold-line);
    color: var(--gold-text);
    font-size: 0.78125rem;
    font-weight: 600;
  }
  .error {
    margin: 0;
    padding: 10px 12px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--danger) 12%, var(--panel));
    color: var(--danger);
    font-size: 0.78125rem;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .progress {
    height: 6px;
    border-radius: 999px;
    background: var(--accent-soft-2);
    overflow: hidden;
  }
  .progress i {
    display: block;
    height: 100%;
    width: 40%;
    border-radius: 999px;
    background: var(--accent);
    animation: slide 1.1s ease-in-out infinite;
  }
  @keyframes slide {
    0% {
      transform: translateX(-100%);
    }
    100% {
      transform: translateX(350%);
    }
  }
  .busy-text {
    margin: 0;
    font-size: 0.78125rem;
    color: var(--muted);
    text-align: center;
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
  .btn:disabled {
    opacity: 0.55;
    cursor: default;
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