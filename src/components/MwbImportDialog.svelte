<script lang="ts">
  /**
   * MWB-Import-Dialog (Task 10.4, OpenSpec content-import): listet die
   * erkannten Wochen mit Kontrollfeld (alle vorausgewählt), einem
   * „Alle auswählen/abwählen"-Schalter (Task 6.1) und editierbarem
   * Notiztitel. „Importieren" legt für jede ausgewählte Woche eine
   * bearbeitbare „Arbeitsheft"-Notiz an (ein Transakt). Bei deaktivierter
   * Vorschau-Einstellung zeigt derselbe Dialog die Kompakt-Bestätigung mit
   * der Wochenanzahl. Abbrechen legt keine Notiz an.
   */
  import {
    importFlow,
    closeImportDialog,
    confirmMwbImport,
    setSingleNote,
    type MwbWeekRow,
  } from "../lib/importFlow.svelte";
  import FolderPickerDialog from "./FolderPickerDialog.svelte";
  import ActionIcon from "./ActionIcon.svelte";

  let primaryBtn = $state<HTMLButtonElement>();

  const open = $derived(
    importFlow.dialog === "mwb-preview" || importFlow.dialog === "mwb-confirm",
  );
  const compact = $derived(importFlow.dialog === "mwb-confirm");
  const preview = $derived(importFlow.mwbPreview);

  /**
   * Bereits importiert (Issue #13): Hinweis am jeweiligen Datum und
   * deaktiviertes Kontrollfeld. Eine Titel-Editierung hebt die Markierung
   * auf — ein neuer Titel ist eine neue Notiz.
   */
  function isExisting(week: MwbWeekRow): boolean {
    return week.exists && week.title.trim() === week.importedTitle;
  }
  const existingCount = $derived(
    importFlow.mwbWeeks.filter(isExisting).length,
  );
  const selectableCount = $derived(
    importFlow.mwbWeeks.length - existingCount,
  );
  const existingHint = $derived(
    existingCount === 1
      ? "1 Woche ist bereits importiert und wird übersprungen."
      : `${existingCount} Wochen sind bereits importiert und werden übersprungen.`,
  );

  const selectedCount = $derived(
    importFlow.mwbWeeks.filter((w) => w.checked).length,
  );
  const totalWeeks = $derived(preview?.weekCount ?? 0);
  const weekWord = $derived(totalWeeks === 1 ? "Woche" : "Wochen");

  $effect(() => {
    if (open) primaryBtn?.focus();
  });

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape" && !importFlow.busy) closeImportDialog();
  }

  function onScrimClick(e: MouseEvent): void {
    if (e.target === e.currentTarget && !importFlow.busy) closeImportDialog();
  }

  function toggleWeek(weekId: number, checked: boolean): void {
    const row = importFlow.mwbWeeks.find((w) => w.weekId === weekId);
    if (!row || isExisting(row)) return;
    row.checked = checked;
  }

  /** Task 6.1: alle wählbaren Wochen auf einmal an-/abwählen; Zähler läuft
   * mit. Bereits importierte Wochen (Issue #13) bleiben abgewählt. */
  const allSelected = $derived(
    selectableCount > 0 && selectedCount === selectableCount,
  );

  function toggleAllWeeks(): void {
    const target = !allSelected;
    for (const week of importFlow.mwbWeeks) {
      if (!isExisting(week)) week.checked = target;
    }
  }

  function setWeekTitle(weekId: number, title: string): void {
    const row = importFlow.mwbWeeks.find((w) => w.weekId === weekId);
    if (row) row.title = title;
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if preview && open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="modal-scrim" data-testid="mwb-dialog" onclick={onScrimClick}>
    <div
      class="import-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mwb-dialog-title"
    >
      <div class="modal-head">
        <div class="modal-icon" aria-hidden="true">
          <svg class="ico" viewBox="0 0 24 24">
            <rect x="4" y="3" width="16" height="18" rx="2" />
            <path d="M8 8h8M8 12h8M8 16h5" />
          </svg>
        </div>
        <div>
          <div class="modal-title" id="mwb-dialog-title">Arbeitsheft-Import</div>
          <div class="modal-sub">
            {#if compact}
              Bitte bestätigen, bevor die Notizen angelegt werden.
            {:else}
              {totalWeeks} {weekWord} erkannt — wähle aus, was importiert
              werden soll.
            {/if}
          </div>
        </div>
      </div>

      <div class="modal-body">
        {#if compact}
          <!-- Kompakt-Bestätigung (Vorschau aus): Dateityp + Anzahl. -->
          <p class="compact-summary" data-testid="mwb-compact-summary">
            Arbeitsheft-EPUB · {selectedCount} {weekWord}
          </p>
        {:else}
          <div class="week-toolbar">
            <!-- Mobile-Polish (5.4): m-swap — Desktop-Text, Mobil
                 Haken-Icon; aria-label folgt dem Zustand. -->
            <button
              type="button"
              class="select-all-btn m-swap"
              data-testid="mwb-toggle-all"
              aria-pressed={allSelected}
              aria-label={allSelected ? "Alle abwählen" : "Alle auswählen"}
              onclick={toggleAllWeeks}
            >
              <ActionIcon name="check" />
              <span class="btn-text">
                {allSelected ? "Alle abwählen" : "Alle auswählen"}
              </span>
            </button>
          </div>
          <div class="week-list" data-testid="mwb-week-list">
            {#each importFlow.mwbWeeks as week (week.weekId)}
              <div class="week-row" data-testid={`mwb-week-row-${week.weekId}`}>
                <input
                  type="checkbox"
                  class="week-check"
                  data-testid={`mwb-week-check-${week.weekId}`}
                  checked={week.checked}
                  disabled={isExisting(week)}
                  aria-label={`Woche ${week.weekId} importieren`}
                  onchange={(e) =>
                    toggleWeek(
                      week.weekId,
                      (e.currentTarget as HTMLInputElement).checked,
                    )}
                />
                {#if importFlow.singleNote}
                  <!-- Gesamtnotiz-Modus (Issue #17): je Woche nur die
                       Erkennung als Hinweis, ein Titel zählt (unten). -->
                  <span
                    class="week-title-static"
                    data-testid={`mwb-week-label-${week.weekId}`}
                  >
                    {week.title}
                  </span>
                {:else}
                  <input
                    type="text"
                    class="week-title"
                    data-testid={`mwb-week-title-${week.weekId}`}
                    value={week.title}
                    aria-label={`Notiztitel für Woche ${week.weekId}`}
                    oninput={(e) =>
                      setWeekTitle(
                        week.weekId,
                        (e.currentTarget as HTMLInputElement).value,
                      )}
                  />
                {/if}
                {#if isExisting(week)}
                  <!-- Issue #13: Hinweis am jeweiligen Datum. -->
                  <span
                    class="week-existing"
                    data-testid={`mwb-week-existing-${week.weekId}`}
                  >
                    Bereits importiert
                  </span>
                {/if}
              </div>
            {/each}
          </div>
          <p class="selected-count" data-testid="mwb-selected-count">
            {selectedCount} von {totalWeeks} {weekWord} ausgewählt
          </p>
        {/if}

        <!-- Zielordner (Spec: note-folders Task 5.1): chargenweite Auswahl,
             gilt für alle aus diesem Import erzeugten Notizen. -->
        <FolderPickerDialog section bind:selected={importFlow.importFolderId} />

        <!-- Gesamtnotiz-Option (Issue #17): alle ausgewählten Wochen zu
             einer Notiz zusammenführen; ein gemeinsamer Titel. -->
        <div class="single-row">
          <label class="single-label">
            <input
              type="checkbox"
              data-testid="mwb-single-note"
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
              data-testid="mwb-single-title"
              value={importFlow.singleNoteTitle}
              aria-label="Titel der gesamten Notiz"
              oninput={(e) =>
                importFlow.singleNoteTitle =
                  (e.currentTarget as HTMLInputElement).value}
            />
          {/if}
        </div>

        {#if existingCount > 0}
          <!-- Issue #13: bereits importierte Wochen werden übersprungen. -->
          <p class="existing-hint" data-testid="mwb-existing-hint" role="status">
            {existingHint}
          </p>
        {/if}

        {#if importFlow.error}
          <p class="error" data-testid="dialog-error" role="alert">
            {importFlow.error}
          </p>
        {/if}

        {#if importFlow.busy}
          <div
            class="progress"
            data-testid="mwb-progress"
            role="progressbar"
            aria-label="Arbeitsheft-Notizen werden angelegt"
          ><i></i></div>
          <p class="busy-text" data-testid="mwb-busy-text">Import läuft …</p>
        {/if}
      </div>

      <div class="modal-foot">
        <!-- Mobile-Polish (5.5): m-swap — Desktop „Abbrechen“, Mobil X-Icon. -->
        <button
          type="button"
          class="btn btn-outline m-swap"
          aria-label="Abbrechen"
          data-testid="mwb-cancel"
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
          data-testid="mwb-import-confirm"
          disabled={importFlow.busy || selectedCount === 0}
          onclick={confirmMwbImport}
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
  .week-toolbar {
    display: flex;
    justify-content: flex-end;
  }
  .select-all-btn {
    /* Mobile-Polish (5.4): m-swap — Icon- und Text-Zustand zentriert. */
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--line-strong);
    background: var(--panel);
    color: var(--muted);
    border-radius: 9px;
    padding: 5px 12px;
    font: inherit;
    font-size: 0.75rem;
    font-weight: 650;
    cursor: pointer;
  }
  .select-all-btn:hover {
    background: var(--panel-3);
    color: var(--text);
  }
  .week-list {
    display: grid;
    gap: 8px;
    max-height: 40vh;
    overflow-y: auto;
  }
  .week-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--panel-2);
  }
  .week-check {
    width: 20px;
    height: 20px;
    flex: none;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .week-title {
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
  .week-title:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .week-existing {
    flex: none;
    padding: 3px 9px;
    border-radius: 999px;
    background: var(--panel-3);
    color: var(--muted);
    font-size: 0.71875rem;
    font-weight: 650;
    white-space: nowrap;
  }
  .existing-hint {
    margin: 0;
    padding: 8px 12px;
    border-radius: 12px;
    background: var(--accent-soft);
    color: var(--accent-dark);
    font-size: 0.78125rem;
    font-weight: 600;
    text-align: center;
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
  .week-title-static {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted);
    font-size: 0.84375rem;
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