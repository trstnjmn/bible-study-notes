<script lang="ts">
  import { onMount, tick } from "svelte";
  import { registerNavUpHandler, setActiveArea } from "../lib/state.svelte";
  import { currentLayout, isMobile } from "../lib/layout.svelte";
  import {
    groupsBySection,
    groupLabel,
    searchSettings,
    SETTINGS_GROUPS,
    SETTINGS_CATALOG,
    type CatalogEntry,
    type GroupId,
  } from "../lib/settingsCatalog";
  import { settings } from "../lib/settings.svelte";
  import { appearance } from "../lib/theme.svelte";
  import { platform } from "../lib/platform.svelte";
  import AppearanceSection from "./AppearanceSection.svelte";
  import BibleSettings from "./BibleSettings.svelte";
  import EditorSettings from "./EditorSettings.svelte";
  import ImportSettings from "./ImportSettings.svelte";
  import UpdateSettings from "./UpdateSettings.svelte";
  import DataSettings from "./DataSettings.svelte";
  import AboutSection from "./AboutSection.svelte";

  /**
   * Einstellungsbereich (Task 5.1–5.6, Mockup docs/mockups/settings.html +
   * settings-phone.html): sieben Gruppen, seitliche Unternavigation (medium/
   * expanded) bzw. Kartenliste mit Unterseiten (compact), „Zurück zu den
   * Notizen" und „Einstellung suchen“ mit Sprung auf die Zielseite.
   *
   * Die Gruppenseiten bringen ihre eigenen .settings-content-Scrollbereiche
   * mit; diese Hülle liefert Navigation, Kopfleiste und Suche.
   */

  const layout = $derived(currentLayout());
  const compact = $derived(layout === "compact");
  /** Handy (Android + compact): Surface erzwungen Einschub oben (mobile-polish 1.2). */
  const phone = $derived(isMobile() && compact);

  /** Aktive Gruppe; Darstellung ist Vorgabe (AppShell-Test,Mockup-Reihenfolge). */
  let activeGroup = $state<GroupId>("darstellung");
  /** Compact: offene Untertexte (null = Kartenliste). */
  let phoneGroup = $state<GroupId | null>(null);
  let phoneSearchOpen = $state(false);
  let query = $state("");

  const sections = $derived(groupsBySection(platform()));
  const searching = $derived(query.trim().length > 0);

  /**
   * Surface-Zeilen ohne Wirkung auf dem Handy (mobile-polish-einschub 1.2):
   * die Öffnungsart ist dort erzwungen Einschub oben, Seitenleiste und
   * Breite gelten nicht. Auf Tablet und Desktop bleiben alle drei Zeilen
   * wirksam und erscheinen weiterhin in Suche und Kartenvorschau.
   */
  const PHONE_INEFFECTIVE_KEYS = new Set([
    "readerOpenIn",
    "readerSidebarWidth",
  ]);
  function visibleOnPhone(entry: CatalogEntry): boolean {
    return !(phone && PHONE_INEFFECTIVE_KEYS.has(entry.key));
  }

  const results = $derived(
    searching ? searchSettings(query, platform()).filter(visibleOnPhone) : [],
  );

  /** Kartenliste im Compact-Layout: alle Gruppen sind auf Desktop und
   *  Android sichtbar (Updates seit address-feedback-round-3 auch mobil). */
  const visibleGroups = $derived(SETTINGS_GROUPS);

  /** Schmalere Side-Labels laut Mockup (Katalog-Namen sind länger). */
  const SIDE_LABELS: Record<GroupId, string> = {
    darstellung: "Darstellung",
    bibelstellen: "Bibelstellen",
    "notizen-editor": "Notizen",
    import: "Import",
    updates: "Updates",
    daten: "Daten & Datenschutz",
    ueber: "Über",
  };

  /** Statische SVG-Inhalte der Mockup-Seitenleiste (keine Nutzereingaben). */
  const SIDE_ICONS: Record<GroupId, string> = {
    darstellung:
      '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    bibelstellen:
      '<path d="M12 6c-2-1.5-4.5-2-8-2v14c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2V4c-3.5 0-6 .5-8 2Z"/><path d="M12 6v14"/>',
    "notizen-editor":
      '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5v-13Z"/><path d="M8 7h8M8 11h8"/>',
    import: '<path d="M12 3v12m-5-5 5 5 5-5M4 19h16"/>',
    updates: '<path d="M12 4v11m-4-3 4 4 4-4"/><path d="M5 20h14"/>',
    daten: '<path d="M12 3 4 7v6c0 4.4 3.2 7.3 8 8 4.8-.7 8-3.6 8-8V7l-8-4Z"/>',
    ueber: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  };

  /** Kurzwerte für die Kartenliste (compact); actions/Unbekanntes bleibt leer. */
  const VALUE_LABELS: Record<string, string> = {
    system: "System",
    light: "Hell",
    dark: "Dunkel",
    klassisch_gruen: "Klassisch Grün",
    klassisch_blau: "Klassisch Blau",
    klassisch_rot: "Klassisch Rot",
    klassisch_gold: "Klassisch Gold",
    klassisch_violett: "Klassisch Violett",
    klassisch_anthrazit: "Klassisch Anthrazit",
    custom: "Eigene Farbe",
    sans: "Sans-Serif",
    serif: "Serif",
    eng: "Eng",
    normal: "Normal",
    weit: "Weit",
    auto: "Automatisch",
    topsheet: "Einschub oben",
    sidebar: "Seitenleiste",
    popup: "Popup",
    reference: "Nur Bibelstelle",
    reference_quote: "Stelle + Zitat",
    ask: "Jedes Mal fragen",
    block: "Zitatblock",
    italic: "Kursiv",
    paragraph: "Eigener Absatz",
    kurz: "Kurz",
    lang: "Lang",
  };

  /**
   * Aktueller Wert einer Katalogzeile für die Karten-Vorschau (compact).
   * Die sechs Theme-Schlüssel liegen im Appearance-Store, alle übrigen im
   * Einstellungs-Store — jeder Store kennt nur seine eigenen Schlüssel.
   */
  function valueFor(key: string): string {
    const src: Record<string, unknown> =
      key in (appearance as object)
        ? (appearance as unknown as Record<string, unknown>)
        : (settings as unknown as Record<string, unknown>);
    const v = src[key];
    if (typeof v === "boolean") return v ? "Ein" : "Aus";
    if (typeof v === "number") return String(v);
    if (typeof v === "string") return VALUE_LABELS[v] ?? v;
    return "";
  }

  /** Die ersten drei Katalogzeilen einer Gruppe als Karten-Vorschau.
   *  Desktop-only Zeilen (Markdown-Export) fallen unter Android weg —
   *  dieselbe Regel wie in searchSettings (add-android-build Task 2.3). */
  function previewEntries(group: GroupId): CatalogEntry[] {
    return SETTINGS_CATALOG.filter(
      (e) =>
        e.group === group &&
        (platform() === "desktop" || !e.desktopOnly) &&
        visibleOnPhone(e),
    ).slice(0, 3);
  }

  function openGroup(id: GroupId): void {
    activeGroup = id;
    phoneGroup = id;
    query = "";
    phoneSearchOpen = false;
  }

  function backFromCompact(): void {
    if (phoneGroup !== null) {
      phoneGroup = null;
      phoneSearchOpen = false;
      query = "";
      return;
    }
    setActiveArea("notizen");
  }

  // Nav-Knopf im aktiven Bereich (Nutzer-Feedback Dez 2026): der Kompakt-
  // Untermenü-Zustand (Gruppenseite/Suche) lebt in dieser Komponente — der
  // registrierte Handler führt den Druck auf die Kartenliste zurück.
  onMount(() =>
    registerNavUpHandler("einstellungen", () => {
      if (phoneGroup === null && !phoneSearchOpen && !searching) return false;
      phoneGroup = null;
      phoneSearchOpen = false;
      query = "";
      return true;
    }),
  );

  /**
   * Sprung aus einem Suchtreffer: Gruppe öffnen, Suchfeld leeren, Zielzeile
   * kurz markieren und in den Blick rücken. jsdom kennt kein scrollIntoView —
   * der optionale Aufruf macht den Schritt gefahrlos.
   */
  async function jumpTo(entry: CatalogEntry): Promise<void> {
    openGroup(entry.group);
    await tick();
    await tick();
    const row = document.querySelector(`[data-testid="setting-row-${entry.key}"]`);
    if (!row) return;
    row.classList.add("row-highlight");
    (row as HTMLElement).scrollIntoView?.({ block: "center" });
    window.setTimeout(() => row.classList.remove("row-highlight"), 1600);
  }

  /** Aktive Gruppenseite (medium/expanded bzw. compact-Untertexte). */
  function groupPage(id: GroupId): string {
    switch (id) {
      case "darstellung":
        return "appearance";
      case "bibelstellen":
        return "bible";
      case "notizen-editor":
        return "editor";
      case "import":
        return "import";
      case "updates":
        return "updates";
      case "daten":
        return "daten";
      case "ueber":
        return "ueber";
    }
  }
