<script lang="ts">
  import { untrack } from "svelte";
  import {
    ui,
    notes,
    tagsState,
    requestSelectNote,
    requestNewNote,
    requestDeleteNote,
    refreshNotes,
    refreshTags,
    setActiveTag,
    setTagManagerOpen,
    setSearchQuery,
    toggleNotesCollapsed,
    type Tag,
  } from "../lib/state.svelte";
  import FolderTree from "./FolderTree.svelte";
  import NoteContextMenu from "./NoteContextMenu.svelte";
  import FolderPickerDialog from "./FolderPickerDialog.svelte";
  import { platform } from "../lib/platform.svelte";
  import { currentLayout, isMobile } from "../lib/layout.svelte";
  import { reading } from "../lib/reading.svelte";
  import type { NoteSummary } from "../lib/api";

  // Top-Sheet (mobile-polish-einschub 2.2): solange der Einschub oben offen
  // ist, schiebt sich die Liste um die Sheet-Höhe nach unten, statt
  // verdeckt zu werden (Signal aus `reading`).
  const topsheetOffset = $derived(
    reading.topsheetHeight > 0
      ? `padding-top: ${reading.topsheetHeight}px`
      : "",
  );

  // Einklapp-Toggle nur im Desktop-expanded-Layout (mobile-layout D4); in
  // medium/compact/mobil verborgen — dort ist die Liste immer sichtbar.
  const showCollapseToggle = $derived(
    !isMobile() && currentLayout() === "expanded",
  );

  // --- Kategorie-Filter (einziger Klassen-Filter) ---------------------------
  // Tags sind in der App als „Kategorien" bezeichnet (Spec: unify-
  // categories-into-tags). Optionen sind „Alle Kategorien" plus alle
  // vorhandenen Kategorien mit ihrem Zähler; ohne aktiven Filter zählt
  // die Gesamtzahl der suchkongruenten Notizen (die Liste enthält sie
  // dann vollständig, auch ohne Kategorie).
  const tagOptions = $derived<(Tag | null)[]>([
    null,
    ...tagsState.list,
  ]);
  const activeTag = $derived(
    tagsState.list.find((t) => t.id === ui.activeTagId) ?? null,
  );

  /** Zähler einer Kategorie; „Alle Kategorien" zählt alle Notizen. */
  function tagCountFor(id: string | null): number {
    if (id === null) return notes.length;
    return tagsState.counts[id] ?? 0;
  }

  function chooseTag(id: string | null): void {
    setActiveTag(id);
  }

  let tagOpen = $state(false);
  let tagActiveIndex = $state(0);
  let tagFilterEl: HTMLDivElement | undefined = $state();
  let tagTriggerEl: HTMLButtonElement | undefined = $state();

  function indexOfTagOption(id: string | null): number {
    return tagOptions.findIndex((t) => (t === null ? null : t.id) === id);
  }

  function openTagMenu(): void {
    tagActiveIndex = Math.max(0, indexOfTagOption(ui.activeTagId));
    tagOpen = true;
  }

  function closeTagMenu(): void {
    tagOpen = false;
    tagTriggerEl?.focus();
  }

  function selectTagAt(i: number): void {
    const opt = tagOptions[i];
    chooseTag(opt === null ? null : opt.id);
    tagOpen = false;
    tagTriggerEl?.focus();
  }

  function onTagTriggerKeydown(e: KeyboardEvent): void {
    switch (e.key) {
      case "ArrowDown":
      case "ArrowUp": {
        e.preventDefault();
        if (!tagOpen) {
          openTagMenu();
        } else {
          const delta = e.key === "ArrowDown" ? 1 : -1;
          tagActiveIndex =
            (tagActiveIndex + delta + tagOptions.length) % tagOptions.length;
        }
        break;
      }
      case "Home":
        if (tagOpen) {
          e.preventDefault();
          tagActiveIndex = 0;
        }
        break;
      case "End":
        if (tagOpen) {
          e.preventDefault();
          tagActiveIndex = tagOptions.length - 1;
        }
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        if (tagOpen) selectTagAt(tagActiveIndex);
        else openTagMenu();
        break;
      case "Tab":
        tagOpen = false;
        break;
    }
  }

  // Klick außerhalb und Escape schließen auch das Tag-Menü.
  $effect(() => {
    if (!tagOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (tagFilterEl && !tagFilterEl.contains(e.target as Node)) tagOpen = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeTagMenu();
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
    };
  });

  // --- Kontextmenü + Ordner-Picker (add-note-folders Task 4.1/4.2) ---------
  // Auslöser: Rechtsklick (contextmenu), langer Druck (~500 ms, Touch) und
  // der ⋯-Button (auf Android sichtbar, Desktop per Hover). Beide Aktionen
  // öffnen denselben Ordner-Picker, vorbelegt mit dem aktuellen Ordner.
  let menuNote = $state<{
    id: string;
    title: string;
    x: number;
    y: number;
  } | null>(null);
  let pickerReq = $state<{
    id: string;
    title: string;
    mode: "move" | "copy";
    folderId: string | null;
  } | null>(null);
  let pickerSel = $state<string | null>(null);

  function openNoteMenu(note: NoteSummary, x: number, y: number): void {
    // Android: langer Druck UND nativer contextmenu feuern nacheinander —
    // das Menü darf nicht doppert/umspringen.
    if (menuNote?.id === note.id) return;
    menuNote = { id: note.id, title: note.title, x, y };
  }

  function startPicker(note: NoteSummary, mode: "move" | "copy"): void {
    menuNote = null;
    pickerSel = note.folderId;
    pickerReq = { id: note.id, title: note.title, mode, folderId: note.folderId };
  }

  // Langer Druck: Timer auf touchstart; Bewegung oder frühes Loslassen
  // bricht ab. Nach dem Auslösen unterdrückt touchend den synthetischen
  // Klick (Textauswahl/Navigation stört das Menü nicht).
  const LONG_PRESS_MS = 500;
  let pressTimer: ReturnType<typeof setTimeout> | undefined;
  let pressFired = false;
  let suppressClick = false;

  function pressStart(note: NoteSummary, e: TouchEvent): void {
    const t = e.touches?.[0];
    const x = t?.clientX ?? 0;
    const y = t?.clientY ?? 0;
    pressFired = false;
    pressTimer = setTimeout(() => {
      pressFired = true;
      openNoteMenu(note, x, y);
    }, LONG_PRESS_MS);
  }

  function pressCancel(): void {
    if (pressTimer !== undefined) clearTimeout(pressTimer);
    pressTimer = undefined;
  }

  function pressEnd(e: TouchEvent): void {
    pressCancel();
    if (pressFired) {
      // Verhindert den synthetischen Klick + die Textauswahl-Geste.
      e.preventDefault();
      suppressClick = true;
      pressFired = false;
    }
  }

  function cardClick(note: NoteSummary): void {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    requestSelectNote(note.id);
  }

  // Tags beim Mount laden (Liste + Zähler).
  $effect(() => {
    refreshTags();
  });

  // Scrollposition der Liste merken und beim (Re-)Mount wiederherstellen,
  // damit der Listen-Scroll beim Wechsel List ↔ Editor bzw. über
  // Bereichswechsel erhalten bleibt (Task 3.5).
  let scrollEl: HTMLDivElement | undefined = $state();
  $effect(() => {
    const el = scrollEl;
    if (!el) return;
    // untrack: listScrollTop darf das Effect nicht neu auslösen, sonst
    // würde bei jedem Scroll-Event der Listener neu registriert.
    el.scrollTop = untrack(() => ui.listScrollTop);
    const onScroll = () => {
      ui.listScrollTop = el.scrollTop;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  });
</script>

<section
  class="note-list-pane"
  aria-label="Notizliste"
  data-testid="note-list"
  style={topsheetOffset}
>
  <header class="list-head">
    <h2 class="list-title">Notizen</h2>
    <div class="list-head-actions">
      {#if showCollapseToggle}
        <button
          type="button"
          class="icon-btn collapse-notes"
          aria-label="Notizspalte einklappen"
          title="Notizspalte einklappen"
          data-testid="collapse-notes"
          onclick={() => toggleNotesCollapsed()}
        >
          <svg class="ico" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <polyline points="14 9 11 12 14 15" />
          </svg>
        </button>
      {/if}
      <button
        type="button"
        class="icon-btn new-note"
        aria-label="Neue Notiz"
        data-testid="new-note"
        onclick={() => requestNewNote()}
      >
        <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
      </button>
    </div>
  </header>

  <!-- Ordner-Baum über Suche + Kategorie-Filter (Spec: note-folders). -->
  <FolderTree />

  <div class="search-box">
    <svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
    <input
      type="search"
      placeholder="Notizen durchsuchen…"
      aria-label="Notizen durchsuchen"
      value={ui.searchQuery}
      oninput={(e) => {
        setSearchQuery((e.currentTarget as HTMLInputElement).value);
        refreshNotes();
      }}
      data-testid="note-search"
    />
  </div>

  <div class="tag-filter" bind:this={tagFilterEl}>
    <button
      type="button"
      class={["cat-trigger", "tag-trigger", activeTag && "active"]}
      role="combobox"
      aria-expanded={tagOpen}
      aria-haspopup="listbox"
      aria-controls="tag-list"
      aria-activedescendant={tagOpen ? `tag-opt-${tagActiveIndex}` : undefined}
      aria-label="Nach Kategorie filtern"
      data-testid="tag-filter"
      onclick={() => (tagOpen ? closeTagMenu() : openTagMenu())}
      onkeydown={onTagTriggerKeydown}
    >
      <span>{activeTag ? activeTag.name : "Alle Kategorien"} ({tagCountFor(ui.activeTagId)})</span>
      <svg class="cat-chevron" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"
        aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </button>
    <button
      type="button"
      class="icon-btn tag-manage"
      aria-label="Kategorien verwalten"
      data-testid="tag-manage"
      onclick={() => setTagManagerOpen(true)}
    >
      <svg class="ico ico-sm" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
        aria-hidden="true">
        <path d="M12 2H2v10l9.3 9.3a1 1 0 0 0 1.4 0l8.6-8.6a1 1 0 0 0 0-1.4Z" />
        <circle cx="7" cy="7" r="1.5" />
      </svg>
    </button>

    {#if tagOpen}
      <div id="tag-list" class="cat-menu tag-menu" role="listbox" aria-label="Kategorien">
        {#each tagOptions as tag, i (tag === null ? "__all__" : tag.id)}
          <button
            type="button"
            id={`tag-opt-${i}`}
            role="option"
            aria-selected={(tag === null ? null : tag.id) === ui.activeTagId}
            class={[
              "cat-option",
              (tag === null ? null : tag.id) === ui.activeTagId && "selected",
              tagActiveIndex === i && "focused",
            ]}
            onmouseenter={() => (tagActiveIndex = i)}
            onclick={() => selectTagAt(i)}
          >
            <span>{tag === null ? "Alle Kategorien" : tag.name}</span>
            <span class="cat-count">{tagCountFor(tag === null ? null : tag.id)}</span>
            {#if (tag === null ? null : tag.id) === ui.activeTagId}
              <svg class="cat-check" viewBox="0 0 24 24" aria-hidden="true">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            {/if}
          </button>
        {/each}
        <button
          type="button"
          class="cat-option tag-manage-option"
          data-testid="tag-manage-option"
          onclick={() => {
            tagOpen = false;
            setTagManagerOpen(true);
          }}
        >
          <span>Kategorien verwalten …</span>
        </button>
      </div>
    {/if}
  </div>

  <div class="list-scroll" bind:this={scrollEl} data-testid="list-scroll">
    {#if !ui.notesLoaded}
      <p class="empty">Lokaler Speicher wird vorbereitet …</p>
    {:else if notes.length === 0}
      {#if ui.activeFolderId}
        <p class="empty" data-testid="list-empty-folder">
          Keine Notizen in diesem Ordner.
        </p>
      {:else if ui.activeTagId}
        <p class="empty" data-testid="list-empty-tag">
          Keine Notizen mit dieser Kategorie.
        </p>
      {:else}
        <p class="empty" data-testid="list-empty">Keine Notizen gefunden.</p>
      {/if}
    {:else}
      {#each notes as note (note.id)}
        <article
          class={["note-card", ui.selectedNoteId === note.id && "active"]}
          oncontextmenu={(e) => {
            e.preventDefault();
            openNoteMenu(note, e.clientX, e.clientY);
          }}
        >
          <button
            type="button"
            class="note-card-hit"
            data-testid={`note-card-${note.id}`}
            onclick={() => cardClick(note)}
            ontouchstart={(e) => pressStart(note, e)}
            ontouchmove={pressCancel}
            ontouchend={(e) => pressEnd(e)}
            ontouchcancel={pressCancel}
          >
            <span class="note-card-title">{note.title}</span>
            <span class="note-card-snippet">{note.snippet}</span>
            <span class="card-meta">
              {#if note.tags.length > 0}
                <span class="card-tags" data-testid={`note-tags-${note.id}`}>
                  {#each note.tags as tag (tag.id)}
                    <span class="tag-chip">{tag.name}</span>
                  {/each}
                </span>
              {/if}
            </span>
          </button>
          <button
            type="button"
            class="note-delete"
            aria-label={`Notiz „${note.title}“ löschen`}
            data-testid={`note-delete-${note.id}`}
            onclick={() => requestDeleteNote(note.id)}
          >
            <svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13" /><path d="M10 11v6M14 11v6" /></svg>
          </button>
          <button
            type="button"
            class={["note-more", platform() === "android" && "touch-always"]}
            aria-label={`Aktionen für Notiz „${note.title}“`}
            data-testid={`note-more-${note.id}`}
            onclick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              openNoteMenu(note, r.left, r.bottom);
            }}
          >
            <svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
              <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
              <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
            </svg>
          </button>
        </article>
      {/each}
    {/if}
  </div>

  {#if menuNote}
    <NoteContextMenu
      x={menuNote.x}
      y={menuNote.y}
      noteTitle={menuNote.title}
      onMove={() => {
        const note = notes.find((n) => n.id === menuNote?.id);
        if (note) startPicker(note, "move");
      }}
      onCopy={() => {
        const note = notes.find((n) => n.id === menuNote?.id);
        if (note) startPicker(note, "copy");
      }}
      onClose={() => (menuNote = null)}
    />
  {/if}

  {#if pickerReq}
    <FolderPickerDialog
      bind:selected={pickerSel}
      noteId={pickerReq.id}
      noteTitle={pickerReq.title}
      mode={pickerReq.mode}
      onDone={() => (pickerReq = null)}
    />
  {/if}
</section>

<style>
  .note-list-pane {
    grid-area: list;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--panel);
    border-right: 1px solid var(--line);
  }
  .list-head {
    padding: 16px 16px 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .list-head-actions {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  /* Ghost-Knopf zum Einklappen der Spalte (mobile-layout D4); zurückhaltend
     gegenüber dem Akzent-Knopf „Neue Notiz". */
  .collapse-notes {
    color: var(--muted);
  }
  .collapse-notes:hover {
    color: var(--text);
    background: var(--panel-2);
  }
  .list-title {
    font-size: 1.25rem;
    font-weight: 800;
    letter-spacing: -0.03em;
    margin: 0;
  }
  .icon-btn {
    width: 30px;
    height: 30px;
    border-radius: 8px;
    display: grid;
    place-items: center;
  }
  .new-note {
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: var(--accent-shadow);
  }
  /* Touch-Ziele ≥ 44×44 px auf kompakten und mittleren Layouts (Task 3.4). */
  @media (max-width: 1023px) {
    .icon-btn {
      width: 44px;
      height: 44px;
      border-radius: 10px;
    }
  }
  .search-box {
    margin: 4px 14px 10px;
    min-height: 44px;
    border-radius: 12px;
    background: var(--panel-2);
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 12px;
    color: var(--muted);
  }
  .search-box input {
    border: 0;
    background: none;
    flex: 1;
    min-width: 0;
    font: inherit;
    color: var(--text);
    outline: none;
  }
  /* Kategorie-Dropdown unter der Suche: gleiche Breite UND Höhe wie das
     Suchfeld (44 px, 14 px Innenabstand), im Button-Look; das offene Menü
     überlagert die Liste mit denselben Flächen/Linien/Tokens. */
  .cat-trigger {
    width: 100%;
    min-height: 44px;
    padding: 0 12px;
    border: 1px solid transparent;
    border-radius: 10px;
    background: var(--panel-3);
    color: var(--muted);
    font-family: inherit;
    font-size: 0.78125rem;
    font-weight: 650;
    display: flex;
    align-items: center;
    gap: 8px;
    text-align: left;
    cursor: pointer;
  }
  .cat-trigger:hover {
    border-color: var(--line-strong);
    color: var(--text);
  }
  .cat-trigger.active,
  .cat-trigger.active:hover {
    background: var(--accent);
    border-color: transparent;
    color: var(--on-accent);
    box-shadow: var(--accent-shadow);
  }
  .cat-chevron {
    width: 15px;
    height: 15px;
    margin-left: auto;
    flex: none;
    transition: transform 0.15s ease;
  }
  .cat-trigger[aria-expanded="true"] .cat-chevron {
    transform: rotate(180deg);
  }
  .cat-menu {
    position: absolute;
    top: calc(100% - 10px);
    left: 14px;
    right: 14px;
    z-index: 40;
    padding: 5px;
    border: 1px solid var(--line-strong);
    border-radius: 11px;
    background: var(--panel);
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .cat-option {
    width: 100%;
    min-height: 44px;
    padding: 0 10px;
    border: 1px solid transparent;
    border-radius: 8px;
    background: transparent;
    color: var(--muted);
    font-family: inherit;
    font-size: 0.78125rem;
    font-weight: 650;
    display: flex;
    align-items: center;
    gap: 8px;
    text-align: left;
    cursor: pointer;
  }
  .cat-option.focused,
  .cat-option:hover {
    background: var(--panel-3);
    color: var(--text);
  }
  .cat-option.selected {
    background: var(--accent-soft);
    color: var(--accent-dark);
    font-weight: 700;
  }
  .cat-option.selected.focused,
  .cat-option.selected:hover {
    background: var(--accent-soft-2);
  }
  .cat-count {
    margin-left: auto;
    font-size: 0.71875rem;
    font-weight: 650;
    color: var(--faint);
  }
  .cat-option.selected .cat-count {
    color: var(--accent-dark);
  }
  .cat-check {
    width: 16px;
    height: 16px;
    stroke: currentColor;
    fill: none;
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
    flex: none;
  }
  /* Einziger Kategorie-Filter unter der Suche: gleicher Look wie die
     anderen Listbox-Trigger, plus Verwaltungs-Icon rechts. */
  .tag-filter {
    position: relative;
    padding: 0 14px 10px;
    flex: none;
    display: flex;
    gap: 8px;
  }
  .tag-trigger {
    flex: 1;
    min-width: 0;
  }
  .tag-manage {
    flex: none;
    /* Issue #12: gleiche Höhe wie das Filter-Dropdown (44 px wie das
       Suchfeld) — der schmale 30-px-Icon-Button wirkte neben dem
       Dropdown wie ein Fehlbetrag; auf Touch-Layouts gilt ohnehin 44 px. */
    width: 44px;
    min-height: 44px;
    border-radius: 10px;
    border: 1px solid var(--line-strong);
    background: var(--panel-3);
    color: var(--muted);
  }
  .tag-manage:hover {
    border-color: var(--line-strong);
    color: var(--text);
    background: var(--panel-3);
  }
  .tag-menu {
    top: calc(100% - 6px);
    left: 14px;
    right: 14px;
  }
  .tag-manage-option {
    border-top: 1px solid var(--line);
    border-radius: 0 0 8px 8px;
    margin-top: 2px;
    padding-top: 0;
    color: var(--accent-dark);
  }
  .list-scroll {
    flex: 1;
    overflow-y: auto;
    padding: 0 12px 12px;
    min-height: 0;
  }
  .empty {
    color: var(--faint);
    text-align: center;
    padding: 32px 16px;
    font-size: 0.84375rem;
  }
  .note-card {
    position: relative;
    border: 1px solid transparent;
    border-radius: 14px;
    margin-bottom: 6px;
  }
  .note-card.active {
    background: var(--panel-2);
    border-color: var(--line);
  }
  /* Hover im Stil der Button-/Menü-Hover (panel-3; aktive Karte mit
     Akzent-Weichfläche) — die Tokens passen sich Hell + Dunkel an. */
  .note-card:hover {
    background: var(--panel-3);
    border-color: var(--line);
  }
  .note-card.active:hover {
    background: var(--accent-soft);
    border-color: var(--line-strong);
  }
  .note-card-hit {
    width: 100%;
    text-align: left;
    padding: 11px 12px;
    /* Platz für die beiden Karten-Buttons (Löschen + ⋯). */
    padding-right: 76px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    border-radius: 14px;
    /* Langer Druck soll keine Textauswahl-Geste auslösen (die stört das
       Kontextmenü); die Karte ist ohnehin eine Schaltfläche. */
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }
  .note-delete {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 30px;
    height: 30px;
    border-radius: 8px;
    display: grid;
    place-items: center;
    color: var(--faint);
    opacity: 0;
    pointer-events: none;
  }
  .note-card:hover .note-delete,
  .note-card:focus-within .note-delete,
  .note-delete:focus-visible {
    opacity: 1;
    pointer-events: auto;
  }
  .note-delete:hover {
    color: var(--danger);
    background: var(--panel-3);
  }
  /* ⋯-Button (Kontextmenü): wie der Lösch-Button per Hover erreichbar,
     auf Android (platform_kind) immer sichtbar. */
  .note-more {
    position: absolute;
    top: 4px;
    right: 38px;
    width: 30px;
    height: 30px;
    border-radius: 8px;
    display: grid;
    place-items: center;
    color: var(--faint);
    opacity: 0;
    pointer-events: none;
  }
  .note-card:hover .note-more,
  .note-card:focus-within .note-more,
  .note-more:focus-visible {
    opacity: 1;
    pointer-events: auto;
  }
  .note-more.touch-always {
    opacity: 1;
    pointer-events: auto;
  }
  .note-more:hover {
    color: var(--text);
    background: var(--panel-3);
  }
  /* Auf Touch-Geräten ohne Hover ist der Button immer erreichbar. */
  @media (hover: none) {
    .note-delete,
    .note-more {
      opacity: 1;
      pointer-events: auto;
    }
  }
  @media (max-width: 1023px) {
    .note-delete {
      width: 44px;
      height: 44px;
      border-radius: 10px;
    }
    /* 44×44-Buttons nebeneinander: ⋯ hinter dem Löschen. */
    .note-more {
      width: 44px;
      height: 44px;
      border-radius: 10px;
      right: 52px;
    }
    .note-card-hit {
      padding-right: 100px;
    }
  }
  .note-card-title {
    font-size: 0.84375rem;
    font-weight: 700;
    line-height: 1.3;
  }
  .note-card-snippet {
    font-size: 0.75rem;
    line-height: 1.45;
    color: var(--muted);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  /* Kategorie-Chips auf der Karte (ohne „#"-Präfix). */
  .card-meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
  }
  .card-tags {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    min-width: 0;
  }
  .tag-chip {
    font-size: 0.65625rem;
    font-weight: 650;
    color: var(--muted);
    background: var(--panel-3);
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 2px 6px;
    max-width: 120px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>