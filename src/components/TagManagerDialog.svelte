<script lang="ts">
  /**
   * Kategorie-Verwaltung (Task 2.1 / GitHub #3): Kategorien anlegen,
   * umbenennen und löschen. In der Technik sind es Tags; die UI nennt sie
   * „Kategorien" (Spec: unify-categories-into-tags). Löschen fragt erst
   * nach und nennt die Anzahl der betroffenen Notizen. Optik nach
   * docs/mockups (Modal-Klassen wie DeleteNoteDialog).
   */
  import {
    tagsState,
    createTag,
    renameTag,
    deleteTag,
    ui,
    setTagManagerOpen,
  } from "../lib/state.svelte";
  import ActionIcon from "./ActionIcon.svelte";

  let newName = $state("");
  let error = $state<string | null>(null);
  let busy = $state(false);
  let renamingId = $state<string | null>(null);
  let renameValue = $state("");
  let confirmDeleteId = $state<string | null>(null);
  let createInput: HTMLInputElement | undefined = $state();

  /** Zähler je Kategorie; Kategorien ohne Notizen zeigen 0. */
  function countFor(id: string): number {
    return tagsState.counts[id] ?? 0;
  }

  /** Germanische Plural-Hilfe für die Lösch-Rückmeldung. */
  function noteWord(count: number): string {
    return count === 1 ? "Notiz" : "Notizen";
  }

  $effect(() => {
    if (ui.tagManagerOpen) {
      // Reset beim Öffnen: kein halbfertiger Umbenennungs-/Löschzustand.
      renamingId = null;
      renameValue = "";
      confirmDeleteId = null;
      error = null;
      createInput?.focus();
    }
  });

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape" && !busy) setTagManagerOpen(false);
  }

  function onScrimClick(e: MouseEvent): void {
    if (e.target === e.currentTarget && !busy) setTagManagerOpen(false);
  }

  async function onCreate(): Promise<void> {
    const name = newName.trim();
    if (!name || busy) return;
    busy = true;
    error = null;
    try {
      await createTag(name);
      newName = "";
      createInput?.focus();
    } catch (e) {
      error = e instanceof Error ? e.message : "Die Kategorie konnte nicht angelegt werden.";
    } finally {
      busy = false;
    }
  }

  function startRename(id: string, name: string): void {
    confirmDeleteId = null;
    renamingId = id;
    renameValue = name;
  }

  function cancelRename(): void {
    renamingId = null;
    renameValue = "";
  }

  async function onSaveRename(id: string): Promise<void> {
    const name = renameValue.trim();
    if (!name || busy) return;
    busy = true;
    error = null;
    try {
      await renameTag(id, name);
      cancelRename();
    } catch (e) {
      error = e instanceof Error ? e.message : "Die Kategorie konnte nicht umbenannt werden.";
    } finally {
      busy = false;
    }
  }

  function askDelete(id: string): void {
    renamingId = null;
    confirmDeleteId = id;
  }

  function cancelDelete(): void {
    confirmDeleteId = null;
  }

  async function confirmDelete(): Promise<void> {
    const id = confirmDeleteId;
    if (!id || busy) return;
    busy = true;
    error = null;
    try {
      await deleteTag(id);
      confirmDeleteId = null;
    } catch (e) {
      error = e instanceof Error ? e.message : "Die Kategorie konnte nicht gelöscht werden.";
    } finally {
      busy = false;
    }
  }

  const deleteTarget = $derived(
    confirmDeleteId
      ? tagsState.list.find((t) => t.id === confirmDeleteId) ?? null
      : null,
  );
</script>

<svelte:window onkeydown={onKeydown} />

