<script lang="ts">
  import { onMount } from "svelte";
  import {
    backend,
    clearAllDrafts,
    clearTagsState,
    refreshNotes,
    selectNote,
    setIsNewNote,
    tagsState,
    ui,
  } from "../lib/state.svelte";
  import { resetSettings } from "../lib/settings.svelte";
  import { appStatus, refreshAppStatus, resetAppStatus } from "../lib/status.svelte";
  import { platform } from "../lib/platform.svelte";
  import {
    backupFlow,
    startBackupExport,
    startBackupImport,
    startMarkdownExport,
    askReplaceBackup,
    cancelReplaceBackup,
    cancelBackupImport,
    confirmMergeBackup,
    confirmReplaceBackup,
    dismissBackupMessages,
    resetBackupFlow,
    formatCount,
  } from "../lib/backupFlow.svelte";
  import { registerBackHandler } from "../lib/androidBack.svelte";
  import ActionIcon from "./ActionIcon.svelte";

  /**
   * Gruppe „Daten & Datenschutz“ (Task 5.5/11, OpenSpec data-transfer):
   * Speicherstand, `.bnotes`-Sicherung (Export, Import mit Validierungs-
   * Zusammenfassung und Zusammenführen/Ersetzen), Markdown-Export,
   * Privacy-Zusammenfassung und das Löschen aller lokalen Daten mit
   * Bestätigung. Alle Flüsse laufen über backupFlow (Dialoge + Commit).
   * Der Markdown-Export ist Desktop-only (kein Ordner-Dialog unter Android,
   * add-android-build) und dort ausgeblendet.
   */

  let confirming = $state(false);
  let deleting = $state(false);
  let doneMessage = $state("");
  /** Rückfrage „Auch die Bibel löschen?“ (Task 3.1); Standard: Nein. */
  let deleteBibleToo = $state(false);

  // „Notizen mit Kategorie löschen" (Task 3.2): Kategorie wählen,
  // bestätigen, löschen. In der Technik sind es Tags.
  let tagDeleteId = $state("");
  let tagDeleteConfirming = $state(false);
  let tagDeleting = $state(false);
  let tagDoneMessage = $state("");
  let tagDeleteError = $state("");

  /** Gewählte Kategorie für die Löschung (oder null bei „Kategorie wählen …"). */
  const tagDeleteSelected = $derived(
    tagsState.list.find((t) => t.id === tagDeleteId) ?? null,
  );
  /** Anzahl Notizen mit der gewählten Kategorie (für die Bestätigung). */
  const tagDeleteCount = $derived(
    tagDeleteId ? (tagsState.counts[tagDeleteId] ?? 0) : 0,
  );

  // Speicherstand frisch halten (Notizen können sich seit dem App-Start
  // geändert haben; ein Abruffehler behält den letzten bekannten Stand).
  $effect(() => {
    void refreshAppStatus();
  });

  // Android-Zurück-Taste: die Inline-Bestätigungen und die Backup-
  // Rückfragen schließen sich zuerst (add-android-build, Nutzer-
  // Feedback). Während ein Commit läuft, sind die Abbrechen-Funktionen
  // No-ops — der Tritt bleibt in dem Fall trotzdem „verbraucht", statt
  // mitten in einem Import/Commit aus der Gruppe herauszuwandern.
  onMount(() => {
    if (platform() !== "android") return;
    return registerBackHandler(() => {
      if (confirming) {
        cancelDeleteAll();
        return true;
      }
      if (tagDeleteConfirming) {
        tagDeleteConfirming = false;
        return true;
      }
      if (backupFlow.stage === "replace-confirm") {
        cancelReplaceBackup();
        return true;
      }
      if (backupFlow.stage === "summary") {
        cancelBackupImport();
        return true;
      }
      return false;
    });
  });

  /** Datum der Sicherung/ des Exports in deutscher Form (oder „—“). */
  function formatDate(iso: string | null): string {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleString("de-DE", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  async function confirmDeleteAll(): Promise<void> {
    if (deleting) return;
    deleting = true;
    // Die Bibel nur löschen, wenn sie vorhanden UND ausdrücklich bestätigt.
    const hadBible = appStatus.hasBible;
    const includeBible = hadBible && deleteBibleToo;
    try {
      await backend.resetAll(includeBible);
      resetSettings();
      resetAppStatus(!includeBible);
      clearAllDrafts();
      clearTagsState();
      resetBackupFlow();
      selectNote(null);
      setIsNewNote(false);
      await refreshNotes();
      await refreshAppStatus();
      confirming = false;
      deleteBibleToo = false;
      doneMessage = includeBible
        ? "Alle lokalen Daten wurden gelöscht. Die App ist wieder im frischen Zustand — die Bibel-Datenbank muss neu importiert werden."
        : hadBible
          ? "Alle lokalen Daten wurden gelöscht. Die importierte Bibel-Datenbank bleibt auf diesem Gerät erhalten."
          : "Alle lokalen Daten wurden gelöscht. Die App ist wieder im frischen Zustand.";
    } finally {
      deleting = false;
    }
  }

  function cancelDeleteAll(): void {
    confirming = false;
    deleteBibleToo = false;
  }

  /** Löscht nur die Notizen der gewählten Kategorie (Task 3.2). */
  async function confirmDeleteByTag(): Promise<void> {
    if (tagDeleting || !tagDeleteId) return;
    tagDeleting = true;
    tagDeleteError = "";
    const tagName = tagDeleteSelected?.name ?? "";
    try {
      const selectedId = ui.selectedNoteId;
      const removed = await backend.deleteNotesByTag(tagDeleteId);
      // War die offene Notiz darunter, Editor schließen statt ins Leere.
      if (selectedId) {
        const exists = await backend
          .getNote(selectedId)
          .then(() => true)
          .catch(() => false);
        if (!exists) {
          selectNote(null);
          setIsNewNote(false);
        }
      }
      tagDeleteConfirming = false;
      tagDeleteId = "";
      await refreshNotes();
      tagDoneMessage =
        removed === 1
          ? `1 Notiz mit Kategorie „${tagName}“ gelöscht.`
          : `${removed} Notizen mit Kategorie „${tagName}“ gelöscht.`;
    } catch {
      tagDeleteError = "Die Notizen mit dieser Kategorie konnten nicht gelöscht werden.";
      tagDeleteConfirming = false;
    } finally {
      tagDeleting = false;
    }
  }
</script>

<div class="settings-content" data-testid="group-daten">
  <h1 class="settings-title">Daten &amp; Datenschutz</h1>
  <p class="settings-sub">Alles bleibt auf diesem Gerät — Sicherungen und Zurücksetzen.</p>

  <div class="set-group">
    <div class="set-group-head">Lokaler Speicher</div>

    <div class="set-row" data-testid="setting-row-storage">
      <div class="set-row-main">
        <div class="set-row-title">Notizen</div>
        <div class="set-row-desc" data-testid="storage-note-count">
          {appStatus.noteCount} {appStatus.noteCount === 1 ? "Notiz" : "Notizen"} auf diesem Gerät.
        </div>
      </div>
    </div>

    <div class="set-row last" data-testid="setting-row-bible-db">
      <div class="set-row-main">
        <div class="set-row-title">Bibel-Datenbank</div>
        <div class="set-row-desc" data-testid="storage-bible-state">
          {#if appStatus.hasBible}
            Vorhanden — auf diesem Gerät gebaut, keine gebündelten Inhalte.
          {:else}
            Nicht vorhanden — nach dem NWT-Import wird sie auf diesem Gerät gebaut.
          {/if}
        </div>
      </div>
    </div>
  </div>

  <div class="set-group">
    <div class="set-group-head">Sichern &amp; Exportieren</div>

    <div class="set-row" data-testid="setting-row-backupExport">
      <div class="set-row-main">
        <div class="set-row-title">Backup exportieren (.bnotes)</div>
        <div class="set-row-desc">Sichert Notizen als .bnotes; ohne Bibel-Datenbank und Original-EPUBs. Backups können persönliche Auszüge enthalten — gebe sie nicht weiter.</div>
      </div>
      <button
        type="button"
        class="btn btn-outline btn-sm"
        data-testid="backup-export"
        disabled={backupFlow.busy}
        onclick={startBackupExport}
      >
        Exportieren
      </button>
    </div>

    <div
      class={["set-row", platform() === "desktop" ? "" : "last"]}
      data-testid="setting-row-backupImport"
    >
      <div class="set-row-main">
        <div class="set-row-title">Backup importieren</div>
        <div class="set-row-desc">Stellt Notizen aus einer .bnotes-Datei wieder her. Die Datei wird zuerst geprüft — vorhandene Daten bleiben bis zu deiner Entscheidung unverändert.</div>
      </div>
      <button
        type="button"
        class="btn btn-outline btn-sm"
        data-testid="backup-import"
        disabled={backupFlow.busy}
        onclick={startBackupImport}
      >
        Importieren
      </button>
    </div>

    {#if backupFlow.stage === "summary" && backupFlow.preview}
      <div class="confirm-panel" data-testid="backup-summary" role="group" aria-label="Backup-Zusammenfassung">
        <div class="confirm-title">Backup geprüft — {formatCount(backupFlow.preview.noteCount)} {backupFlow.preview.noteCount === 1 ? "Notiz" : "Notizen"} enthalten</div>
        <ul class="confirm-list" data-testid="backup-summary-counts">
          <li data-testid="backup-count-new">{formatCount(backupFlow.preview.newCount)} neu — werden ergänzt</li>
          <li data-testid="backup-count-existing">{formatCount(backupFlow.preview.existingCount)} bereits vorhanden</li>
          <li data-testid="backup-count-newer">davon {formatCount(backupFlow.preview.newerCount)} mit neuerer Bearbeitung im Backup</li>
        </ul>
        <div class="confirm-hint" data-testid="backup-summary-meta">
          Sicherung aus App {backupFlow.preview.appVersion} · {formatDate(backupFlow.preview.exportedAt)}
        </div>
        <div class="confirm-actions">
          <!-- Mobile-Polish (5.5): m-swap — Desktop „Abbrechen“, Mobil X-Icon. -->
          <button
            type="button"
            class="btn btn-outline btn-sm m-swap"
            aria-label="Abbrechen"
            data-testid="backup-cancel"
            disabled={backupFlow.busy}
            onclick={cancelBackupImport}
          >
            <ActionIcon name="x" />
            <span class="btn-text">Abbrechen</span>
          </button>
          <button type="button" class="btn btn-outline btn-sm" data-testid="backup-replace-choice" disabled={backupFlow.busy} onclick={askReplaceBackup}>
            Ersetzen …
          </button>
          <button type="button" class="btn btn-primary btn-sm" data-testid="backup-merge" disabled={backupFlow.busy} onclick={confirmMergeBackup}>
            {backupFlow.busy ? "…" : "Zusammenführen"}
          </button>
        </div>
      </div>
    {:else if backupFlow.stage === "replace-confirm"}
      <div class="confirm-panel" data-testid="backup-replace-confirm" role="alertdialog" aria-label="Backup ersetzen">
        <div class="confirm-title">Alle lokalen Notizen durch das Backup ersetzen?</div>
        <div class="confirm-hint">
          Die {formatCount(backupFlow.preview?.noteCount ?? 0)} Notizen des Backups ersetzen deine vorhandenen Notizen, und die
          Einstellungen des Backups werden übernommen. Nur lokal gespeicherte Notizen, die nicht im
          Backup stehen, gehen verloren. Die Bibel-Datenbank bleibt erhalten. Dieser Schritt
          kann nicht rückgängig gemacht werden.
        </div>
        <div class="confirm-actions">
          <!-- Mobile-Polish (5.5): m-swap — Desktop „Abbrechen“, Mobil X-Icon. -->
          <button
            type="button"
            class="btn btn-outline btn-sm m-swap"
            aria-label="Abbrechen"
            data-testid="backup-replace-cancel"
            disabled={backupFlow.busy}
            onclick={cancelReplaceBackup}
          >
            <ActionIcon name="x" />
            <span class="btn-text">Abbrechen</span>
          </button>
          <button type="button" class="btn btn-danger btn-sm" data-testid="backup-replace-confirm-btn" disabled={backupFlow.busy} onclick={confirmReplaceBackup}>
            {backupFlow.busy ? "Ersetze …" : "Ersetzen"}
          </button>
        </div>
      </div>
    {/if}

    {#if platform() === "desktop"}
      <!-- Markdown-Export braucht den Ordner-Dialog; unter Android gibt es
           keinen (add-android-build), die Zeile bleibt versteckt. -->
      <div class="set-row last" data-testid="setting-row-markdownExport">
        <div class="set-row-main">
          <div class="set-row-title">Notizen als Markdown exportieren</div>
          <div class="set-row-desc">Exportiert alle Notizen als Markdown-Dateien mit Titeln, Kategorien und Formatierung.</div>
        </div>
        <button
          type="button"
          class="btn btn-outline btn-sm"
          data-testid="markdown-export"
          disabled={backupFlow.busy}
          onclick={() => startMarkdownExport()}
        >
          Exportieren
        </button>
      </div>
    {/if}
  </div>

  {#if backupFlow.error}
    <p class="update-status err msg-row" data-testid="data-action-message" role="alert">
      <span>{backupFlow.error}</span>
      <button type="button" class="msg-close" aria-label="Meldung schließen" onclick={dismissBackupMessages}>×</button>
    </p>
  {:else if backupFlow.success}
    <p class="update-status ok msg-row" data-testid="data-action-message" role="status">
      <span>{backupFlow.success}</span>
      <button type="button" class="msg-close" aria-label="Meldung schließen" onclick={dismissBackupMessages}>×</button>
    </p>
  {/if}

  <div class="privacy-panel">
    <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
      stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="4" y="10" width="16" height="10" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </svg>
    <div>
      <b>Nur lokal:</b> Notizen und Einstellungen bleiben auf diesem Gerät. Es gibt keine
      Telemetrie und keine Konten. Update-Prüfungen laufen ausschließlich über GitHub; die
      externe Suche auf jw.org ist Opt-in und standardmäßig aus.
    </div>
  </div>

  <div class="set-group">
    <div class="set-group-head">Zurücksetzen</div>

    <div class="set-row" data-testid="setting-row-deleteByTag">
      <div class="set-row-main">
        <div class="set-row-title">Notizen mit Kategorie löschen</div>
        <div class="set-row-desc">Entfernt nur die Notizen einer bestimmten Kategorie — alle anderen Notizen bleiben erhalten.</div>
        {#if tagsState.list.length === 0}
          <div class="confirm-hint">Keine Kategorien vorhanden — lege zuerst eine Kategorie an.</div>
        {:else}
          <div class="tag-delete-row">
            <span class="select-wrap">
              <select
                class="mini-select"
                data-testid="tag-delete-select"
                aria-label="Kategorie für die Löschung wählen"
                bind:value={tagDeleteId}
              >
                <option value="">Kategorie wählen …</option>
                {#each tagsState.list as tag (tag.id)}
                  <option value={tag.id}>{tag.name} ({tagsState.counts[tag.id] ?? 0})</option>
                {/each}
              </select>
              <svg class="select-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"
                aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </span>
            <!-- Mobile-Polish (5.2): m-swap — Desktop „Löschen …", Mobil
                 Trash-Icon; aria-label erhält den Namen bei verstecktem Text.
                 („Alle Daten löschen" bleibt Ausnahme mit Text, siehe 5.5.) -->
            <button
              type="button"
              class="btn btn-outline btn-sm m-swap"
              aria-label="Löschen"
              data-testid="tag-delete-ask"
              disabled={!tagDeleteId || tagDeleting}
              onclick={() => {
                tagDeleteConfirming = true;
                tagDoneMessage = "";
                tagDeleteError = "";
              }}
            >
              <ActionIcon name="trash" />
              <span class="btn-text">Löschen …</span>
            </button>
          </div>
          {#if tagDeleteConfirming && tagDeleteSelected}
            <div
              class="confirm-panel"
              data-testid="tag-delete-confirm-panel"
              role="alertdialog"
              aria-label={`Notizen mit Kategorie ${tagDeleteSelected.name} löschen`}
            >
              <div class="confirm-title" data-testid="tag-delete-confirm-title">
                {tagDeleteCount} {tagDeleteCount === 1 ? "Notiz" : "Notizen"} mit Kategorie
                „{tagDeleteSelected.name}“ löschen?
              </div>
              <div class="confirm-hint">
                Alle anderen Notizen bleiben erhalten. Dieser Schritt kann nicht rückgängig
                gemacht werden.
              </div>
              <div class="confirm-actions">
                <!-- Mobile-Polish (5.5): m-swap — Desktop „Abbrechen“, Mobil X-Icon. -->
                <button
                  type="button"
                  class="btn btn-outline btn-sm m-swap"
                  aria-label="Abbrechen"
                  data-testid="tag-delete-cancel"
                  onclick={() => {
                    tagDeleteConfirming = false;
                  }}
                >
                  <ActionIcon name="x" />
                  <span class="btn-text">Abbrechen</span>
                </button>
                <button
                  type="button"
                  class="btn btn-danger btn-sm"
                  data-testid="tag-delete-confirm-btn"
                  disabled={tagDeleting}
                  onclick={confirmDeleteByTag}
                >
                  {tagDeleting ? "Lösche …" : "Endgültig löschen"}
                </button>
              </div>
            </div>
          {/if}
        {/if}
        {#if tagDeleteError}
          <p class="update-status err" data-testid="tag-delete-error" role="alert">{tagDeleteError}</p>
        {/if}
      </div>
    </div>

    <div class="set-row last" data-testid="setting-row-deleteAll">
      <div class="set-row-main">
        <div class="set-row-title">Alle lokalen Daten löschen</div>
        <div class="set-row-desc">Entfernt Notizen, Einstellungen, Arbeitsheft-Notizen und Lesestatus — die Bibel-Datenbank nur, wenn du ihr Löschen bestätigst.</div>
        {#if confirming}
          <div class="confirm-panel" data-testid="delete-confirm-panel" role="alertdialog" aria-label="Alle lokalen Daten löschen">
            <div class="confirm-title">Wirklich alle lokalen Daten löschen?</div>
            <ul class="confirm-list">
              <li>Notizen</li>
              <li>Einstellungen</li>
              <li>Arbeitsheft-Notizen</li>
              <li>Lesestatus</li>
            </ul>
            {#if appStatus.hasBible}
              <label class="confirm-check" data-testid="delete-bible-option">
                <input
                  type="checkbox"
                  data-testid="delete-bible-toggle"
                  bind:checked={deleteBibleToo}
                />
                Auch die Bibel-Datenbank löschen?
              </label>
              <div class="confirm-hint" data-testid="delete-bible-hint">
                {#if deleteBibleToo}
                  Die importierte Bibel wird entfernt und muss danach neu importiert werden.
                {:else}
                  Ohne Häkchen bleibt die Bibel auf diesem Gerät erhalten und nutzbar.
                {/if}
              </div>
            {/if}
            <div class="confirm-hint">
              Dieser Schritt kann nicht rückgängig gemacht werden. Exportiere vorher ein Backup,
              wenn du deine Notizen behalten möchtest.
            </div>
            <div class="confirm-actions">
              <!-- Mobile-Polish (5.5): m-swap — Desktop „Abbrechen“, Mobil
                   X-Icon. („Endgültig löschen“ bleibt Text: Bestätigungsschritt
                   der ausgenommenen „Alle Daten löschen“-Aktion.) -->
              <button
                type="button"
                class="btn btn-outline btn-sm m-swap"
                aria-label="Abbrechen"
                data-testid="delete-cancel"
                onclick={cancelDeleteAll}
              >
                <ActionIcon name="x" />
                <span class="btn-text">Abbrechen</span>
              </button>
              <button
                type="button"
                class="btn btn-danger btn-sm"
                data-testid="delete-confirm"
                disabled={deleting}
                onclick={confirmDeleteAll}
              >
                {deleting ? "Lösche …" : "Endgültig löschen"}
              </button>
            </div>
          </div>
        {:else}
          <button
            type="button"
            class="btn btn-danger btn-sm"
            data-testid="delete-all"
            onclick={() => {
              confirming = true;
              doneMessage = "";
            }}>
            Alle Daten löschen
          </button>
        {/if}
      </div>
    </div>
  </div>

  {#if doneMessage}
    <p class="update-status ok" data-testid="delete-done" role="status">{doneMessage}</p>
  {/if}
  {#if tagDoneMessage}
    <p class="update-status ok" data-testid="tag-delete-done" role="status">{tagDoneMessage}</p>
  {/if}
</div>

<style>
  .tag-delete-row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 8px;
    flex-wrap: wrap;
  }
  .msg-row {
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }
  .msg-row span {
    flex: 1;
    overflow-wrap: anywhere;
  }
  .msg-close {
    flex: none;
    min-width: 24px;
    min-height: 24px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: inherit;
    font-size: 0.9375rem;
    line-height: 1;
    cursor: pointer;
  }
  .msg-close:hover {
    background: var(--panel-3);
  }
</style>