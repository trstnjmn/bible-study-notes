/**
 * Start-Routing (Issue #35): Ohne importierte Bibel startet die App auf der
 * Bibel-Seite. Bewusst einmalig beim Start (nicht in refreshAppStatus), damit
 * spätere Status-Refreshes die Navigation nicht überschreiben.
 */
import { setActiveArea } from "./state.svelte";
import { appStatus } from "./status.svelte";

/** Setzt den Startbereich anhand des geladenen Status. */
export function applyStartupArea(): void {
  setActiveArea(appStatus.hasBible ? "notizen" : "bibel");
}