{#if ui.tagManagerOpen}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="modal-scrim"
    data-testid="tag-manager-dialog"
    onclick={onScrimClick}
  >
    <div
      class="import-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tag-manager-title"
    >
      <div class="modal-head">
        <div>
          <div class="modal-title" id="tag-manager-title">Kategorien verwalten</div>
          <div class="modal-sub">
            Eigene Kategorien für Notizen — zum Filtern und Ordnen.
          </div>
        </div>
      </div>

      <div class="modal-body">
        {#if confirmDeleteId && deleteTarget}
          <div class="confirm-box" data-testid="tag-delete-confirm">
            <p>
              Kategorie „{deleteTarget.name}“ löschen?
              {#if countFor(deleteTarget.id) > 0}
                {countFor(deleteTarget.id)} {noteWord(countFor(deleteTarget.id))}
                {countFor(deleteTarget.id) === 1 ? "verliert" : "verlieren"} diese Kategorie.
              {:else}
                Keine Notiz ist zugeordnet.
              {/if}
            </p>
            <div class="confirm-actions">
              <!-- Mobile-Polish (5.3): m-swap — Desktop „Abbrechen", Mobil X-Icon. -->
              <button
                type="button"
                class="btn btn-outline m-swap"
                aria-label="Abbrechen"
                data-testid="tag-delete-cancel"
                onclick={cancelDelete}
              >
                <ActionIcon name="x" />
                <span class="btn-text">Abbrechen</span>
              </button>
              <!-- Mobile-Polish (5.2): m-swap — Desktop „Kategorie löschen",
                   Mobil Trash-Icon; aria-label erhält den Namen. -->
              <button
                type="button"
                class="btn btn-danger m-swap"
                aria-label="Kategorie löschen"
                data-testid="tag-delete-confirm-btn"
                onclick={confirmDelete}
              >
                <ActionIcon name="trash" />
                <span class="btn-text">Kategorie löschen</span>
              </button>
            </div>
          </div>
        {/if}

        <form
          class="create-row"
          onsubmit={(e) => {
            e.preventDefault();
            onCreate();
          }}
        >
          <label class="sr-only" for="tag-new-name">Neue Kategorie</label>
          <input
            id="tag-new-name"
            type="text"
            placeholder="Neue Kategorie …"
            maxlength="40"
            bind:value={newName}
            bind:this={createInput}
            data-testid="tag-new-input"
          />
          <!-- Mobile-Polish (5.2): m-swap — Desktop „Anlegen", Mobil Plus-
               Icon; aria-label erhält den Namen bei verstecktem Text. -->
          <button
            type="submit"
            class="btn btn-primary m-swap"
            aria-label="Anlegen"
            data-testid="tag-create"
            disabled={busy || !newName.trim()}
          >
            <ActionIcon name="plus" />
            <span class="btn-text">Anlegen</span>
          </button>
        </form>

        {#if error}
          <p class="tag-error" role="alert" data-testid="tag-manager-error">{error}</p>
        {/if}

        {#if tagsState.list.length === 0}
          <p class="tag-empty" data-testid="tag-manager-empty">
            Noch keine Kategorien angelegt. Lege oben eine Kategorie an.
          </p>
        {:else}
          <ul class="tag-list" data-testid="tag-manager-list">
            {#each tagsState.list as tag (tag.id)}
              <li class="tag-row" data-testid={`tag-row-${tag.id}`}>
                {#if renamingId === tag.id}
                  <form
                    class="rename-row"
                    onsubmit={(e) => {
                      e.preventDefault();
                      onSaveRename(tag.id);
                    }}
                  >
                    <label class="sr-only" for={`tag-rename-${tag.id}`}>Kategorie umbenennen</label>
                    <input
                      id={`tag-rename-${tag.id}`}
                      type="text"
                      maxlength="40"
                      bind:value={renameValue}
                      data-testid={`tag-rename-input-${tag.id}`}
                    />
                    <!-- Mobile-Polish (5.3): m-swap — Desktop-Text, Mobil
                         Icon; aria-label erhält den Namen. -->
                    <button
                      type="submit"
                      class="btn btn-outline btn-sm m-swap"
                      aria-label="Speichern"
                      disabled={busy || !renameValue.trim()}
                      data-testid={`tag-rename-save-${tag.id}`}
                    >
                      <ActionIcon name="save" />
                      <span class="btn-text">Speichern</span>
                    </button>
                    <button
                      type="button"
                      class="btn btn-outline btn-sm m-swap"
                      aria-label="Abbrechen"
                      data-testid={`tag-rename-cancel-${tag.id}`}
                      onclick={cancelRename}
                    >
                      <ActionIcon name="x" />
                      <span class="btn-text">Abbrechen</span>
                    </button>
                  </form>
                {:else}
                  <span class="tag-name">{tag.name}</span>
                  <span class="tag-count" data-testid={`tag-count-${tag.id}`}>
                    {countFor(tag.id)} {noteWord(countFor(tag.id))}
                  </span>
                  <!-- Mobile-Polish (5.2): m-swap — Desktop-Text, Mobil
                       Stift-Icon; aria-label (mit Kategoriename) bleibt. -->
                  <button
                    type="button"
                    class="btn btn-outline btn-sm m-swap"
                    aria-label={`Kategorie „${tag.name}“ umbenennen`}
                    data-testid={`tag-rename-${tag.id}`}
                    onclick={() => startRename(tag.id, tag.name)}
                  >
                    <ActionIcon name="pen" />
                    <span class="btn-text">Umbenennen</span>
                  </button>
                  <!-- Mobile-Polish (5.2): m-swap — Desktop-Text, Mobil
                       Trash-Icon; aria-label (mit Kategoriename) bleibt. -->
                  <button
                    type="button"
                    class="btn btn-outline btn-sm danger-text m-swap"
                    aria-label={`Kategorie „${tag.name}“ löschen`}
                    data-testid={`tag-delete-${tag.id}`}
                    onclick={() => askDelete(tag.id)}
                  >
                    <ActionIcon name="trash" />
                    <span class="btn-text">Löschen</span>
                  </button>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      </div>

      <div class="modal-foot">
        <span class="spacer"></span>
        <!-- Mobile-Polish (5.3): m-swap — Desktop „Fertig", Mobil
             Haken-Icon; aria-label erhält den Namen. -->
        <button
          type="button"
          class="btn btn-primary m-swap"
          aria-label="Fertig"
          data-testid="tag-manager-done"
          onclick={() => setTagManagerOpen(false)}
        >
          <ActionIcon name="check" />
          <span class="btn-text">Fertig</span>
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
    max-height: min(560px, 92vh);
    display: flex;
    flex-direction: column;
    background: var(--panel);
    border-radius: 20px;
    box-shadow: 0 24px 70px rgba(15, 22, 17, 0.28);
    overflow: hidden;
  }
  .modal-head {
    padding: 20px 22px 14px;
    border-bottom: 1px solid var(--line);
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
    padding: 14px 22px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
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
  .create-row {
    display: flex;
    gap: 8px;
  }
  .create-row input,
  .rename-row input {
    flex: 1;
    min-width: 0;
    min-height: 40px;
    padding: 0 12px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--panel-2);
    color: var(--text);
    font: inherit;
    font-size: 0.8125rem;
  }
  .create-row input:focus,
  .rename-row input:focus {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .btn {
    min-height: 40px;
    padding: 0 14px;
    border: 1px solid transparent;
    border-radius: 10px;
    font-family: inherit;
    font-size: 0.8125rem;
    font-weight: 650;
    cursor: pointer;
  }
  .btn-sm {
    min-height: 32px;
    padding: 0 10px;
    font-size: 0.75rem;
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
  .btn-primary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--accent) 88%, #000);
  }
  .btn-outline {
    background: transparent;
    border-color: var(--line-strong);
    color: var(--muted);
  }
  .btn-outline:hover {
    background: var(--panel-3);
    color: var(--text);
  }
  .btn-danger {
    background: var(--danger);
    color: #fff;
  }
  .btn-danger:hover {
    background: color-mix(in srgb, var(--danger) 88%, #000);
  }
  .danger-text {
    color: var(--danger);
  }
  .danger-text:hover {
    color: var(--danger);
  }
  .confirm-box {
    border: 1px solid var(--line-strong);
    border-radius: 12px;
    background: var(--panel-2);
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .confirm-box p {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text);
  }
  .confirm-actions {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
  }
  .tag-error {
    margin: 0;
    font-size: 0.78125rem;
    color: var(--danger);
  }
  .tag-empty {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--faint);
    text-align: center;
    padding: 18px 0;
  }
  .tag-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .tag-row {
    display: flex;
    align-items: center;
    gap: 8px;
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 8px 10px;
    background: var(--panel);
  }
  .tag-name {
    font-size: 0.8125rem;
    font-weight: 700;
    color: var(--text);
  }
  .tag-count {
    margin-left: auto;
    font-size: 0.71875rem;
    font-weight: 650;
    color: var(--faint);
    white-space: nowrap;
  }
  .rename-row {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
    min-width: 0;
  }
  @media (max-width: 1023px) {
    .btn {
      min-height: 44px;
    }
    .btn-sm {
      min-height: 44px;
    }
  }
</style>