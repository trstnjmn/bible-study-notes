<script lang="ts">
  import {
    settings,
    setSetting,
    setBool,
    SIDEBAR_WIDTH_MIN,
    SIDEBAR_WIDTH_MAX,
    type ReaderOpenIn,
  } from "../lib/settings.svelte";
  import { isMobile, isPhone } from "../lib/layout.svelte";

  /**
   * Gruppe „Bibelstellen“ (Task 5.3): Wie Stellen erkannt, geöffnet und
   * eingefügt werden. Zeilen und Texte entsprechen dem Mockup
   * settings.html (Anzeige / Einfügen / Erkennung & Schreibfehler);
   * alle Setter wirken sofort und persistieren (settings.svelte.ts).
   */

  // Den Einschub von oben gibt es nur auf Android: Handys nutzen ihn immer
  // (die Zeilen entfallen dort), auf Tablets ist er eine weitere Wahl.
  const openIn = $derived<{ id: ReaderOpenIn; label: string }[]>([
    { id: "auto", label: "Automatisch" },
    { id: "sidebar", label: "Seitenleiste" },
    { id: "popup", label: "Popup" },
    ...(isMobile() ? [{ id: "top" as const, label: "Einschub oben" }] : []),
  ]);

  const SIDES: { id: "right" | "left"; label: string }[] = [
    { id: "right", label: "Rechts" },
    { id: "left", label: "Links" },
  ];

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
</script>

<div class="settings-content" data-testid="group-bibelstellen">
  <h1 class="settings-title">Bibelstellen</h1>
  <p class="settings-sub">Wie Bibelstellen erkannt, geöffnet und in Notizen eingefügt werden.</p>

  <div class="set-group">
    <div class="set-group-head">Anzeige</div>

    {#if !isPhone()}
    <div class="set-row" data-testid="setting-row-readerOpenIn">
      <div class="set-row-main">
        <div class="set-row-title">Bibelstelle öffnen in</div>
        <div class="set-row-desc">Automatik: Desktop und Tablet quer in der Seitenleiste, sonst als Popup.</div>
      </div>
      <div class="segmented" role="radiogroup" aria-label="Bibelstelle öffnen in">
        {#each openIn as option (option.id)}
          <button
            type="button"
            role="radio"
            aria-checked={settings.readerOpenIn === option.id}
            class={["seg", settings.readerOpenIn === option.id && "active"]}
            data-testid={`reader-open-in-${option.id}`}
            onclick={() => setSetting("readerOpenIn", option.id)}
          >
            {#if option.id === "auto"}
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
                <circle cx="12" cy="12" r="2.5" />
              </svg>
            {/if}
            {option.label}
          </button>
        {/each}
      </div>
    </div>

    <div class="set-row" data-testid="setting-row-readerSidebarSide">
      <div class="set-row-main">
        <div class="set-row-title">Position der Seitenleiste</div>
        <div class="set-row-desc">Gilt für Desktop und Tablet im Querformat.</div>
      </div>
      <div class="segmented" role="radiogroup" aria-label="Position der Seitenleiste">
        {#each SIDES as option (option.id)}
          <button
            type="button"
            role="radio"
            aria-checked={settings.readerSidebarSide === option.id}
            class={["seg", settings.readerSidebarSide === option.id && "active"]}
            data-testid={`sidebar-side-${option.id}`}
            onclick={() => setSetting("readerSidebarSide", option.id)}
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