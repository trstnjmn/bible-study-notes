<script lang="ts">
  /**
   * Bibel-Bereich (Task 8.5–8.9, OpenSpec bible-reader).
   *
   * Eigener Bereich in der Hauptnavigation (alle Layouts): Übersicht mit
   * Suchfeld, „Weiterlesen“-Karte und Bücher-Raster (Altes/Neues Testament),
   * Kapitel-Raster und Kapitel-Leser mit Vers-Auswahl (Tap + Ziehen) und
   * Einfüge-Aktionsleiste. Text ausschließlich aus der lokal importierten
   * NWT; ohne Import zeigt alles die Import-Aufforderung. Kein Netzwerk.
   *
   * Aufbau folgt docs/mockups/bible-phone-books.html (Übersicht) und
   * common.css (`.bible-search`, `.continue-card`, `.testament-tabs`,
   * `.book-grid`, `.section-row`, `.verse-actionbar`).
   */
  import { onMount } from "svelte";
  import { setActiveArea, registerNavUpHandler } from "../lib/state.svelte";
  import { appStatus } from "../lib/status.svelte";
  import {
    BOOKS,
    book as bookInfo,
    formatReference,
    type ReferenceBody,
  } from "../lib/referenceEngine";
  import { settings } from "../lib/settings.svelte";
  import {
    bibleChapterVerses,
    bibleSearch,
    readingStateGet,
    readingStateSet,
    type ChapterVerse,
    type BibleSearchResult,
    type ReadingPosition,
    type SearchHit,
  } from "../lib/api";
  import ImportHint from "./ImportHint.svelte";
  import ActionIcon from "./ActionIcon.svelte";
  import { backend, refreshNotes, selectNote } from "../lib/state.svelte";
  import type { DocJSON } from "../lib/richtext";

  // --- Navigation: Übersicht → Kapitel → Leser ---------------------------
  let view = $state<"overview" | "chapters" | "reader">("overview");
  let book = $state<number | null>(null);
  let chapter = $state<number | null>(null);
  let testament = $state<"ot" | "nt">("ot");

  // --- Kapitel-Inhalt und Vers-Auswahl -----------------------------------
  let verses = $state<ChapterVerse[] | null>(null);
  let versesLoading = $state(false);
  /** Auswahl (immer from <= to); null = keine Auswahl. */
  let sel = $state<{ from: number; to: number } | null>(null);
  /** Vers-Fokus nach einem Referenz-Suchtreffer. */
  let focusVerse = $state<number | null>(null);
  /** Ziehpunkt für die Bereichsauswahl (kein Render-Zustand). */
  let dragAnchor: number | null = null;

  // --- Suche --------------------------------------------------------------
  let query = $state("");
  let searching = $state(false);
  let searchResults = $state<BibleSearchResult | null>(null);

  // --- „Weiterlesen“-Karte --------------------------------------------------
  let lastPosition = $state<ReadingPosition | null>(null);

  // --- Einfüge-Rückmeldung --------------------------------------------------
  let insertMessage = $state<string | null>(null);

  const bookList = $derived(
    BOOKS.filter((b) => (testament === "ot" ? b.number <= 39 : b.number >= 40)),
  );
  const currentBook = $derived(book !== null ? bookInfo(book) : null);

  onMount(async () => {
    lastPosition = await readingStateGet();
  });

  // Zeiger-Ende global beenden (Ziehen kann außerhalb enden).
  onMount(() => {
    const up = (): void => {
      dragAnchor = null;
    };
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  });

  // Nav-Knopf im aktiven Bereich (Nutzer-Feedback Dez 2026): der
  // Bereichs-Zustand (Übersicht/Kapitel/Leser) lebt in dieser Komponente —
  // der registrierte Handler führt den Druck auf die Übersicht zurück.
  onMount(() =>
    registerNavUpHandler("bibel", () => {
      if (view === "overview") {
        if (searchResults === null) return false;
        searchResults = null;
        return true;
      }
      gotoOverview();
      return true;
    }),
  );

  // Fokus-Vers nach Render in die Mitte scrollen (jsdom: Methode fehlt →
  // optional chaining überspringt).
  $effect(() => {
    const v = focusVerse;
    if (v === null || view !== "reader") return;
    queueMicrotask(() => {
      const el = document.querySelector(`[data-testid="bible-verse-${v}"]`);
      el?.scrollIntoView?.({ block: "center" });
    });
  });

  // --- View-Wechsel ---------------------------------------------------------
  function gotoOverview(): void {
    view = "overview";
    book = null;
    chapter = null;
    sel = null;
    verses = null;
    focusVerse = null;
  }

  function openBook(b: number): void {
    book = b;
    chapter = null;
    sel = null;
    verses = null;
    focusVerse = null;
    view = "chapters";
  }

  async function openChapterIn(
    b: number,
    ch: number,
    focus?: { from: number | null; to: number | null },
  ): Promise<void> {
    book = b;
    chapter = ch;
    sel = null;
    focusVerse = focus?.from ?? null;
    searchResults = null;
    view = "reader";
    await loadVerses(b, ch);
  }

  async function loadVerses(b: number, ch: number): Promise<void> {
    versesLoading = true;
    verses = null;
    const data = await bibleChapterVerses(b, ch);
    verses = data;
    versesLoading = false;
    // Lese-Position persistieren (nur bei nicht-leeren Kapiteln; der Getter
    // validiert gegen Buch-/Kapitel-/Vers-Grenzen und liefert nach einem
    // NWT-Austausch null, dann verschwindet die „Weiterlesen“-Karte).
    if (data && data.length > 0) {
      await readingStateSet(b, ch, data[0].verse);
    }
  }

  function prevChapter(): void {
    if (book === null || chapter === null || chapter <= 1) return;
    void openChapterIn(book, chapter - 1);
  }

  function nextChapter(): void {
    if (book === null || chapter === null || currentBook === null) return;
    if (chapter >= currentBook.chapters) return;
    void openChapterIn(book, chapter + 1);
  }

  // --- Vers-Auswahl (Tap einzeln, Ziehen zusammenhängend) -------------------
  function onVerseDown(v: number): void {
    dragAnchor = v;
    sel = { from: v, to: v };
    focusVerse = null;
  }

  /** Vers unter dem Zeiger finden. Bei Touch fängt das Ursprungselement
   * alle Pointer-Events ab; elementFromPoint ist daher die verlässliche
   * Quelle, mit Fallback auf das Event-Ziel. */
  function verseUnderPointer(e: PointerEvent): number | null {
    if (typeof document.elementFromPoint === "function") {
      const hit = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest?.("[data-verse]");
      if (hit) return Number((hit as HTMLElement).dataset.verse);
    }
    const t = (e.target as Element | null)?.closest?.("[data-verse]");
    return t ? Number((t as HTMLElement).dataset.verse) : null;
  }

  function onVerseMove(e: PointerEvent): void {
    if (dragAnchor === null) return;
    const v = verseUnderPointer(e);
    if (v === null || Number.isNaN(v) || v === dragAnchor) return;
    sel = { from: Math.min(dragAnchor, v), to: Math.max(dragAnchor, v) };
  }

  function onVerseUp(): void {
    dragAnchor = null;
  }

  // --- Aktionsleiste ---------------------------------------------------------
  const selBody = $derived.by((): ReferenceBody | null => {
    if (sel === null || chapter === null) return null;
    return {
      chapter,
      chapterEnd: chapter,
      verseSegments: [[sel.from, sel.to]],
    };
  });

  const selLabel = $derived.by(() => {
    if (sel === null || book === null) return "";
    const body = selBody;
    if (!body) return "";
    const count = sel.to - sel.from + 1;
    const ref = formatReference(book, body, settings.referenceFormat) ?? "";
    return `${ref} · ${count} ${count === 1 ? "Vers" : "Verse"}`;
  });

  /** Erzeugt eine neue Notiz mit dem markierten Bibeltext als Zitat und
   *  springt direkt in den Editor (Issue #19). */
  async function createNoteFromSelection(): Promise<void> {
    if (sel === null || book === null || !verses) return;
    const body = selBody;
    if (!body) return;
    // Lokale Kopie: TS behält die Null-Prüfung in Callbacks nicht bei.
    const from = sel.from;
    const to = sel.to;
    const quoteText = verses
      .filter((v) => v.verse >= from && v.verse <= to)
      .map((v) => v.text)
      .join(" ");
    const refLabel = formatReference(book, body, settings.referenceFormat) ?? "";
    const title = refLabel || "Bibelstelle";
    const doc: DocJSON = {
      type: "doc",
      content: [
        {
          type: "bibleQuote",
          attrs: {
            reference: title,
            translation: "NWT",
            style: settings.quoteStyle,
          },
          content: quoteText
            ? [{ type: "paragraph", content: [{ type: "text", text: quoteText }] }]
            : [{ type: "paragraph" }],
        },
        { type: "paragraph" },
      ],
    };
    try {
      const created = await backend.createNote({
        title,
        bodyText: quoteText,
        bodyJson: doc,
        sourceKind: "manual",
      });
      await refreshNotes();
      setActiveArea("notizen");
      selectNote(created.id);
    } catch {
      insertMessage = "Neue Notiz konnte nicht erstellt werden.";
      window.setTimeout(() => {
        insertMessage = null;
      }, 2600);
    }
  }

  // --- Suche -------------------------------------------------------------------
  async function runSearch(): Promise<void> {
    const q = query.trim();
    if (!q || !appStatus.hasBible || searching) return;
    searching = true;
    let res: BibleSearchResult;
    try {
      res = await bibleSearch(q);
    } catch {
      searching = false;
      insertMessage = "Die Suche konnte nicht ausgeführt werden. Bitte erneut versuchen.";
      window.setTimeout(() => {
        insertMessage = null;
      }, 2600);
      return;
    }
    searching = false;
    if (res.kind === "reference" && res.book !== null && res.chapter !== null) {
      // Gültige Referenz: Kapitel öffnen und Vers fokussieren/hervorheben.
      query = "";
      await openChapterIn(res.book, res.chapter, { from: res.from, to: res.to });
      return;
    }
    searchResults = res; // "keyword" (Trefferliste) oder "none"
  }

  /** Snippet in Text-/Highlight-Teile zerlegen. */
  function snippetParts(hit: SearchHit): { text: string; hl: boolean }[] {
    const parts: { text: string; hl: boolean }[] = [];
    let pos = 0;
    for (const [a, b] of hit.highlights) {
      if (a > pos) parts.push({ text: hit.snippet.slice(pos, a), hl: false });
      parts.push({ text: hit.snippet.slice(a, b), hl: true });
      pos = b;
    }
    if (pos < hit.snippet.length) {
      parts.push({ text: hit.snippet.slice(pos), hl: false });
    }
    return parts;
  }

  function gotoImport(): void {
    setActiveArea("import");
  }
