<script lang="ts">
  /**
   * Geführter Referenz-Picker (Tasks 7.8/7.9, design.md §6).
   *
   * Ablauf: Buchliste (bei mehrdeutigem Präfix) → Kapitel-Raster (1..N) →
   * Vers-Raster (1..M) mit Tap-Einzelauswahl und Zeiger-Zieh-Bereich in
   * beide Richtungen → Live-Zusammenfassung („Psalm 37:10–12 · 3 Verse") →
   * Bestätigung. Zurück/Abbrechen lassen den Text unverändert.
   *
   * Die Bestätigung emittiert nur Buch + Körper + Zitat-Override; das
   * Einfügen (Trigger-Ersatz, Zitat-Knoten, „Jedes Mal fragen") macht der
   * Editor über den gemeinsamen Einfüge-Service (lib/insertion.ts).
   *
   * Optik: desktop = schwebende Karte nahe dem Cursor; compact = Bottom
   * Sheet. Zieldmindestgröße 44×44 px (Touch), Raster ohne horizontales
   * Überlaufen (auch bei Psalm 119 mit 150 Kapiteln).
   */
  import { booksByPrefix, verseCount, type BookInfo } from "../lib/referenceEngine";
  import { bibleChapterVerseCount } from "../lib/api";
  import type { PickerSelection } from "../lib/insertion";
  import { settings } from "../lib/settings.svelte";
  import { onMount } from "svelte";
  import { dismissMobileKeyboard } from "../lib/mobileKeyboard";

  let {
    /** Getipptes Trigger-Fragment (Buchpräfix); "" = Toolbar-Modus
     * (alle Bücher, Einfügen an der Selektion). */
    query = "",
    /** Cursor-Koordinaten (fixed, Kartenpositionierung desktop). */
    x = 0,
    y = 0,
    /** Compact-Layout → Bottom Sheet statt schwebender Karte. */
    compact = false,
    /**
     * Phone-Dropdown (Nutzer-Wunsch Dez 2026): statt des Bottom-Sheet-Popups
     * fährt die Karte als hellgrünes Drop-down von OBEN ein, volle Breite.
     * Die Soft-Tastatur BLEIBT offen (kein `dismissMobileKeyboard`); ein Tap
     * auf den leicht abgedunkelten Bereich außerhalb der Karte schließt.
     */
    topdrop = false,
    /** Versanzahl-Lader (Test-Injektion; Standard: Tauri-Befehl). */
    verseCountLoader = bibleChapterVerseCount,
    onClose,
    onInsert = undefined as ((sel: PickerSelection) => void) | undefined,
    /** „NWT importieren" aus der Import-Aufforderung. */
    onImport = undefined as (() => void) | undefined,
  } = $props();

  type View = "books" | "chapters" | "verses" | "ask";

  let view = $state<View>("books");
  // svelte-ignore state_referenced_locally
  // Filter startet mit dem getippten Präfix; weitere Tipp-Stadien synct der
  // Effect unten (nur in der Buchliste), sonst würde manuelles Filtern
  // überschrieben.
  let filter = $state(query);
  let book = $state<BookInfo | null>(null);
  let chapter = $state(1);
  let verseFrom = $state<number | null>(null);
  let verseTo = $state<number | null>(null);
  /** Picker-Checkbox „Vers-Text als Zitat einfügen" (null = Default). */
  let quoteChoice = $state<boolean | null>(null);
  /** Versanzahl-Zustand des offenen Kapitels. */
  let verseCountState = $state<"loading" | number | null>("loading");
  const verseCountCache = new Map<string, number | null>();

  // Eindeutiger Treffer + „Bei eindeutigem Treffer direkt weiter" → sofort
  // ins Kapitel-Raster (Spec-Szenario). Sonst wartet die Buchliste.
  {
    // svelte-ignore state_referenced_locally
    // query wird bewusst nur beim Öffnen gelesen (Initialzustand); spätere
    // Tipp-Stadien synct der Effect unten in die Filterzeile.
    const initial = booksByPrefix(query, 30);
    // svelte-ignore state_referenced_locally
    if (query !== "" && initial.length === 1 && settings.directOnUniqueMatch) {
      book = initial[0] as BookInfo;
      view = "chapters";
    }
  }

  const matches = $derived(
    filter.trim() === "" ? booksByPrefix("", 66) : booksByPrefix(filter.trim(), 30),
  );

  /** Körper der aktuellen Auswahl (Verse oder ganzes Kapitel). */
  const selection = $derived.by<{
    body: { chapter: number; chapterEnd: number; verseSegments: [number, number][] | null };
    count: number;
  } | null>(() => {
    if (!book) return null;
    if (verseFrom === null || verseTo === null) {
      return { body: { chapter, chapterEnd: chapter, verseSegments: null }, count: 0 };
    }
    const body = {
      chapter,
      chapterEnd: chapter,
      verseSegments: [[verseFrom, verseTo]] as [number, number][],
    };
    return { body, count: verseCount(body) };
  });

  /** Live-Zusammenfassung, z. B. „Psalm 37:10–12 · 3 Verse". */
  const summary = $derived.by(() => {
    if (!book) return "Buch wählen …";
    const sel = selection;
    if (!sel || sel.count === 0) return `${book.name} ${chapter} · ganzes Kapitel`;
    const a = verseFrom as number;
    const b = verseTo as number;
    const range = a === b ? `${a}` : `${a}–${b}`;
    return `${book.name} ${chapter}:${range} · ${sel.count} ${sel.count === 1 ? "Vers" : "Verse"}`;
  });

  /** Zitat-Override für die Bestätigung (Checkbox > Default/Fragen). */
  function resolveQuoteOverride(): boolean | null {
    if (quoteChoice !== null) return quoteChoice;
    if (settings.insertDefault === "ask") return null; // Rückfrage im Picker
    return settings.insertDefault === "reference_quote";
  }

  function emitInsert(quoteOverride: boolean | null): void {
    if (!book || !selection) return;
    onInsert?.({ book: book.number, body: selection.body, quoteOverride });
  }

  function confirm(): void {
    const override = resolveQuoteOverride();
    if (override === null) {
      view = "ask"; // „Jedes Mal fragen"
      return;
    }
    emitInsert(override);
  }

  function selectBook(b: BookInfo): void {
    book = b;
    chapter = 1;
    verseFrom = null;
    verseTo = null;
    view = "chapters";
  }

  function openChapter(ch: number): void {
    chapter = ch;
    verseFrom = null;
    verseTo = null; // Kapitelwechsel löscht die Verswahl (Spec).
    view = "verses";
  }

  function setVerseRange(a: number, b: number): void {
    verseFrom = Math.min(a, b);
    verseTo = Math.max(a, b);
  }

  // Beim Öffnen die Soft-Tastatur schließen, damit der Picker auf Mobile
  // nicht hinter der Tastatur verschwindet (#21). Ausnahme `topdrop`: das
  // Phone-Dropdown fährt oben ein und lässt die Tastatur bewusst offen
  // (Nutzer-Wunsch Dez 2026 — „die Tastatur soll bleiben").
  onMount(() => {
    if (!topdrop) dismissMobileKeyboard();
  });

  // Versanzahl des offenen Kapitels laden (Cache; ohne NWT → Import-Prompt).
  $effect(() => {
    if (view !== "verses" || !book) return;
    const b = book;
    const ch = chapter;
    const key = `${b.number}-${ch}`;
    if (verseCountCache.has(key)) {
      verseCountState = verseCountCache.get(key) as number | null;
      return;
    }
    verseCountState = "loading";
    let cancelled = false;
    verseCountLoader(b.number, ch).then((n) => {
      if (cancelled) return;
      verseCountCache.set(key, n);
      verseCountState = n;
    });
    return () => {
      cancelled = true;
    };
  });

  // Zeiger-Ziehen über Versnummern (Pointer Capture, beide Richtungen).
  // Nach einem echten Ziehe-Vorgang wird der folgende Klick unterdrückt,
  // damit die Range nicht auf den letzten Vers kollabiert.
  let dragAnchor = $state<number | null>(null);
  let dragMoved = false;
  let suppressClick = false;

  function onVersePointerDown(e: PointerEvent, v: number): void {
    dragAnchor = v;
    dragMoved = false;
    setVerseRange(v, v);
    const el = e.currentTarget as HTMLElement | null;
    if (el && typeof el.setPointerCapture === "function") {
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // jsdom u. E.: Pointer-Capture ist optional.
      }
    }
  }

  function onVersePointerMove(e: PointerEvent): void {
    if (dragAnchor === null) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const btn = el?.closest?.("[data-verse]");
    if (!btn) return;
    const v = Number(btn.getAttribute("data-verse"));
    if (!Number.isFinite(v) || v <= 0) return;
    setVerseRange(dragAnchor, v);
    if (verseFrom !== verseTo) dragMoved = true;
  }

  function onVersePointerUp(): void {
    if (dragMoved) suppressClick = true;
    dragAnchor = null;
    dragMoved = false;
  }

  function onVerseClick(v: number): void {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    setVerseRange(v, v);
  }

  function back(): void {
    if (view === "ask") {
      view = "verses";
      return;
    }
    if (view === "verses") {
      view = "chapters";
      verseFrom = null;
      verseTo = null;
      return;
    }
    if (view === "chapters") {
      view = "books";
      book = null;
    }
  }

  function dismiss(): void {
    onClose();
  }

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape") {
      e.stopPropagation();
      dismiss();
    }
  }

  // Kartenposition (desktop): nahe dem Cursor, im Viewport gehalten.
  const cardStyle = $derived.by(() => {
    if (compact || topdrop) return "";
    const w = 320;
    const left = Math.min(Math.max(x - w / 2, 8), Math.max(window.innerWidth - w - 8, 8));
    const top = Math.min(Math.max(y + 10, 8), Math.max(window.innerHeight - 380, 8));
    return `left:${left}px;top:${top}px;width:${w}px;`;
  });

  // Trigger-Änderung von oben übernehmen (Weitertippen bei offener Liste).
  $effect(() => {
    const q = query;
    if (view === "books") filter = q;
  });
