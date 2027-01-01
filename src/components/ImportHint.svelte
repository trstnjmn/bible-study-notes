<script lang="ts">
  /**
   * Reiner Hinweistext, wenn NWT oder Arbeitsheft noch nicht importiert sind
   * (Issues #22/#34): keine klickbaren Links auf www.jw.org mehr.
   */
  let {
    kind = "bible" as "bible" | "workbook",
    compact = false,
  } = $props();
</script>

<div
  class={["import-hint", compact && "compact"]}
  data-testid={`import-hint-${kind}`}
>
  <span>
    {kind === "bible"
      ? "Die Bibel-Datenbank entsteht erst durch Import einer selbst heruntergeladenen NWT-EPUB-Datei."
      : "Arbeitsheft-Notizen entstehen durch Import einer selbst heruntergeladenen EPUB-Datei."}
  </span>
</div>

<style>
  .import-hint {
    display: grid;
    gap: 6px;
    margin-top: 8px;
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--panel-2);
    border: 1px solid var(--line);
    font-size: 0.78125rem;
    line-height: 1.45;
    color: var(--muted);
  }
  .import-hint.compact {
    padding: 8px 10px;
    font-size: 0.75rem;
  }
</style>
