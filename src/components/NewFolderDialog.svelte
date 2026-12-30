<script lang="ts">
  /**
   * Dialog „Neuer Ordner" (Nutzer-Feedback Dez 2026): Name UND Farbe direkt
   * beim Anlegen — keine Inline-Zeile mehr, kein Umweg über das Ordner-Menü.
   * Genutzt von beiden Flüssen: „Neuer Ordner" (Kopf-Options-Menü, `parentId`
   * = aktueller Ordner bzw. null) und „Neuer Unterordner …" (Ordner-⋯-Menü,
   * `parentName` trägt den Eltern-Namen für Titel/Placeholder).
   *
   * Muster: DeleteFolderDialog — `modal-scrim` + zentrierte `import-modal`;
   * Scrim-Klick und Escape brechen ab, Enter im Feld legt an. Die Farbe ist
   * optional („Keine Farbe" = Default); sie wird nach dem Anlegen gesetzt —
   * schlägt das Färben fehl, steht der Ordner trotzdem (Rest über das Menü).
   */
  import { createFolder, setFolderColor } from "../lib/state.svelte";
  import type { Folder } from "../lib/api";
  import { FOLDER_COLORS } from "../lib/folderColors";

  let {
    parentId,
    parentName = null,
    onCreated,
    onClose,
  }: {
    parentId: string | null;
    parentName?: string | null;
    onCreated: (folder: Folder) => void | Promise<void>;
    onClose: () => void;
  } = $props();

  let draft = $state("");
  let color = $state<string | null>(null);
  let error = $state<string | null>(null);
  let busy = $state(false);
  let inputEl = $state<HTMLInputElement | undefined>(undefined);

  const title = $derived(
    parentName ? `Neuen Unterordner in „${parentName}“` : "Neuen Ordner anlegen",
  );

  $effect(() => {
    inputEl?.focus();
  });

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Enter") {
      e.preventDefault();
      void commit();
    }
  }

  /** Scrim-Klick schließt nur, wenn er außerhalb des Dialogs landete. */
  function onScrimClick(e: MouseEvent): void {
    if (e.target === e.currentTarget) onClose();
  }

  function onWindowKeydown(e: KeyboardEvent): void {
    // Escape auch bei Fokus auf Swatch/Buttons; Enter gehört ins Feld.
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  }

  async function commit(): Promise<void> {
    const name = draft.trim();
    if (!name) {
      error = "Der Ordner-Name darf nicht leer sein.";
      return;
    }
    busy = true;
    error = null;
    try {
      const created = await createFolder(name, parentId);
      if (color !== null) {
        try {
          await setFolderColor(created.id, color);
        } catch {
          // Ordner steht schon; die Farbe lässt sich später setzen.
        }
      }
      await onCreated(created);
    } catch (e) {
      // Backend-Fehler sind deutsch (u. a. Namenskollision je Parent).
      error =
        e instanceof Error ? e.message : "Ordner konnte nicht angelegt werden.";
    } finally {
      busy = false;
    }
  }
</script>

<svelte:window onkeydown={onWindowKeydown} />

<!-- Scrim: Klick außerhalb schließt; Tastatur-Dismiss über Escape
     (svelte:window) und den Abbrechen-Knopf — der Scrim ist nur Komfort. -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="modal-scrim" data-testid="folder-new-dialog" onclick={onScrimClick}>
  <div
    class="import-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="folder-new-title"
  >
    <div class="modal-head">
      <div class="modal-title" id="folder-new-title" data-testid="folder-new-title">
        {title}
      </div>
    </div>
    <div class="modal-body">
      <input
        class="nf-input"
        type="text"
        placeholder={parentName ? "Name des Unterordners…" : "Name des Ordners…"}
        aria-label={title}
        bind:value={draft}
        data-testid="folder-new-input"
        onkeydown={onKeydown}
        bind:this={inputEl}
      />
      <div class="nf-label">Farbe</div>
      <div class="nf-swatches">
        {#each FOLDER_COLORS as c (c)}
          <button
            type="button"
            class={color === c ? "selected" : ""}
            style:background={c}
            aria-label={`Farbe ${c}`}
            aria-pressed={color === c}
            data-testid={`folder-new-color-${c.slice(1)}`}
            onclick={() => (color = c)}
          ></button>
        {/each}
      </div>
      <button
        type="button"
        class="nf-none"
        aria-pressed={color === null}
        data-testid="folder-new-color-none"
        onclick={() => (color = null)}
      >
        Keine Farbe
      </button>
      {#if error}
        <div class="nf-error" data-testid="folder-new-error">{error}</div>
      {/if}
    </div>
    <div class="modal-foot">
      <button
        type="button"
        class="btn btn-outline"
        data-testid="folder-new-cancel"
        onclick={onClose}
      >
        Abbrechen
      </button>
      <span class="spacer"></span>
      <button
        type="button"
        class="btn btn-primary"
        disabled={!draft.trim() || busy}
        data-testid="folder-new-confirm"
        onclick={() => void commit()}
      >
        Anlegen
      </button>
    </div>
  </div>
</div>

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
    padding: 18px 22px 12px;
    border-bottom: 1px solid var(--line);
  }
  .modal-title {
    font-size: 1.125rem;
    font-weight: 800;
    letter-spacing: -0.02em;
  }
  .modal-body {
    padding: 14px 22px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .nf-input {
    width: 100%;
    padding: 9px 12px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--panel);
    color: var(--text);
    font-family: inherit;
    font-size: 0.875rem;
    font-weight: 600;
  }
  .nf-input:focus {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  .nf-label {
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--muted);
  }
  .nf-swatches {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 10px;
    max-width: 280px;
  }
  .nf-swatches button {
    width: 100%;
    aspect-ratio: 1;
    border-radius: 50%;
    border: 2px solid transparent;
    cursor: pointer;
  }
  .nf-swatches button:hover {
    border-color: var(--line-strong);
  }
  .nf-swatches button.selected {
    border-color: var(--text);
  }
  .nf-swatches button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .nf-none {
    align-self: flex-start;
    min-height: 32px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: transparent;
    color: var(--muted);
    font-family: inherit;
    font-size: 0.78125rem;
    font-weight: 650;
    cursor: pointer;
  }
  .nf-none:hover {
    background: var(--panel-3);
    color: var(--text);
  }
  .nf-error {
    font-size: 0.75rem;
    color: var(--danger);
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
</style>