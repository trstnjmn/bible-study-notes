<script lang="ts">
  /**
   * ⋯-Menü eines Ordners (add-note-folders Task 6.1, erweitert in
   * redesign-note-explorer Task 4.1): „Umbenennen“ startet die
   * Inline-Umbenennung, „Farbe“ den Swatch-Wähler (Fix-Palette),
   * „Neuer Unterordner …“ legt einen Unterpunkt an und „Löschen“ öffnet
   * die Lösch-Warnung (DeleteFolderDialog). Muster: NoteContextMenu —
   * Scrim für Klick außerhalb, Escape schließt, Position wird an den
   * Fensterrand geklemmt.
   *
   * Mobile-Polish (5.2): die Einträge sind `m-swap`-Buttons — Desktop
   * zeigt den Text, `.app-shell.mobile` das Icon (Stift/Palette/Ordner/
   * Trash) statt Text; `aria-label` trägt den accessibility-Namen auf
   * beiden Wegen.
   */
  import ActionIcon from "./ActionIcon.svelte";

  let {
    x,
    y,
    folderName,
    onRename,
    onColor,
    onSubfolder,
    onDelete,
    onClose,
  }: {
    x: number;
    y: number;
    folderName: string;
    onRename: () => void;
    onColor: () => void;
    onSubfolder: () => void;
    onDelete: () => void;
    onClose: () => void;
  } = $props();

  // Größen-Schätzung fürs Rand-Klemmen (jsdom: 1024×768).
  const MENU_W = 200;
  const MENU_H = 180;

  const left = $derived(Math.max(8, Math.min(x, window.innerWidth - MENU_W - 8)));
  const top = $derived(Math.max(8, Math.min(y, window.innerHeight - MENU_H - 8)));

  let firstItem: HTMLButtonElement | undefined = $state();
  $effect(() => {
    firstItem?.focus();
  });

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape") onClose();
  }
</script>

<svelte:window onkeydown={onKeydown} />

<!-- Klick außerhalb schließt; das Menü selbst ist kein Kind des Scrims. -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="ctx-scrim" data-testid="folder-ctx-scrim" onclick={onClose}></div>

<div
  class="ctx-menu"
  style:left={`${left}px`}
  style:top={`${top}px`}
  role="menu"
  aria-label={`Aktionen für Ordner „${folderName}“`}
  data-testid="folder-tree-menu"
>
  <button
    type="button"
    role="menuitem"
    class="ctx-item m-swap"
    aria-label="Umbenennen"
    bind:this={firstItem}
    data-testid="folder-ctx-rename"
    onclick={onRename}
  >
    <ActionIcon name="pen" />
    <span class="btn-text">Umbenennen</span>
  </button>
  <button
    type="button"
    role="menuitem"
    class="ctx-item m-swap"
    aria-label="Farbe wählen"
    data-testid="folder-ctx-color"
    onclick={onColor}
  >
    <ActionIcon name="palette" />
    <span class="btn-text">Farbe</span>
  </button>
  <button
    type="button"
    role="menuitem"
    class="ctx-item m-swap"
    aria-label="Neuen Unterordner anlegen"
    data-testid="folder-ctx-subfolder"
    onclick={onSubfolder}
  >
    <ActionIcon name="folder-plus" />
    <span class="btn-text">Neuer Unterordner …</span>
  </button>
  <button
    type="button"
    role="menuitem"
    class="ctx-item danger m-swap"
    aria-label="Löschen"
    data-testid="folder-ctx-delete"
    onclick={onDelete}
  >
    <ActionIcon name="trash" />
    <span class="btn-text">Löschen</span>
  </button>
</div>

<style>
  .ctx-scrim {
    position: fixed;
    inset: 0;
    z-index: 90;
    background: transparent;
  }
  .ctx-menu {
    position: fixed;
    z-index: 91;
    width: 200px;
    padding: 6px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 12px;
    box-shadow: 0 14px 38px rgba(15, 22, 17, 0.2);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .ctx-item {
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    padding: 8px 10px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--text);
    font-family: inherit;
    font-size: 0.84375rem;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }
  .ctx-item:hover {
    background: var(--panel-3);
  }
  .ctx-item.danger {
    color: var(--danger);
  }
  .ctx-item:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  /* ActionIcon ist eine Kind-Komponente ohne eigenen <style>: ihre Wurzel
     bekommt KEINE Parent-Scope-Klasse (Svelte 5), daher muss diese Regel
     :global sein (Muster wie SidebarNav .nav-item .ico). Größe/Stroke wie
     das frühere .ctx-ico; Farbe gedämpft, danger rot (currentColor). */
  :global(.ctx-item .ico) {
    width: 16px;
    height: 16px;
    stroke-width: 2;
    color: var(--muted);
  }
  :global(.ctx-item.danger .ico) {
    color: var(--danger);
  }
  @media (max-width: 1023px) {
    .ctx-item {
      min-height: 44px;
    }
  }
</style>