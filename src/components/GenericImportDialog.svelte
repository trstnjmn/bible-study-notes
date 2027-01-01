<script lang="ts">
  /**
   * Generischer Datei-Import-Dialog (Task 6.2/6.3 + Issue #15, OpenSpec
   * content-import): listet die erkannten Inhaltsdokumente mit
   * Kontrollfeld (alle vorausgewählt), editierbarem Notiztitel und einer
   * Tag-Auswahl, die auf alle erzeugten Notizen angewendet wird. „Importieren"
   * legt je ausgewähltem Dokument eine Notiz an (ein Transakt, Formatierung
   * bleibt erhalten); eine RTF-Datei erscheint als ein Dokument. Bei
   * deaktivierter Vorschau-Einstellung zeigt derselbe Dialog die
   * Kompakt-Bestätigung mit der Dokumentanzahl. Abbrechen legt keine Notiz an.
   */
  import {
    importFlow,
    closeImportDialog,
    confirmGenericImport,
    setSingleNote,
  } from "../lib/importFlow.svelte";
  import { tagsState } from "../lib/state.svelte";
  import FolderPickerDialog from "./FolderPickerDialog.svelte";

  let primaryBtn = $state<HTMLButtonElement>();

  const open = $derived(
    importFlow.dialog === "generic-preview" || importFlow.dialog === "generic-confirm",
  );
  const compact = $derived(importFlow.dialog === "generic-confirm");
  const preview = $derived(importFlow.genericPreview);

  const selectedCount = $derived(
    importFlow.genericDocs.filter((d) => d.checked).length,
  );
  const totalDocs = $derived(preview?.docCount ?? 0);
  const docWord = $derived(totalDocs === 1 ? "Dokument" : "Dokumente");

  $effect(() => {
    if (open) primaryBtn?.focus();
  });

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape" && !importFlow.busy) closeImportDialog();
  }

  function onScrimClick(e: MouseEvent): void {
    if (e.target === e.currentTarget && !importFlow.busy) closeImportDialog();
  }

  function toggleDoc(docId: number, checked: boolean): void {
    const row = importFlow.genericDocs.find((d) => d.docId === docId);
    if (row) row.checked = checked;
  }

  function setDocTitle(docId: number, title: string): void {
    const row = importFlow.genericDocs.find((d) => d.docId === docId);
    if (row) row.title = title;
  }

  function toggleTag(tagId: string): void {
    const current = importFlow.genericTagIds;
    const idx = current.indexOf(tagId);
    if (idx >= 0) current.splice(idx, 1);
    else current.push(tagId);
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if preview && open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="modal-scrim" data-testid="generic-dialog" onclick={onScrimClick}>
    <div
      class="import-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="generic-dialog-title"
    >
      <div class="modal-head">
        <div class="modal-icon" aria-hidden="true">
          <svg class="ico" viewBox="0 0 24 24">
            <path d="M4 5a2 2 0 0 1 2-2h5v18H6a2 2 0 0 1-2-2V5Z" />
            <path d="M20 5a2 2 0 0 0-2-2h-5v18h5a2 2 0 0 0 2-2V5Z" />
          </svg>
        </div>
        <div>
          <div class="modal-title" id="generic-dialog-title">Datei-Import</div>
          <div class="modal-sub">
            {#if compact}
              Bitte bestätigen, bevor die Notizen angelegt werden.
            {:else}
              {totalDocs} {docWord} erkannt — wähle aus, was importiert
              werden soll, und optional eine Kategorie.
            {/if}
          </div>
        </div>
      </div>

      <div class="modal-body">
        {#if compact}
          <!-- Kompakt-Bestätigung (Vorschau aus): Dateityp + Anzahl. -->
          <p class="compact-summary" data-testid="generic-compact-summary">
            Datei · {totalDocs} {docWord}
          </p>
        {:else}
          <div class="doc-list" data-testid="generic-doc-list">
            {#each importFlow.genericDocs as doc (doc.docId)}
              <div class="doc-row" data-testid={`generic-doc-row-${doc.docId}`}>
                <input
                  type="checkbox"
                  class="doc-check"
                  data-testid={`generic-doc-check-${doc.docId}`}
                  checked={doc.checked}
                  aria-label={`Dokument ${doc.docId} importieren`}
                  onchange={(e) =>
                    toggleDoc(
                      doc.docId,
                      (e.currentTarget as HTMLInputElement).checked,
                    )}
                />
                {#if importFlow.singleNote}
                  <!-- Gesamtnotiz-Modus (Issue #17): je Dokument nur die
                       Erkennung als Hinweis, ein Titel zählt (unten). -->
                  <span
                    class="doc-title-static"
                    data-testid={`generic-doc-label-${doc.docId}`}
                  >
                    {doc.title}
                  </span>
                {:else}
                  <input
                    type="text"
                    class="doc-title"
                    data-testid={`generic-doc-title-${doc.docId}`}
                    value={doc.title}
                    aria-label={`Notiztitel für Dokument ${doc.docId}`}
                    oninput={(e) =>
                      setDocTitle(
                        doc.docId,
                        (e.currentTarget as HTMLInputElement).value,
                      )}
                  />
                {/if}
              </div>
            {/each}
          </div>
          <p class="selected-count" data-testid="generic-selected-count">
            {selectedCount} von {totalDocs} {docWord} ausgewählt
          </p>

          <!-- Tag-/Kategorie-Auswahl (Task 6.3) -->
          <div class="tag-section">
            <div class="tag-headline">
              Kategorie zuweisen <span class="tag-hint">(optional)</span>
            </div>
            {#if tagsState.list.length === 0}
              <p class="tag-empty">Noch keine Kategorien vorhanden.</p>
            {:else}
              <div class="tag-picker" data-testid="generic-tag-picker">
                {#each tagsState.list as tag (tag.id)}
                  <button
                    type="button"
                    class={["tag-pick", importFlow.genericTagIds.includes(tag.id) && "on"]}
                    aria-pressed={importFlow.genericTagIds.includes(tag.id)}
                    data-testid={`generic-tag-${tag.id}`}
                    onclick={() => toggleTag(tag.id)}
                  >
                    {tag.name}
                  </button>
                {/each}
              </div>
            {/if}
          </div>
        {/if}

        <!-- Zielordner (Spec: note-folders Task 5.1): chargenweite Auswahl,
             gilt für alle aus diesem Import erzeugten Notizen. -->
        <FolderPickerDialog section bind:selected={importFlow.importFolderId} />

        <!-- Gesamtnotiz-Option (Issue #17): alle ausgewählten Dokumente zu
             einer Notiz zusammenführen; ein gemeinsamer Titel. -->
        <div class="single-row">
          <label class="single-label">
            <input
              type="checkbox"
              data-testid="generic-single-note"
              checked={importFlow.singleNote}
              onchange={(e) =>
                setSingleNote(
                  (e.currentTarget as HTMLInputElement).checked,
                )}
            />
            Als eine gesamte Notiz hinzufügen
          </label>
          {#if importFlow.singleNote}
            <input
              type="text"
              class="single-title"
              data-testid="generic-single-title"
              value={importFlow.singleNoteTitle}
              aria-label="Titel der gesamten Notiz"
              oninput={(e) =>
                importFlow.singleNoteTitle =
                  (e.currentTarget as HTMLInputElement).value}
            />
          {/if}
        </div>

        {#if importFlow.error}
          <p class="error" data-testid="dialog-error" role="alert">
            {importFlow.error}
          </p>
        {/if}

        {#if importFlow.busy}
          <div
            class="progress"
            data-testid="generic-progress"
            role="progressbar"
            aria-label="Notizen werden angelegt"
          ><i></i></div>
          <p class="busy-text" data-testid="generic-busy-text">Import läuft …</p>
        {/if}
      </div>

      <div class="modal-foot">
        <button
          type="button"
          class="btn btn-outline"
          data-testid="generic-cancel"
          disabled={importFlow.busy}
          onclick={closeImportDialog}
        >
          Abbrechen
        </button>
        <span class="spacer"></span>
        <button
          type="button"
          class="btn btn-primary"
          bind:this={primaryBtn}
          data-testid="generic-import-confirm"
          disabled={importFlow.busy || (!compact && selectedCount === 0)}
          onclick={confirmGenericImport}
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
    gap: 12px;
  }
  .doc-list {
    display: grid;
    gap: 8px;
    max-height: 40vh;
    overflow-y: auto;
  }
  .doc-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--panel-2);
  }
  .doc-check {
    width: 20px;
    height: 20px;
    flex: none;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .doc-title {
    flex: 1;
    min-width: 0;
    min-height: 36px;
    padding: 6px 10px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--panel);
    color: var(--text);
    font-family: inherit;
    font-size: 0.84375rem;
  }
  .doc-title:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .selected-count {
    margin: 0;
    font-size: 0.75rem;
    color: var(--muted);
    text-align: center;
  }
  .single-row {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--panel-3);
  }
  .single-label {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.8125rem;
    color: var(--text);
    cursor: pointer;
  }
  .single-label input {
    flex: none;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .single-title {
    min-height: 36px;
    padding: 6px 10px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--panel);
    color: var(--text);
    font-family: inherit;
    font-size: 0.84375rem;
  }
  .single-title:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .doc-title-static {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted);
    font-size: 0.84375rem;
  }
  .tag-section {
    display: grid;
    gap: 8px;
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