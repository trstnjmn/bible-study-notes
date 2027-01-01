<script lang="ts">
  /**
   * Ordner-Lösch-Warnung (add-note-folders Task 6.1; Mehrfachauswahl in
   * redesign-note-explorer Task 5.2): bestätigt ausdrücklich, was passiert —
   * „Inhalt behalten" (Direkt-Notizen wandern zur Wurzel, Unterordner eine
   * Ebene hoch) oder „Inhalt auch löschen" (rekursiv, endgültig). Bei
   * mehreren Ordnern zeigt die Aggregat-Zahl über den vereinigten
   * Auswahl-Unterbau (Überlappungen zählen nur einmal).
   */
  import {
    ui,
    foldersState,
    cancelDeleteFolder,
    confirmDeleteFolder,
  } from "../lib/state.svelte";
  import ActionIcon from "./ActionIcon.svelte";

  let primaryBtn = $state<HTMLButtonElement>();
  /** Lösch-Variante: „Inhalt behalten" (Default) oder „Inhalt auch löschen". */
  let variant = $state<"keep" | "recursive">("keep");

  /** Gewählte Ordner, die noch existieren (veraltete IDs ignoriert). */
  const selectedFolders = $derived(
    foldersState.list.filter((f) => ui.folderDeleteIds.includes(f.id)),
  );

  /** IDs aller Ordner im Auswahl-Unterbau (rekursive Vereinigung,
   *  Duplikate entfernt) — dieselbe Menge, die das Backend zählt. */
  const subtreeIds = $derived.by(() => {
    const ids = new Set<string>();
    const stack = [...ui.folderDeleteIds];
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (ids.has(id)) continue;
      ids.add(id);
      for (const f of foldersState.list) {
        if (f.parentId === id) stack.push(f.id);
      }
    }
    return ids;
  });

  // Warntext-Zahlen (Spec: „Warning names the counts"): jeder Ordner des
  // Unterbaus zählt über seinen Direkt-Zähler (noteCount) genau einmal —
  // Überlappungen zwischen gewählten Ordnern werden nicht doppelt gezählt.
  const aggregateNotes = $derived(
    foldersState.list
      .filter((f) => subtreeIds.has(f.id))
      .reduce((sum, f) => sum + f.noteCount, 0),
  );
  const directNotes = $derived(
    selectedFolders.reduce((sum, f) => sum + f.noteCount, 0),
  );
  const subNotes = $derived(aggregateNotes - directNotes);
  /** Direkte Unterordner der gewählten Ordner (Liste ist eindeutig). */
  const subFolders = $derived(
    foldersState.list.filter(
      (f) => f.parentId !== null && ui.folderDeleteIds.includes(f.parentId),
    ).length,
  );

  const title = $derived(
    selectedFolders.length === 1
      ? `Ordner „${selectedFolders[0].name}“ löschen?`
      : `${selectedFolders.length} Ordner löschen?`,
  );

  $effect(() => {
    if (ui.folderDeleteIds.length > 0) {
      // Bei jedem Öffnen zurück auf die sichere Variante.
      variant = "keep";
      primaryBtn?.focus();
    }
  });

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape") cancelDeleteFolder();
  }

  function onScrimClick(e: MouseEvent): void {
    if (e.target === e.currentTarget) cancelDeleteFolder();
  }

  async function onDelete(): Promise<void> {
    await confirmDeleteFolder(variant === "recursive"); // Bei Fehler bleibt der Dialog offen.
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if selectedFolders.length > 0}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="modal-scrim"
    data-testid="delete-folder-dialog"
    onclick={onScrimClick}
  >
    <div
      class="import-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-folder-dialog-title"
    >
      <div class="modal-head">
        <div class="modal-icon danger" aria-hidden="true">
          <svg class="ico" viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13" /><path d="M10 11v6M14 11v6" /></svg>
        </div>
        <div>
          <div
            class="modal-title"
            id="delete-folder-dialog-title"
            data-testid="delete-folder-title"
          >{title}</div>
          <div class="modal-sub" data-testid="delete-folder-aggregate">{aggregateNotes} Notizen</div>
        </div>
      </div>
      <div class="modal-body">
        <div class="modal-sub" data-testid="delete-folder-sub">
          {#if subNotes > 0}{subNotes} Notizen in Unterordnern{/if}
          {#if subNotes > 0 && subFolders > 0}, {/if}
          {#if subFolders > 0}{subFolders} Unterordner{/if}
        </div>
        <label class={["variant", variant === "keep" ? "on" : ""]}>
          <input
            type="radio"
            name="folder-delete-variant"
            data-testid="delete-folder-keep"
            checked={variant === "keep"}
            onclick={() => (variant = "keep")}
          />
          <span>
            <strong>Inhalt behalten</strong>
            <small>Notizen wandern zu „Alle Notizen“, Unterordner rücken eine
              Ebene hoch — nichts geht verloren.</small>
          </span>
        </label>
        <label class={["variant danger", variant === "recursive" ? "on" : ""]}>
          <input
            type="radio"
            name="folder-delete-variant"
            data-testid="delete-folder-recursive"
            checked={variant === "recursive"}
            onclick={() => (variant = "recursive")}
          />
          <span>
            <strong>Inhalt auch löschen</strong>
            <small>Ordner, Unterordner und alle Notizen darin werden endgültig
              entfernt.</small>
          </span>
        </label>
        <div class="count-note">Das lässt sich nicht rückgängig machen.</div>
      </div>
      <div class="modal-foot">
        <!-- Mobile-Polish (5.3): m-swap — Desktop „Abbrechen", Mobil X-Icon. -->
        <button
          type="button"
          class="btn btn-outline m-swap"
          aria-label="Abbrechen"
          data-testid="delete-folder-cancel"
          onclick={cancelDeleteFolder}
        >
          <ActionIcon name="x" />
          <span class="btn-text">Abbrechen</span>
        </button>
        <span class="spacer"></span>
        <!-- Mobile-Polish (5.2): m-swap — Desktop „Ordner löschen", Mobil
             Trash-Icon; aria-label erhält den Namen bei verstecktem Text. -->
        <button
          type="button"
          class="btn btn-danger m-swap"
          aria-label="Ordner löschen"
          bind:this={primaryBtn}
          data-testid="delete-folder-confirm"
          onclick={onDelete}
        >
          <ActionIcon name="trash" />
          <span class="btn-text">Ordner löschen</span>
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
  .modal-body {
    padding: 14px 22px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .modal-body .modal-sub {
    margin-top: 0;
  }
  .variant {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 12px;
    cursor: pointer;
  }
  .variant input {
    flex: none;
    margin-top: 2px;
  }
  .variant strong {
    display: block;
    font-size: 0.8125rem;
  }
  .variant small {
    display: block;
    color: var(--muted);
    font-size: 0.75rem;
    margin-top: 2px;
  }
  .variant.on {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent-soft) 55%, var(--panel));
  }
  .variant.danger input {
    accent-color: var(--danger);
  }
  .variant.danger strong {
    color: var(--danger);
  }
  .variant.danger.on {
    border-color: var(--danger);
    background: color-mix(in srgb, var(--danger) 9%, var(--panel));
  }
  .count-note {
    font-size: 0.75rem;
    color: var(--muted);
    margin-top: 2px;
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