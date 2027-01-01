<script lang="ts">
  /**
   * Text einfügen (Task 10.7, OpenSpec content-import): Fallback für
   * Publicationen ohne EPUB-Import (RTF/JWPUB) und für Kopiertes aus dem
   * Browser. Der Text wird als normale, bearbeitbare Notiz angelegt
   * (`sourceKind: paste`); Absatzumbrüche bleiben als Absätze erhalten.
   * Leerer Inhalt legt keine Notiz an (Spec) — der Bestätigen-Knopf bleibt
   * dann deaktiviert.
   */
  import { importFlow, closeImportDialog, createPastedNote } from "../lib/importFlow.svelte";
  import { tagsState } from "../lib/state.svelte";
  import FolderPickerDialog from "./FolderPickerDialog.svelte";
  import ActionIcon from "./ActionIcon.svelte";

  let text = $state("");
  let confirmBtn = $state<HTMLButtonElement>();
  /** Verhindert Mehrfach-Lesen der Zwischenablage pro offenem Dialog. */
  let clipboardTried = false;

  const open = $derived(importFlow.dialog === "paste");
  const canConfirm = $derived(text.trim().length > 0 && !importFlow.busy);

  $effect(() => {
    if (open) {
      if (!clipboardTried) {
        clipboardTried = true;
        void readClipboard();
      }
      confirmBtn?.focus();
    } else {
      // Frischer Start beim nächsten Öffnen.
      clipboardTried = false;
      text = "";
    }
  });

  /**
   * Lest die Zwischenablage, sofern die Plattform erlaubt. Ohne Berechtigung
   * oder ohne Text bleibt das Feld leer (Spec: „empty paste field").
   */
  async function readClipboard(): Promise<void> {
    try {
      const clipped = await navigator.clipboard?.readText();
      if (clipped && importFlow.dialog === "paste") text = clipped;
    } catch {
      // Ohne Zugriff füllt die Person den Text selbst ein.
    }
  }

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape" && !importFlow.busy) closeImportDialog();
  }

  function onScrimClick(e: MouseEvent): void {
    if (e.target === e.currentTarget && !importFlow.busy) closeImportDialog();
  }

  function toggleTag(tagId: string): void {
    const current = importFlow.pasteTagIds;
    const idx = current.indexOf(tagId);
    if (idx >= 0) current.splice(idx, 1);
    else current.push(tagId);
  }

  async function onCreate(): Promise<void> {
    const ok = await createPastedNote(text, [...importFlow.pasteTagIds]);
    if (!ok) return; // Fehler bleiben im Dialog (Banner), erneuter Versuch möglich.
    text = "";
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="modal-scrim" data-testid="paste-dialog" onclick={onScrimClick}>
    <div
      class="import-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="paste-dialog-title"
    >
      <div class="modal-head">
        <div class="modal-icon" aria-hidden="true">
          <svg class="ico" viewBox="0 0 24 24">
            <rect x="5" y="4" width="14" height="17" rx="2" />
            <path d="M9 4h6v3H9zM9 11h6M9 15h6" />
          </svg>
        </div>
        <div>
          <div class="modal-title" id="paste-dialog-title">Text einfügen</div>
          <div class="modal-sub">
            Unformatierten Text – auch aus RTF/JWPUB – als Notiz anlegen.
          </div>
        </div>
      </div>

      <div class="modal-body">
        <label class="field-label" for="paste-textarea-input">Text</label>
        <textarea
          id="paste-textarea-input"
          class="paste-textarea"
          data-testid="paste-textarea"
          rows="8"
          placeholder="Text hier einfügen (Strg+V) …"
          value={text}
          oninput={(e) => {
            text = (e.currentTarget as HTMLTextAreaElement).value;
          }}
        ></textarea>

        <div class="tag-section" data-testid="paste-tag-section">
          <div class="tag-headline">
            Kategorie zuweisen <span class="tag-hint">(optional)</span>
          </div>
          {#if tagsState.list.length === 0}
            <p class="tag-empty">Noch keine Kategorien vorhanden.</p>
          {:else}
            <div class="tag-picker" data-testid="paste-tag-picker">
              {#each tagsState.list as tag (tag.id)}
                <button
                  type="button"
                  class={["tag-pick", importFlow.pasteTagIds.includes(tag.id) && "on"]}
                  aria-pressed={importFlow.pasteTagIds.includes(tag.id)}
                  data-testid={`paste-tag-${tag.id}`}
                  onclick={() => toggleTag(tag.id)}
                >
                  {tag.name}
                </button>
              {/each}
            </div>
          {/if}
        </div>

        <!-- Zielordner (Spec: note-folders Task 5.1): Die Notiz landet im
             gewählten Ordner; „Ohne Ordner“ ist vorausgewählt. -->
        <FolderPickerDialog section bind:selected={importFlow.importFolderId} />

        <p class="hint" data-testid="paste-hint">
          {#if text.trim()}
            Absatzumbrüche bleiben erhalten; Bibelstellen werden später nach
            den aktuellen Erkennungs-Einstellungen erkannt.
          {:else}
            Leeren Text kann nicht gespeichert werden – Text einfügen und
            dann bestätigen.
          {/if}
        </p>

        {#if importFlow.error}
          <p class="error" data-testid="dialog-error" role="alert">
            {importFlow.error}
          </p>
        {/if}

        {#if importFlow.busy}
          <p class="busy-text" data-testid="paste-busy-text">Notiz wird angelegt …</p>
        {/if}
      </div>

      <div class="modal-foot">
        <!-- Mobile-Polish (5.5): m-swap — Desktop „Abbrechen“, Mobil X-Icon. -->
        <button
          type="button"
          class="btn btn-outline m-swap"
          aria-label="Abbrechen"
          data-testid="paste-cancel"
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
          bind:this={confirmBtn}
          data-testid="paste-confirm"
          disabled={!canConfirm}
          onclick={onCreate}
        >
          Notiz anlegen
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
    width: min(520px, 100%);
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
    gap: 8px;
  }
  .field-label {
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--muted);
  }
  .paste-textarea {
    width: 100%;
    padding: 10px 12px;
    border: 1px solid var(--line-strong);
    border-radius: 12px;
    background: var(--panel-2);
    color: var(--text);
    font-family: inherit;
    font-size: 0.875rem;
    line-height: 1.5;
    resize: vertical;
  }
  .paste-textarea:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .tag-section {
    display: grid;
    gap: 8px;
    margin-top: 6px;
  }
  .tag-headline {
    font-size: 0.8125rem;
    font-weight: 700;
    color: var(--text);
  }
  .tag-hint {
    font-weight: 500;
    color: var(--muted);
  }
  .tag-empty {
    margin: 0;
    font-size: 0.75rem;
    color: var(--muted);
  }
  .tag-picker {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .tag-pick {
    min-height: 36px;
    border: 1px solid var(--line-strong);
    background: var(--panel);
    color: var(--muted);
    border-radius: 999px;
    padding: 6px 14px;
    font: inherit;
    font-size: 0.78125rem;
    font-weight: 650;
    cursor: pointer;
  }
  .tag-pick:hover {
    background: var(--panel-3);
    color: var(--text);
  }
  .tag-pick.on {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent-dark);
  }
  .hint {
    margin: 4px 0 0;
    font-size: 0.75rem;
    color: var(--muted);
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