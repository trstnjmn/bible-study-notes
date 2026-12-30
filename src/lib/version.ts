/**
 * Einzige Quelle für die App-Version im Frontend (Über-Seite,
 * Update-Prüfung, Status-Anzeige). Der Wert kommt zur Build-Zeit aus
 * package.json (vite.config.ts → `define: __APP_VERSION__`) und ist
 * damit nie wieder eine veraltete Literal-Version — der Bug Dez 2026
 * (hartes "0.1.0", „Update verfügbar" dauerhaft sichtbar) ist so
 * ausgeschlossen. scripts/version-sync.mjs prüft zusätzlich, dass hier
 * kein Literal zurückkehrt. Die Rust-Seite spiegelt die Version über
 * CARGO_PKG_VERSION (Cargo.toml); alle Stellen müssen identisch sein.
 */
declare const __APP_VERSION__: string;

export const APP_VERSION: string = __APP_VERSION__;