</script>

<svelte:window onkeydown={onKeydown} />

<!-- Scrim: Klick außerhalb schließt (Text bleibt unverändert). Tastatur
     Nutzerdismiss über Escape (svelte:window) und Zurück/Abbrechen-Knöpfe —
     der Scrim selbst ist nur Komfort. -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class={["picker-scrim", compact && "bottom-sheet", topdrop && "top-drop"]}
  onclick={(e) => {
    if (e.target === e.currentTarget) dismiss();
  }}
>
  <div
    class={["picker-card", compact && "compact", topdrop && "topdrop"]}
    style={cardStyle}
    role="dialog"
    aria-modal="false"
    aria-label="Bibelstelle wählen"
    data-testid="ref-picker"
  >
    <div class="picker-head">
      {#if view !== "books"}
        <button
          type="button"
          class="picker-back"
          aria-label="Zurück"
          data-testid="picker-back"
          onclick={back}
        >
          <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
      {/if}
      <div class="picker-title">
        {#if view === "books"}
          Bibelbuch
        {:else if view === "chapters"}
          {book?.name} – Kapitel
        {:else if view === "ask"}
          Zitat einfügen?
        {:else}
          {book?.name} {chapter} – Vers
        {/if}
      </div>
      <button
        type="button"
        class="picker-dismiss"
        aria-label="Abbrechen"
        data-testid="picker-dismiss"
        onclick={dismiss}
      >✕</button>
    </div>

    {#if view === "books"}
      <div class="picker-body">
        <input
          class="picker-filter"
          type="search"
          placeholder="Buch suchen …"
          aria-label="Buch suchen"
          data-testid="picker-filter"
          bind:value={filter}
        />
        <ul class="book-list" data-testid="picker-books">
          {#each matches as b (b.number)}
            <li>
              <button
                type="button"
                class="book-row"
                data-testid="picker-book-{b.number}"
                onclick={() => selectBook(b)}
              >
                <span class="book-name">{b.name}</span>
                <span class="book-chapters">{b.chapters} Kapitel</span>
              </button>
            </li>
          {:else}
            <li class="book-empty" data-testid="picker-no-matches">Kein Buch gefunden.</li>
          {/each}
        </ul>
      </div>
    {:else if view === "chapters"}
      <div class="picker-body">
        <div class="num-grid" data-testid="picker-chapters">
          {#each Array.from({ length: book?.chapters ?? 0 }, (_, i) => i + 1) as ch (ch)}
            <button
              type="button"
              class="num-btn"
              data-testid="picker-chapter-{ch}"
              onclick={() => openChapter(ch)}
            >{ch}</button>
          {/each}
        </div>
      </div>
    {:else if view === "verses"}
      <div class="picker-body">
        {#if verseCountState === "loading"}
          <p class="picker-hint" data-testid="picker-loading">Lädt …</p>
        {:else if verseCountState === null}
          <!-- NWT fehlt: Import-Aufforderung statt Vers-Text (Spec). -->
          <div class="import-prompt" data-testid="picker-import-prompt">
            <p>
              Für den Vers-Text muss die NWT-Bibel importiert sein. Über
              Zurück lässt sich auch das ganze Kapitel einfügen.
            </p>
            {#if onImport}
              <button type="button" class="btn" data-testid="picker-import-btn" onclick={onImport}>
                NWT importieren
              </button>
            {/if}
          </div>
        {:else}
          <!-- Zieh-Bereich für Vers-Ranges; interaktiv sind die Vers-Knöpfe
               darin, der Container trägt nur die Pointer-Listener. -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            class="num-grid"
            data-testid="picker-verses"
            onpointermove={onVersePointerMove}
            onpointerup={onVersePointerUp}
            onpointercancel={onVersePointerUp}
          >
            {#each Array.from({ length: verseCountState as number }, (_, i) => i + 1) as v (v)}
              <button
                type="button"
                class={[
                  "num-btn",
                  verseFrom !== null && v >= (verseFrom as number) &&
                    v <= (verseTo as number) &&
                    "selected",
                ]}
                data-verse={v}
                data-testid="picker-verse-{v}"
                onpointerdown={(e) => onVersePointerDown(e, v)}
                onclick={() => onVerseClick(v)}
              >{v}</button>
            {/each}
          </div>
          <label class="quote-check">
            <input
              type="checkbox"
              data-testid="picker-quote-checkbox"
              checked={quoteChoice === true}
              onchange={(e) => {
                quoteChoice = (e.currentTarget as HTMLInputElement).checked;
              }}
            />
            Vers-Text als Zitat einfügen
          </label>
        {/if}
      </div>
    {:else}
      <!-- „Jedes Mal fragen": Rückfrage vor dem Einfügen. -->
      <div class="picker-body ask-body" data-testid="picker-ask">
        <p>Vers-Text als Zitat einfügen?</p>
        <div class="ask-actions">
          <button
            type="button"
            class="btn"
            data-testid="picker-ask-reference"
            onclick={() => emitInsert(false)}
          >
            Nur Bibelstelle
          </button>
          <button
            type="button"
            class="btn btn-primary"
            data-testid="picker-ask-quote"
            onclick={() => emitInsert(true)}
          >
            Stelle + Zitat
          </button>
        </div>
      </div>
    {/if}

    {#if view === "chapters" || view === "verses"}
      <div class="picker-foot">
        <div class="picker-summary" role="status" data-testid="picker-summary">
          {summary}
        </div>
        {#if view === "verses" && verseCountState !== null && verseCountState !== "loading"}
          <button
            type="button"
            class="btn btn-primary"
            data-testid="picker-confirm"
            disabled={verseFrom === null}
            onclick={confirm}
          >
            Einfügen
          </button>
        {:else if view === "chapters"}
          <!-- Kapitel-only einfügen geht immer (auch ohne NWT). -->
          <button
            type="button"
            class="btn"
            data-testid="picker-confirm-chapter"
            onclick={() => {
              const override = resolveQuoteOverride();
              if (override === null) {
                view = "ask";
                return;
              }
              if (book) {
                onInsert?.({
                  book: book.number,
                  body: { chapter, chapterEnd: chapter, verseSegments: null },
                  quoteOverride: override,
                });
              }
            }}
          >
            Kapitel einfügen
          </button>
        {/if}
      </div>
    {/if}
  </div>
</div>

<style>
  .picker-scrim {
    position: fixed;
    inset: 0;
    z-index: 70;
    background: transparent;
  }
  /* Compact: Bottom Sheet (volle Breite, unten verankert). */
  .picker-scrim.bottom-sheet {
    background: rgba(24, 31, 26, 0.35);
    display: flex;
    align-items: flex-end;
  }
  /* Phone-Drop-down (Dez 2026): Karte fährt hellgrün von oben ein,
     volle Breite, unter der App-Leiste; kein dunkles Sheet, damit der
     Eindruck eines Drop-downs bleibt. Klick außerhalb schließt. */
  .picker-scrim.top-drop {
    background: rgba(24, 31, 26, 0.2);
    display: flex;
    align-items: flex-start;
  }
  .picker-card {
    position: fixed;
    max-height: min(480px, 78vh);
    display: flex;
    flex-direction: column;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 12px;
    box-shadow: 0 12px 32px rgba(15, 23, 18, 0.24);
    overflow: hidden;
  }
  .picker-card.compact {
    position: static;
    width: 100%;
    max-height: 72vh;
    border-radius: 14px 14px 0 0;
  }
  /* Phone-Drop-down: hellgrüne Karte (Akzent-Weich, Nutzer-Wunsch
     Dez 2026), oben am Viewport-Rand, unten abgerundet. */
  .picker-card.topdrop {
    position: static;
    width: 100%;
    max-height: min(560px, 72vh);
    border-radius: 0 0 14px 14px;
    border-top: 0;
    background: var(--accent-soft);
  }
  .picker-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--line);
    flex: none;
  }
  .picker-title {
    flex: 1;
    min-width: 0;
    font-weight: 700;
    font-size: 0.875rem;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .picker-back,
  .picker-dismiss {
    width: 44px;
    min-height: 44px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 8px;
    background: none;
    color: var(--muted);
    cursor: pointer;
    font-size: 0.9375rem;
  }
  .picker-back:hover,
  .picker-dismiss:hover {
    background: var(--line);
    color: var(--text);
  }
  .picker-body {
    overflow-y: auto;
    padding: 10px;
    flex: 1;
    min-height: 0;
  }
  .picker-hint {
    color: var(--muted);
    font-size: 0.875rem;
    padding: 8px 4px;
  }
  .picker-filter {
    width: 100%;
    min-height: 44px;
    padding: 8px 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--bg);
    color: var(--text);
    font: inherit;
    margin-bottom: 8px;
  }
  .book-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .book-row {
    width: 100%;
    min-height: 44px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 12px;
    border: 0;
    border-radius: 8px;
    background: none;
    color: var(--text);
    font: inherit;
    cursor: pointer;
    text-align: left;
  }
  .book-row:hover {
    background: var(--line);
  }
  .book-name {
    font-weight: 600;
  }
  .book-chapters {
    color: var(--muted);
    font-size: 0.8125rem;
    white-space: nowrap;
  }
  .book-empty {
    color: var(--muted);
    padding: 10px 12px;
    font-size: 0.875rem;
  }
  /* Raster: 44px-Mindestzelle, umbrechend — kein Überlauf bei Psalm 119. */
  .num-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(44px, 1fr));
    gap: 4px;
  }
  .num-btn {
    min-width: 44px;
    min-height: 44px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--bg);
    color: var(--text);
    font: inherit;
    font-size: 0.875rem;
    cursor: pointer;
    touch-action: none; /* Zeiger-Ziehen ohne Scroll-Konflikt */
    user-select: none;
    -webkit-user-select: none;
  }
  .num-btn:hover {
    border-color: var(--accent);
  }
  .num-btn.selected {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
    font-weight: 700;
  }
  .quote-check {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 10px;
    min-height: 44px;
    font-size: 0.875rem;
    color: var(--text);
    cursor: pointer;
  }
  .quote-check input {
    width: 18px;
    height: 18px;
    accent-color: var(--accent);
  }
  .import-prompt {
    padding: 8px 4px;
    font-size: 0.875rem;
    color: var(--muted);
    display: flex;
    flex-direction: column;
    gap: 10px;
    align-items: flex-start;
  }
  .ask-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .ask-body p {
    margin: 0;
    font-weight: 600;
    color: var(--text);
  }
  .ask-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .picker-foot {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border-top: 1px solid var(--line);
    flex: none;
  }
  .picker-summary {
    flex: 1;
    min-width: 0;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>