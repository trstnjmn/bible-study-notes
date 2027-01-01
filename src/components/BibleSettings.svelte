<script lang="ts">
  import {
    settings,
    setSetting,
    setBool,
    SIDEBAR_WIDTH_MIN,
    SIDEBAR_WIDTH_MAX,
    INSERT_SUFFIX_MAX,
    normalizeInsertSuffix,
    type ReaderOpenIn,
  } from "../lib/settings.svelte";
  import { currentLayout, isMobile } from "../lib/layout.svelte";

  /**
   * Gruppe „Bibelstellen“ (Task 5.3): Wie Stellen erkannt, geöffnet und
   * eingefügt werden. Zeilen und Texte entsprechen dem Mockup
   * settings.html (Anzeige / Einfügen / Erkennung & Schreibfehler);
   * alle Setter wirken sofort und persistieren (settings.svelte.ts).
   *
   * mobile-polish-einschub 1.2: Die Option „Automatisch“ entfällt — pro
   * Gerät gilt ein Default (Tablet: Einschub oben, Desktop: Seitenleiste),
   * auf den das Legacy-`auto` zur Laufzeit resolved. Auf dem Handy ist die
   * Surface erzwungen Einschub oben; die drei dort wirkungslosen Zeilen
   * werden ausgeblendet (Decision 1).
   */

  /** Handy (Android + compact): Surface erzwungen, Zeilen ausgeblendet. */
  const phone = $derived(isMobile() && currentLayout() === "compact");
  /** Tablet (Android ohne compact): Einschub oben wählbar und Default. */
  const tablet = $derived(isMobile() && !phone);

  /** Vollständige Auswahl ohne „Automatisch“ (Desktop filtert topsheet). */
  const OPEN_IN_ALL: { id: Exclude<ReaderOpenIn, "auto">; label: string }[] = [
    { id: "topsheet", label: "Einschub oben" },
    { id: "sidebar", label: "Seitenleiste" },
    { id: "popup", label: "Popup" },
  ];
  const visibleOpenIn = $derived(
    tablet ? OPEN_IN_ALL : OPEN_IN_ALL.filter((o) => o.id !== "topsheet"),
  );

  /**
   * Surface, die tatsächlich geöffnet wird: explizite Werte gelten direkt;
   * `auto` (Legacy) und `topsheet` auf dem Desktop fallen auf das
   * Geräte-Default zurück (Tablet: Einschub oben, Desktop: Seitenleiste) —
   * dieselbe Auflösung wie `readerSurfaceFor` (reading.svelte.ts).
   */
  function resolvedOpenIn(): ReaderOpenIn {
    const value = settings.readerOpenIn;
    if (value === "sidebar" || value === "popup") return value;
    return tablet ? "topsheet" : "sidebar";
  }

  /** Label des Geräte-Defaults für die Zeilenbeschreibung. */
  const deviceDefaultLabel = $derived(tablet ? "Einschub oben" : "Seitenleiste");

  const INSERT_DEFAULTS: { id: "reference" | "reference_quote" | "ask"; label: string }[] = [
    { id: "reference", label: "Nur Bibelstelle" },
    { id: "reference_quote", label: "Stelle + Zitat" },
    { id: "ask", label: "Jedes Mal fragen" },
  ];

  const QUOTE_STYLES: { id: "block" | "italic" | "paragraph"; label: string }[] = [
    { id: "block", label: "Zitatblock" },
    { id: "italic", label: "Kursiv" },
    { id: "paragraph", label: "Eigener Absatz" },
  ];

  /** Slider-Füllstand in Prozent für den Mockup-Look. */
  const widthFill = $derived(
    ((settings.readerSidebarWidth - SIDEBAR_WIDTH_MIN) /
      (SIDEBAR_WIDTH_MAX - SIDEBAR_WIDTH_MIN)) *
      100,
  );

  /** Eingabe-Entwurf: leeres Feld ist beim Tippen erlaubt, wird beim
   *  Verlassen aber auf den Default (Leerzeichen) zurückgesetzt. */
  let suffixDraft = $state(settings.insertSuffix);
  $effect(() => {
    suffixDraft = settings.insertSuffix;
  });
  function applySuffix(value: string): void {
    const next = Array.from(value).slice(0, INSERT_SUFFIX_MAX).join("");
    suffixDraft = next;
    const valid = normalizeInsertSuffix(next);
    if (valid !== undefined) setSetting("insertSuffix", valid);
  }
  function commitSuffix(): void {
    const valid = normalizeInsertSuffix(suffixDraft);
    if (valid === undefined) {
      suffixDraft = " ";
      setSetting("insertSuffix", " ");
    } else {
      suffixDraft = valid;
    }
  }
