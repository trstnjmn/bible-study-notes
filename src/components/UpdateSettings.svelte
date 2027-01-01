<script lang="ts">
  import { settings, setBool } from "../lib/settings.svelte";
  import { APP_VERSION } from "../lib/version";
  import {
    checkForUpdates,
    installUpdate,
    RELEASE_URL,
    type UpdateCheckResult,
    type UpdateInstallOutcome,
    type UpdateProgress,
  } from "../lib/updates";
  import { updateFlow } from "../lib/updateFlow.svelte";
  import { platform } from "../lib/platform.svelte";
  import ActionIcon from "./ActionIcon.svelte";

  /**
   * Gruppe „Updates“ (Tasks 5.5, 12.2–12.4): Versionsstand, automatischer
   * Check, manuelle Prüfung, Installations-Fluss mit Bestätigung,
   * Fortschritt und Release-Link bei Fehlern. Die Signatur-Prüfung und
   * der Neustart übernimmt das tauri-plugin-updater; ein Fehlschlag
   * blockiert die App nie.
   */

  let checking = $state(false);
  let result = $state<UpdateCheckResult | null>(null);
  /** Bestätigungspanel vor dem Download (Task 12.3). */
  let confirming = $state(false);
  let installing = $state(false);
  let progress = $state<UpdateProgress | null>(null);
  let outcome = $state<UpdateInstallOutcome | null>(null);

  /** Manuelles Ergebnis hat Vorrang; ohne manuelle Prüfung greift der
   * stille Fund des Start-Checks (Task 12.2). */
  const activeUpdate = $derived(
    result
      ? result.status === "available"
        ? result
        : null
      : updateFlow.autoResult?.status === "available"
        ? updateFlow.autoResult
        : null,
  );

  async function manualCheck(): Promise<void> {
    if (checking) return;
    checking = true;
    result = null;
    outcome = null;
    confirming = false;
    try {
      result = await checkForUpdates();
    } finally {
      checking = false;
    }
  }

  function statusText(): string {
    if (checking) return "Prüfe auf Updates …";
    if (!result) return "";
    switch (result.status) {
      case "up-to-date":
        return `Du nutzt die neueste Version (${result.version ?? APP_VERSION}).`;
      case "available":
        return `Version ${result.version} ist verfügbar.`;
      case "failed":
        return "Prüfung fehlgeschlagen — die App bleibt voll nutzbar.";
      default:
        return "";
    }
  }

  /** Byteslesbar für die Statusmeldung (deutsch, 1 Nachkommastelle). */
  function formatMB(bytes: number): string {
    return (bytes / (1024 * 1024)).toFixed(1).replace(".", ",");
  }

  const progressText = $derived(() => {
    if (!progress) return "Wird heruntergeladen …";
    const received = formatMB(progress.received);
    if (progress.total) {
      const pct = Math.min(100, Math.round((progress.received / progress.total) * 100));
      return `Wird heruntergeladen … ${pct} % (${received} von ${formatMB(progress.total)} MB)`;
    }
    return `Wird heruntergeladen … ${received} MB`;
  });

  function askInstall(): void {
    outcome = null;
    confirming = true;
  }

  function cancelInstall(): void {
    if (installing) return;
    confirming = false;
  }

  async function confirmInstall(): Promise<void> {
    if (!activeUpdate || installing) return;
    installing = true;
    progress = null;
    outcome = null;
    try {
      outcome = await installUpdate(activeUpdate, (p) => {
        progress = p;
      });
      if (outcome.kind === "installed") {
        // Das Plugin startet die App neu; falls das nicht passiert,
        // zeigt die Meldung unten den manuellen Neustart an.
        confirming = false;
      } else {
        confirming = false;
      }
    } finally {
      installing = false;
    }
  }

  /** Release-Seite öffnen: im Tauri-Webview über den Opener, sonst neu. */
  async function openRelease(): Promise<void> {
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(RELEASE_URL);
    } catch {
      window.open(RELEASE_URL, "_blank", "noopener");
    }
  }
