<script lang="ts">
  /**
   * Vollfenster-Explorer (redesign-note-explorer Task 4.1, Design D1/D3/D4/
   * D10): ersetzt `NoteListPane` + `FolderTree`. Der Ordner-Baum wird zum
   * Drill-down — die Wurzelebene („Alle Notizen") zeigt Ordner-Kacheln plus
   * die notizenlosen Notizen, ein Klick in einen Ordner dessen Direkt-
   * Inhalte; Brotkrümel + Zurück navigieren die Parent-Kette aus
   * `foldersState`. Notizen erscheinen im Raster oder in der Liste je
   * `viewMode()` (Default geräteabhängig, Wahl gemerkt).
   *
   * Ordner-Farben (D6): der ⋯-Menü-Eintrag „Farbe" öffnet einen Swatch-
   * Wähler über der Fix-Palette (`folderColors.ts`); gesetzt färbt die
   * Zeile mit einer weichen Tönung der Farbe (Nutzer-Feedback Dez 2026:
   * kein Farb-Punkt mehr). „Neuer Ordner" (Kopf-Menü) und „Neuer
   * Unterordner …" (Ordner-Menü) öffnen den Anlege-Dialog
   * (NewFolderDialog) mit Farbwahl und navigieren hinein.
   *
   * Suche (D4): ein gefülltes Suchfeld macht die Ansicht flach über alle
   * Ordner — jede Karte trägt ihr Ordner-Label; der Ordner-Filter gilt
   * nur ohne Query (das entscheidet `refreshNotes` im Backend). Der
   * Kategorie-Filter verengt im Drill-down die Direkt-Notizen.
   *
   * Kopf-Options-Menü (Dez 2026): Auswahl-Modus, Ansicht (Raster/Liste),
   * „Neuer Ordner" und „Kategorien verwalten" stecken im Options-Menü rechts im
   * Brotkrümel-Row — der Kopf bleibt auf Mobil schlank.
   *
   * Wiederverwendet: `NoteContextMenu`/`FolderPickerDialog` (Verschieben/
   * Kopieren), Long-Press-Logik, Scroll-Restore (`ui.listScrollTop`) und
   * das Tag-Menü-Muster (inkl. Tastatursteuerung) aus der alten Liste.
   */
  import { untrack, onDestroy } from "svelte";
  import {
    ui,
    notes,
    foldersState,
    tagsState,
    requestSelectNote,
    requestNewNote,
    requestDeleteNote,
    requestDeleteFolder,
    requestDeleteFolders,
    requestDeleteNotes,
    refreshNotes,
    refreshTags,
    setActiveFolder,
    setActiveTag,
    setTagManagerOpen,
    setSearchQuery,
    renameFolder,
    setFolderColor,
    bulkMoveNotes,
    bulkMoveFolders,
    type Tag,
  } from "../lib/state.svelte";
  import {
    viewMode,
    setViewMode,
    initExplorer,
    selectionModeOn,
    isSelected,
    selectionCount,
    enterSelectionMode,
    toggleSelect,
    clearSelection,
  } from "../lib/explorer.svelte";
  import { FOLDER_COLORS } from "../lib/folderColors";
  import FolderTreeMenu from "./FolderTreeMenu.svelte";
  import NoteContextMenu from "./NoteContextMenu.svelte";
  import FolderPickerDialog from "./FolderPickerDialog.svelte";
  import ActionIcon from "./ActionIcon.svelte";
  import NewFolderDialog from "./NewFolderDialog.svelte";
  import { platform } from "../lib/platform.svelte";
  import { isMobile } from "../lib/layout.svelte";
  import { reading } from "../lib/reading.svelte";
  import type { Folder, NoteSummary } from "../lib/api";

  // Gespeicherten Views-Modus einmalig laden (idempotent; der Default
  // hängt live an der Plattform, siehe explorer.svelte.ts).
  initExplorer();

  // Top-Sheet (mobile-polish-einschub 2.2): solange der Einschub oben offen
  // ist, schiebt sich der Explorer um die Sheet-Höhe nach unten, statt
  // verdeckt zu werden (Signal aus `reading`).
  const topsheetOffset = $derived(
    reading.topsheetHeight > 0
      ? `padding-top: ${reading.topsheetHeight}px`
      : "",
  );

  // --- Suche / Kategorie-Filter ----------------------------------------------
  // Ein gefülltes Suchfeld schaltet auf die flache Suche über alle Ordner
  // (D4): `refreshNotes` lässt den Ordner-Filter weg, jede Karte wird mit
  // ihrem Ordner beschriftet. Der Kategorie-Filter verengt zusätzlich die
  // sichtbaren (Direkt-)Notizen.
  const searching = $derived(ui.searchQuery.trim().length > 0);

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

  // --- Drill-down: Brotkrümel + sichtbare Inhalte ----------------------------
  // Parent-Kette des aktiven Ordners (Wurzel zuerst), über `parentId` in
  // `foldersState.list`; ein fehlender Knoten (Brief marode Daten) endet
  // die Kette kampflos — die Navigation fällt ohnehin auf die Wurzel zurück.
  const crumbs = $derived.by(() => {
    const chain: FolderCrumb[] = [];
    let cursor = ui.activeFolderId;
    while (cursor !== null) {
      const folder = foldersState.list.find((f) => f.id === cursor);
      if (!folder) break;
      chain.unshift(folder);
      cursor = folder.parentId;
    }
    return chain;
  });

  interface FolderCrumb {
    id: string;
    name: string;
    parentId: string | null;
  }

  /** Zurück = Parent des aktiven Ordners (Wurzebene = null). */
  function goBack(): void {
    const parent =
      foldersState.list.find((f) => f.id === ui.activeFolderId)?.parentId ??
      null;
    void setActiveFolder(parent);
  }

  // Ordner-Zeilen nur ohne Suche: die flache Suche (D4) ersetzt die
  // Navigation durch Ergebnisse. Der Kategorie-Filter lässt sie stehen —
  // ihre Zähler zeigen die Direkt-Notizen, unabhängig von der Kategorie.
  const visibleFolders = $derived.by(() => {
    if (searching) return [];
    return foldersState.list.filter((f) => f.parentId === ui.activeFolderId);
  });

  // Sichtbare Notizen: ohne Query gilt der Ordner-Filter (Direkt-Notizen —
  // das Backend liefert sie bereits gefiltert; die Wurzelebene filtert
  // clientseitig auf notizenlose Notizen, Badge-Regel D3). Mit Query trägt
  // `refreshNotes` alle suchkongruenten Notizen (inkl. Kategorie) — hier
  // bleibt nur die Ordner-Beschriftung übrig.
  const visibleNotes = $derived.by(() => {
    if (searching) return notes;
    let list = notes;
    if (ui.activeFolderId === null) {
      list = list.filter((n) => n.folderId === null);
    } else {
      list = list.filter((n) => n.folderId === ui.activeFolderId);
    }
    if (ui.activeTagId !== null) {
      list = list.filter((n) => n.tags.some((t) => t.id === ui.activeTagId));
    }
    return list;
  });

  /** Ordnername einer Notiz-Karte (nur in der Suche beschriftet, D4). */
  function folderLabelFor(note: NoteSummary): string {
    if (note.folderId === null) return "";
    return (
      foldersState.list.find((f) => f.id === note.folderId)?.name ??
      "Unbekannter Ordner"
    );
  }

  // --- Mehrfachauswahl (Task 5.1, Design D8) --------------------------------
  // Ein Set für Notizen UND Ordner; die Action-Bar leitet ihre Aktionen aus
  // den beiden Gruppen ab. Starter: Mode-Schalter im Header, Ctrl/Cmd-Klick
  // (Desktop) oder langer Druck (Touch) — alle über `startSelection`.
  const selectedNotes = $derived.by(() =>
    notes.filter((n) => isSelected(n.id)),
  );
  const selectedFolders = $derived.by(() =>
    foldersState.list.filter((f) => isSelected(f.id)),
  );

  // --- Drag and Drop (#38, Design D7) ---------------------------------------
  // Pointer-basiert (Maus + Touch), Start am sichtbaren Griff, 6-px-Schwelle.
  interface DragState {
    kind: "note" | "folder";
    id: string;
    label: string;
    pointerId: number;
    startX: number;
    startY: number;
    x: number;
    y: number;
    active: boolean;
    ids: string[];
    handle: HTMLElement;
  }
  let drag = $state<DragState | null>(null);
  let dropTarget = $state<{ id: string | null; valid: boolean } | null>(null);
  let dragError = $state<string | null>(null);

  /** Ist `folderId` gleich `ancestorId` oder ein Nachfahre davon? */
  function isSelfOrDescendant(folderId: string, ancestorId: string): boolean {
    let cursor: string | null = folderId;
    let steps = 0;
    while (cursor !== null && steps < 10_000) {
      if (cursor === ancestorId) return true;
      cursor = foldersState.list.find((f) => f.id === cursor)?.parentId ?? null;
      steps += 1;
    }
    return false;
  }

  function isInvalidFolderTarget(folderId: string): boolean {
    if (!drag || drag.kind !== "folder" || !drag.active) return false;
    return drag.ids.some((id) => isSelfOrDescendant(folderId, id));
  }

  function isDropHover(id: string | null): boolean {
    return dropTarget !== null && dropTarget.valid && dropTarget.id === id;
  }

  function resolveDropTarget(
    x: number,
    y: number,
  ): { id: string | null } | null {
    if (typeof document.elementFromPoint !== "function") return null;
    let el: Element | null = null;
    try {
      el = document.elementFromPoint(x, y);
    } catch {
      return null;
    }
    if (!el || typeof el.closest !== "function") return null;
    const folderEl = el.closest("[data-drop-folder-id]");
    if (folderEl) {
      return { id: folderEl.getAttribute("data-drop-folder-id") };
    }
    if (el.closest("[data-drop-root]")) return { id: null };
    return null;
  }

  function computeDropTarget(
    current: DragState,
    x: number,
    y: number,
  ): { id: string | null; valid: boolean } | null {
    const resolved = resolveDropTarget(x, y);
    if (!resolved) return null;
    // Ordner auf sich selbst oder einen eigenen Nachfahren ist ungültig.
    const valid =
      current.kind !== "folder" ||
      resolved.id === null ||
      !current.ids.some((id) => isSelfOrDescendant(resolved.id!, id));
    return { id: resolved.id, valid };
  }

  function onDragMove(e: PointerEvent): void {
    const current = drag;
    if (!current || e.pointerId !== current.pointerId) return;
    if (!current.active) {
      const dist = Math.hypot(e.clientX - current.startX, e.clientY - current.startY);
      if (dist < 6) return;
      current.active = true;
      dragError = null;
    }
    current.x = e.clientX;
    current.y = e.clientY;
    dropTarget = computeDropTarget(current, e.clientX, e.clientY);
  }

  function removeDragListeners(): void {
    window.removeEventListener("pointermove", onDragMove);
    window.removeEventListener("pointerup", onDragUp);
    window.removeEventListener("pointercancel", onDragCancel);
  }

  function cleanupDrag(): void {
    removeDragListeners();
    if (drag?.handle) {
      try {
        drag.handle.releasePointerCapture?.(drag.pointerId);
      } catch {
        // Pointer war bereits freigegeben.
      }
    }
    drag = null;
    dropTarget = null;
  }

  function onDragCancel(e: PointerEvent): void {
    if (!drag || e.pointerId !== drag.pointerId) return;
    cleanupDrag();
  }

  function onDragUp(e: PointerEvent): void {
    const current = drag;
    if (!current || e.pointerId !== current.pointerId) return;
    if (!current.active) {
      cleanupDrag();
      return;
    }
    const target = computeDropTarget(current, e.clientX, e.clientY);
    const kind = current.kind;
    const ids = [...current.ids];
    const wasSelected = isSelected(current.id);
    cleanupDrag();
    if (!target) return;
    if (!target.valid) {
      dragError = "Ordner kann nicht in sich selbst verschoben werden.";
      return;
    }
    void (async () => {
      try {
        if (kind === "note") {
          await bulkMoveNotes(ids, target.id);
        } else {
          await bulkMoveFolders(ids, target.id);
        }
        if (wasSelected) clearSelection();
        dragError = null;
      } catch (e) {
        dragError =
          e instanceof Error && e.message.trim()
            ? e.message
            : "Verschieben fehlgeschlagen.";
      }
    })();
  }

  function startDrag(
    kind: "note" | "folder",
    id: string,
    label: string,
    e: PointerEvent,
  ): void {
    if (searching) return;
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragError = null;
    // Gezogenes Mitglied einer aktiven Mehrfachauswahl nimmt alle
    // ausgewählten Elemente desselben Typs mit.
    let ids = [id];
    if (isSelected(id)) {
      if (kind === "note") {
        const sel = selectedNotes.map((n) => n.id);
        if (sel.length > 0) ids = sel;
      } else {
        const sel = selectedFolders.map((f) => f.id);
        if (sel.length > 0) ids = sel;
      }
    }
    const handle = e.currentTarget as HTMLElement;
    try {
      handle.setPointerCapture?.(e.pointerId);
    } catch {
      // jsdom/ältere WebViews ohne Pointer Capture.
    }
    drag = {
      kind,
      id,
      label,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      active: false,
      ids,
      handle,
    };
    dropTarget = null;
    window.addEventListener("pointermove", onDragMove);
    window.addEventListener("pointerup", onDragUp);
    window.addEventListener("pointercancel", onDragCancel);
  }

  onDestroy(() => {
    removeDragListeners();
  });

  /** Startet den Auswahl-Modus (falls noch aus) und wählt das Item. */
  function startSelection(id: string): void {
    enterSelectionMode();
    toggleSelect(id);
  }

  /** Klick auf eine Notiz-Karte: im Modus toggeln, mit Modifier starten,
   *  sonst öffnen. Nach langem Druck unterdrückt (suppressClick). */
  function cardClick(note: NoteSummary, e: MouseEvent): void {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    if (selectionModeOn()) {
      toggleSelect(note.id);
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      startSelection(note.id);
      return;
    }
    requestSelectNote(note.id);
  }

  /** Klick auf einen Ordner-Eintrag: im Modus toggeln (ohne zu navigieren),
   *  mit Modifier starten, sonst drillen. */
  function folderClick(folder: { id: string }, e: MouseEvent): void {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    if (selectionModeOn()) {
      toggleSelect(folder.id);
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      startSelection(folder.id);
      return;
    }
    void setActiveFolder(folder.id);
  }

  // --- Action-Bar-Aktionen ---------------------------------------------------

  /** Notizen löschen: Sammel-Lösch-Dialog (nennt die Anzahl). */
  function deleteSelectedNotes(): void {
    requestDeleteNotes(selectedNotes.map((n) => n.id));
  }

  /** Ordner löschen: Lösch-Dialog mit den zwei Varianten (D9). */
  function deleteSelectedFolders(): void {
    requestDeleteFolders(selectedFolders.map((f) => f.id));
  }

  /** Notizen verschieben/kopieren über den Picker (ein Ziel für alle). */
  function moveSelectedNotes(mode: "move" | "copy"): void {
    pickerSel = ui.activeFolderId;
    pickerReq = {
      kind: "notes",
      ids: selectedNotes.map((n) => n.id),
      mode,
    };
  }

  /** Ordner verschieben über den Picker (Kopieren gibt es für Ordner nicht). */
  function moveSelectedFolders(): void {
    pickerSel = ui.activeFolderId;
    pickerReq = { kind: "folders", ids: selectedFolders.map((f) => f.id) };
  }

  /** Nach einem bestätigten Sammel-Lauf: Auswahl leeren; beim Verschieben
   *  in den Zielordner navigieren (D8). */
  function onPickerConfirmed(): void {
    const req = pickerReq;
    if (!req || req.kind === "note") return;
    const target = pickerSel;
    const moved = req.kind === "folders" || req.mode === "move";
    clearSelection();
    if (moved) void setActiveFolder(target);
  }

  // --- Ordner: ⋯-Menü, Inline-Umbenennen, Farbe, Unterordner ---------------
  let menuFolder = $state<{ id: string; name: string; x: number; y: number } | null>(
    null,
  );

  function openFolderMenu(
    folder: { id: string; name: string },
    x: number,
    y: number,
  ): void {
    menuFolder = { id: folder.id, name: folder.name, x, y };
  }

  function closeMenu(): void {
    menuFolder = null;
  }

  // Inline-Umbenennung (Muster: FolderTree): die Zeile ersetzt den Eintrag,
  // Enter bestätigt, Escape bricht ab; Konflikte meldet das Backend.
  let renamingId = $state<string | null>(null);
  let renameDraft = $state("");
  let renameError = $state<string | null>(null);
  let renameInput = $state<HTMLInputElement | undefined>(undefined);

  $effect(() => {
    // Fokus + Textauswahl, sobald die Umbenennung startet.
    if (renamingId !== null) {
      renameInput?.focus();
      renameInput?.select();
    }
  });

  function startRename(folder: { id: string; name: string }): void {
    closeMenu();
    renamingId = folder.id;
    renameDraft = folder.name;
    renameError = null;
  }

  function cancelRename(): void {
    renamingId = null;
    renameError = null;
  }

  async function commitRename(): Promise<void> {
    const id = renamingId;
    if (id === null) return;
    const name = renameDraft.trim();
    if (!name) {
      // Spiegel der Rust-Validierung: leerer Name wird abgefangen, bevor
      // das Backend grünes Licht geben könnte.
      renameError = "Der Ordner-Name darf nicht leer sein.";
      return;
    }
    try {
      await renameFolder(id, name);
      renamingId = null;
      renameError = null;
    } catch (e) {
      // Backend-Fehler sind deutsch (u. a. Namenskollision je Parent).
      renameError = e instanceof Error ? e.message : "Umbenennen fehlgeschlagen.";
    }
  }

  function onRenameKeydown(e: KeyboardEvent): void {
    if (e.key === "Enter") {
      e.preventDefault();
      void commitRename();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancelRename();
    }
  }

  // Farbwähler (D6): Swatch-Popover an der Menu-Position, Fix-Palette +
  // „Keine Farbe". Gespeichert wird sofort (`setFolderColor` lädt den Baum).
  let colorPicker = $state<{ id: string; name: string; x: number; y: number } | null>(
    null,
  );
  let colorError = $state<string | null>(null);

  const COLOR_POP_W = 216;
  const COLOR_POP_H = 150;

  const colorLeft = $derived(
    colorPicker === null
      ? 0
      : Math.max(8, Math.min(colorPicker.x, window.innerWidth - COLOR_POP_W - 8)),
  );
  const colorTop = $derived(
    colorPicker === null
      ? 0
      : Math.max(8, Math.min(colorPicker.y, window.innerHeight - COLOR_POP_H - 8)),
  );

  function openColorPicker(): void {
    const menu = menuFolder;
    closeMenu();
    if (!menu) return;
    colorError = null;
    colorPicker = { ...menu };
  }

  function closeColorPicker(): void {
    colorPicker = null;
    colorError = null;
  }

  async function applyColor(color: string | null): Promise<void> {
    const id = colorPicker?.id;
    if (!id) return;
    try {
      await setFolderColor(id, color);
      closeColorPicker();
    } catch (e) {
      colorError = e instanceof Error ? e.message : "Farbe konnte nicht gesetzt werden.";
    }
  }

  $effect(() => {
    if (colorPicker === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeColorPicker();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  // Neuer Unterordner: Dialog (NewFolderDialog) — Name und Farbe direkt
  // (Nutzer-Feedback Dez 2026); nach dem Anlegen navigiert der Explorer
  // hinein (Drill-down fortsetzen).
  let subfolderFor = $state<string | null>(null);

  function startSubfolder(folder: { id: string }): void {
    closeMenu();
    subfolderFor = folder.id;
  }

  function cancelSubfolder(): void {
    subfolderFor = null;
  }

  /** Nach erfolgreichem Anlegen: Dialog zu und in den neuen Ordner. */
  async function onSubfolderCreated(folder: Folder): Promise<void> {
    subfolderFor = null;
    await setActiveFolder(folder.id);
  }

  // --- Kopf-Options-Menü (Dez 2026) ------------------------------------------------
  // Auswahl-Modus, Ansicht (Raster/Liste), „Neuer Ordner" und „Kategorien
  // verwalten" bündeln, um den Kopf auf Mobil zu entschacken. Muster: Tag-
  // Menü — Klick außerhalb und Escape schließen; nach der Aktion fließt der
  // Fokus zurück zum Auslöser.
  let moreOpen = $state(false);
  let moreWrapEl: HTMLDivElement | undefined = $state();
  let moreTriggerEl: HTMLButtonElement | undefined = $state();

  function closeMoreMenu(): void {
    moreOpen = false;
    moreTriggerEl?.focus();
  }

  $effect(() => {
    if (!moreOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (moreWrapEl && !moreWrapEl.contains(e.target as Node)) moreOpen = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMoreMenu();
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
    };
  });

  // --- „Neuer Ordner" aus dem Options-Menü (Dez 2026) ------------------------------
  // `newFolderAt` fixiert den Zielordner (Wurzel = null) beim Öffnen, damit
  // eine Navigation zwischen Öffnen und Anlegen nichts verschiebt; der
  // Dialog (NewFolderDialog) nimmt Name und Farbe direkt auf (Nutzer-
  // Feedback Dez 2026), nach dem Anlegen drillt der Explorer hinein.
  let newFolderAt = $state<{ parentId: string | null } | null>(null);

  function startNewFolder(): void {
    moreOpen = false;
    newFolderAt = { parentId: ui.activeFolderId };
  }

  function cancelNewFolder(): void {
    newFolderAt = null;
  }

  /** Nach erfolgreichem Anlegen: Dialog zu und in den neuen Ordner. */
  async function onNewFolderCreated(folder: Folder): Promise<void> {
    newFolderAt = null;
    await setActiveFolder(folder.id);
  }

  // --- Kontextmenü + Ordner-Picker (Notizen, add-note-folders 4.1/4.2) ------
  // Auslöser: Rechtsklick (contextmenu), langer Druck (~500 ms, Touch) und
  // der ⋯-Button (auf Android sichtbar, Desktop per Hover). Beide Aktionen
  // öffnen denselben Ordner-Picker, vorbelegt mit dem aktuellen Ordner.
  let menuNote = $state<{
    id: string;
    title: string;
    x: number;
    y: number;
  } | null>(null);
  // Picker-Anfrage: Einzel-Notiz (Kontextmenü) oder Sammel-Lauf aus der
  // Action-Bar (Task 5.3). `pickerSel` trägt das Ziel und wird an den
  // Dialog gebunden (Vorbelegung je nach Form).
  let pickerReq = $state<
    | { kind: "note"; id: string; title: string; mode: "move" | "copy" }
    | { kind: "notes"; ids: string[]; mode: "move" | "copy" }
    | { kind: "folders"; ids: string[] }
    | null
  >(null);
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
    pickerReq = { kind: "note", id: note.id, title: note.title, mode };
  }

  // Langer Druck: Timer auf touchstart; Bewegung oder frühes Loslassen
  // bricht ab. Nach dem Auslösen unterdrückt touchend den synthetischen
  // Klick — der Druck startet die Mehrfachauswahl (Design D8), das
  // Kontextmenü gibt es weiterhin über ⋯-Button und Rechtsklick.
  const LONG_PRESS_MS = 500;
  let pressTimer: ReturnType<typeof setTimeout> | undefined;
  let pressFired = false;
  let suppressClick = false;

  function pressStart(id: string): void {
    pressFired = false;
    pressTimer = setTimeout(() => {
      pressFired = true;
      startSelection(id);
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

  // Tags beim Mount laden (Liste + Zähler).
  $effect(() => {
    refreshTags();
  });

  // Scrollposition merken und beim (Re-)Mount wiederherstellen, damit der
  // Scroll beim Wechsel Explorer ↔ Editor bzw. über Bereichswechsel
  // erhalten bleibt (Task 3.5).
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
  class="explorer-pane"
  aria-label="Notizliste"
  data-testid="note-list"
  style={topsheetOffset}
>
  <header class="explorer-head">
    <div class="crumb-row">
      {#if ui.activeFolderId !== null}
        <button
          type="button"
          class="icon-btn explorer-back"
          aria-label="Zurück"
          title="Zurück"
          data-testid="explorer-back"
          onclick={goBack}
        >
          <svg class="ico" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 6l-6 6 6 6" />
          </svg>
        </button>
      {/if}
      <nav class="crumbs" aria-label="Ordner-Pfad">
        <button
          type="button"
          class={[
            "crumb",
            ui.activeFolderId === null && "current",
            isDropHover(null) && "drop-hover",
          ]}
          aria-current={ui.activeFolderId === null ? "page" : undefined}
          data-testid="crumb-root"
          data-drop-root=""
          onclick={() => void setActiveFolder(null)}
        >
          Alle Notizen
        </button>
        {#each crumbs as crumb (crumb.id)}
          <span class="crumb-sep" aria-hidden="true">›</span>
          <button
            type="button"
            class={[
              "crumb",
              crumb.id === ui.activeFolderId && "current",
              isDropHover(crumb.id) && "drop-hover",
              isInvalidFolderTarget(crumb.id) && "drop-invalid",
            ]}
            aria-current={crumb.id === ui.activeFolderId ? "page" : undefined}
            data-testid={`crumb-${crumb.id}`}
            data-drop-folder-id={crumb.id}
            onclick={() => void setActiveFolder(crumb.id)}
          >
            {crumb.name}
          </button>
        {/each}
      </nav>
      <div class="head-actions">
        <!-- Options-Menü (Dez 2026, Slider-Icon): Auswahl-Modus (D8),
             Ansicht Grid/Liste (D5), „Neuer Ordner" und „Kategorien
             verwalten" — gebündelt, damit der Kopf auf Mobil schlank
             bleibt. Starter für die Auswahl bleiben Ctrl/Cmd-Klick
             (Desktop) und langer Druck (Touch). -->
        <div class="more-wrap" bind:this={moreWrapEl}>
          <button
            type="button"
            class={["icon-btn", "more-btn", moreOpen && "active"]}
            aria-label="Mehr"
            title="Mehr"
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            data-testid="explorer-more"
            onclick={() => {
              if (moreOpen) closeMoreMenu();
              else moreOpen = true;
            }}
            bind:this={moreTriggerEl}
          >
            <svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 7h6M15 7h5M4 17h2.5M11.5 17h8.5" />
              <circle cx="12.5" cy="7" r="2.5" />
              <circle cx="9" cy="17" r="2.5" />
            </svg>
          </button>
          {#if moreOpen}
            <div
              class="more-menu"
              role="menu"
              aria-label="Explorer-Optionen"
              data-testid="explorer-more-menu"
            >
              <button
                type="button"
                role="menuitem"
                class="more-item"
                data-testid="selection-toggle"
                onclick={() => {
                  closeMoreMenu();
                  if (selectionModeOn()) clearSelection();
                  else enterSelectionMode();
                }}
              >
                <svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="4" y="4" width="16" height="16" rx="3" />
                  <path d="M8.5 12.5l2.5 2.5 4.5-5" />
                </svg>
                <span>{selectionModeOn() ? "Auswahl beenden" : "Auswählen"}</span>
              </button>
              <button
                type="button"
                role="menuitemradio"
                class="more-item"
                aria-checked={viewMode() === "grid"}
                data-testid="view-mode-grid"
                onclick={() => {
                  setViewMode("grid");
                  closeMoreMenu();
                }}
              >
                <svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="4" y="4" width="7" height="7" rx="1.5" />
                  <rect x="13" y="4" width="7" height="7" rx="1.5" />
                  <rect x="4" y="13" width="7" height="7" rx="1.5" />
                  <rect x="13" y="13" width="7" height="7" rx="1.5" />
                </svg>
                <span>Raster-Ansicht</span>
                {#if viewMode() === "grid"}
                  <svg class="more-check" viewBox="0 0 24 24" aria-hidden="true">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                {/if}
              </button>
              <button
                type="button"
                role="menuitemradio"
                class="more-item"
                aria-checked={viewMode() === "list"}
                data-testid="view-mode-list"
                onclick={() => {
                  setViewMode("list");
                  closeMoreMenu();
                }}
              >
                <svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 6h16M4 12h16M4 18h16" />
                </svg>
                <span>Listen-Ansicht</span>
                {#if viewMode() === "list"}
                  <svg class="more-check" viewBox="0 0 24 24" aria-hidden="true">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                {/if}
              </button>
              <div class="more-sep" role="separator"></div>
              <button
                type="button"
                role="menuitem"
                class="more-item"
                data-testid="new-folder"
                onclick={startNewFolder}
              >
                <svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M3 8a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
                  <path d="M12 11.5v5M9.5 14h5" />
                </svg>
                <span>Neuer Ordner</span>
              </button>
              <button
                type="button"
                role="menuitem"
                class="more-item"
                data-testid="tag-manage"
                onclick={() => {
                  closeMoreMenu();
                  setTagManagerOpen(true);
                }}
              >
                <svg
                  class="ico ico-sm"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 2H2v10l9.3 9.3a1 1 0 0 0 1.4 0l8.6-8.6a1 1 0 0 0 0-1.4Z" />
                  <circle cx="7" cy="7" r="1.5" />
                </svg>
                <span>Kategorien verwalten</span>
              </button>
            </div>
          {/if}
        </div>
        <button
          type="button"
          class="icon-btn new-note"
          aria-label="Neue Notiz"
          title="Neue Notiz"
          data-testid="new-note"
          onclick={() => requestNewNote()}
        >
          <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
        </button>
      </div>
    </div>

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
        bind:this={tagTriggerEl}
      >
        <span>{activeTag ? activeTag.name : "Alle Kategorien"}</span>
        <svg class="cat-chevron" viewBox="0 0 24 24" aria-hidden="true">
          <polyline points="6 9 12 15 18 9" />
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
  </header>

  <!-- Action-Bar der Mehrfachauswahl (D8, Task 5.1): Desktop über der Liste,
       mobil unten (fixed, über der Navigationsleiste). Nach jeder Aktion wird
       die Auswahl geleert; beim Verschieben navigiert der Host in den
       Zielordner (onPickerConfirmed / State-Aktionen). -->
  {#if selectionModeOn()}
    <div
      class={["selection-bar", isMobile() && "mobile"]}
      role="toolbar"
      aria-label="Aktionen für die Auswahl"
      data-testid="selection-bar"
    >
      <span class="selection-count" data-testid="selection-count">
        {selectionCount()} ausgewählt
      </span>
      {#if selectedNotes.length > 0}
        <button
          type="button"
          class="sel-btn m-swap"
          aria-label="Ausgewählte Notizen löschen"
          title="Ausgewählte Notizen löschen"
          data-testid="selection-delete-notes"
          onclick={deleteSelectedNotes}
        >
          <ActionIcon name="trash" />
          <span class="btn-text">Löschen</span>
        </button>
        <button
          type="button"
          class="sel-btn m-swap"
          aria-label="Ausgewählte Notizen verschieben"
          title="Ausgewählte Notizen verschieben"
          data-testid="selection-move-notes"
          onclick={() => moveSelectedNotes("move")}
        >
          <ActionIcon name="arrow" />
          <span class="btn-text">Verschieben</span>
        </button>
        <button
          type="button"
          class="sel-btn m-swap"
          aria-label="Ausgewählte Notizen kopieren"
          title="Ausgewählte Notizen kopieren"
          data-testid="selection-copy-notes"
          onclick={() => moveSelectedNotes("copy")}
        >
          <ActionIcon name="copy" />
          <span class="btn-text">Kopieren</span>
        </button>
      {/if}
      {#if selectedFolders.length > 0}
        <button
          type="button"
          class="sel-btn m-swap"
          aria-label="Ausgewählte Ordner löschen"
          title="Ausgewählte Ordner löschen"
          data-testid="selection-delete-folders"
          onclick={deleteSelectedFolders}
        >
          <ActionIcon name="trash" />
          <span class="btn-text">Löschen</span>
        </button>
        <button
          type="button"
          class="sel-btn m-swap"
          aria-label="Ausgewählte Ordner verschieben"
          title="Ausgewählte Ordner verschieben"
          data-testid="selection-move-folders"
          onclick={moveSelectedFolders}
        >
          <ActionIcon name="arrow" />
          <span class="btn-text">Verschieben</span>
        </button>
      {/if}
      <button
        type="button"
        class="sel-cancel"
        data-testid="selection-cancel"
        onclick={clearSelection}
      >
        Abbrechen
      </button>
    </div>
  {/if}

  <div class="list-scroll" bind:this={scrollEl} data-testid="list-scroll">
    {#if newFolderAt !== null}
      <!-- „Neuer Ordner" (Options-Menü): Dialog mit Name und Farbe direkt
           (Nutzer-Feedback Dez 2026); Zielordner ist beim Öffnen fixiert
           (`newFolderAt`). -->
      <NewFolderDialog
        parentId={newFolderAt.parentId}
        onCreated={onNewFolderCreated}
        onClose={cancelNewFolder}
      />
    {/if}

    <!-- Ordner-Ebene (Drill-down): nur ohne Suche (D4). -->
    {#if visibleFolders.length > 0}
      <div
        class={viewMode() === "grid" ? "folders folders-grid" : "folders folders-list"}
        data-testid="folder-list"
      >
        {#each visibleFolders as folder (folder.id)}
          {#if renamingId === folder.id}
            <!-- Umbenennen-Zeile ersetzt den Eintrag. -->
            <div class="rename-row">
              <input
                class="rename-input"
                type="text"
                bind:value={renameDraft}
                aria-label={`Ordner „${folder.name}“ umbenennen`}
                data-testid="folder-rename-input"
                onkeydown={onRenameKeydown}
                bind:this={renameInput}
              />
              <button
                type="button"
                class="rename-check"
                title="Umbenennen bestätigen"
                disabled={!renameDraft.trim()}
                data-testid="folder-rename-confirm"
                onclick={() => void commitRename()}
              >
                <svg class="rename-ico" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 12.5l5 5L20 6.5" />
                </svg>
              </button>
              <button
                type="button"
                class="rename-x"
                title="Umbenennen abbrechen"
                data-testid="folder-rename-cancel"
                onclick={cancelRename}
              >
                <svg class="rename-ico" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            {#if renameError}
              <div class="rename-error" data-testid="folder-rename-error">{renameError}</div>
            {/if}
          {:else}
            <div
              class={[
                "folder-row",
                isSelected(folder.id) && "selected",
                folder.color && "tinted",
                isDropHover(folder.id) && "drop-hover",
                isInvalidFolderTarget(folder.id) && "drop-invalid",
              ]}
              data-selected={isSelected(folder.id)}
              data-testid={`folder-row-${folder.id}`}
              data-drop-folder-id={folder.id}
              style={folder.color ? `--folder-tint: ${folder.color}` : undefined}
            >
              {#if !searching}
                <button
                  type="button"
                  class="drag-handle"
                  aria-label="Verschieben"
                  title="Verschieben"
                  data-testid={`drag-handle-folder-${folder.id}`}
                  onpointerdown={(e) => startDrag("folder", folder.id, folder.name, e)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="9" cy="6" r="1.5" /><circle cx="15" cy="6" r="1.5" />
                    <circle cx="9" cy="12" r="1.5" /><circle cx="15" cy="12" r="1.5" />
                    <circle cx="9" cy="18" r="1.5" /><circle cx="15" cy="18" r="1.5" />
                  </svg>
                </button>
              {/if}
              <button
                type="button"
                class="folder-entry"
                title={`${folder.noteCount} im Ordner direkt, ${folder.totalCount} inklusive Unterordner`}
                data-testid={`folder-${folder.id}`}
                onclick={(e) => folderClick(folder, e)}
                ontouchstart={() => pressStart(folder.id)}
                ontouchmove={pressCancel}
                ontouchend={pressEnd}
                ontouchcancel={pressCancel}
              >
                <!-- Ordner-Icon: die Farbe ist kein eigener Punkt mehr
                     (Nutzer-Feedback Dez 2026), sondern trägt die
                     Tönung des Zeilen-Hintergrunds (`tinted`). -->
                <svg class="folder-ico" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M3 8V6a2 2 0 0 1 2-2h4.5a2 2 0 0 1 1.4.6L12.4 6H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"
                  />
                </svg>
                <span class="folder-name">{folder.name}</span>
                <!-- Direkt-Zähler (Badge-Regel D3): was beim Reingehen
                     sichtbar ist, nicht die rekursive Summe. -->
                <span class="folder-count" data-testid={`folder-count-${folder.id}`}>
                  {folder.noteCount}
                </span>
              </button>
              <button
                type="button"
                class={["folder-more", platform() === "android" && "touch-always"]}
                aria-label={`Aktionen für Ordner „${folder.name}“`}
                data-testid={`folder-more-${folder.id}`}
                onclick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  openFolderMenu(folder, r.left, r.bottom);
                }}
              >
                <svg class="folder-more-ico" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 7h6M15 7h5M4 17h2.5M11.5 17h8.5" />
                  <circle cx="12.5" cy="7" r="2.5" />
                  <circle cx="9" cy="17" r="2.5" />
                </svg>
              </button>
            </div>
            {#if subfolderFor === folder.id}
              <!-- Neuer Unterordner: Dialog mit Name und Farbe; der
                   Eltern-Name trägt Titel und Placeholder. -->
              <NewFolderDialog
                parentId={folder.id}
                parentName={folder.name}
                onCreated={onSubfolderCreated}
                onClose={cancelSubfolder}
              />
            {/if}
          {/if}
        {/each}
      </div>
    {/if}

    {#if !ui.notesLoaded}
      <p class="empty">Lokaler Speicher wird vorbereitet …</p>
    {:else if visibleNotes.length === 0}
      {#if searching}
        <p class="empty" data-testid="list-empty-search">
          Keine Notizen gefunden.
        </p>
      {:else if ui.activeFolderId}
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
      <div
        class={viewMode() === "grid" ? "notes notes-grid" : "notes notes-list"}
        data-testid="note-cards"
      >
        {#each visibleNotes as note (note.id)}
          <article
            class={[
              "note-card",
              ui.selectedNoteId === note.id && "active",
              isSelected(note.id) && "selected",
            ]}
            data-selected={isSelected(note.id)}
            oncontextmenu={(e) => {
              e.preventDefault();
              openNoteMenu(note, e.clientX, e.clientY);
            }}
          >
            {#if !searching}
              <button
                type="button"
                class="drag-handle note-drag-handle"
                aria-label="Verschieben"
                title="Verschieben"
                data-testid={`drag-handle-note-${note.id}`}
                onpointerdown={(e) => startDrag("note", note.id, note.title, e)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="9" cy="6" r="1.5" /><circle cx="15" cy="6" r="1.5" />
                  <circle cx="9" cy="12" r="1.5" /><circle cx="15" cy="12" r="1.5" />
                  <circle cx="9" cy="18" r="1.5" /><circle cx="15" cy="18" r="1.5" />
                </svg>
              </button>
            {/if}
            <button
              type="button"
              class="note-card-hit"
              data-testid={`note-card-${note.id}`}
              onclick={(e) => cardClick(note, e)}
              ontouchstart={() => pressStart(note.id)}
              ontouchmove={pressCancel}
              ontouchend={pressEnd}
              ontouchcancel={pressCancel}
            >
              <span class="note-card-title">{note.title}</span>
              <span class="note-card-snippet">{note.snippet}</span>
              <span class="card-meta">
                {#if searching && note.folderId !== null}
                  <!-- Flache Suche (D4): jede Karte nennt ihren Ordner. -->
                  <span class="card-folder" data-testid={`note-folder-${note.id}`}>
                    {folderLabelFor(note)}
                  </span>
                {/if}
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
      </div>
    {/if}
  </div>

  {#if dragError}
    <div class="drag-error" role="status" data-testid="drag-error">{dragError}</div>
  {/if}

  {#if drag?.active}
    <div
      class="drag-ghost"
      data-testid="drag-ghost"
      style={`left:${drag.x}px;top:${drag.y}px`}
    >
      {drag.label}
    </div>
  {/if}

  {#if menuFolder}
    <FolderTreeMenu
      x={menuFolder.x}
      y={menuFolder.y}
      folderName={menuFolder.name}
      onRename={() => {
        const f = foldersState.list.find((o) => o.id === menuFolder?.id);
        if (f) startRename(f);
      }}
      onColor={openColorPicker}
      onSubfolder={() => {
        const f = foldersState.list.find((o) => o.id === menuFolder?.id);
        if (f) startSubfolder(f);
      }}
      onDelete={() => {
        const id = menuFolder?.id;
        closeMenu();
        if (id) requestDeleteFolder(id);
      }}
      onClose={closeMenu}
    />
  {/if}

  {#if colorPicker}
    <!-- Farbwähler (D6): Swatch-Popover + „Keine Farbe"; Scrim schließt. -->
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="ctx-scrim"
      data-testid="folder-color-scrim"
      onclick={closeColorPicker}
    ></div>
    <div
      class="color-pop"
      style:left={`${colorLeft}px`}
      style:top={`${colorTop}px`}
      role="dialog"
      aria-modal="true"
      aria-label={`Farbe für Ordner „${colorPicker.name}“ wählen`}
      data-testid="folder-color-pop"
    >
      <div class="color-swatches">
        {#each FOLDER_COLORS as color (color)}
          <button
            type="button"
            class={["color-swatch", foldersState.list.find((f) => f.id === colorPicker?.id)?.color === color && "selected"]}
            style:background={color}
            aria-label={`Farbe ${color}`}
            data-testid={`folder-color-${color.slice(1)}`}
            onclick={() => void applyColor(color)}
          ></button>
        {/each}
      </div>
      <button
        type="button"
        class="color-none"
        data-testid="folder-color-none"
        onclick={() => void applyColor(null)}
      >
        Keine Farbe
      </button>
      {#if colorError}
        <div class="color-error" data-testid="folder-color-error">{colorError}</div>
      {/if}
    </div>
  {/if}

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
      noteId={pickerReq.kind === "note" ? pickerReq.id : undefined}
      noteTitle={pickerReq.kind === "note" ? pickerReq.title : ""}
      ids={pickerReq.kind === "note" ? undefined : pickerReq.ids}
      kind={pickerReq.kind === "folders" ? "folders" : "notes"}
      mode={pickerReq.kind === "folders" ? "move" : pickerReq.mode}
      onConfirmed={onPickerConfirmed}
      onDone={() => (pickerReq = null)}
    />
  {/if}
</section>

<style>
  .explorer-pane {
    grid-area: main;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--panel);
  }

  /* --- Kopfzeile: Brotkrümel + Aktionen ------------------------------------ */
  .explorer-head {
    flex: none;
    padding: 12px 16px 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .crumb-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .icon-btn {
    width: 30px;
    height: 30px;
    border-radius: 8px;
    display: grid;
    place-items: center;
    flex: none;
  }
  .explorer-back {
    color: var(--muted);
  }
  .explorer-back:hover {
    color: var(--text);
    background: var(--panel-2);
  }
  .crumbs {
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .crumbs::-webkit-scrollbar {
    display: none;
  }
  .crumb {
    flex: none;
    max-width: 220px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 5px 9px;
    border: 1px solid transparent;
    border-radius: 8px;
    background: transparent;
    color: var(--muted);
    font-family: inherit;
    font-size: 0.84375rem;
    font-weight: 650;
    cursor: pointer;
  }
  .crumb:hover {
    background: var(--panel-3);
    color: var(--text);
  }
  .crumb.current {
    color: var(--text);
    font-weight: 800;
    letter-spacing: -0.01em;
    cursor: default;
  }
  .crumb.current:hover {
    background: transparent;
  }
  .crumb-sep {
    flex: none;
    color: var(--faint);
    font-size: 0.84375rem;
  }
  .head-actions {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 8px;
    flex: none;
  }
  /* Options-Menü (Dez 2026): Untermenü für Auswahl, Ansicht und Ordner-
     Verwaltung; verankert unter dem Options-Auslöser, über der Liste (z 40). */
  .more-wrap {
    position: relative;
    flex: none;
  }
  .more-btn.active {
    background: var(--panel-3);
    color: var(--text);
  }
  .more-menu {
    position: absolute;
    top: calc(100% + 6px);
    right: 0;
    z-index: 40;
    min-width: 216px;
    padding: 5px;
    border: 1px solid var(--line-strong);
    border-radius: 11px;
    background: var(--panel);
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .more-item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 44px;
    padding: 6px 10px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--text);
    font-family: inherit;
    font-size: 0.84375rem;
    font-weight: 650;
    text-align: left;
    cursor: pointer;
  }
  .more-item:hover {
    background: var(--panel-3);
  }
  .more-item .ico {
    color: var(--muted);
  }
  .more-item > span {
    flex: 1;
    min-width: 0;
  }
  .more-check {
    width: 16px;
    height: 16px;
    stroke: var(--accent);
    fill: none;
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
    flex: none;
  }
  .more-sep {
    height: 1px;
    margin: 3px 6px;
    background: var(--line);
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

  /* --- Suche + Kategorie-Filter (Muster: NoteListPane) --------------------- */
  .search-box {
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
    left: 0;
    right: 0;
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
  .tag-filter {
    position: relative;
    display: flex;
    gap: 8px;
    padding-bottom: 10px;
  }
  .tag-trigger {
    flex: 1;
    min-width: 0;
  }
  .tag-menu {
    top: calc(100% - 6px);
  }
  .tag-manage-option {
    border-top: 1px solid var(--line);
    border-radius: 0 0 8px 8px;
    margin-top: 2px;
    padding-top: 0;
    color: var(--accent-dark);
  }

  /* --- Scrollbereich -------------------------------------------------------- */
  .list-scroll {
    flex: 1;
    overflow-y: auto;
    padding: 0 16px 16px;
    min-height: 0;
    /* Gemeinsame Spalten-Basis für Ordner- UND Notizen-Raster: beide Grids
       lesen denselben Wert, damit Karten in beiden Ansichten immer exakt
       gleich breit sind (Nutzer-Feedback Dez 2026: Ordner waren schmaler als
       die Notizen). Wert = bisherige Notizen-Breite, also werden die Ordner
       auf ihre Breite-angleichen, nicht umgekehrt. */
    --card-col-min: 230px;
  }
  /* Desktop dichter: eine Spalte mehr als in der Basis-Breite (Nutzer-Feedback
     Dez 2026). Kleinere Mindestbreite → auto-fill ergibt eine Extra-Spalte;
     beide Raster ziehen automatisch nach und bleiben gleich breit. */
  @media (min-width: 1024px) {
    .list-scroll {
      --card-col-min: 200px;
    }
  }
  .empty {
    color: var(--faint);
    text-align: center;
    padding: 32px 16px;
    font-size: 0.84375rem;
  }

  /* --- Action-Bar der Mehrfachauswahl (D8, Task 5.1) -----------------------
     Desktop: Leiste über der Liste; mobil (Klasse `mobile` via `isMobile`)
     unten fixiert — sie deckt die Navigationsleiste ab (z-index unter den
     Dialogen (80)). Zielgrößen ≥ 44 px auf Mobil (Task 3.4). */
  .selection-bar {
    flex: none;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--line);
    background: var(--panel-2);
  }
  .selection-count {
    margin-right: auto;
    padding-left: 4px;
    color: var(--muted);
    font-size: 0.84375rem;
    font-weight: 700;
  }
  .sel-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--panel);
    color: var(--text);
    font-family: inherit;
    font-size: 0.84375rem;
    font-weight: 650;
    cursor: pointer;
  }
  .sel-btn:hover {
    background: var(--panel-3);
  }
  .sel-cancel {
    padding: 6px 10px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--muted);
    font-family: inherit;
    font-size: 0.84375rem;
    font-weight: 650;
    cursor: pointer;
  }
  .sel-cancel:hover {
    color: var(--text);
    background: var(--panel-3);
  }
  .selection-bar.mobile {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 30;
    border-bottom: none;
    border-top: 1px solid var(--line);
    box-shadow: 0 -2px 10px rgb(0 0 0 / 0.18);
  }
  .selection-bar.mobile .sel-btn,
  .selection-bar.mobile .sel-cancel {
    min-height: 44px;
    min-width: 44px;
    justify-content: center;
  }

  /* --- Ordner-Ebene (Drill-down) ------------------------------------------- */
  .folders {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 2px 0 10px;
  }
  .folders-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(var(--card-col-min), 1fr));
    gap: 8px;
  }
  .folder-row {
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
  }
  /* Kontur + Fläche gelten in BEIDEN Ansichten (Dez 2026: die Liste hatte
     keine Borders — Nutzer-Feedback); das Raster unterscheidet sich nur im
     Abstand der Zeilen. */
  .folder-row {
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--panel);
  }
  /* Ordner-Farbe als Zeilen-Hintergrund (Nutzer-Feedback Dez 2026): kein
     Farb-Punkt mehr, die Zeile trägt die Tönung der Ordner-Farbe
     (--folder-tint per style gesetzt); 18 % sind deutlich sichtbar, ohne
     den Text zu erdrücken. Hover und Auswahl (spätere, gleichrangige
     Regeln) dürfen überstrahlen. */
  .folder-row.tinted {
    background: color-mix(in srgb, var(--folder-tint) 18%, var(--panel));
  }
  .folder-row:hover {
    border-color: var(--line-strong);
    background: var(--panel-2);
  }
  .folder-row .folder-entry {
    flex: 1;
    min-width: 0;
  }
  .folder-entry {
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    padding: 9px 12px;
    border: 1px solid transparent;
    border-radius: 10px;
    background: transparent;
    color: var(--text);
    font-family: inherit;
    font-size: 0.875rem;
    font-weight: 650;
    text-align: left;
    cursor: pointer;
  }
  .folder-entry:hover {
    background: var(--panel-3);
  }
  .folders-list .folder-entry:hover {
    background: var(--panel-2);
  }
  /* Ausgewählt (Task 5.1, D8): Akzentfläche + Akzentkontur, unabhängig von
     Hover und der geöffneten Karte. */
  .folder-row.selected .folder-entry {
    background: var(--accent-soft);
    border-color: var(--accent);
  }
  .folder-row.selected {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .folder-ico {
    width: 17px;
    height: 17px;
    stroke: var(--muted);
    fill: none;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
    flex: none;
  }
  .folder-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .folder-count {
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
  /* Options-Button (Slider-Icon, Nutzer-Entscheidung Dez 2026): wie bei den
     Notizen per Hover erreichbar, auf Android (platform_kind) immer sichtbar. */
  .folder-more {
    flex: none;
    width: 28px;
    height: 28px;
    margin-right: 4px;
    border-radius: 8px;
    display: grid;
    place-items: center;
    color: var(--faint);
    opacity: 0;
    pointer-events: none;
  }
  .folder-row:hover .folder-more,
  .folder-row:focus-within .folder-more,
  .folder-more:focus-visible {
    opacity: 1;
    pointer-events: auto;
  }
  .folder-more.touch-always {
    opacity: 1;
    pointer-events: auto;
  }
  /* Keine eigene Hover-Fläche (Nutzer-Entscheidung Dez 2026): der Zeilen-
     Hover deckt den Button einheitlich ab; nur die Icon-Färbung reagiert. */
  .folder-more:hover {
    color: var(--text);
  }
  .folder-more-ico {
    width: 16px;
    height: 16px;
    /* Slider-Glyphe (Linien + Knöpfe) als Strich-Zeichnung. */
    stroke: currentColor;
    fill: none;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  @media (hover: none) {
    .folder-more {
      opacity: 1;
      pointer-events: auto;
    }
  }

  /* --- Inline-Umbenennen (Muster: FolderTree) -------------------------------- */
  .rename-row {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 2px 0;
  }
  .rename-input {
    flex: 1;
    min-width: 0;
    padding: 7px 10px;
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    background: var(--panel);
    color: var(--text);
    font-family: inherit;
    font-size: 0.84375rem;
    font-weight: 600;
  }
  .rename-input:focus {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  .rename-check,
  .rename-x {
    flex: none;
    width: 30px;
    height: 30px;
    border-radius: 8px;
    display: grid;
    place-items: center;
    color: var(--muted);
  }
  .rename-check {
    color: var(--accent-dark);
  }
  .rename-check:hover,
  .rename-x:hover {
    background: var(--panel-3);
  }
  .rename-check:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .rename-ico {
    width: 15px;
    height: 15px;
    stroke: currentColor;
    fill: none;
    stroke-width: 2.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .rename-error {
    padding: 2px 10px 4px;
    font-size: 0.71875rem;
    color: var(--danger);
  }

  /* --- Farbwähler (D6) ------------------------------------------------------ */
  .ctx-scrim {
    position: fixed;
    inset: 0;
    z-index: 90;
    background: transparent;
  }
  .color-pop {
    position: fixed;
    z-index: 91;
    width: 216px;
    padding: 10px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 12px;
    box-shadow: 0 14px 38px rgba(15, 22, 17, 0.2);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .color-swatches {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 8px;
  }
  .color-swatch {
    width: 100%;
    aspect-ratio: 1;
    border-radius: 50%;
    border: 2px solid transparent;
    cursor: pointer;
  }
  .color-swatch:hover {
    border-color: var(--line-strong);
  }
  .color-swatch.selected {
    border-color: var(--text);
  }
  .color-swatch:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .color-none {
    min-height: 32px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: transparent;
    color: var(--muted);
    font-family: inherit;
    font-size: 0.78125rem;
    font-weight: 650;
    cursor: pointer;
  }
  .color-none:hover {
    background: var(--panel-3);
    color: var(--text);
  }
  .color-error {
    font-size: 0.71875rem;
    color: var(--danger);
  }

  /* --- Notiz-Karten (Muster: NoteListPane) --------------------------------- */
  .notes {
    display: flex;
    flex-direction: column;
  }
  .notes-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(var(--card-col-min), 1fr));
    gap: 8px;
  }
  .note-card {
    position: relative;
    /* Kontur + Fläche wie im Raster (Dez 2026: Listen-Ansicht hatte keine
       Borders — Nutzer-Feedback). */
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--panel);
    margin-bottom: 6px;
  }
  .notes-grid .note-card {
    margin-bottom: 0;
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
  /* Ausgewählt (Task 5.1, D8): Akzentfläche + Akzentkontur. */
  .note-card.selected {
    background: var(--accent-soft);
    border-color: var(--accent);
    box-shadow: inset 0 0 0 1px var(--accent);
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
    /* Langer Druck soll keine Textauswahl-Geste auslösen (die stört die
       Auswahl); die Karte ist ohnehin eine Schaltfläche. */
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
  .card-meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
  }
  /* Ordner-Label der flachen Suche (D4). */
  .card-folder {
    font-size: 0.65625rem;
    font-weight: 650;
    color: var(--accent-dark);
    background: var(--accent-soft);
    border-radius: 6px;
    padding: 2px 6px;
    max-width: 120px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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

  /* Drag and Drop (#38): sichtbarer Griff, Ghost, Ziel-Hervorhebung. */
  .drag-handle {
    flex: none;
    width: 32px;
    min-height: 44px;
    display: grid;
    place-items: center;
    border: 0;
    background: transparent;
    color: var(--muted);
    cursor: grab;
    touch-action: none;
    border-radius: 10px;
  }
  .drag-handle:hover {
    color: var(--text);
    background: var(--panel-2);
  }
  .drag-handle:active {
    cursor: grabbing;
  }
  .drag-handle svg {
    width: 18px;
    height: 18px;
    fill: currentColor;
  }
  .note-card .note-drag-handle {
    position: absolute;
    left: 4px;
    top: 50%;
    transform: translateY(-50%);
    z-index: 3;
    min-height: 36px;
    width: 28px;
  }
  .note-card {
    position: relative;
  }
  .folder-row.drop-hover,
  .crumb.drop-hover {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
    background: var(--accent-soft);
  }
  .folder-row.drop-invalid,
  .crumb.drop-invalid {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .drag-ghost {
    position: fixed;
    z-index: 200;
    transform: translate(12px, 12px);
    pointer-events: none;
    max-width: 240px;
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--panel);
    color: var(--text);
    border: 1px solid var(--line);
    box-shadow: 0 12px 32px rgba(15, 22, 17, 0.22);
    font-size: 0.8125rem;
    font-weight: 650;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .drag-error {
    position: fixed;
    left: 50%;
    bottom: 84px;
    transform: translateX(-50%);
    z-index: 210;
    padding: 10px 14px;
    border-radius: 12px;
    background: var(--danger);
    color: #fff;
    font-size: 0.8125rem;
    font-weight: 650;
    box-shadow: 0 10px 28px rgba(15, 22, 17, 0.24);
  }
</style>