</script>

<div class="settings-area" data-testid="settings-section" data-active-group={activeGroup}>
  {#if compact}
    <!-- Telefon: Appbar + Kartenliste / Untertexte (Mockup settings-phone.html) -->
    <div class="appbar">
      <button
        type="button"
        class="icon-btn plain"
        data-testid="settings-back"
        aria-label={phoneGroup !== null ? `Zurück zur Übersicht, offene Gruppe: ${SIDE_LABELS[phoneGroup]}` : "Zurück zu den Notizen"}
        onclick={backFromCompact}
      >
        <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
      </button>
      <div class="appbar-title">{phoneGroup !== null ? SIDE_LABELS[phoneGroup] : "Einstellungen"}</div>
      <button
        type="button"
        class="icon-btn plain"
        data-testid="settings-search-toggle"
        aria-label="Einstellung suchen"
        aria-expanded={phoneSearchOpen}
        onclick={() => {
          phoneSearchOpen = !phoneSearchOpen;
          if (!phoneSearchOpen) query = "";
        }}
      >
        <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>
      </button>
    </div>

    {#if phoneSearchOpen}
      <div class="appbar-search">
        <div class="search-box">
          <svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 5 5" /></svg>
          <input
            bind:value={query}
            placeholder="Einstellung suchen"
            aria-label="Einstellung suchen"
            data-testid="settings-search"
          />
        </div>
      </div>
    {/if}

    <div class="ms-content">
      {#if searching}
        {#if results.length > 0}
          <div class="search-results" data-testid="settings-search-results" style="padding:4px 0">
            <div class="search-results-head">
              {results.length} {results.length === 1 ? "Einstellung" : "Einstellungen"} gefunden
            </div>
            {#each results as entry (entry.group + entry.key)}
              <button type="button" class="search-result" data-testid={`search-result-${entry.key}`} onclick={() => jumpTo(entry)}>
                <div class="search-result-main">
                  <div class="search-result-title">{entry.title}</div>
                  <div class="search-result-desc">{entry.desc}</div>
                </div>
                <span class="search-result-group">{groupLabel(entry.group)}</span>
              </button>
            {/each}
          </div>
        {:else}
          <div class="search-empty" data-testid="settings-search-empty">
            Keine Einstellung gefunden für „{query.trim()}“. Prüfe die Schreibweise oder suche
            nach einem anderen Stichwort — das Suchfeld bleibt offen.
          </div>
        {/if}
      {:else if phoneGroup !== null}
        {#if groupPage(phoneGroup) === "appearance"}
          <AppearanceSection />
        {:else if groupPage(phoneGroup) === "bible"}
          <BibleSettings />
        {:else if groupPage(phoneGroup) === "editor"}
          <EditorSettings />
        {:else if groupPage(phoneGroup) === "import"}
          <ImportSettings />
        {:else if groupPage(phoneGroup) === "updates"}
          <UpdateSettings />
        {:else if groupPage(phoneGroup) === "daten"}
          <DataSettings />
        {:else}
          <AboutSection />
        {/if}
      {:else}
        {#each visibleGroups as group (group.id)}
          <div
            class="ms-card"
            data-testid={`phone-card-${group.id}`}
            role="button"
            tabindex="0"
            aria-label={group.label}
            onclick={() => openGroup(group.id)}
            onkeydown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openGroup(group.id);
              }
            }}
          >
            <div class="ms-head" data-testid={`phone-head-${group.id}`}>
              {group.label}
              <svg class="ico ico-sm ms-head-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
            </div>
            {#each previewEntries(group.id) as entry (entry.key)}
              <div class="ms-row">
                <div class="ms-main">
                  <div class="ms-title">{entry.title}</div>
                </div>
                {#if valueFor(entry.key)}
                  <span class="ms-value">{valueFor(entry.key)}</span>
                {/if}
              </div>
            {/each}
          </div>
        {/each}
      {/if}
    </div>
  {:else}
    <!-- Medium/Expanded: seitliche Unternavigation + Gruppenseite (Mockup settings.html) -->
    <div class="settings-page">
      <aside class="settings-nav" aria-label="Einstellungsbereiche">
        {#each sections as section (section.name)}
          <div class="side-label">{section.name}</div>
          <div class="side-list">
            {#each section.groups as group (group.id)}
              <button
                type="button"
                class={["side-item", activeGroup === group.id && "active"]}
                aria-current={activeGroup === group.id ? "page" : undefined}
                data-testid={`side-${group.id}`}
                onclick={() => openGroup(group.id)}
              >
                <svg class="ico" viewBox="0 0 24 24" aria-hidden="true">{@html SIDE_ICONS[group.id]}</svg>
                {SIDE_LABELS[group.id]}
              </button>
            {/each}
          </div>
        {/each}

      </aside>

      <main class="settings-main">
        <div class="settings-top">
          <button
            type="button"
            class="icon-btn"
            data-testid="settings-back"
            aria-label="Zurück zu den Notizen"
            onclick={() => setActiveArea("notizen")}
          >
            <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
          </button>
          <button
            type="button"
            class="settings-back-label"
            data-testid="settings-back-label"
            onclick={() => setActiveArea("notizen")}
          >
            Zurück zu den Notizen
          </button>
          <div style="flex:1"></div>
          <div class="search-box">
            <svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 5 5" /></svg>
            <input
              bind:value={query}
              placeholder="Einstellung suchen"
              aria-label="Einstellung suchen"
              data-testid="settings-search"
            />
          </div>
        </div>

        <div class="settings-body">
          {#if searching}
            {#if results.length > 0}
              <div class="search-results" data-testid="settings-search-results">
                <div class="search-results-head">
                  {results.length} {results.length === 1 ? "Einstellung" : "Einstellungen"} gefunden
                </div>
                {#each results as entry (entry.group + entry.key)}
                  <button type="button" class="search-result" data-testid={`search-result-${entry.key}`} onclick={() => jumpTo(entry)}>
                    <div class="search-result-main">
                      <div class="search-result-title">{entry.title}</div>
                      <div class="search-result-desc">{entry.desc}</div>
                    </div>
                    <span class="search-result-group">{groupLabel(entry.group)}</span>
                  </button>
                {/each}
              </div>
            {:else}
              <div class="search-empty" data-testid="settings-search-empty">
                Keine Einstellung gefunden für „{query.trim()}“. Prüfe die Schreibweise oder suche
                nach einem anderen Stichwort — das Suchfeld bleibt offen.
              </div>
            {/if}
          {:else if activeGroup === "darstellung"}
            <AppearanceSection />
          {:else if activeGroup === "bibelstellen"}
            <BibleSettings />
          {:else if activeGroup === "notizen-editor"}
            <EditorSettings />
          {:else if activeGroup === "import"}
            <ImportSettings />
          {:else if activeGroup === "updates"}
            <UpdateSettings />
          {:else if activeGroup === "daten"}
            <DataSettings />
          {:else}
            <AboutSection />
          {/if}
        </div>
      </main>
    </div>
  {/if}
</div>