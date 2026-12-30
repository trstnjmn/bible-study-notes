<script lang="ts">
  /**
   * Bottom-Sheet „Eigene Farbe“ (Task 4.2, Mockup colors-phone-custom.html).
   *
   * SV-Fläche + Hue-Slider + Hex-Eingabe mit Live-Vorschau der abgeleiteten
   * Hell/Dunkel-Token. „Farbe übernehmen“ ruft onApply mit dem gewählten
   * Hex-Wert auf, „Abbrechen“ verwirft alle Änderungen (onCancel).
   */
  import { onMount } from "svelte";
  import ActionIcon from "./ActionIcon.svelte";
  import {
    customSchemeTokens,
    hexToHsv,
    hsvToHex,
    parseHex,
  } from "../lib/colors";

  let {
    initial = null,
    onApply,
    onCancel,
  }: {
    initial?: string | null;
    onApply: (hex: string) => void;
    onCancel: () => void;
  } = $props();

  /** Acht Punkte der klassischen Palette (Mockup, inkl. Orange alsExtra). */
  const PALETTE = [
    "#9a3f3f",
    "#b45f2f",
    "#8a6421",
    "#2f6b4f",
    "#2f7d86",
    "#2f5f8f",
    "#5d4a86",
    "#465049",
  ];

  const DEFAULT_COLOR = "#2f7d86";

  // --- Zustand -------------------------------------------------------------

  let hue = $state(187);
  let sat = $state(0.64);
  let val = $state(0.51);
  /** Roher Text des Hex-Felds (ungültige Eingaben bleiben erhalten). */
  let hexText = $state("");
  let hexError = $state(false);

  /** Aktueller Pick als Hex (immer gültig). */
  const currentHex = $derived(hsvToHex(hue, sat, val));

  /** Abgeleitete Token für die Live-Vorschau. */
  const preview = $derived(customSchemeTokens(currentHex));

  function setColor(hex: string): void {
    const hsv = hexToHsv(hex);
    if (!hsv) return;
    hue = hsv.h;
    sat = hsv.s;
    val = hsv.v;
    hexText = hex.toUpperCase();
    hexError = false;
  }

  // Startfarbe aus Props (Fallback: Beispielfarbe des Mockups). $effect.pre
  // läuft vor dem ersten Rendern (kein Farbaufblitzen) und passt den Wert
  // erneut an, sollte sich `initial` je ändern.
  $effect.pre(() => {
    setColor(initial && parseHex(initial) ? initial : DEFAULT_COLOR);
  });

  onMount(() => {
    // Fokus ins Sheet für Tastaturbedienung.
    hexInput?.focus();
  });

  // --- Zeiger-Interaktion ---------------------------------------------------

  let svArea: HTMLDivElement | undefined = $state();
  let hueBar: HTMLDivElement | undefined = $state();

  function pickFromSv(e: PointerEvent): void {
    const rect = svArea?.getBoundingClientRect();
    if (!rect) return;
    const s = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    sat = s;
    val = v;
    hexText = currentHex.toUpperCase();
    hexError = false;
  }

  function pickFromHue(e: PointerEvent): void {
    const rect = hueBar?.getBoundingClientRect();
    if (!rect) return;
    hue = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * 360;
    hexText = currentHex.toUpperCase();
    hexError = false;
  }

  function startDrag(onMove: (e: PointerEvent) => void): void {
    const move = (e: PointerEvent) => onMove(e);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  // --- Hex-Eingabe ----------------------------------------------------------

  let hexInput: HTMLInputElement | undefined = $state();

  function onHexInput(e: Event): void {
    const raw = (e.target as HTMLInputElement).value;
    hexText = raw;
    const parsed = parseHex(raw);
    if (parsed) {
      hexError = false;
      setColor(`#${parsed.map((c) => c.toString(16).padStart(2, "0")).join("")}`);
    } else {
      hexError = raw.trim() !== "";
    }
  }

  // --- Aktionen -------------------------------------------------------------

  function apply(): void {
    if (hexError || !parseHex(hexText)) return;
    onApply(currentHex);
  }

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape") onCancel();
    if (e.key === "Enter" && !hexError) apply();
  }

  const rgb = $derived(
    parseHex(currentHex)?.join(" · ") ?? "",
  );

  const hueBg = $derived(`--hue: ${hsvToHex(hue, 1, 1)};`);
