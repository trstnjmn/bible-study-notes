<script lang="ts">
  import { ACTION_ICONS, type ActionIconName } from "../lib/icons";

  /**
   * Inline-Icon für `m-swap`-Buttons (mobile-polish-einschub 5.1):
   * zentrale Map aus `lib/icons.ts`, 24×24-Stroke-Stil wie die
   * bestehenden `.ico`-Pfade. Das SVG selbst ist dekorativ
   * (`aria-hidden`); der umgebende Button trägt `aria-label` und
   * `title`. Die Swap-Regeln (Desktop: Text, `.app-shell.mobile`:
   * Icon) liegen global in `app.css` (`.m-swap`).
   */
  let { name }: { name: ActionIconName } = $props();
</script>

<svg
  class="ico"
  viewBox="0 0 24 24"
  aria-hidden="true"
  focusable="false"
  data-icon={name}
>{@html ACTION_ICONS[name]}</svg>