</script>

<div class="settings-content" data-testid="group-bibelstellen">
  <h1 class="settings-title">Bibelstellen</h1>
  <p class="settings-sub">Wie Bibelstellen erkannt, geöffnet und in Notizen eingefügt werden.</p>

  <div class="set-group">
    <div class="set-group-head">Anzeige</div>

    {#if !phone}
      <div class="set-row" data-testid="setting-row-readerOpenIn">
        <div class="set-row-main">
          <div class="set-row-title">Bibelstelle öffnen in</div>
          <div class="set-row-desc">Standard auf diesem Gerät: {deviceDefaultLabel}.</div>
        </div>
        <div class="segmented" role="radiogroup" aria-label="Bibelstelle öffnen in">
          {#each visibleOpenIn as option (option.id)}
            <button
              type="button"
              role="radio"
              aria-checked={resolvedOpenIn() === option.id}
              class={["seg", resolvedOpenIn() === option.id && "active"]}
              data-testid={`reader-open-in-${option.id}`}
              onclick={() => setSetting("readerOpenIn", option.id)}
            >
              {option.label}
            </button>
          {/each}
        </div>
      </div>

      <div class="set-row" data-testid="setting-row-readerSidebarWidth">
        <div class="set-row-main">
          <div class="set-row-title">Breite der Seitenleiste</div>
        </div>
        <input
          type="range"
          class="slider-input"
          style={`--fill: ${widthFill}%`}
          min={SIDEBAR_WIDTH_MIN}
          max={SIDEBAR_WIDTH_MAX}
          step={4}
          value={settings.readerSidebarWidth}
          data-testid="sidebar-width"
          aria-label="Breite der Seitenleiste in Pixel"
          oninput={(e) => setSetting("readerSidebarWidth", Number((e.currentTarget as HTMLInputElement).value))}
        />
        <span class="slider-value" data-testid="sidebar-width-value">{settings.readerSidebarWidth} px</span>
      </div>
    {/if}

    <div class="set-row" data-testid="setting-row-highlightReferences">
      <div class="set-row-main">
        <div class="set-row-title">Bibelstellen im Text markieren</div>
        <div class="set-row-desc">Erkannte Stellen werden hervorgehoben und sind durch Antippen antippbar.</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={settings.highlightReferences}
        class={["toggle", settings.highlightReferences && "on"]}
        aria-label="Bibelstellen im Text markieren"
        data-testid="toggle-highlightReferences"
        onclick={() => setBool("highlightReferences", !settings.highlightReferences)}
      ><i></i></button>
    </div>

    <div class="set-row" data-testid="setting-row-directOnUniqueMatch">
      <div class="set-row-main">
        <div class="set-row-title">Bei eindeutigem Treffer direkt weiter</div>
        <div class="set-row-desc">Beispiel: „Psa“ führt ohne Buchauswahl direkt zum Kapitelraster von Psalm.</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={settings.directOnUniqueMatch}
        class={["toggle", settings.directOnUniqueMatch && "on"]}
        aria-label="Bei eindeutigem Treffer direkt weiter"
        data-testid="toggle-directOnUniqueMatch"
        onclick={() => setBool("directOnUniqueMatch", !settings.directOnUniqueMatch)}
      ><i></i></button>
    </div>
  </div>

  <div class="set-group">
    <div class="set-group-head">Einfügen</div>

    <div class="set-row" data-testid="setting-row-insertDefault">
      <div class="set-row-main">
        <div class="set-row-title">Standard beim Einfügen</div>
        <div class="set-row-desc">Die Bibelstelle selbst steht immer in der Notiz. Der Vers-Text ist optional.</div>
      </div>
      <div class="segmented" role="radiogroup" aria-label="Standard beim Einfügen">
        {#each INSERT_DEFAULTS as option (option.id)}
          <button
            type="button"
            role="radio"
            aria-checked={settings.insertDefault === option.id}
            class={["seg", settings.insertDefault === option.id && "active"]}
            data-testid={`insert-default-${option.id}`}
            onclick={() => setSetting("insertDefault", option.id)}
          >
            {option.label}
          </button>
        {/each}
      </div>
    </div>

    <div class="set-row" data-testid="setting-row-insertSuffix">
      <div class="set-row-main">
        <div class="set-row-title">Trennzeichen nach Bibelstelle</div>
        <div class="set-row-desc">Wird direkt nach der eingefügten Stelle gesetzt (1–8 Zeichen).</div>
        <div class="suffix-quick">
          <button type="button" class="btn btn-sm" data-testid="insert-suffix-space" onclick={() => applySuffix(" ")}>Leerzeichen</button>
          <button type="button" class="btn btn-sm" data-testid="insert-suffix-semicolon" onclick={() => applySuffix("; ")}>; </button>
        </div>
      </div>
      <input
        type="text"
        class="suffix-input"
        maxlength={INSERT_SUFFIX_MAX}
        value={suffixDraft}
        data-testid="insert-suffix"
        aria-label="Trennzeichen nach Bibelstelle"
        oninput={(e) => applySuffix((e.currentTarget as HTMLInputElement).value)}
        onblur={commitSuffix}
      />
    </div>

    <div class="set-row" data-testid="setting-row-quoteStyle">
      <div class="set-row-main">
        <div class="set-row-title">Zitat-Stil</div>
        <div class="set-row-desc">Wie eingefügter Vers-Text in der Notiz dargestellt wird.</div>
      </div>
      <div class="segmented" role="radiogroup" aria-label="Zitat-Stil">
        {#each QUOTE_STYLES as option (option.id)}
          <button
            type="button"
            role="radio"
            aria-checked={settings.quoteStyle === option.id}
            class={["seg", settings.quoteStyle === option.id && "active"]}
            data-testid={`quote-style-${option.id}`}
            onclick={() => setSetting("quoteStyle", option.id)}
          >
            {option.label}
          </button>
        {/each}
      </div>
    </div>

    <div class="set-row" data-testid="setting-row-referenceFormat">
      <div class="set-row-main">
        <div class="set-row-title">Referenz-Format</div>
        <div class="set-row-desc">Schreibweise für neu eingefügte Bibelstellen.</div>
      </div>
      <span class="select-wrap">
        <select
          class="mini-select"
          aria-label="Referenz-Format"
          data-testid="reference-format"
          value={settings.referenceFormat}
          onchange={(e) =>
            setSetting("referenceFormat", (e.currentTarget as HTMLSelectElement).value as "kurz" | "lang")}
        >
          <option value="kurz">Kurz · z. B. Ps 37:10</option>
          <option value="lang">Lang · z. B. Psalm 37, Vers 10</option>
        </select>
        <svg class="select-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"
          aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </span>
    </div>
  </div>

  <div class="set-group">
    <div class="set-group-head">Erkennung &amp; Schreibfehler</div>

    <div class="set-row" data-testid="setting-row-typoSuggestions">
      <div class="set-row-main">
        <div class="set-row-title">Tippfehler-Vorschläge</div>
        <div class="set-row-desc">Kleine Fehler im Buchnamen werden als Vorschlag angeboten – nie automatisch korrigiert.</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={settings.typoSuggestions}
        class={["toggle", settings.typoSuggestions && "on"]}
        aria-label="Tippfehler-Vorschläge"
        data-testid="toggle-typoSuggestions"
        onclick={() => setBool("typoSuggestions", !settings.typoSuggestions)}
      ><i></i></button>
    </div>

    <div class="set-row" data-testid="setting-row-suggestionTriggerLength">
      <div class="set-row-main">
        <div class="set-row-title">Vorschläge ab</div>
        <div class="set-row-desc">Ab wie vielen Buchstaben das Auswahl-Popup erscheint.</div>
      </div>
      <div class="segmented" role="radiogroup" aria-label="Vorschläge ab">
        {#each [3, 4, 5] as n (n)}
          <button
            type="button"
            role="radio"
            aria-checked={settings.suggestionTriggerLength === n}
            class={["seg", settings.suggestionTriggerLength === n && "active"]}
            data-testid={`trigger-length-${n}`}
            onclick={() => setSetting("suggestionTriggerLength", n)}
          >
            {n === 3 ? "3 Buchstaben" : n}
          </button>
        {/each}
      </div>
    </div>

    <div class="set-row last" data-testid="setting-row-wholeWordsOnly">
      <div class="set-row-main">
        <div class="set-row-title">Nur ganze Wörter erkennen</div>
        <div class="set-row-desc">Verhindert Treffer mitten in gewöhnlichen Wörtern.</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={settings.wholeWordsOnly}
        class={["toggle", settings.wholeWordsOnly && "on"]}
        aria-label="Nur ganze Wörter erkennen"
        data-testid="toggle-wholeWordsOnly"
        onclick={() => setBool("wholeWordsOnly", !settings.wholeWordsOnly)}
      ><i></i></button>
    </div>
  </div>
</div>
<style>
  .suffix-input {
    width: 7.5rem;
    min-height: 36px;
    padding: 6px 10px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--panel);
    color: var(--text);
    font: inherit;
    font-size: 0.8125rem;
  }
  .suffix-quick {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 6px;
  }
  .suffix-quick .btn {
    padding: 4px 10px;
    font-size: 0.75rem;
    min-height: 30px;
  }
</style>
