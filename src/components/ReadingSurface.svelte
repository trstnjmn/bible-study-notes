<script lang="ts">
  /**
   * Lesefläche für Bibelstellen (Task 8.7, OpenSpec bible-reader §7).
   *
   * Vier Placement-Arten gemäß `settings.readerOpenIn` × Layout
   * (`readerSurfaceFor`):
   * - sidebar:    Spalte im Layout (AppShell-Raster), Seite Links/Rechts
   *               konfigurierbar, begrenzte Breite, Editor bleibt bedienbar
   * - sidesheet:  Overlay-Sheet von der konfigurierten Seite (compact)
   * - popup:      Bottom-Sheet (compact) bzw. Karte (desktop)
   * - topsheet:   Einschub von oben (Handys immer, Tablets wählbar): schiebt
   *               die Notiz nach unten, Tastatur und Cursor bleiben
   *
   * Inhalt: Referenz, NWT-Vers-Text, Kapitel-Kontext, Position in der
   * Notiz-Referenzliste („1 von 2 Bibelstellen"), Kapitel vor/zurück,
   * „Vers-Text als Zitat einfügen". Schließen über Steuerelement,
   * Outside-Tap (Scrim) oder Escape — der Fokus kehrt zum Auslöser
   * zurück. Ohne NWT: Import-Aufforderung. Die Notiz bleibt beim Lesen
   * bearbeitbar; Referenzwechsel aktualisiert die Fläche, Resize
   * berechnet nur das Placement neu.
   *
   * Design: docs/mockups/desktop.html `.reader-pane` (Sidebar),
   * phone-reader.html `.popup-sheet` (Bottom-Sheet).
   */
  import { onMount, tick } from "svelte";
  import { setActiveArea } from "../lib/state.svelte";
  import { currentLayout, isPhone } from "../lib/layout.svelte";
  import { settings } from "../lib/settings.svelte";
  import { appStatus } from "../lib/status.svelte";
  import { formatReference, type ReferenceBody } from "../lib/referenceEngine";
  import { bibleVerseText, readingStateSet } from "../lib/api";
  import { insertBibleReference } from "../lib/noteEditor.svelte";
  import ImportHint from "./ImportHint.svelte";
  import {
    dismissMobileKeyboard,
    hideKeyboardKeepFocus,
    holdKeyboardForTap,
    isEditing,
    isKeyboardOpen,
    keepInputFocus,
  } from "../lib/mobileKeyboard";
  import { platform } from "../lib/platform.svelte";
  import {
    reading,
    closeReader,
    goToNoteRef,
    nextChapter,
    prevChapter,
    chapterNavBounds,
    readerSurfaceFor,
    activeRefLabel,
    noteRefPositionLabel,
  } from "../lib/reading.svelte";

  const layout = $derived(currentLayout());
  const kind = $derived(readerSurfaceFor(layout));
  const side = $derived(settings.readerSidebarSide);

  // --- Vers-Text der aktiven Stelle ----------------------------------------
  let verseText = $state<string | null>(null);
  let verseLoading = $state(false);
  /** Sequenzzähler: späte Antworten alter Referenzen verwerfen. */
  let loadSeq = 0;

  $effect(() => {
    const ref = reading.reference;
    if (!reading.open || ref === null) {
      verseText = null;
      verseLoading = false;
      return;
    }
    const seq = ++loadSeq;
    if (ref.from === null || ref.to === null) {
      // Nur eine Kapitel-Referenz: kein Einzelvers-Text vorhanden.
      verseText = null;
      verseLoading = false;
      return;
    }
    verseLoading = true;
    bibleVerseText(ref.book, ref.chapter, ref.from, ref.to).then((text) => {
      if (seq !== loadSeq) return;
      verseText = text;
      verseLoading = false;
      if (revealOnLoad) {
        // Mit dem Text wächst der Einschub: Stelle erneut sichtbar halten.
        revealOnLoad = false;
        void tick().then(revealActiveRef);
      }
    });
  });

  // --- Fokus-Rückgabe beim Schließen ----------------------------------------
  let wasOpen = false;
  let restoreTo: HTMLElement | null = null;
  let openedAs: typeof kind | null = null;
  let revealOnLoad = false;

  // Zustand vor dem letzten Antippen: der Tap auf eine Bibelstelle fokussiert
  // den Editor und klappt die Tastatur auf, danach ist er nicht mehr zu erkennen.
  let editingAtTap = true;
  let keyboardAtTap = true;
  onMount(() => {
    const onPointerDown = (e: Event): void => {
      editingAtTap = isEditing();
      keyboardAtTap = isKeyboardOpen();
      holdKeyboardForTap(e.target);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  });

  /** Der Einschub verkleinert den Editor: angetippte Stelle sichtbar halten. */
  function revealActiveRef(): void {
    document
      .querySelector(".ProseMirror .bible-ref-active")
      ?.scrollIntoView?.({ block: "nearest" });
  }

  $effect(() => {
    if (reading.open) {
      if (!wasOpen) {
        wasOpen = true;
        restoreTo =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        openedAs = kind;
        if (kind === "topsheet") {
          // Tastatur bleibt, wie sie war: offen beim Schreiben; war sie zu,
          // soll der Tap auf die Stelle sie nicht aufklappen.
          if (!editingAtTap) {
            restoreTo = null;
            dismissMobileKeyboard();
          } else if (!keyboardAtTap) {
            hideKeyboardKeepFocus();
          }
          revealOnLoad = true;
          void tick().then(revealActiveRef);
        } else {
          // Auf Mobile die Soft-Tastatur schließen, damit das Popup frei
          // sichtbar ist (#21); `restoreTo` bleibt fürs Schließen erhalten.
          dismissMobileKeyboard();
        }
      }
    } else if (wasOpen) {
      wasOpen = false;
      const el = restoreTo;
      restoreTo = null;
      revealOnLoad = false;
      // Neben dem Einschub wird weitergeschrieben: einen inzwischen anderswo
      // liegenden Fokus (z. B. im Titel) nicht zurückholen.
      if (openedAs === "topsheet" && document.activeElement !== document.body) return;
      queueMicrotask(() => el?.focus?.());
    }
  });

  // --- Escape schließt (Spec: Schließen-Steuerung) ---------------------------
  onMount(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape" && reading.open) closeReader();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // --- Kapitel-Navigation (Grenzen deaktiviert) ------------------------------
  const bounds = $derived(chapterNavBounds());

  function navChapter(dir: 1 | -1): void {
    const before = reading.reference?.chapter;
    if (dir === 1) nextChapter();
    else prevChapter();
    const ref = reading.reference;
    // Gelesene Position persistieren („Weiterlesen“-Karte).
    if (ref && ref.chapter !== before) {
      void readingStateSet(ref.book, ref.chapter, ref.from ?? 1);
    }
  }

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
    const body: ReferenceBody = {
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

  // --- Kopieren/Teilen (Bottom-Sheet-Aktionsleiste, Mockup) --------------------
  async function copyVerse(): Promise<void> {
    const text = verseText
      ? `${verseText} (${activeRefLabel()})`
      : activeRefLabel();
    try {
      await navigator.clipboard.writeText(text);
      flash("Text kopiert.");
    } catch {
      // Clipboard verweigert — Fehler still verwerfen.
    }
  }

  function shareVerse(): void {
    const ref = reading.reference;
    if (!ref || typeof navigator.share !== "function") return;
    void navigator
      .share({ title: activeRefLabel(), text: verseText ?? "" })
      .catch(() => {});
  }

  function gotoSettings(): void {
    setActiveArea("einstellungen");
  }

  function gotoImport(): void {
    closeReader();
    setActiveArea("import");
  }

  const verseCountLabel = $derived.by(() => {
    const ref = reading.reference;
    if (!ref || ref.from === null || ref.to === null) return null;
    const n = ref.to - ref.from + 1;
    return `${n} ${n === 1 ? "Vers" : "Verse"}`;
  });
  const posLabel = $derived(noteRefPositionLabel());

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

{#snippet verse()}
  <div class="rs-verse" data-testid="reader-verse">
    {#if verseLoading}
      <p class="rs-hint" data-testid="reader-loading">Lädt …</p>
    {:else if verseText === null}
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
      <p class="rs-verse-text">
        {#if reading.reference?.from !== null && reading.reference?.from !== undefined}
          <span class="verse-num">{reading.reference?.from}</span>
        {/if}{verseText}
      </p>
    {/if}
  </div>
{/snippet}

{#snippet refChips()}
  {#if reading.noteRefs.length > 0}
    <div class="rs-divider"></div>
    <div class="rs-subhead">Bibelstellen in dieser Notiz</div>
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
{/snippet}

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
    <svg class="rs-ico" viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
      <path
        fill="currentColor"
        d="M18 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm0 18H6V4h2v8l2.5-1.5L13 12V4h5v16z"
      />
    </svg>
    <span class="rs-head-title">Bibelstelle</span>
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

    <div class="rs-ref" data-testid="reader-ref">{activeRefLabel()}</div>
    <div class="rs-tags">
      <span class="pill">NWT</span>
      <span class="pill neutral">Kapitel {reading.reference?.chapter ?? ""}</span>
      {#if verseCountLabel}
        <span class="pill neutral">{verseCountLabel}</span>
      {/if}
      {#if reading.source === "note" && reading.noteRefs.length > 1}
        <span class="pill accent">Aus deiner Notiz</span>
      {/if}
    </div>

    <div class="rs-nav">
      <button
        type="button"
        class="nav-arrow"
        data-testid="reader-prev"
        disabled={!bounds.hasPrev}
        aria-label="Vorheriges Kapitel"
        onclick={() => navChapter(-1)}>‹</button
      >
      <button
        type="button"
        class="nav-arrow"
        data-testid="reader-next"
        disabled={!bounds.hasNext}
        aria-label="Nächstes Kapitel"
        onclick={() => navChapter(1)}>›</button
      >
      {#if posLabel}
        <span class="nav-count" data-testid="reader-pos">{posLabel}</span>
      {/if}
      {#if reading.source === "note"}
        <span class="nav-ref">in dieser Notiz</span>
      {/if}
    </div>

    {@render verse()}

    {@render refChips()}
  </div>

  <footer class="rs-foot">
    <button
      type="button"
      class="btn btn-primary"
      data-testid="reader-insert-quote"
      onclick={() => void insertQuote()}>Vers-Text als Zitat einfügen</button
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
      data-side={side}
    >
      {@render content()}
    </aside>
  {:else if kind === "topsheet"}
    <!-- Einschub von oben (AppShell-Rasterzeile "reader"), ohne Scrim: die
         Notiz bleibt samt Tastatur bedienbar. -->
    <div
      class="rs-topsheet"
      data-testid="reader-surface"
      data-surface="topsheet"
      {@attach keepInputFocus}
      onanimationend={revealActiveRef}
    >
      <aside class="rs rs-topsheet-panel" aria-label="Bibelstelle">
        <header class="rs-top-head" data-testid="reader-head">
          <div class="rs-top-ref" data-testid="reader-ref">{activeRefLabel()}</div>
          <button
            type="button"
            class="rs-top-btn"
            data-testid="reader-prev"
            disabled={!bounds.hasPrev}
            aria-label="Vorheriges Kapitel"
            onclick={() => navChapter(-1)}>‹</button
          >
          <button
            type="button"
            class="rs-top-btn"
            data-testid="reader-next"
            disabled={!bounds.hasNext}
            aria-label="Nächstes Kapitel"
            onclick={() => navChapter(1)}>›</button
          >
          <button
            type="button"
            class="rs-top-btn"
            aria-label="Schließen"
            data-testid="reader-close"
            onclick={closeReader}>×</button
          >
        </header>
        <div class="rs-top-body">
          {@render verse()}
          <div class="rs-top-actions">
            <button
              type="button"
              class="btn btn-primary"
              data-testid="reader-insert-quote"
              onclick={() => void insertQuote()}>Als Zitat einfügen</button
            >
            <button
              type="button"
              class="btn btn-outline"
              data-testid="reader-copy"
              onclick={() => void copyVerse()}>Kopieren</button
            >
            <button
              type="button"
              class="btn btn-outline"
              data-testid="reader-share"
              onclick={shareVerse}>Teilen</button
            >
            {#if !isPhone()}
              <button
                type="button"
                class="btn btn-outline"
                data-testid="reader-settings"
                onclick={gotoSettings}>Einstellungen</button
              >
            {/if}
          </div>
          {@render refChips()}
        </div>
        {#if quoteMessage}
          <div class="rs-toast" data-testid="reader-quote-feedback" role="status">
            {quoteMessage}
          </div>
        {/if}
      </aside>
    </div>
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
      data-side={side}
    >
      {@render content()}
    </aside>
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
      <div class="rs-sheet-actions">
        <button
          type="button"
          class="btn btn-outline"
          data-testid="reader-copy"
          onclick={() => void copyVerse()}>Text kopieren</button
        >
        <button
          type="button"
          class="btn btn-outline"
          data-testid="reader-share"
          onclick={shareVerse}>Teilen</button
        >
      </div>
      <p class="rs-sheet-footnote">
        Tippe außerhalb des Popups, um zu schließen.
      </p>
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
  .rs-ico {
    color: var(--accent);
    flex: none;
  }
  .rs-head-title {
    font-size: 0.8125rem;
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
  .rs-ref {
    font-size: 1.5rem;
    line-height: 1.12;
    font-weight: 800;
    letter-spacing: -0.035em;
    margin: 5px 0 8px;
    overflow-wrap: break-word;
  }
  .rs-tags {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 14px;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    min-height: 22px;
    padding: 0 8px;
    border-radius: 6px;
    font-size: 0.65625rem;
    font-weight: 700;
    background: var(--accent);
    color: var(--on-accent);
  }
  .pill.neutral {
    background: var(--panel-3);
    color: var(--muted);
  }
  .pill.accent {
    background: var(--accent-soft);
    color: var(--accent-dark);
  }

  .rs-nav {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 9px;
    background: var(--panel-3);
    border-radius: 12px;
    margin-bottom: 14px;
  }
  .nav-arrow {
    width: 30px;
    height: 30px;
    border-radius: 9px;
    background: var(--panel);
    border: 1px solid var(--line);
    display: grid;
    place-items: center;
    color: var(--muted);
    font-size: 0.9375rem;
    cursor: pointer;
    flex: none;
  }
  .nav-arrow:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .nav-count {
    font-size: 0.71875rem;
    font-weight: 700;
    color: var(--muted);
  }
  .nav-ref {
    margin-left: auto;
    font-size: 0.65625rem;
    color: var(--faint);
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
  .rs-subhead {
    font-size: 0.625rem;
    font-weight: 800;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--faint);
    margin-bottom: 8px;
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
    flex: none;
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
  .btn-outline {
    background: var(--panel);
    border: 1px solid var(--line);
    color: var(--muted);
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
  .rs-sidebar[data-side="left"] {
    border-left: 0;
    border-right: 1px solid var(--line);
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
  .rs-sidesheet[data-side="left"] {
    left: 0;
    border-right: 1px solid var(--line);
  }

  /* --- Einschub von oben (Handy/Tablet) ------------------------------------- */
  .rs-topsheet {
    grid-area: reader;
    min-width: 0;
    position: relative;
    z-index: 5;
    display: grid;
    grid-template-rows: 1fr;
    animation: rs-slide-down 200ms ease-out;
  }
  /* Zeilenhöhe statt transform: die Notiz gleitet mit nach unten. */
  @keyframes rs-slide-down {
    from {
      grid-template-rows: 0fr;
    }
    to {
      grid-template-rows: 1fr;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .rs-topsheet {
      animation: none;
    }
  }
  .rs-topsheet-panel {
    position: relative;
    overflow: hidden;
    /* vh folgt der Tastatur (die WebView schrumpft); die Untergrenze hält im
       Querformat mindestens Kopfzeile und eine Textzeile sichtbar. */
    max-height: max(88px, min(40vh, 320px));
    background: var(--accent-soft);
    border-bottom: 1px solid var(--line-strong);
  }
  .rs-top-head {
    display: flex;
    align-items: center;
    flex: none;
    min-height: 44px;
    padding-left: 14px;
  }
  .rs-top-ref {
    flex: 1;
    min-width: 0;
    font-size: 1rem;
    font-weight: 800;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rs-top-btn {
    width: 44px;
    height: 44px;
    flex: none;
    border: 0;
    background: transparent;
    color: var(--text);
    font-size: 1.25rem;
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .rs-top-btn:disabled {
    opacity: 0.35;
  }
  .rs-top-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 0 14px 12px;
  }
  .rs-top-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 10px;
  }
  .rs-top-actions .btn {
    min-height: 44px;
    padding: 0 14px;
    border-radius: 11px;
  }
  .rs-topsheet .ref-chip {
    min-height: 44px;
  }
  .rs-topsheet .rs-toast {
    bottom: 8px;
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
    overflow-y: auto;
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
    padding-left: 0;
    padding-right: 0;
    overflow: visible;
  }
  .rs-sheet-actions {
    display: flex;
    gap: 8px;
    margin-top: 10px;
  }
  .rs-sheet-actions .btn {
    flex: 1;
    min-height: 44px;
    border-radius: 13px;
  }
  .rs-sheet-footnote {
    text-align: center;
    font-size: 0.65625rem;
    color: var(--faint);
    margin: 9px 0 0;
    line-height: 1.4;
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