</script>

<div class="settings-content" data-testid="group-updates">
  <h1 class="settings-title">Updates</h1>
  <p class="settings-sub">Update-Prüfungen laufen ausschließlich über GitHub.</p>

  <div class="set-group">
    <div class="set-group-head">App-Version</div>

    <div class="set-row" data-testid="setting-row-version">
      <div class="set-row-main">
        <div class="set-row-title">Installierte Version</div>
        <div class="set-row-desc">Bible Study Notes läuft vollständig lokal.</div>
      </div>
      <span class="mini-select" data-testid="app-version" aria-label="Installierte Version">{APP_VERSION}</span>
    </div>

    <div class="set-row" data-testid="setting-row-autoUpdateCheck">
      <div class="set-row-main">
        <div class="set-row-title">Automatisch nach Updates suchen</div>
        <div class="set-row-desc">Beim Start und regelmäßig im Hintergrund auf Updates prüfen.</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={settings.autoUpdateCheck}
        class={["toggle", settings.autoUpdateCheck && "on"]}
        aria-label="Automatisch nach Updates suchen"
        data-testid="toggle-autoUpdateCheck"
        onclick={() => setBool("autoUpdateCheck", !settings.autoUpdateCheck)}
      ><i></i></button>
    </div>

    <div class="set-row" data-testid="setting-row-manualUpdateCheck">
      <div class="set-row-main">
        <div class="set-row-title">Nach Updates suchen</div>
        <div class="set-row-desc">Manuelle Prüfung mit Statusmeldung (prüft, aktuell, Update verfügbar).</div>
        {#if statusText()}
          <div
            class={[
              "update-status",
              result?.status === "failed" && "err",
              result?.status === "up-to-date" && "ok",
            ]}
            data-testid="update-status"
            role="status"
          >
            {statusText()}
          </div>
        {/if}
      </div>
      <button
        type="button"
        class="btn btn-outline btn-sm"
        data-testid="check-updates"
        disabled={checking}
        onclick={manualCheck}
      >
        {checking ? "Prüfe …" : "Prüfen"}
      </button>
    </div>

    {#if activeUpdate && !installing}
      <!-- Fund aus manuellem Check oder stiller Start-Prüfung (Task 12.2). -->
      <div class="set-row last" data-testid="update-available-row">
        <div class="set-row-main">
          <div class="set-row-title">
            Version {activeUpdate.version} ist verfügbar
          </div>
          <div class="set-row-desc">
            {#if !result && updateFlow.autoResult}
              Beim Start gefunden — Installation mit Bestätigung.
            {:else if platform() === "android"}
              Installation mit Bestätigung; der System-Installer übernimmt.
            {:else}
              Installation mit Bestätigung; die App startet danach neu.
            {/if}
          </div>
          {#if activeUpdate.notes}
            <pre class="update-notes" data-testid="update-notes">{activeUpdate.notes}</pre>
          {/if}

          {#if confirming}
            <!-- Explizite Bestätigung vor Download + Neustart (Task 12.3). -->
            <div class="update-confirm" data-testid="update-install-confirm" role="alertdialog">
              <p>
                {#if platform() === "android"}
                  Version {activeUpdate.version} herunterladen und an den System-Installer
                  übergeben? Notizen und Einstellungen bleiben erhalten.
                {:else}
                  Version {activeUpdate.version} herunterladen und installieren?
                  Die App startet danach neu; Notizen und Einstellungen bleiben erhalten.
                {/if}
              </p>
              <div class="update-confirm-actions">
                <!-- Mobile-Polish (5.3): m-swap — Desktop „Abbrechen", Mobil X-Icon. -->
                <button
                  type="button"
                  class="btn btn-outline btn-sm m-swap"
                  aria-label="Abbrechen"
                  data-testid="update-install-cancel-btn"
                  onclick={cancelInstall}
                >
                  <ActionIcon name="x" />
                  <span class="btn-text">Abbrechen</span>
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  data-testid="update-install-confirm-btn"
                  onclick={confirmInstall}
                >
                  Installieren
                </button>
              </div>
            </div>
          {:else}
            <button
              type="button"
              class="btn btn-sm"
              data-testid="update-install"
              onclick={askInstall}
            >
              Jetzt installieren
            </button>
          {/if}
        </div>
      </div>
    {/if}

    {#if installing}
      <div class="set-row last" data-testid="update-installing-row">
        <div class="set-row-main">
          <div class="set-row-title">{progressText()}</div>
          {#if progress?.total}
            <div
              class="update-progress"
              data-testid="update-progress"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(100, Math.round((progress.received / progress.total) * 100))}
            >
              <i style="width: {Math.min(100, Math.round((progress.received / progress.total) * 100))}%"></i>
            </div>
          {:else}
            <div class="update-progress indeterminate" data-testid="update-progress" role="progressbar">
              <i></i>
            </div>
          {/if}
        </div>
      </div>
    {/if}

    {#if outcome}
      <!-- Abschlussmeldung der Installation (Task 12.3/12.4). -->
      <div class="set-row last">
        <div class="set-row-main">
          {#if outcome.kind === "installed"}
            <p class="update-status ok" data-testid="update-install-result" role="status">
              Installation abgeschlossen — die App startet neu. Falls nicht, bitte manuell neu starten.
            </p>
          {:else if outcome.kind === "cancelled"}
            <p class="update-status" data-testid="update-install-result" role="status">
              Installation abgebrochen.
            </p>
          {:else if outcome.kind === "needs-permission"}
            <p class="update-status err" data-testid="update-install-result" role="alert">
              {outcome.message}
            </p>
            <div class="update-confirm-actions">
              <button
                type="button"
                class="btn btn-outline btn-sm"
                data-testid="update-permission-open"
                onclick={confirmInstall}
              >
                Berechtigung öffnen
              </button>
              <button
                type="button"
                class="btn btn-sm"
                data-testid="update-install-retry"
                onclick={confirmInstall}
              >
                Erneut installieren
              </button>
            </div>
          {:else if outcome.kind === "installer-opened"}
            <p class="update-status ok" data-testid="update-install-result" role="status">
              {outcome.message}
            </p>
          {:else}
            <p class="update-status err" data-testid="update-install-result" role="alert">
              {outcome.message}
            </p>
            <button
              type="button"
              class="btn btn-outline btn-sm"
              data-testid="update-release-link"
              onclick={openRelease}
            >
              Release-Seite öffnen
            </button>
          {/if}
        </div>
      </div>
    {/if}
  </div>
</div>

<style>
  /* Issue #29: Die Boxen nutzen Theme-Tokens (--panel-3/--line wie die
   * anderen Insets); die bisherigen Fallback-Festfarben waren hell und
   * wurden im Dunkelmodus nicht überschrieben. */
  .update-notes {
    margin: 8px 0;
    padding: 8px 10px;
    max-height: 160px;
    overflow-y: auto;
    white-space: pre-wrap;
    font-size: 0.75rem;
    line-height: 1.5;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--panel-3);
  }
  .update-confirm {
    margin-top: 8px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--panel-3);
  }
  .update-confirm p {
    margin: 0 0 8px;
    font-size: 0.8125rem;
    line-height: 1.5;
  }
  .update-confirm-actions {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
  }
  .update-progress {
    margin-top: 8px;
    height: 6px;
    border-radius: 3px;
    background: var(--panel-3);
    overflow: hidden;
  }
  .update-progress i {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: var(--accent, #2f6fed);
    transition: width 120ms linear;
  }
  .update-progress.indeterminate i {
    width: 40%;
    animation: update-slide 1.2s ease-in-out infinite;
  }
  @keyframes update-slide {
    0% { margin-left: -40%; }
    100% { margin-left: 100%; }
  }
</style>