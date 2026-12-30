<script lang="ts">
  import { foldersState, createFolder } from "../lib/state.svelte";
  import ActionIcon from "./ActionIcon.svelte";

  /**
   * Ordner-Auswahl (add-note-folders Task 4.2): Baum-Liste mit Eindentückung
   * (geflacht wie im FolderTree), Optionen „Ohne Ordner“ und „Neuer Ordner …“
   * mit Inline-Eingabe. Neue Ordner entstehen UNTER der aktuellen Auswahl
   * (null = Wurzel); Namenskonflikte zeigt die deutsche Backend-Meldung.
   *
   * Wird vom Kontextmenü-Dialog (FolderPickerDialog) und als Sektion in den
   * Import-Dialogen genutzt (Task 5.1) — die Auswahl bleibt deshalb eine
   * bindbare Prop, kein interner Zustand.
   */
  let {
    selected = $bindable<string | null>(null),
  }: { selected?: string | null } = $props();

  let creatingNew = $state(false);
  let newName = $state("");
  let error = $state("");
  let busy = $state(false);
  let nameInput: HTMLInputElement | undefined = $state();

  // Fokus auf die Eingabe, sobald „Neuer Ordner“ geöffnet wird.
  $effect(() => {
    if (creatingNew) nameInput?.focus();
  });

  function choose(id: string | null): void {
    selected = id;
    creatingNew = false;
    error = "";
  }

  function openNew(): void {
    creatingNew = true;
    error = "";
  }

  function cancelNew(): void {
    creatingNew = false;
    newName = "";
    error = "";
  }

  async function submitNew(): Promise<void> {
    const name = newName.trim();
    if (!name || busy) return;
    busy = true;
    error = "";
    try {
      // Parent = aktuelle Auswahl (Wurzel, solange nichts gewählt ist).
      const folder = await createFolder(name, selected);
      selected = folder.id;
      creatingNew = false;
      newName = "";
    } catch (e) {
      error =
        e instanceof Error ? e.message : "Der Ordner konnte nicht angelegt werden.";
    } finally {
      busy = false;
    }
  }

  function onNewKeydown(e: KeyboardEvent): void {
    if (e.key === "Enter") {
      e.preventDefault();
      submitNew();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancelNew();
    }
  }
</script>

<div class="folder-picker" role="listbox" aria-label="Zielordner" data-testid="folder-picker">
  <button
    type="button"
    role="option"
    class={["pick-row", selected === null && "selected"]}
    aria-selected={selected === null}
    onclick={() => choose(null)}
    data-testid="picker-root"
  >
    <svg class="pick-ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 6h16M4 12h16M4 18h10" />
    </svg>
    <span class="pick-name">Ohne Ordner</span>
  </button>

  {#each foldersState.list as folder (folder.id)}
    <button
      type="button"
      role="option"
      class={["pick-row", "pick-folder", selected === folder.id && "selected"]}
      aria-selected={selected === folder.id}
      style:--depth={folder.depth}
      data-depth={folder.depth}
      onclick={() => choose(folder.id)}
      data-testid={`picker-${folder.id}`}
    >
      <svg class="pick-ico" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M3 8V6a2 2 0 0 1 2-2h4.5a2 2 0 0 1 1.4.6L12.4 6H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"
        />
      </svg>
      <span class="pick-name">{folder.name}</span>
      <span class="pick-count">{folder.totalCount}</span>
    </button>
  {/each}

  {#if creatingNew}
    <div class="new-row" data-testid="picker-new-row">
      <input
        type="text"
        class="new-input"
        placeholder="Ordnername"
        aria-label="Name des neuen Ordners"
        bind:this={nameInput}
        bind:value={newName}
        onkeydown={onNewKeydown}
        data-testid="picker-new-name"
      />
      <!-- Mobile-Polish (5.2/5.3): Anlegen→Plus; m-swap — Desktop-Text,
           Mobil Icon; aria-label erhält den Namen bei verstecktem Text. -->
      <button
        type="button"
        class="btn btn-primary btn-sm m-swap"
        aria-label="Anlegen"
        disabled={!newName.trim() || busy}
        onclick={submitNew}
        data-testid="picker-new-confirm"
      >
        <ActionIcon name="plus" />
        <span class="btn-text">Anlegen</span>
      </button>
      <!-- Mobile-Polish (5.3): m-swap — Desktop „Abbrechen", Mobil X-Icon. -->
      <button
        type="button"
        class="btn btn-outline btn-sm m-swap"
        aria-label="Abbrechen"
        onclick={cancelNew}
        data-testid="picker-new-cancel"
      >
        <ActionIcon name="x" />
        <span class="btn-text">Abbrechen</span>
      </button>
    </div>
    {#if error}
      <p class="pick-error" role="alert" data-testid="picker-error">{error}</p>
    {/if}
  {:else}
    <!-- Mobile-Polish (5.2): m-swap — Desktop zeigt „Neuer Ordner …“,
         `.app-shell.mobile` das Plus-Icon; aria-label trägt den Namen. -->
    <button
      type="button"
      class="new-trigger m-swap"
      aria-label="Neuer Ordner erstellen"
      onclick={openNew}
      data-testid="picker-new"
    >
      <ActionIcon name="plus" />
      <span class="btn-text">Neuer Ordner …</span>
    </button>
  {/if}
</div>

<style>
  .folder-picker {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 240px;
    overflow-y: auto;
    padding: 4px;
  }
  .pick-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 7px 10px;
    border: 1px solid transparent;
    border-radius: 8px;
    background: transparent;
    color: var(--text);
    font-family: inherit;
    font-size: 0.84375rem;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }
  .pick-row:hover {
    background: var(--panel-3);
  }
  .pick-row.selected {
    background: var(--accent-soft);
    color: var(--accent-dark);
    font-weight: 700;
  }
  /* Einrückung pro Baumtiefe (JS-Variable `--depth`); jsdom rechnet calc()
     nicht — Tests prüfen data-depth + diese Quelle (Muster: FolderTree). */
  .pick-folder {
    padding-left: calc(10px + (var(--depth, 0) + 1) * 14px);
  }
  .pick-ico {
    width: 15px;
    height: 15px;
    stroke: currentColor;
    fill: none;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
    flex: none;
  }
  .pick-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pick-count {
    margin-left: auto;
    flex: none;
    min-width: 22px;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--panel-3);
    color: var(--faint);
    font-size: 0.71875rem;
    font-weight: 650;
    text-align: center;
  }
  .pick-row.selected .pick-count {
    background: var(--accent-soft-2);
    color: var(--accent-dark);
  }
  .new-trigger {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 7px 10px;
    border: 1px dashed var(--line-strong);
    border-radius: 8px;
    background: transparent;
    color: var(--muted);
    font-family: inherit;
    font-size: 0.84375rem;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }
  .new-trigger:hover {
    background: var(--panel-3);
    color: var(--text);
  }
  /* ActionIcon im Trigger wie das frühere .pick-ico (15 px). Kind-Komponente
     ohne Scope-Klasse (Svelte 5) → :global nötig. */
  :global(.new-trigger .ico) {
    width: 15px;
    height: 15px;
    stroke-width: 2;
  }
  .new-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 2px;
  }
  .new-input {
    flex: 1;
    min-width: 0;
    padding: 7px 10px;
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    background: var(--panel);
    color: var(--text);
    font-family: inherit;
    font-size: 0.84375rem;
  }
  .new-input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .pick-error {
    margin: 4px 2px 2px;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--danger);
  }
</style>