</script>

<svelte:window onkeydown={onKeydown} />

<div
  class="sheet-scrim"
  data-testid="accent-picker-scrim"
  onclick={onCancel}
  aria-hidden="true"
></div>

<div
  class="popup-sheet custom-sheet"
  role="dialog"
  aria-modal="true"
  aria-labelledby="accent-picker-title"
  data-testid="accent-picker"
>
  <div class="sheet-grabber" aria-hidden="true"></div>

  <div class="sheet-title-row">
    <div class="title-main">
      <div class="sheet-title" id="accent-picker-title">Eigene Farbe</div>
      <div class="sheet-sub">Akzent selbst festlegen – Hell und Dunkel passen sich an</div>
    </div>
    <button
      type="button"
      class="sheet-close"
      aria-label="Schließen"
      onclick={onCancel}
    >
      <svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
    </button>
  </div>

  {#if preview}
    <div class="palette-preview" data-testid="picker-preview">
      <div class="pp-pane" style="background: {preview.light.panel}; color: {preview.light.text};">
        <div class="pp-label">Hell</div>
        <div class="pp-title">Gedanken zu Psalm 37</div>
        <div class="pp-line" style="width: 86%;"></div>
        <div class="pp-chip-row">
          <span class="pill" style="background: {preview.light.accentSoft}; color: {preview.light.accentDark};">Allgemein</span>
          <span class="pp-ref" style="color: {preview.light.accentDark};">Psalm 37:10</span>
        </div>
      </div>
      <div class="pp-pane dark" style="background: {preview.dark.panel}; color: {preview.dark.text};">
        <div class="pp-label">Dunkel</div>
        <div class="pp-title">Gedanken zu Psalm 37</div>
        <div class="pp-line" style="width: 86%;"></div>
        <div class="pp-chip-row">
          <span class="pill" style="background: {preview.dark.accentSoft}; color: {preview.dark.accentDark};">Allgemein</span>
          <span class="pp-ref" style="color: {preview.dark.accentDark};">Psalm 37:10</span>
        </div>
      </div>
    </div>
  {/if}

  <div
    class="color-area"
    style={hueBg}
    bind:this={svArea}
    data-testid="picker-sv-area"
    role="application"
    aria-label="Sättigung und Helligkeit"
    onpointerdown={(e) => {
      pickFromSv(e);
      startDrag(pickFromSv);
    }}
  >
    <div
      class="picker"
      style="left: {sat * 100}%; top: {(1 - val) * 100}%; background: {currentHex};"
      aria-hidden="true"
    ></div>
  </div>

  <div
    class="hue-slider"
    bind:this={hueBar}
    data-testid="picker-hue"
    role="slider"
    aria-label="Farbton"
    aria-valuemin={0}
    aria-valuemax={360}
    aria-valuenow={Math.round(hue)}
    aria-valuetext={`Farbton ${Math.round(hue)} Grad`}
    tabindex={0}
    onpointerdown={(e) => {
      pickFromHue(e);
      startDrag(pickFromHue);
    }}
    onkeydown={(e) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
        hue = (hue + 355) % 360;
        hexText = currentHex.toUpperCase();
      } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
        hue = (hue + 5) % 360;
        hexText = currentHex.toUpperCase();
      }
    }}
  >
    <div
      class="hue-thumb"
      style="left: {(hue / 360) * 100}%; background: {hsvToHex(hue, 1, 1)};"
      aria-hidden="true"
    ></div>
  </div>

  <div class="hex-row">
    <div class="hex-preview" style="background: {currentHex};" aria-hidden="true"></div>
    <input
      class={["hex-field", hexError && "invalid"]}
      bind:this={hexInput}
      value={hexText}
      data-testid="picker-hex"
      aria-label="Hex-Farbwert"
      spellcheck={false}
      autocomplete="off"
      oninput={onHexInput}
    />
    <div class="hex-rgb" data-testid="picker-rgb">RGB<br />{rgb}</div>
  </div>

  <div class="classic-label">Klassische Palette</div>
  <div class="classic-dots" data-testid="picker-palette">
    {#each PALETTE as color (color)}
      <button
        type="button"
        class={["classic-dot", currentHex.toLowerCase() === color && "active"]}
        style="background: {color};"
        aria-label={`Farbe ${color} wählen`}
        onclick={() => setColor(color)}
      ></button>
    {/each}
  </div>

  <div class="sheet-actions">
    <!-- Mobile-Polish (5.5): m-swap — Desktop „Abbrechen“, Mobil X-Icon. -->
    <button
      type="button"
      class="btn btn-outline m-swap"
      aria-label="Abbrechen"
      onclick={onCancel}
      data-testid="picker-cancel"
    >
      <ActionIcon name="x" />
      <span class="btn-text">Abbrechen</span>
    </button>
    <button
      type="button"
      class="btn btn-primary"
      style="background: {currentHex};"
      disabled={hexError}
      onclick={apply}
      data-testid="picker-apply"
    >
      Farbe übernehmen
    </button>
  </div>

  <div class="auto-note">
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4 7v6c0 4.4 3.2 7.3 8 8 4.8-.7 8-3.6 8-8V7l-8-4Z" /></svg>
    <span>Alle hellen Flächen, Links, Buttons und Markierungen werden aus dieser Farbe abgeleitet. Der Kontrast bleibt dabei lesbar.</span>
  </div>
</div>

<style>
  /* Sheet-Chrome (Mockup common.css .sheet-*, colors-phone-custom.html) */
  .sheet-scrim {
    position: fixed;
    inset: 0;
    background: rgba(25, 32, 27, 0.28);
    z-index: 8;
  }
  .popup-sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 9;
    max-width: 480px;
    margin: 0 auto;
    background: var(--panel);
    border-radius: 24px 24px 0 0;
    box-shadow: 0 -14px 40px rgba(25, 32, 27, 0.18);
    padding: 10px 16px 20px;
    max-height: 100%;
    overflow-y: auto;
  }
  .sheet-grabber {
    width: 38px;
    height: 4px;
    border-radius: 99px;
    background: var(--line-strong);
    margin: 0 auto 11px;
  }
  .sheet-title-row {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    margin-bottom: 10px;
  }
  .title-main {
    flex: 1;
    min-width: 0;
  }
  .sheet-title {
    font-size: 1rem;
    font-weight: 800;
    letter-spacing: -0.02em;
  }
  .sheet-sub {
    font-size: 0.6875rem;
    color: var(--muted);
    margin-top: 1px;
  }
  .sheet-close {
    width: 30px;
    min-height: 30px;
    border-radius: 50%;
    background: var(--panel-3);
    display: grid;
    place-items: center;
    color: var(--muted);
    flex: none;
    border: 0;
  }

  /* Vorschau (Mockup common.css .palette-preview) */
  .palette-preview {
    border-radius: 15px;
    border: 1px solid var(--line);
    overflow: hidden;
    display: flex;
    margin-bottom: 11px;
  }
  .pp-pane {
    flex: 1;
    padding: 9px 11px;
    min-width: 0;
  }
  .pp-pane.dark {
    border-left: 1px solid var(--line);
  }
  .pp-label {
    font-size: 0.53125rem;
    font-weight: 800;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    opacity: 0.55;
    margin-bottom: 4px;
  }
  .pp-title {
    font-size: 0.71875rem;
    font-weight: 800;
    letter-spacing: -0.01em;
  }
  .pp-line {
    height: 4px;
    border-radius: 99px;
    background: currentColor;
    opacity: 0.22;
    margin-top: 5px;
  }
  .pp-chip-row {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-top: 7px;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    border-radius: 6px;
    padding: 3px 8px;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.02em;
  }
  .pp-ref {
    font-size: 0.59375rem;
    font-weight: 700;
  }

  /* SV-Fläche + Hue-Slider (Mockup common.css .color-area/.hue-slider) */
  .color-area {
    position: relative;
    height: 128px;
    border-radius: 16px;
    overflow: hidden;
    background:
      linear-gradient(to bottom, rgba(0, 0, 0, 0), #000),
      linear-gradient(to right, #fff, rgba(255, 255, 255, 0)),
      var(--hue, #2f7d86);
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.08);
    margin-bottom: 11px;
    cursor: crosshair;
    touch-action: none;
  }
  .color-area .picker {
    position: absolute;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: 3px solid #fff;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.28), 0 3px 8px rgba(0, 0, 0, 0.25);
    transform: translate(-50%, -50%);
    pointer-events: none;
  }
  .hue-slider {
    position: relative;
    height: 18px;
    border-radius: 99px;
    margin-bottom: 13px;
    background: linear-gradient(
      90deg,
      #e64a4a 0%,
      #e6d44a 18%,
      #5cc46a 36%,
      #41b8c4 52%,
      #4f74d8 68%,
      #a05fd4 82%,
      #e64a4a 100%
    );
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.08);
    touch-action: none;
  }
  .hue-slider .hue-thumb {
    position: absolute;
    top: 50%;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    border: 3px solid #fff;
    transform: translate(-50%, -50%);
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.2), 0 2px 6px rgba(0, 0, 0, 0.22);
    pointer-events: none;
  }

  /* Hex-Zeile (Mockup common.css .hex-row) */
  .hex-row {
    display: flex;
    align-items: center;
    gap: 9px;
    margin-bottom: 13px;
  }
  .hex-preview {
    width: 36px;
    min-height: 36px;
    border-radius: 11px;
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.1);
    flex: none;
  }
  .hex-field {
    flex: 1;
    min-height: 38px;
    border-radius: 11px;
    border: 1.5px solid var(--line-strong);
    background: var(--panel-2);
    padding: 0 12px;
    font-size: 0.875rem;
    font-weight: 750;
    letter-spacing: 0.03em;
    font-family: "DejaVu Sans Mono", "Liberation Mono", monospace;
    color: var(--text);
    min-width: 0;
  }
  .hex-field.invalid {
    border-color: var(--danger);
  }
  .hex-rgb {
    font-size: 0.625rem;
    color: var(--faint);
    line-height: 1.35;
    text-align: right;
    flex: none;
  }

  /* Klassische Palette (Mockup colors-phone-custom.html) */
  .classic-label {
    font-size: 0.59375rem;
    font-weight: 800;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--faint);
    margin-bottom: 7px;
  }
  .classic-dots {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
    flex-wrap: wrap;
  }
  .classic-dot {
    width: 25px;
    height: 25px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.08);
    flex: none;
    border: 0;
    padding: 0;
  }
  .classic-dot.active {
    box-shadow:
      inset 0 0 0 1px rgba(0, 0, 0, 0.08),
      0 0 0 2px var(--panel),
      0 0 0 4px var(--accent);
  }

  /* Aktionen (Mockup colors-phone-custom.html .sheet-actions) */
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    padding: 0 11px;
    border-radius: 8px;
    font-weight: 650;
    font-size: 0.75rem;
    white-space: nowrap;
    border: 1px solid transparent;
  }
  .sheet-actions {
    display: flex;
    gap: 8px;
    margin-top: 12px;
  }
  .sheet-actions .btn {
    min-height: 44px;
    border-radius: 10px;
    font-size: 0.8125rem;
  }
  .btn-outline {
    flex: 0.7;
    border: 1px solid var(--line-strong);
    background: var(--panel);
    color: var(--text);
  }
  .btn-primary {
    flex: 1.3;
    color: var(--on-accent, #fff);
    box-shadow: var(--accent-shadow);
  }
  .ico {
    width: 20px;
    height: 20px;
    stroke: currentColor;
    fill: none;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
    flex: none;
  }
  .ico-sm {
    width: 16px;
    height: 16px;
  }
  .auto-note {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    margin-top: 10px;
    font-size: 0.625rem;
    color: var(--muted);
    line-height: 1.4;
  }
  .auto-note svg {
    flex: none;
    margin-top: 1px;
  }
</style>