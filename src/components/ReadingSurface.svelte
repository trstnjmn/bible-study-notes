<script lang="ts">
  /**
   * Lesefläche für Bibelstellen (OpenSpec bible-reader: „Reading surface
   * placement" und „Reading surface content").
   *
   * Placement-Arten gemäß Geräte-Matrix (`readerSurfaceFor`,
   * mobile-polish-einschub Decision 1):
   * - sidebar:    Spalte im Layout (AppShell-Raster), Seite Links/Rechts
   *               konfigurierbar, begrenzte Breite, Editor bleibt bedienbar
   * - popup:      Bottom-Sheet (Einzelpane) bzw. Karte (Desktop)
   * - topsheet:   Einschub von oben — auf dem Handy erzwungen, auf dem
   *               Tablet der Geräte-Default; max. ~45 % Viewport, der
   *               Notizbereich erhält die Höhe als Top-Offset (2.2)
   * - sidesheet:  Overlay-Sheet; die Matrix wählt es nicht mehr, der
   *               Rendering-Zweig bleibt bis zur Bereinigung erhalten
   *
   * Inhalt: Referenz im Kopf, Vers-Text, Chips der Notiz-Referenzen und
   * „Bibelstelle als Zitat einfügen". Schließen über Steuerelement,
   * Outside-Tap (Scrim) oder Escape — der Fokus kehrt zum Auslöser
   * zurück. Ohne NWT: Import-Aufforderung. Die Notiz bleibt beim Lesen
   * bearbeitbar; Referenzwechsel aktualisiert die Fläche, Resize
   * berechnet nur das Placement neu.
   *
   * Design: docs/mockups/desktop.html `.reader-pane` (Sidebar),
   * phone-reader.html `.popup-sheet` (Bottom-Sheet).
   */
  import { onMount } from "svelte";
  import { setActiveArea } from "../lib/state.svelte";
  import { currentLayout } from "../lib/layout.svelte";
  import { appStatus } from "../lib/status.svelte";
  import { settings } from "../lib/settings.svelte";
  import { formatReference, type ReferenceBody } from "../lib/referenceEngine";
  import { bibleVerseText } from "../lib/api";
  import { insertBibleReference } from "../lib/noteEditor.svelte";
  import ImportHint from "./ImportHint.svelte";
  import { platform } from "../lib/platform.svelte";
  import {
    reading,
    closeReader,
    goToNoteRef,
    readerSurfaceFor,
    activeRefLabel,
  } from "../lib/reading.svelte";

  const layout = $derived(currentLayout());
  const kind = $derived(readerSurfaceFor(layout));

  // --- Vers-Text der aktiven Stelle ----------------------------------------
  // Mehrere Vers-Segmente („Hes 9:5, 6“) bekommen je einen eigenen Block —
  // das Komma zählt als „und“, nicht als Spanne (Issue #41).
  interface VerseBlock {
    from: number;
    to: number;
    text: string | null;
  }
  let verseBlocks = $state<VerseBlock[]>([]);
  let verseLoading = $state(false);
  /** Sequenzzähler: späte Antworten alter Referenzen verwerfen. */
  let loadSeq = 0;

  $effect(() => {
    const ref = reading.reference;
    if (!reading.open || ref === null) {
      verseBlocks = [];
      verseLoading = false;
      return;
    }
    const seq = ++loadSeq;
    const segs: [number, number][] | null =
      reading.body?.verseSegments ??
      (ref.from !== null && ref.to !== null
        ? ([[ref.from, ref.to]] as [number, number][])
        : null);
    if (!segs || segs.length === 0) {
      // Nur eine Kapitel-Referenz: kein Einzelvers-Text vorhanden.
      verseBlocks = [];
      verseLoading = false;
      return;
    }
    verseLoading = true;
    Promise.all(
      segs.map(([a, b]) =>
        bibleVerseText(ref.book, ref.chapter, a, b).then((text) => ({
          from: a,
          to: b,
          text,
        })),
      ),
    ).then((blocks) => {
      if (seq !== loadSeq) return;
      verseBlocks = blocks;
      verseLoading = false;
    });
  });

  // --- Fokus-Rückgabe beim Schließen ----------------------------------------
  let wasOpen = false;
  let restoreTo: HTMLElement | null = null;
  $effect(() => {
    if (reading.open) {
      if (!wasOpen) {
        wasOpen = true;
        restoreTo =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
      }
    } else if (wasOpen) {
      wasOpen = false;
      const el = restoreTo;
      restoreTo = null;
      queueMicrotask(() => el?.focus?.());
    }
  });

  // --- Top-Sheet: Höhe messen → Verschiebe-Offset (2.2) ---------------------
  // Das Sheet ist ein Full-Width-Overlay; der Notizbereich erhält seine
  // Höhe als `reading.topsheetHeight` und schiebt sich nach unten (Design
  // Decision 2). Gemessen per ResizeObserver (contentabhängige Höhe, nach
  // 45vh gedeckelt); jsdom kennt ResizeObserver nicht — dort bleibt die
  // Höhe 0 und der Offset entfällt (Tests setzen das Signal selbst).
  let topsheetEl = $state<HTMLElement | null>(null);
  let topsheetMeasured = $state(0);
  $effect(() => {
    const el = topsheetEl;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      topsheetMeasured = el.clientHeight;
    });
    ro.observe(el);
    topsheetMeasured = el.clientHeight;
    return () => ro.disconnect();
  });
  $effect(() => {
    reading.topsheetHeight =
      kind === "topsheet" && reading.open ? topsheetMeasured : 0;
  });

  // --- Escape schließt (Spec: Schließen-Steuerung) ---------------------------
  onMount(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape" && reading.open) closeReader();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // --- „Vers-Text als Zitat einfügen" -----------------------------------------
  let quoteMessage = $state<string | null>(null);

  function flash(msg: string): void {
    quoteMessage = msg;
    window.setTimeout(() => {
      quoteMessage = null;
    }, 2600);
  }

  async function insertQuote(): Promise<void> {
    const ref = reading.reference;
    if (!ref) return;
    // Kompletten Körper übernehmen, sonst covert „Als Zitat einfügen“ nur
    // den ersten Vers einer Mehrfach-Referenz („Hes 9:5, 6“, Issue #41).
    const body: ReferenceBody =
      reading.body ?? {
        chapter: ref.chapter,
        chapterEnd: ref.chapter,
        verseSegments:
          ref.from !== null && ref.to !== null ? [[ref.from, ref.to]] : null,
      };
    // quoteOverride: true — der Zitat-Knoten entsteht immer; die
    // Inline-Referenz bleibt einmalig (kein Doppel).
    const result = await insertBibleReference(
      { book: ref.book, body },
      { quoteOverride: true },
    );
    if (!result.ok) return;
    flash(
      result.missingNwt
        ? "NWT fehlt — nur die Referenz wurde eingefügt."
        : "Zitat in Notiz eingefügt.",
    );
  }

  function gotoSettings(): void {
    setActiveArea("einstellungen");
  }

  function gotoImport(): void {
    closeReader();
    setActiveArea("import");
  }

  // --- Verschieben der Popup-Karte (Task 7.1, Issue #6) ----------------------
  // Die schwebende Karte (Desktop-Popup) lässt sich am Header ziehen. Die
  // Position ist flüchtig (beim Schließen verworfen, nicht persistiert) und
  // wird per Viewport-Clamping vollständig im Fenster begrenzt. Seiten-
  // leiste/Bottom-Sheet bleiben verankert — nur die freie Karte zieht.
  const DRAG_MARGIN = 8;
  let dragCard = $state<HTMLElement | null>(null);
  let dragPos = $state<{ left: number; top: number } | null>(null);
  let dragGrab = $state<{ pointerId: number; dx: number; dy: number } | null>(
    null,
  );

  function clampDrag(
    left: number,
    top: number,
  ): { left: number; top: number } {
    const rect = dragCard?.getBoundingClientRect();
    const w = rect?.width ?? 0;
    const h = rect?.height ?? 0;
    const maxLeft = Math.max(DRAG_MARGIN, window.innerWidth - w - DRAG_MARGIN);
    const maxTop = Math.max(DRAG_MARGIN, window.innerHeight - h - DRAG_MARGIN);
    return {
      left: Math.min(Math.max(left, DRAG_MARGIN), maxLeft),
      top: Math.min(Math.max(top, DRAG_MARGIN), maxTop),
    };
  }

  function headPointerDown(e: PointerEvent): void {
    // Nur der linke Zeiger; Schalter im Header bleiben klickbar.
    if (e.button !== 0 || !dragCard) return;
    const target = e.target;
    if (target instanceof HTMLElement && target.closest("button")) return;
    const rect = dragCard.getBoundingClientRect();
    dragGrab = {
      pointerId: e.pointerId,
      dx: e.clientX - rect.left,
      dy: e.clientY - rect.top,
    };
    // Pointer-Capture, damit Move/Up auch außerhalb des Headers ankommen.
    // jsdom kennt setPointerCapture nicht — der optionale Aufruf macht den
    // Schritt gefahrlos.
    const cap = e.currentTarget as
      | (EventTarget & { setPointerCapture?: (id: number) => void })
      | null;
    cap?.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  }

  function headPointerMove(e: PointerEvent): void {
    if (!dragGrab || e.pointerId !== dragGrab.pointerId) return;
    dragPos = clampDrag(e.clientX - dragGrab.dx, e.clientY - dragGrab.dy);
  }

  function headPointerUp(e: PointerEvent): void {
    if (!dragGrab || e.pointerId !== dragGrab.pointerId) return;
    dragGrab = null;
  }

  // Fensterwechsel: Position neu begrenzen, damit die Karte sichtbar bleibt.
  onMount(() => {
    const onResize = (): void => {
      if (dragPos) dragPos = clampDrag(dragPos.left, dragPos.top);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  });

  // Position ist flüchtig: beim Schließen verwerfen, beim erneuten Öffnen
  // steht die Karte wieder an ihrer Standardstelle.
  $effect(() => {
    if (!reading.open) dragPos = null;
  });

  // --- Größe der Desktop-Popup-Karte ändern (Issue #14) ---------------------
  // Alle Desktop-Plattformen (nicht Android/iOS); die Größe wird persistiert,
  // die Position bleibt flüchtig.
  const POPUP_SIZE_KEY = "bible-notes.readerPopupSize";
  const MIN_W = 280;
  const MIN_H = 220;
  const MAX_W = 900;
  const MAX_H = 900;

  function clampSize(w: number, h: number): { width: number; height: number } {
    return {
      width: Math.min(Math.max(Math.round(w), MIN_W), MAX_W),
      height: Math.min(Math.max(Math.round(h), MIN_H), MAX_H),
    };
  }

  function loadPopupSize(): { width: number; height: number } | null {
    try {
      const raw = localStorage.getItem(POPUP_SIZE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { width?: unknown; height?: unknown };
      if (typeof parsed.width !== "number" || typeof parsed.height !== "number") {
        return null;
      }
      return clampSize(parsed.width, parsed.height);
    } catch {
      return null;
    }
  }

  function savePopupSize(size: { width: number; height: number }): void {
    try {
      localStorage.setItem(POPUP_SIZE_KEY, JSON.stringify(size));
    } catch {
      // Speicher nicht verfügbar — Größe gilt nur für diese Sitzung.
    }
  }

  let popupSize = $state<{ width: number; height: number } | null>(
    loadPopupSize(),
  );
  let resizeGrab = $state<{
    pointerId: number;
    startX: number;
    startY: number;
    startW: number;
    startH: number;
  } | null>(null);

  function resizePointerDown(e: PointerEvent): void {
    if (e.button !== 0 || platform() !== "desktop" || !dragCard) return;
    const rect = dragCard.getBoundingClientRect();
    resizeGrab = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startW: rect.width,
      startH: rect.height,
    };
    const cap = e.currentTarget as
      | (EventTarget & { setPointerCapture?: (id: number) => void })
      | null;
    cap?.setPointerCapture?.(e.pointerId);
    e.preventDefault();
    e.stopPropagation();
  }

  function resizePointerMove(e: PointerEvent): void {
    if (!resizeGrab || e.pointerId !== resizeGrab.pointerId) return;
    const rect = dragCard?.getBoundingClientRect();
    const left = rect?.left ?? 0;
    const top = rect?.top ?? 0;
    const maxW = Math.max(MIN_W, Math.min(MAX_W, window.innerWidth - left - 16));
    const maxH = Math.max(MIN_H, Math.min(MAX_H, window.innerHeight - top - 16));
    const next = clampSize(
      Math.min(resizeGrab.startW + e.clientX - resizeGrab.startX, maxW),
      Math.min(resizeGrab.startH + e.clientY - resizeGrab.startY, maxH),
    );
    popupSize = next;
    savePopupSize(next);
    if (dragPos) dragPos = clampDrag(dragPos.left, dragPos.top);
  }

  function resizePointerUp(e: PointerEvent): void {
    if (!resizeGrab || e.pointerId !== resizeGrab.pointerId) return;
    resizeGrab = null;
  }
</script>

{#snippet content()}
  <header
    class="rs-head"
    role="group"
    aria-label="Kopfzeile der Lesefläche"
    data-testid="reader-head"
    onpointerdown={headPointerDown}
    onpointermove={headPointerMove}
    onpointerup={headPointerUp}
    onpointercancel={headPointerUp}
  >
    <span class="rs-head-title" data-testid="reader-ref">{activeRefLabel()}</span>
    <button
      type="button"
      class="icon-btn"
      title="In Einstellungen ändern"
      aria-label="In Einstellungen ändern"
      data-testid="reader-settings"
      onclick={gotoSettings}
    >
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
        <path
          fill="currentColor"
          d="M19.14 12.94c.04-.3.06-.61.06-.94s-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6a3.61 3.61 0 0 1-3.6-3.6 3.61 3.61 0 0 1 3.6-3.6 3.61 3.61 0 0 1 3.6 3.6 3.61 3.61 0 0 1-3.6 3.6z"
        />
      </svg>
    </button>
    <button
      type="button"
      class="icon-btn"
      title="Schließen"
      aria-label="Schließen"
      data-testid="reader-close"
      onclick={closeReader}>×</button
    >
  </header>

  <div class="rs-body">
    <div class="rs-verse" data-testid="reader-verse">
      {#if verseLoading}
        <p class="rs-hint" data-testid="reader-loading">Lädt …</p>
      {:else if verseBlocks.length === 0 || verseBlocks.every((b) => b.text === null)}
        {#if !appStatus.hasBible}
          <!-- NWT fehlt: Import-Aufforderung statt Vers-Text (Spec). -->
          <div class="rs-import" data-testid="reader-import-prompt">
            <p>Für den Vers-Text muss die NWT-Bibel importiert sein.</p>
            <ImportHint kind="bible" compact />
            <button
              type="button"
              class="btn btn-primary"
              data-testid="reader-import-btn"
              onclick={gotoImport}>NWT importieren</button
            >
          </div>
        {:else if reading.reference?.from === null || reading.reference?.to === null}
          <p class="rs-hint" data-testid="reader-no-verse">
            Nur die Referenz steht bereit — kein Einzelvers gewählt.
          </p>
        {:else}
          <p class="rs-hint" data-testid="reader-no-text">
            Kein Vers-Text in der lokalen Bibel vorhanden.
          </p>
        {/if}
      {:else}
        {#each verseBlocks as blk, i (i)}
          <p class="rs-verse-text" data-testid="reader-verse-block">
            <span class="verse-num">{blk.from}</span>{blk.text}
          </p>
        {/each}
      {/if}
    </div>

    {#if reading.noteRefs.length > 0}
      <div class="rs-divider"></div>
      <div class="rs-inline-list">
        {#each reading.noteRefs as nr, i (i)}
          <button
            type="button"
            class={["ref-chip", i === reading.noteRefIndex ? "active" : ""]}
            data-testid={`note-ref-chip-${i}`}
            onclick={() => goToNoteRef(i)}
            >{formatReference(nr.book, nr.body, settings.referenceFormat) ?? ""}</button
          >
        {/each}
      </div>
    {/if}
  </div>

  <footer class="rs-foot">
    <button
      type="button"
      class="btn btn-primary"
      data-testid="reader-insert-quote"
      onclick={() => void insertQuote()}>Bibelstelle als Zitat einfügen</button
    >
  </footer>

  {#if quoteMessage}
    <div class="rs-toast" data-testid="reader-quote-feedback" role="status">
      {quoteMessage}
    </div>
  {/if}
{/snippet}

{#if reading.open && reading.reference !== null}
  {#if kind === "sidebar"}
    <!-- In-Layout-Spalte (AppShell-Rastergebiet "reader"). -->
    <aside
      class="rs rs-sidebar"
      data-testid="reader-surface"
      data-surface="sidebar"
      data-side="right"
    >
      {@render content()}
    </aside>
  {:else if kind === "sidesheet"}
    <!-- Seitenleiste erzwingen im Einzelpane → Side-Sheet-Overlay. -->
    <div
      class="rs-scrim"
      role="button"
      tabindex="-1"
      aria-label="Lesefläche schließen"
      data-testid="reader-scrim"
      onclick={closeReader}
      onkeydown={(e) => {
        if (e.key === "Enter" || e.key === " ") closeReader();
      }}
    ></div>
    <aside
      class="rs rs-sidesheet"
      data-testid="reader-surface"
      data-surface="sidesheet"
      data-side="right"
    >
      {@render content()}
    </aside>
  {:else if kind === "topsheet"}
    <!-- Einschub von oben (Handy erzwungen, Tablet Geräte-Default):
         full-width, oben verankert, Slide-in von oben. Der Notizbereich
         erhält die Sheet-Höhe als Top-Offset und wird nicht verdeckt
         (mobile-polish-einschub Decision 2). -->
    <div
      class="rs-scrim"
      role="button"
      tabindex="-1"
      aria-label="Lesefläche schließen"
      data-testid="reader-scrim"
      onclick={closeReader}
      onkeydown={(e) => {
        if (e.key === "Enter" || e.key === " ") closeReader();
      }}
    ></div>
    <div
      class="rs rs-topsheet"
      bind:this={topsheetEl}
      data-testid="reader-surface"
      data-surface="topsheet"
    >
      {@render content()}

    </div>
  {:else if layout === "compact"}
    <!-- Popup im Einzelpane → Bottom-Sheet (Mockup phone-reader). -->
    <div
      class="rs-scrim"
      role="button"
      tabindex="-1"
      aria-label="Lesefläche schließen"
      data-testid="reader-scrim"
      onclick={closeReader}
      onkeydown={(e) => {
        if (e.key === "Enter" || e.key === " ") closeReader();
      }}
    ></div>
    <div
      class="rs rs-popup-sheet"
      data-testid="reader-surface"
      data-surface="popup"
    >
      <div class="sheet-grabber" aria-hidden="true"></div>
      {@render content()}
    </div>
  {:else}
    <!-- Popup erzwungen auf Desktop → schwebende Karte, ohne Scrim
         (die Notiz bleibt bearbeitbar). Am Header ziehbar (Task 7.1). -->
    <div
      class={["rs", "rs-popup-card", dragGrab !== null && "dragging"]}
      bind:this={dragCard}
      data-testid="reader-surface"
      data-surface="popup"
      style={[
        dragPos
          ? `left: ${dragPos.left}px; top: ${dragPos.top}px; right: auto; bottom: auto;`
          : "",
        popupSize ? `width: ${popupSize.width}px; height: ${popupSize.height}px;` : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {@render content()}
      {#if platform() === "desktop"}
        <div
          class="rs-resize-handle"
          role="slider"
          tabindex="0"
          aria-label="Größe der Bibelstellen-Karte ändern"
          aria-valuemin={MIN_W}
          aria-valuemax={MAX_W}
          aria-valuenow={popupSize?.width ?? 360}
          data-testid="reader-resize-handle"
          onpointerdown={resizePointerDown}
          onpointermove={resizePointerMove}
          onpointerup={resizePointerUp}
          onpointercancel={resizePointerUp}
          onkeydown={(e) => {
            if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
            e.preventDefault();
            const cur = popupSize ?? { width: 360, height: 480 };
            const dw = e.key === "ArrowRight" ? 20 : e.key === "ArrowLeft" ? -20 : 0;
            const dh = e.key === "ArrowDown" ? 20 : e.key === "ArrowUp" ? -20 : 0;
            popupSize = clampSize(cur.width + dw, cur.height + dh);
            savePopupSize(popupSize);
            if (dragPos) dragPos = clampDrag(dragPos.left, dragPos.top);
          }}
        ></div>
      {/if}
    </div>
  {/if}
{/if}

<style>
  /* --- Gemeinsame Surface-Teile ------------------------------------------- */
  .rs {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--panel-2);
    color: var(--text);
    overflow: hidden;
  }
  .rs-head {
    min-height: 56px;
    border-bottom: 1px solid var(--line);
    padding: 0 12px;
    display: flex;
    align-items: center;
    gap: 8px;
    flex: none;
  }
  .rs-head-title {
    font-size: 1.2rem;
    font-weight: 800;
    letter-spacing: -0.01em;
    flex: 1;
    min-width: 0;
  }
  .icon-btn {
    width: 30px;
    height: 30px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--muted);
    font-size: 1.125rem;
    display: grid;
    place-items: center;
    cursor: pointer;
    flex: none;
  }
  .icon-btn:hover {
    background: var(--panel-3);
  }

  .rs-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 18px 16px 12px;
  }
  .rs-verse {
    margin-bottom: 4px;
  }
  .rs-verse-text {
    margin: 0;
    font-size: var(--content-font-size, 15px);
    font-family: var(--content-font-family);
    line-height: var(--content-line-height, 1.7);
    color: var(--text);
    overflow-wrap: break-word;
  }
  .rs-verse-text .verse-num {
    font-size: 0.65625rem;
    font-weight: 800;
    color: var(--accent);
    vertical-align: 2px;
    margin-right: 4px;
  }
  /* Mehrfachverse („9:5, 6“): Blöcke mit kleinem Abstand (Issue #41). */
  .rs-verse-text + .rs-verse-text {
    margin-top: 10px;
  }
  .rs-hint {
    font-size: 0.78125rem;
    color: var(--muted);
    line-height: 1.55;
    margin: 0;
  }
  .rs-import p {
    font-size: 0.78125rem;
    color: var(--muted);
    line-height: 1.55;
    margin: 0 0 10px;
  }

  .rs-divider {
    height: 1px;
    background: var(--line);
    margin: 14px 0 12px;
  }
  .rs-inline-list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ref-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 28px;
    padding: 0 9px;
    border-radius: 8px;
    background: var(--panel-3);
    border: 1px solid transparent;
    font: inherit;
    font-size: 0.71875rem;
    font-weight: 650;
    color: var(--muted);
    cursor: pointer;
  }
  .ref-chip:not(.active):hover {
    background: var(--panel-2);
    border-color: var(--line-strong);
    color: var(--text);
  }
  .ref-chip.active {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent-dark);
  }
  .rs-foot {
    border-top: 1px solid var(--line);
    padding: 12px 14px 14px;
    background: var(--panel);
    position: relative;
    z-index: 1;
    flex: 0 0 auto;
    margin-top: auto;
  }
  .rs-foot .btn {
    width: 100%;
    min-height: 42px;
    border-radius: 11px;
  }
  .btn {
    border: 0;
    font: inherit;
    font-size: 0.78125rem;
    font-weight: 700;
    cursor: pointer;
  }
  .btn-primary {
    background: var(--accent);
    color: #fff;
    box-shadow: 0 4px 12px rgba(47, 107, 79, 0.25);
  }

  .rs-toast {
    position: absolute;
    left: 50%;
    bottom: 76px;
    transform: translateX(-50%);
    background: var(--text);
    color: var(--bg);
    font-size: 0.71875rem;
    font-weight: 650;
    padding: 7px 13px;
    border-radius: 999px;
    box-shadow: var(--shadow);
    white-space: nowrap;
    pointer-events: none;
    z-index: 2;
  }

  /* --- Sidebar: Spalte im Layout (AppShell setzt das Rastergebiet) --------- */
  .rs-sidebar {
    grid-area: reader;
    height: 100%;
    overflow: hidden;
    border-left: 1px solid var(--line);
    position: relative;
  }

  /* --- Side-Sheet: Overlay von der konfigurierten Seite --------------------- */
  .rs-scrim {
    position: fixed;
    inset: 0;
    background: rgba(25, 32, 27, 0.28);
    z-index: 25;
  }
  .rs-sidesheet {
    position: fixed;
    top: 0;
    bottom: 0;
    width: min(360px, 88vw);
    z-index: 26;
    box-shadow: var(--shadow);
    overflow: hidden;
  }
  .rs-sidesheet[data-side="right"] {
    right: 0;
    border-left: 1px solid var(--line);
  }

  /* --- Top-Sheet: Einschub von oben (Handy erzwungen, Tablet-Default) ------
      Full-width, oben verankert, max. ~45 % Viewport. Der Vers-Text scrollt
      INNERHALB des Body, damit Kopf und „Als Zitat einfügen“-Button fixiert
      bleiben — bei langem Zitat lag der Button sonst über dem Vers-Text
      (Issue #42). Slide-in von oben; `prefers-reduced-motion` blendet die
      Verschiebung aus. Der Notizbereich schiebt sich per
      `reading.topsheetHeight` nach unten nach (AppShell-Panes), das Sheet
      verdeckt ihn nicht. */
  .rs-topsheet {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    z-index: 26;
    background: var(--panel);
    border-radius: 0 0 20px 20px;
    box-shadow: 0 14px 40px rgba(25, 32, 27, 0.18);
    padding: 10px 16px 14px;
    max-height: 45vh;
    overflow: hidden;
    animation: rs-topsheet-in 220ms ease-out;
  }
  @keyframes rs-topsheet-in {
    from {
      transform: translateY(-100%);
    }
    to {
      transform: translateY(0);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .rs-topsheet {
      animation: none;
    }
  }
  .rs-topsheet .rs-head,
  .rs-topsheet .rs-foot {
    border: 0;
    background: transparent;
    padding-left: 0;
    padding-right: 0;
  }
  .rs-topsheet .rs-body {
    padding-left: 0;
    padding-right: 0;
    flex: 1 1 auto;
    min-height: 0; /* wie Popup-Sheet: Body scrollt, Footer bleibt unten */
    overflow-y: auto;
  }

  /* --- Popup: Bottom-Sheet (compact) ---------------------------------------- */
  .rs-popup-sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 26;
    background: var(--panel);
    border-radius: 24px 24px 0 0;
    box-shadow: 0 -14px 40px rgba(25, 32, 27, 0.18);
    padding: 10px 16px 18px;
    max-height: 84vh;
    overflow-y: hidden;
  }
  .sheet-grabber {
    width: 38px;
    height: 4px;
    border-radius: 99px;
    background: var(--panel-3);
    margin: 0 auto 10px;
    flex: none;
  }
  .rs-popup-sheet .rs-head,
  .rs-popup-sheet .rs-foot {
    border: 0;
    background: transparent;
    padding-left: 0;
    padding-right: 0;
  }
  .rs-popup-sheet .rs-body {
      flex: 1 1 auto;
      min-height: 0; /* DAS ist der entscheidende Teil bei langem Text */
      overflow-y: auto;
      padding-left: 0;
      padding-right: 0;
  }
  .sheet-grabber,
  .rs-popup-sheet .rs-head,
  .rs-popup-sheet .rs-foot {
    flex: 0 0 auto;
  }

  /* --- Popup erzwungen (Desktop): schwebende Karte --------------------------- */
  .rs-popup-card {
    position: fixed;
    right: 16px;
    bottom: 16px;
    width: min(360px, calc(100vw - 32px));
    max-height: min(640px, calc(100vh - 32px));
    z-index: 26;
    border: 1px solid var(--line);
    border-radius: 18px;
    box-shadow: 0 18px 50px rgba(25, 32, 27, 0.22);
    overflow: hidden;
  }
  /* Header der Karte = Griff zum Verschieben (Task 7.1). */
  .rs-popup-card .rs-head {
    cursor: grab;
    user-select: none;
    -webkit-user-select: none;
    touch-action: none;
  }
  .rs-popup-card.dragging .rs-head {
    cursor: grabbing;
  }
  .rs-resize-handle {
    position: absolute;
    right: 0;
    bottom: 0;
    width: 22px;
    height: 22px;
    cursor: nwse-resize;
    touch-action: none;
    background: linear-gradient(
      135deg,
      transparent 50%,
      var(--line-strong) 50%,
      var(--line-strong) 62%,
      transparent 62%,
      transparent 72%,
      var(--line-strong) 72%,
      var(--line-strong) 84%,
      transparent 84%
    );
  }
  .rs-resize-handle:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
</style>