</script>

<section class="bible-area" data-testid="bible-area">
  {#if !appStatus.hasBible}
    <!-- NWT fehlt: Import-Aufforderung statt Inhalte (Spec). -->
    <div class="bible-import" data-testid="bible-import-prompt">
      <h1 class="bible-title">Bibel</h1>
      <p>
        Noch keine Bibel-Datenbank auf diesem Gerät. Importiere die von dir
        selbst bereitgestellte NWT-Datei (EPUB), um offline zu lesen und
        suchen zu können.
      </p>
      <ImportHint kind="bible" />
      <button
        type="button"
        class="btn btn-primary"
        data-testid="bible-import-btn"
        onclick={gotoImport}>NWT importieren</button
      >
    </div>
  {:else if view === "overview"}
    <div class="bible-overview" data-testid="bible-overview">
      <h1 class="bible-title">Bibel</h1>
      <form
        class="bible-search"
        data-testid="bible-search"
        onsubmit={(e) => {
          e.preventDefault();
          void runSearch();
        }}
      >
        <input
          type="search"
          bind:value={query}
          placeholder="Referenz oder Stichwort …"
          aria-label="Bibel durchsuchen"
          data-testid="bible-search-input"
        />
      </form>
      {#if searching}
        <p class="bible-hint" data-testid="bible-search-loading">Suche …</p>
      {/if}
      {#if searchResults}
        <div class="bible-results" data-testid="bible-search-results">
          <div class="section-row">
            <span>Ergebnisse</span>
            <button
              type="button"
              class="link-btn"
              data-testid="search-back"
              onclick={() => {
                searchResults = null;
              }}>Zurück</button
            >
          </div>
          {#if searchResults.kind === "keyword" && searchResults.hits.length > 0}
            {#each searchResults.hits as hit (hit.book + "-" + hit.chapter + "-" + hit.verse)}
              <button
                type="button"
                class="search-hit"
                data-testid={`search-hit-${hit.book}-${hit.chapter}-${hit.verse}`}
                onclick={() =>
                  openChapterIn(hit.book, hit.chapter, {
                    from: hit.verse,
                    to: hit.verse,
                  })}
              >
                <span class="hit-ref"
                  >{hit.bookName} {hit.chapter}:{hit.verse}</span
                >
                <span class="hit-snippet"
                  >{#each snippetParts(hit) as p, i}
                    <mark class={p.hl ? "hl" : ""} data-testid={`snippet-hl-${i}`}
                      >{p.text}</mark
                    >
                  {/each}</span
                >
              </button>
            {/each}
          {:else}
            <p class="bible-empty" data-testid="search-empty">
              Keine Treffer für „{query.trim()}“. Prüfe die Schreibweise oder
              versuche ein Stichwort.
            </p>
          {/if}
        </div>
      {:else}
        {#if lastPosition}
          <button
            type="button"
            class="continue-card"
            data-testid="continue-card"
            onclick={() =>
              lastPosition &&
              openChapterIn(lastPosition.book, lastPosition.chapter)}
          >
            <span class="cc-main">
              <span class="cc-kicker">Weiterlesen</span>
              <span class="cc-book" data-testid="continue-book"
                >{bookInfo(lastPosition.book)?.name ?? ""}</span
              >
              <span class="cc-meta"
                >Kapitel {lastPosition.chapter} · zuletzt gelesen</span
              >
            </span>
            <!-- Mobile-Polish (5.4): „›"-Glyph → Pfeil-Icon aus der Map
                 („Weiterlesen" rechts); die Karten-Labels bleiben auf
                 allen Geräten (kein m-swap — die Karte ist kein
                 Text-Knopf). -->
            <span class="cc-go" aria-hidden="true">
              <ActionIcon name="arrow" />
            </span>
          </button>
        {/if}
        <div class="section-row">
          <span>Bücher</span>
          <span class="muted">66 Bücher · NWT</span>
        </div>
        <div class="testament-tabs" role="tablist" aria-label="Testament">
          <button
            type="button"
            role="tab"
            aria-selected={testament === "ot"}
            class={["tt", testament === "ot" ? "active" : ""]}
            data-testid="tab-ot"
            onclick={() => {
              testament = "ot";
            }}>Altes Testament · 39</button
          >
          <button
            type="button"
            role="tab"
            aria-selected={testament === "nt"}
            class={["tt", testament === "nt" ? "active" : ""]}
            data-testid="tab-nt"
            onclick={() => {
              testament = "nt";
            }}>Neues Testament · 27</button
          >
        </div>
        <div class="book-grid" data-testid="book-grid">
          {#each bookList as b (b.number)}
            <button
              type="button"
              class="book-tile"
              data-testid={`book-${b.number}`}
              onclick={() => openBook(b.number)}
            >
              <span class="bt-main">
                <span class="book-tile-name">{b.name}</span>
                <span class="book-tile-count">{b.chapters} Kapitel</span>
              </span>
              <span class="chev" aria-hidden="true">›</span>
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {:else if view === "chapters"}
    <div class="bible-chapters" data-testid="bible-chapters">
      <header class="bc-head">
        <button
          type="button"
          class="icon-btn"
          data-testid="chapters-back"
          aria-label="Zur Übersicht"
          onclick={gotoOverview}>‹</button
        >
        <h1 class="bc-title" data-testid="chapters-title"
          >{currentBook?.name ?? ""}</h1
        >
      </header>
      <div class="chapter-grid" data-testid="chapter-grid">
        {#each Array.from({ length: currentBook?.chapters ?? 0 }, (_, i) => i + 1) as ch}
          <button
            type="button"
            class="ch-btn"
            data-testid={`chapter-${ch}`}
            onclick={() => book !== null && openChapterIn(book, ch)}
            >{ch}</button
          >
        {/each}
      </div>
    </div>
  {:else}
    <!-- Kapitel-Leser (view === "reader"). -->
    <div class="bible-reader" data-testid="bible-reader">
      <header class="br-head">
        <button
          type="button"
          class="icon-btn"
          data-testid="reader-back"
          aria-label="Zur Kapitelebene"
          onclick={() => {
            view = "chapters";
            sel = null;
            focusVerse = null;
          }}>‹</button
        >
        <h1 class="br-title" data-testid="reader-title"
          >{currentBook?.name ?? ""} {chapter ?? ""}</h1
        >
        <div class="br-nav">
          <button
            type="button"
            class="icon-btn"
            data-testid="chapter-prev"
            disabled={chapter === null || chapter <= 1}
            aria-label="Vorheriges Kapitel"
            onclick={prevChapter}>‹</button
          >
          <select
            class="chapter-select"
            data-testid="chapter-select"
            aria-label="Kapitel wählen"
            value={chapter ?? 1}
            onchange={(e) => {
              const v = Number((e.currentTarget as HTMLSelectElement).value);
              if (book !== null) void openChapterIn(book, v);
            }}
          >
            {#each Array.from({ length: currentBook?.chapters ?? 0 }, (_, i) => i + 1) as ch}
              <option value={ch}>{ch}</option>
            {/each}
          </select>
          <button
            type="button"
            class="icon-btn"
            data-testid="chapter-next"
            disabled={chapter === null || currentBook === null || chapter >= currentBook.chapters}
            aria-label="Nächstes Kapitel"
            onclick={nextChapter}>›</button
          >
        </div>
      </header>
      {#if versesLoading}
        <p class="bible-hint" data-testid="reader-loading">Lädt …</p>
      {:else if verses === null}
        <div class="bible-import" data-testid="reader-import-prompt">
          <p>Für den Bibeltext muss die NWT-Bibel importiert sein.</p>
          <button
            type="button"
            class="btn btn-primary"
            data-testid="reader-import-btn"
            onclick={gotoImport}>NWT importieren</button
          >
        </div>
      {:else}
        <div
          class="verse-list"
          role="group"
          aria-label="Verse dieses Kapitels"
          data-testid="verse-list"
          onpointermove={onVerseMove}
          onpointerup={onVerseUp}
        >
          {#each verses as v (v.verse)}
            <p
              class={[
                "verse",
                sel !== null && v.verse >= sel.from && v.verse <= sel.to
                  ? "selected"
                  : "",
                focusVerse === v.verse ? "focused" : "",
              ]}
              data-verse={v.verse}
              data-testid={`bible-verse-${v.verse}`}
              onpointerdown={() => onVerseDown(v.verse)}
            >
              <span class="verse-num">{v.verse}</span>
              <span class="verse-text">{v.text}</span>
            </p>
          {/each}
        </div>
        {#if sel !== null}
          <div class="verse-actionbar" data-testid="verse-actionbar">
            <span class="va-ref" data-testid="va-label">{selLabel}</span>
            <!-- Mobile-Polish (5.2): m-swap — Desktop zeigt „Neue Notiz
                 erstellen", `.app-shell.mobile` das Plus-Icon; aria-label
                 erhält den accessible-Namen, wenn der Text versteckt ist. -->
            <button
              type="button"
              class="va-btn primary m-swap"
              aria-label="Neue Notiz erstellen"
              data-testid="va-insert"
              onclick={() => void createNoteFromSelection()}
            >
              <ActionIcon name="plus" />
              <span class="btn-text">Neue Notiz erstellen</span>
            </button>
          </div>
        {/if}
      {/if}
    </div>
  {/if}
  {#if insertMessage}
    <div class="insert-toast" data-testid="insert-feedback" role="status">
      {insertMessage}
    </div>
  {/if}
</section>

<style>
  .bible-area {
    position: relative;
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    color: var(--text);
    overflow: hidden;
  }
  .bible-title {
    font-size: 1.375rem;
    font-weight: 800;
    letter-spacing: -0.03em;
    margin: 0 0 10px;
  }
  .bible-hint {
    font-size: 0.75rem;
    color: var(--muted);
    margin: 6px 0;
  }
  .bible-empty {
    font-size: 0.8125rem;
    color: var(--muted);
    line-height: 1.5;
    margin: 10px 0;
  }
  .muted {
    color: var(--faint);
    font-size: 0.65625rem;
    font-weight: 500;
    letter-spacing: 0;
    text-transform: none;
  }

  /* Import-Aufforderung (NWT fehlt). */
  .bible-import {
    margin: auto;
    max-width: 420px;
    text-align: center;
    padding: 24px;
  }
  .bible-import p {
    font-size: 0.84375rem;
    color: var(--muted);
    line-height: 1.55;
    margin: 8px 0 16px;
  }
  .btn {
    border: 0;
    border-radius: 12px;
    font: inherit;
    font-size: 0.8125rem;
    font-weight: 700;
    padding: 11px 18px;
    min-height: 44px;
    cursor: pointer;
  }
  .btn-primary {
    background: var(--accent);
    color: #fff;
    box-shadow: 0 4px 12px rgba(47, 107, 79, 0.25);
  }

  /* --- Übersicht ---------------------------------------------------------- */
  .bible-overview {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 18px 16px 24px;
  }
  .bible-search {
    display: flex;
    align-items: center;
    min-height: 42px;
    border-radius: 13px;
    background: var(--panel-3);
    padding: 0 12px;
    margin: 4px 0 12px;
  }
  .bible-search input {
    flex: 1;
    min-width: 0;
    height: 100%;
    border: 0;
    background: transparent;
    font: inherit;
    font-size: 0.8125rem;
    color: var(--text);
    outline: none;
  }
  .bible-search input::placeholder {
    color: var(--faint);
  }

  .continue-card {
    width: 100%;
    text-align: left;
    /* Akzentfarben-Tokens statt Festgrün — folgt dem Farbschema
       (Hell + Dunkel); onAccent/accentDark sind kontrastgeprüft. */
    background: linear-gradient(135deg, var(--accent) 0%, var(--accent-dark) 100%);
    color: var(--on-accent);
    border: 0;
    border-radius: 18px;
    padding: 14px 15px;
    display: flex;
    align-items: center;
    gap: 12px;
    box-shadow: var(--accent-shadow);
    margin-bottom: 16px;
    cursor: pointer;
    font: inherit;
  }
  .cc-main {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
  }
  .cc-kicker {
    font-size: 0.59375rem;
    font-weight: 750;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: color-mix(in srgb, var(--on-accent) 72%, transparent);
  }
  .cc-book {
    font-size: 1.25rem;
    font-weight: 800;
    letter-spacing: -0.025em;
    margin-top: 1px;
  }
  .cc-meta {
    font-size: 0.65625rem;
    color: color-mix(in srgb, var(--on-accent) 75%, transparent);
    margin-top: 2px;
  }
  .cc-go {
    width: 34px;
    min-height: 34px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--on-accent) 16%, transparent);
    display: grid;
    place-items: center;
    flex: none;
    font-size: 1.125rem;
  }

  .section-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 2px 0 8px;
    font-size: 0.65625rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--faint);
  }

  .testament-tabs {
    display: flex;
    gap: 6px;
    margin: 2px 0 10px;
  }
  .tt {
    min-height: 28px;
    padding: 0 11px;
    border-radius: 8px;
    border: 1px solid transparent;
    display: inline-flex;
    align-items: center;
    font: inherit;
    font-size: 0.75rem;
    font-weight: 650;
    color: var(--muted);
    background: var(--panel-3);
    cursor: pointer;
  }
  .tt:not(.active):hover {
    background: var(--panel-2);
    border-color: var(--line-strong);
    color: var(--text);
  }
  .tt.active {
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: var(--accent-shadow);
  }

  .book-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  @media (min-width: 700px) {
    .book-grid {
      grid-template-columns: repeat(3, 1fr);
    }
  }
  .book-tile {
    min-height: 53px;
    border-radius: 13px;
    background: var(--panel-2);
    border: 1px solid var(--line);
    padding: 9px 11px;
    display: flex;
    align-items: center;
    gap: 8px;
    font: inherit;
    color: var(--text);
    cursor: pointer;
    text-align: left;
  }
  .book-tile:hover {
    border-color: var(--accent);
  }
  .bt-main {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
  }
  .book-tile-name {
    font-size: 0.8125rem;
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  .book-tile-count {
    font-size: 0.59375rem;
    color: var(--faint);
    margin-top: 1px;
  }
  .chev {
    color: var(--faint);
    font-size: 1.125rem;
    flex: none;
  }

  /* --- Suchergebnisse ------------------------------------------------------ */
  .link-btn {
    border: 0;
    background: none;
    font: inherit;
    font-size: 0.6875rem;
    font-weight: 700;
    color: var(--accent);
    cursor: pointer;
    padding: 4px;
  }
  .search-hit {
    width: 100%;
    text-align: left;
    border: 1px solid var(--line);
    background: var(--panel-2);
    border-radius: 12px;
    padding: 9px 11px;
    margin-bottom: 7px;
    display: flex;
    flex-direction: column;
    gap: 3px;
    font: inherit;
    color: var(--text);
    cursor: pointer;
  }
  .hit-ref {
    font-size: 0.75rem;
    font-weight: 800;
    color: var(--accent);
  }
  .hit-snippet {
    font-size: 0.75rem;
    color: var(--muted);
    line-height: 1.5;
  }
  .hit-snippet mark {
    background: transparent;
    color: inherit;
  }
  .hit-snippet mark.hl {
    background: var(--accent-soft);
    color: var(--text);
    border-radius: 3px;
    font-weight: 700;
  }

  /* --- Kapitel-Raster -------------------------------------------------------- */
  .bible-chapters {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 14px 16px 24px;
  }
  .bc-head {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 12px;
  }
  .bc-title {
    font-size: 1.25rem;
    font-weight: 800;
    letter-spacing: -0.03em;
    margin: 0;
  }
  .icon-btn {
    width: 30px;
    height: 30px;
    border: 0;
    border-radius: 8px;
    background: var(--panel-2);
    color: var(--muted);
    font-size: 1.125rem;
    display: grid;
    place-items: center;
    cursor: pointer;
    flex: none;
  }
  @media (max-width: 1023px) {
    .icon-btn {
      width: 44px;
      height: 44px;
      border-radius: 10px;
      font-size: 1.25rem;
    }
  }
  .icon-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }
  /* Kapitel-Raster kompakt (mobile-layout 5.1, Issue #27): feste 40-px-Spalten
     statt dehnbare `minmax(48px, 1fr)` — die Buttons bleiben quadratisch und
     werden auf breiten Screens nicht waagerecht gestreckt; `justify-content:
     center` hält das Raster in der Mitte, weil feste Spalten sonst links
     bündig laufen. `pointer: coarse` (Touch) erhält 44×44 px, unter 360 px
     Breite greift der 36-px-Fallback (hinten, damit er gewinnt). */
  .chapter-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, 40px);
    justify-content: center;
    gap: 6px;
  }
  .ch-btn {
    width: 40px;
    height: 40px;
    border-radius: 11px;
    border: 1px solid var(--line);
    background: var(--panel-2);
    font: inherit;
    font-size: 0.75rem;
    font-weight: 650;
    color: var(--text);
    cursor: pointer;
  }
  .ch-btn:hover {
    border-color: var(--accent);
    color: var(--accent);
  }
  @media (pointer: coarse) {
    .chapter-grid {
      grid-template-columns: repeat(auto-fill, 44px);
    }
    .ch-btn {
      width: 44px;
      height: 44px;
    }
  }
  @media (max-width: 359px) {
    .chapter-grid {
      grid-template-columns: repeat(auto-fill, 36px);
    }
    .ch-btn {
      width: 36px;
      height: 36px;
    }
  }

  /* --- Kapitel-Leser --------------------------------------------------------- */
  .bible-reader {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .br-head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 16px 8px;
    flex: none;
  }
  .br-title {
    font-size: 1.1875rem;
    font-weight: 800;
    letter-spacing: -0.03em;
    margin: 0;
    flex: 1;
    min-width: 0;
  }
  .br-nav {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
  }
  .chapter-select {
    min-height: 28px;
    border-radius: 8px;
    border: 1px solid var(--line-strong);
    background: var(--panel);
    color: var(--text);
    font: inherit;
    font-size: 0.75rem;
    padding: 0 8px;
  }
  @media (max-width: 1023px) {
    .chapter-select {
      min-height: 44px;
      border-radius: 10px;
      font-size: 0.8125rem;
    }
  }

  /* Lange Kapitel (Psalm 119) scrollen vertikal, ohne Querüberlauf. */
  .verse-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 4px 16px 12px;
  }
  .verse {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin: 0 0 10px;
    padding: 5px 6px;
    border-radius: 9px;
    cursor: pointer;
    user-select: none;
    -webkit-user-select: none;
    touch-action: pan-y;
  }
  .verse.selected {
    background: var(--accent-soft);
  }
  .verse.focused {
    background: var(--accent-soft);
    outline: 1px solid var(--accent);
  }
  .verse-num {
    width: 20px;
    flex: none;
    font-size: 0.625rem;
    font-weight: 800;
    color: var(--accent);
    line-height: 1.9;
    text-align: right;
    padding-top: 1px;
  }
  /* Typografie folgt den appearance-Einstellungen (Task 4.4). */
  .verse-text {
    flex: 1;
    min-width: 0;
    font-size: var(--content-font-size, 16px);
    font-family: var(--content-font-family);
    line-height: var(--content-line-height, 1.6);
    color: var(--text);
    overflow-wrap: break-word;
  }

  .verse-actionbar {
    flex: none;
    margin: 0 14px 10px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 14px;
    box-shadow: 0 8px 22px rgba(25, 35, 28, 0.14);
    padding: 8px 10px;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .va-ref {
    font-size: 0.75rem;
    font-weight: 800;
    letter-spacing: -0.01em;
    flex: 1;
    min-width: 0;
    color: var(--text);
  }
  .va-btn {
    min-height: 28px;
    border: 1px solid transparent;
    border-radius: 8px;
    padding: 0 10px;
    font: inherit;
    font-size: 0.71875rem;
    font-weight: 650;
    cursor: pointer;
    background: var(--panel-3);
    color: var(--muted);
    flex: none;
  }
  .va-btn.primary {
    background: var(--accent);
    color: #fff;
  }
  /* Touch-Ziele ≥ 44 px im Einzelpane. */
  @media (max-width: 599px) {
    .va-btn {
      min-height: 44px;
    }
  }

  .insert-toast {
    position: absolute;
    left: 50%;
    bottom: 70px;
    transform: translateX(-50%);
    background: var(--text);
    color: var(--bg);
    font-size: 0.75rem;
    font-weight: 650;
    padding: 8px 14px;
    border-radius: 999px;
    box-shadow: var(--shadow);
    white-space: nowrap;
    pointer-events: none;
  }
</style>
