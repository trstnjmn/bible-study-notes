<script lang="ts">
  /**
   * ProseMirror-basierter WYSIWYG-Editor für Notiztexte (Tasks 6.1, 6.4, 6.5,
   * 7.6–7.10).
   *
   * - Dokument-JSON (`body_json`) als Single Source of Truth; `onChange`
   *   meldet jede echte Änderung nach oben (Entwurf/Autosave).
   * - Werkzeugleiste mit Formatstatus (fett/kursiv/unterstrichen, H1/H2,
   *   Listen, Zitat) — aktiver Zustand via Marks/Blocktyp-Abfrage.
   * - Erweiterte Bedienung (Task 4.2, Issue #8): Rückgängig/Wiederholen,
   *   Einrückung, Link-Popover, Textfarbe/-Hintergrund/-größe (Paletten)
   *   und Blockausrichtung (links/zentriert/rechts/Blocksatz).
   * - Auswahl-Werkzeugleiste (Kopieren + Extensions-Slot für die externe
   *   Suche) folgt Maus-, Touch- und Tastaturselektion über
   *   `document:selectionchange`.
   * - `bibleQuote`-Knoten: Caption aus Attributen, editierbarer Zitatabsatz.
   * - Referenz-Picker (7.8/7.9): Buchpräfix vor dem Cursor ab
   *   `Vorschläge ab` opens die geführte Auswahl; Bestätigung ersetzt nur
   *   das Trigger-Fragment (Einfüge-Service).
   * - Inline-Erkennung (7.6): erkannte Bibelstellen werden pro Textknoten
   *   mit der TS-Engine (Spiegel der Rust-Engine) parsen und markiert;
   *   Klickbar gemäß `Bibelstellen im Text markieren` + `Nur ganze Wörter
   *   erkennen`.
   * - Tippvorschläge (7.10): „Meintest du …?“ mit Übernehmen/Ignorieren —
   *   niemals Auto-Korrektur.
   */
  import { onMount, onDestroy } from "svelte";
  import {
    EditorState,
    Plugin,
    PluginKey,
    TextSelection,
    type StateField,
    type Command,
  } from "prosemirror-state";
  import { Decoration, DecorationSet, EditorView } from "prosemirror-view";
  import type { Mark as PMMark, Node as PMNode } from "prosemirror-model";
  import { keymap } from "prosemirror-keymap";
  import {
    baseKeymap,
    toggleMark,
    setBlockType,
    wrapIn,
    lift,
  } from "prosemirror-commands";
  import {
    history,
    undo,
    redo,
    undoNoScroll,
    redoNoScroll,
    undoDepth,
    redoDepth,
  } from "prosemirror-history";
  import {
    inputRules,
    wrappingInputRule,
    textblockTypeInputRule,
  } from "prosemirror-inputrules";
  import {
    noteSchema,
    emptyDocJSON,
    toggleListCommand,
    isNodeActive,
    headingLevelAt,
    setBlockAlignCommand,
    indentCommand,
    removeMarkCommand,
    blockAlignAt,
    blockIndentAt,
    MAX_INDENT,
    type BlockAlign,
    type DocJSON,
  } from "../lib/richtext";
  import {
    booksByPrefix,
    detectTrigger,
    parseReferences,
    formatBody,
    formatReference,
    type ReferenceBody,
    type Suggestion,
  } from "../lib/referenceEngine";
  import { insertReference, type PickerSelection } from "../lib/insertion";
  import type { NoteEditorApi } from "../lib/noteEditor.svelte";
  import { settings, setBool } from "../lib/settings.svelte";
  import { platform } from "../lib/platform.svelte";
  import { isKeyboardOpen } from "../lib/mobileKeyboard";
  import { currentLayout } from "../lib/layout.svelte";
  import { setActiveArea } from "../lib/state.svelte";
  import { externalOpenSearch } from "../lib/api";
  import { cleanSelectionText } from "../lib/externalSearch";
  import ReferencePicker from "./ReferencePicker.svelte";
  import ExternalSearchDialog from "./ExternalSearchDialog.svelte";
  import ActionIcon from "./ActionIcon.svelte";
  import "../editor.css";

  let {
    value = null as DocJSON | null,
    onChange = undefined as ((json: DocJSON) => void) | undefined,
    placeholder = "Notiztext …",
    testid = "rich-editor",
    /**
     * Kompakte Ausstattung (Phone, mobile-polish-einschub 4.1 / Design
     * Decision 5): volle Werkzeugleiste oben im Pane, größere Touch-Ziele
     * und Kurzlabel am Einfüge-Knopf. Die Werkzeugleiste sitzt immer über
     * dem Text — das frühere `toolbarPlacement` („bottom" am Scroll-Boden)
     * ist entfallen.
     */
    compact = false,
    /** Klick auf eine erkannte Inline-Bibelstelle (7.6; Lesefläche in
     * Task 8.x): meldet Buch + Spanne + vollständigen Referenz-Körper. */
    onReferenceActivate = undefined as
      | ((ref: { book: number; from: number; to: number; body: ReferenceBody }) => void)
      | undefined,
    /** Registriert den lebenden Editor für Einfügen aus Leseflächen und
     * Bibel-Bereich (Task 8.7); `null` bei Destroy/Wechsel. */
    registerInsertApi = undefined as
      | ((api: NoteEditorApi | null) => void)
      | undefined,
  } = $props();

  let mountEl = $state<HTMLDivElement>();
  let isEmpty = $state(true);
  /** Aktiver Formatzustand für die Werkzeugleiste (aria-pressed). */
  let active = $state({
    bold: false,
    italic: false,
    underline: false,
    h1: false,
    h2: false,
    ul: false,
    ol: false,
    quote: false,
    /** Ausrichtung/Einrückung des Selections-Blocks (Task 4.1/4.2). */
    align: null as BlockAlign | null,
    indent: 0,
    /** Rückgängig/Wiederholen möglich? (Historien-Tiefe, Task 4.2). */
    undo: false,
    redo: false,
    /** Aktuelle Style-Werte der Auswahl (Farb-Paletten, Task 4.2). */
    color: null as string | null,
    background: null as string | null,
    size: null as number | null,
  });
  /** Offenes Popover der Werkzeugleiste (Task 4.2); „link" nutzt `linkHref`. */
  let pop = $state<"color" | "background" | "size" | "link" | null>(null);
  let linkHref = $state("");
  /** Verweise für Klick-außerhalb- schließen der Popover. */
  let toolbarEl = $state<HTMLElement>();
  let popEl = $state<HTMLElement>();

  /** Farbpalette (Textfarbe/Hintergrund) und Schriftgrößen (px) — Task 4.2. */
  const PALETTE = [
    "#000000",
    "#404040",
    "#808080",
    "#ffffff",
    "#c00000",
    "#ff0000",
    "#ff9900",
    "#ffff00",
    "#00b050",
    "#0070c0",
    "#7030a0",
  ];
  const SIZES = [12, 14, 16, 18, 24, 32];
  /** Auswahl-Werkzeugleiste (Task 6.5). */
  let selBar = $state({ visible: false, x: 0, y: 0, text: "" });
  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  /** Externe Suche (Task 9.x): Bestätigungsdialog + Fehlerzustände.
   *  `bannerError` erscheint ohne Dialog (Direct-Open fehlgeschlagen). */
  let extSearch = $state({ open: false, busy: false, error: "" });
  let extSearchBanner = $state("");

  /** Offener Referenz-Picker (7.8): Trigger-Fragment + Kartenposition. */
  let picker = $state<{
    query: string;
    trigger: { from: number; to: number } | null;
    x: number;
    y: number;
  } | null>(null);
  /** Tipp-Blase (Nutzer-Feedback Dez 2026): beim Tippen eines Buchnamens
   *  erscheint keine Direkt-Auswahl mehr, sondern eine kleine Blase über
   *  dem getippten Wort mit Einfüge-Knopf. Tastatur bleibt offen; ungültig
   *  weitertippt lässt sie von selbst wieder verschwinden. */
  let bubble = $state<{
    query: string;
    trigger: { from: number; to: number };
    x: number;
    /** Zeilenunterkante — Picker-Verankerung, wenn die Blase öffnet. */
    y: number;
    /** Zeilenoberkante — die Blase sitzt darüber (translateY(-100%)). */
    top: number;
    /** Wortmitte (Viewport-x) — der Pfeil zeigt darauf (Nutzer-Feedback). */
    wordCenter: number;
  } | null>(null);
  /** Zuletzt weggedrücktes Trigger-Token — verhindert sofortiges Wiederauf-
   * gehen beim Weiter-/Rückertippen desselben Tokens. */
  let dismissedToken = "";
  let triggerTimer: ReturnType<typeof setTimeout> | undefined;

  /** Aktiver Tippvorschlag (7.10) — PM-Positionen + Beschriftung. */
  let suggestion = $state<{
    from: number;
    to: number;
    label: string;
    replacement: string;
    key: string;
  } | null>(null);
  let dismissedSuggestionKey = "";
  let suggestionTimer: ReturnType<typeof setTimeout> | undefined;

  /** Import-Aufforderung nach Einfügen ohne NWT (7.9). */
  let importPrompt = $state(false);

  let view: EditorView | undefined;
  /** wahr, sobald der Nutzer im Editor getippt/klickt hat — steuert, ob
   * Einfügen aus der Lesefläche an der Selektion oder am Dokumentende
   * landet (Task 8.7). */
  let caretTouched = false;
  /** Plugins des Views — applyValue muss sie behalten, sonst verlören
   * Dekorationen, Keymap und Historie beim Notizwechsel ihre Zustände. */
  let editorPlugins: Plugin[] = [];
  /** Zuletzt gemeldetes/angewandtes Dokument — verhindert Echo-Schleifen. */
  let lastEmitted = "";

  // --- Inline-Referenz-Dekorationen (Task 7.6) ------------------------------
  // Parsing pro Textknoten mit der TS-Engine (Spiegel der Rust-Engine;
  // UTF-16-Indizes == PM-Positionen im Textknoten). Ohne Bibel-DB nur
  // Katalog-Grenzen — Vers-genaue Grenzen liefert Task 8.x über die DB.

  const REFRESH_META = "bnotes.refreshRefs";

  interface RefHit {
    from: number;
    to: number;
    book: number;
    key: string;
    /** Vollständiger Referenz-Körper (für die Lesefläche, Task 8.1). */
    body: ReferenceBody;
  }

  function collectRefHits(doc: PMNode): RefHit[] {
    const hits: RefHit[] = [];
    doc.descendants((node, pos) => {
      if (!node.isText || !node.text) return true;
      const parsed = parseReferences(node.text, undefined, settings.wholeWordsOnly);
      for (const ref of parsed.references) {
        hits.push({
          from: pos + ref.span[0],
          to: pos + ref.span[1],
          book: ref.book,
          key: `${ref.book}:${pos + ref.span[0]}`,
          body: ref.body,
        });
      }
      return true;
    });
    return hits;
  }

  interface RefFieldState {
    decos: Decoration[];
    activeKey: string;
  }

  function buildRefDecos(doc: PMNode, activeKey: string): Decoration[] {
    if (!settings.highlightReferences) return [];
    const hits = collectRefHits(doc);
    return hits.map((hit) =>
      // Inline-Deko: fügt den Attributen das Textknoten-Element hinzu
      // (Klicktarget für 7.6); Spannen liegen innerhalb eines Textknotens.
      // `data-ref-body` trägt den vollständigen Referenz-Körper (JSON),
      // damit die Lesefläche ohne erneutes Parsen auskommt (Task 8.1).
      Decoration.inline(hit.from, hit.to, {
        class: hit.key === activeKey ? "bible-ref bible-ref-active" : "bible-ref",
        "data-ref-book": String(hit.book),
        "data-ref-key": hit.key,
        "data-ref-from": String(hit.from),
        "data-ref-to": String(hit.to),
        "data-ref-body": JSON.stringify(hit.body),
        title: "Bibelstelle öffnen",
      }),
    );
  }

  // StateField ist in prosemirror-state 1.4.x ein Plain-Objekt (init/apply),
  // keine Klasse — kein `StateField.define`.
  const refKey = new PluginKey<RefFieldState>("bnotesRefs");

  const refField: StateField<RefFieldState> = {
    init: (config) => ({
      decos: config.doc ? buildRefDecos(config.doc, "") : [],
      activeKey: "",
    }),
    apply: (tr, value, _oldState, newState) => {
      const meta = tr.getMeta(REFRESH_META);
      if (meta !== undefined) {
        const key = meta as string;
        return { decos: buildRefDecos(newState.doc, key), activeKey: key };
      }
      if (tr.docChanged) {
        return {
          decos: buildRefDecos(newState.doc, value.activeKey),
          activeKey: value.activeKey,
        };
      }
      return value;
    },
  };

  const refPlugin: Plugin = new Plugin({
    key: refKey,
    state: refField,
    props: {
      decorations: (state) => {
        const value = refKey.getState(state);
        return value
          ? DecorationSet.create(state.doc, [...value.decos])
          : DecorationSet.empty;
      },
    },
  });

  function docIsEmpty(): boolean {
    if (!view) return true;
    const json = view.state.doc.toJSON();
    const content = (json as { content?: unknown[] }).content ?? [];
    return (
      content.length === 0 ||
      (content.length === 1 &&
        (content[0] as { type?: string }).type === "paragraph" &&
        !(content[0] as { content?: unknown[] }).content)
    );
  }

  /**
  Wert des Style-Marks `name`/`attr` in der aktuellen Selektion: am Cursor
  die Marker an der Position, in einer Auswahl der erste gefundene Wert.
  `null` = nicht gesetzt (Grundlage für die „Aktuell"-Anzeige der Paletten).
  */
  function currentMarkValue(name: string, attr: string): unknown {
    if (!view) return null;
    const st = view.state;
    const type = st.schema.marks[name];
    if (!type) return null;
    const inMarks = (marks: readonly PMMark[]): unknown => {
      for (const m of marks) if (m.type === type) return m.attrs[attr];
      return null;
    };
    const sel = st.selection;
    if (sel.empty) return inMarks(st.storedMarks ?? sel.$from.marks());
    let found: unknown = null;
    st.doc.nodesBetween(sel.$from.pos, sel.$to.pos, (node) => {
      if (found !== null || !node.isText) return;
      found = inMarks(node.marks);
    });
    return found;
  }

  /** href des Link-Marks unter der Selektion (Vorbefüllung des Link-Popovers). */
  function currentLinkHref(): string | null {
    if (!view) return null;
    const st = view.state;
    const link = st.schema.marks.link;
    if (!link) return null;
    const sel = st.selection;
    if (sel.empty) {
      const marks = st.storedMarks ?? sel.$from.marks();
      for (const m of marks) if (m.type === link) return m.attrs.href as string;
      return null;
    }
    return currentMarkValue("link", "href") as string | null;
  }

  function refreshActive(): void {
    if (!view) return;
    const st = view.state;
    const markActive = (name: string): boolean => {
      const mark = st.schema.marks[name];
      if (!mark) return false;
      const sel = st.selection;
      // Hinweis: $from/$to dürfen in .svelte-Dateien nicht destrukturiert
      // werden ($-Präfix ist Svelte vorbehalten) — daher Property-Zugriff.
      if (sel.empty) {
        // MarkType.isInSet liefert das Mark oder undefined.
        return mark.isInSet(st.storedMarks ?? sel.$from.marks()) !== undefined;
      }
      return st.doc.rangeHasMark(sel.$from.pos, sel.$to.pos, mark);
    };
    const level = headingLevelAt(st);
    active = {
      bold: markActive("strong"),
      italic: markActive("em"),
      underline: markActive("underline"),
      h1: level === 1,
      h2: level === 2,
      ul: isNodeActive(st, "bullet_list"),
      ol: isNodeActive(st, "ordered_list"),
      quote: isNodeActive(st, "blockquote"),
      align: blockAlignAt(st),
      indent: blockIndentAt(st) ?? 0,
      undo: undoDepth(st) > 0,
      redo: redoDepth(st) > 0,
      color: currentMarkValue("textColor", "color") as string | null,
      background: currentMarkValue("textBackground", "color") as string | null,
      size: currentMarkValue("textSize", "size") as number | null,
    };
    isEmpty = docIsEmpty();
  }

  function emitChange(): void {
    if (!view) return;
    const json = view.state.doc.toJSON() as DocJSON;
    const serialized = JSON.stringify(json);
    refreshActive();
    // Nur echte Dokumentänderungen melden (Meta-Trs wie Aktivierung oder
    // Deko-Refresh dürfen den Entwurf nicht als „geändert" markieren).
    if (serialized === lastEmitted) return;
    lastEmitted = serialized;
    onChange?.(json);
  }

  /**Extern übergebenes Dokument übernehmen (Notizwechsel, Laden). */
  function applyValue(next: DocJSON | null): void {
    if (!view) return;
    const json = next ?? emptyDocJSON();
    const serialized = JSON.stringify(json);
    if (serialized === lastEmitted) return; // eigene Änderung, kein Echo
    let doc;
    try {
      doc = noteSchema.nodeFromJSON(json);
    } catch {
      doc = noteSchema.nodeFromJSON(emptyDocJSON());
    }
    // Inhaltlicher Vergleich über die kanonische Editor-Form, nicht über die
    // rohe JSON-Reihenfolge: derselbe Inhalt mit anderen Schlüsselreihen-
    // folge (z. B. Rückspiegelung nach dem Speichern) darf den Zustand
    // NICHT neu bauen — ein neuer EditorState würde den Cursor mitten im
    // Tippen an den Dokumentanfang springen lassen.
    const canonical = JSON.stringify(doc.toJSON());
    if (canonical === JSON.stringify(view.state.doc.toJSON())) return;
    view.updateState(
      EditorState.create({ doc, schema: noteSchema, plugins: editorPlugins }),
    );
    // Kanonisch: die vom Editor selbst serialisierte Form — so erkennt die
    // Dedup in emitChange spätere Meta-Trs als „unverändert".
    lastEmitted = canonical;
    closePicker();
    // Blase hängt sonst am alten Wort (State-neuer Aufbau versetzt Spans).
    closeBubble();
    suggestion = null;
    refreshActive();
  }

  function run(command: Command): void {
    if (!view) return;
    // Jede Toolbar-Aktion schließt ein offenes Style-/Link-Popover (4.2).
    pop = null;
    command(view.state, view.dispatch, view);
    view.focus();
    refreshActive();
  }

  /** Überschrift ein-/ausschalten (level 1/2). */
  function toggleHeading(level: number): void {
    if (!view) return;
    const st = view.state;
    const heading = st.schema.nodes.heading;
    const paragraph = st.schema.nodes.paragraph;
    if (!heading || !paragraph) return;
    const cmd =
      headingLevelAt(st) === level
        ? setBlockType(paragraph)
        : setBlockType(heading, { level });
    run(cmd);
  }

  /** Zitatblock ein-/ausschalten („ “ aus der Mockup-Toolbar). */
  function toggleQuote(): void {
    if (!view) return;
    const st = view.state;
    const blockquote = st.schema.nodes.blockquote;
    if (!blockquote) return;
    run(isNodeActive(st, "blockquote") ? lift : wrapIn(blockquote));
  }

  // --- Task 4.2: Rückgängig/Wiederholen, Ausrichtung, Einrückung, Styles ---

  /**
   * Entfernt das Auto-Scroll-Flag (UPDATED_SCROLL = 4, siehe
   * prosemirror-state) aus einer Transaction. prosemirror-historys
   * `undo`/`redo` rufen `scrollIntoView` auf — in jsdom (und für kleine
   * Panes) unerwünscht; die restlichen Update-Flags (Selektion/Marks)
   * bleiben erhalten.
   */
  function withoutAutoScroll(cmd: Command): Command {
    return (state, dispatch, view) =>
      cmd(
        state,
        dispatch
          ? (tr) => {
              // `updated` ist in den Typen als privat deklariert, zur Laufzeit
              // aber die öffentliche Update-Flags-Zahl (prosemirror-state):
              // Bit 4 ist UPDATED_SCROLL. Nur dieses Bit löschen — die Flags
              // für Selektion (1) und Marks (2) bleiben erhalten.
              (tr as unknown as { updated: number }).updated &= ~4;
              return dispatch(tr);
            }
          : undefined,
        view,
      );
  }

  /** Rückgängig/Wiederholen über die ProseMirror-Historie (Strg+Z/Y gleich). */
  function runUndo(): void {
    run(withoutAutoScroll(undo));
  }
  function runRedo(): void {
    run(withoutAutoScroll(redo));
  }

  /** Absatz/Überschrift der Selektion ausrichten (Task 4.1-Befehl). */
  function setAlign(align: BlockAlign): void {
    run(setBlockAlignCommand(align));
  }

  /** Einrückung der Selektions-Blöcke um ein Level ändern (0…MAX_INDENT). */
  function changeIndent(delta: number): void {
    run(indentCommand(delta));
  }

  /** Popover umschalten; „link" füllt die URL vorhandener Markierungen vor. */
  function openPop(which: "color" | "background" | "size" | "link"): void {
    if (pop === which) {
      pop = null;
      return;
    }
    if (which === "link") linkHref = currentLinkHref() ?? "";
    pop = which;
  }

  /**
   * Der geöffnete Farb-Popover ist per construction „color" oder
   * „background"; der Helfer liefert den typisierten Wert für Handler und
   * Anzeige (Svelte-Runes: `{@const}` ist veraltet).
   */
  function colorKind(): "color" | "background" {
    return pop === "background" ? "background" : "color";
  }

  /** Farbe/Hintergrund setzen (gleicher Wert erneut = Mark entfernen). */
  function applyStyleColor(kind: "color" | "background", color: string): void {
    if (!view) return;
    const mark =
      kind === "color" ? noteSchema.marks.textColor : noteSchema.marks.textBackground;
    run(toggleMark(mark, { color }));
    pop = null;
  }

  /** Style-Mark der Art komplett entfernen („Standard“). */
  function clearStyleColor(kind: "color" | "background"): void {
    if (!view) return;
    const mark =
      kind === "color" ? noteSchema.marks.textColor : noteSchema.marks.textBackground;
    run(removeMarkCommand(mark));
    pop = null;
  }

  /** Schriftgröße setzen (gleicher Wert erneut = Mark entfernen). */
  function applySize(size: number): void {
    if (!view) return;
    run(toggleMark(noteSchema.marks.textSize, { size }));
    pop = null;
  }

  /** Schriftgröße auf Standard zurücksetzen. */
  function clearSize(): void {
    if (!view) return;
    run(removeMarkCommand(noteSchema.marks.textSize));
    pop = null;
  }

  /** Link aus dem Popover-Feld auf die Selektion anwenden. Leeres Feld:
   *  nichts tun, Popover bleibt offen (Eingabe korrigierbar). */
  function applyLink(): void {
    if (!view) return;
    const href = linkHref.trim();
    if (!href) return;
    run(toggleMark(noteSchema.marks.link, { href }));
    pop = null;
  }

  /** Link-Mark von der Selektion entfernen. */
  function removeLink(): void {
    if (!view) return;
    run(removeMarkCommand(noteSchema.marks.link));
    pop = null;
  }

  /** Enter im Link-Feld bestätigt (Escape übernimmt der globale Handler). */
  function onLinkKeydown(e: KeyboardEvent): void {
    if (e.key === "Enter") {
      e.preventDefault();
      applyLink();
    }
  }

  /** Klick außerhalb von Popover und Werkzeugleiste schließt das Popover. */
  function onOutsideMousedown(e: MouseEvent): void {
    if (!pop) return;
    const target = e.target as Node | null;
    if (!target) return;
    if (popEl?.contains(target)) return;
    if (toolbarEl?.contains(target)) return; // Toolbar-Knöpfe schalten selbst
    pop = null;
  }

  /**
   * Editor-Fokus-Schutz (mobile-polish-einschub 3.2, Design Decision 3):
   * Landet ein Tap außerhalb des Editor-Texts (Werkzeugleiste oder eine
   * fertige Bibelstelle), soll die WebView beim Fokussieren des Editors die
   * Tastatur nicht aufklappen — eine zu gewesene Tastatur bleibt zu (Spec
   * bible-reader). `inputmode="none"` dämpft genau diesen Tap; der nächste
   * Tipp in den Text hebt die Sperre gleich wieder auf (erste Zeile). Ist die
   * Tastatur offen, lässt das Attribut in Ruhe: Ändert man es im fokussierten
   * Feld, würde die WebView die offene Tastatur selbst schließen (Wettlauf in
   * die andere Richtung). Auf Desktop gibt es keine Soft-Tastatur — kein
   * Eingriff.
   */
  function onKeyboardGuardPointerDown(e: Event): void {
    if (platform() === "desktop") return;
    const editor = view?.dom;
    if (!editor) return;
    // Sperre aufheben: Jeder neue Tap darf die Tastatur wieder öffnen.
    editor.removeAttribute("inputmode");
    if (isKeyboardOpen()) return;
    const target = e.target;
    // Tipp in den reinen Text setzt den Cursor → Tastatur soll aufgehen.
    // Alles andere (Toolbar, Bibelstelle, außerhalb des Editors) hält die
    // Tastatur per Sperre zu.
    const inText =
      target instanceof Node &&
      editor.contains(target) &&
      !(target instanceof Element && target.closest(".bible-ref"));
    if (!inText) editor.setAttribute("inputmode", "none");
  }

  // --- Referenz-Picker: Trigger-Erkennung (Task 7.8) ------------------------
  // Getipptes Token vor dem Cursor; Präfix-Match ab `Vorschläge ab`
  // Zeichen an einem Wortanfang. Debounced (150 ms), ohne Fokus-Diebstahl.

  function closePicker(): void {
    if (picker) picker = null;
  }

  function closeBubble(): void {
    if (bubble) bubble = null;
  }

  /** Cursor-Koordinaten: `y` = Zeilenunterkante (Picker-Verankerung),
   *  `top` = Zeilenoberkante (Blasen-Verankerung über dem Wort). */
  function caretCoords(pos: number): { x: number; y: number; top: number } {
    if (view) {
      try {
        const rect = view.coordsAtPos(pos);
        if (rect) return { x: rect.left, y: rect.bottom, top: rect.top };
      } catch {
        // jsdom u. E. ohne Layout — Fallback unten.
      }
    }
    const r = mountEl?.getBoundingClientRect();
    const y = (r?.top ?? 0) + 80;
    return { x: (r?.left ?? 0) + 40, y, top: y };
  }

  /** Viewport-x der Wortmitte (von Wortanfang bis Cursor-Hinterkante) für
   *  den Blasen-Pfeil; ohne Layout (jsdom u. E.) null — die Blase fällt
   *  dann auf die Cursor-Verankerung zurück. */
  function wordCenterAt(from: number, to: number): number | null {
    if (!view) return null;
    try {
      const a = view.coordsAtPos(from);
      const b = view.coordsAtPos(to);
      if (a && b) return (a.left + b.left) / 2;
    } catch {
      // kein Layout — siehe caretCoords.
    }
    return null;
  }

  function scheduleTriggerCheck(): void {
    clearTimeout(triggerTimer);
    triggerTimer = setTimeout(checkTrigger, 150);
  }

  function checkTrigger(): void {
    if (!view) return;
    const st = view.state;
    const sel = st.selection;
    if (!sel.empty) {
      closePicker();
      closeBubble();
      return;
    }
    const pos = sel.from;
    const scanFrom = Math.max(sel.$from.start(), pos - 40);
    const before = st.doc.textBetween(scanFrom, pos, "\n", "");
    // Trailing-Token inkl. optionalem Ordinalpräfix („1. Mos") und
    // Schwellwert „Vorschläge ab" (3/4/5) — siehe detectTrigger.
    const trig = detectTrigger(before, settings.suggestionTriggerLength);
    if (!trig) {
      closePicker();
      closeBubble();
      return;
    }
    const token = trig.token;
    const matches = booksByPrefix(token, 30);
    if (matches.length === 0) {
      closePicker();
      closeBubble();
      return;
    }
    // Weggedrückt gilt nur für das genaue Token; ändert sich das Token
    // (Weitippen/Rücktippen auf einen neuen Stand), hebt der Reset auf.
    if (token === dismissedToken) {
      closePicker();
      closeBubble();
      return;
    }
    if (dismissedToken !== "") dismissedToken = "";
    // Trigger-Spanne umfasst auch das Ordinalpräfix („1. Mos" vollständig),
    // damit die Bestätigung keinen Fragment-Überschuss lässt.
    const trigger = { from: scanFrom + trig.from, to: scanFrom + trig.to };
    if (picker) {
      // Offen: Spanne/Abfrage aktualisieren (Weitertippen).
      picker = { query: token, trigger, x: picker.x, y: picker.y };
      return;
    }
    // Blase statt Direkt-Picker (Nutzer-Entscheidung Dez 2026): beim Tippen
    // eines Buchnamens erscheint eine kleine Blase über dem Wort; der Picker
    // öffnet erst über ihren Knopf. Kein Fokus-Diebstahl — die Tastatur
    // bleibt offen, ungültig weitertippen lässt sie von selbst verschwinden.
    const coords = caretCoords(pos);
    bubble = {
      query: token,
      trigger,
      x: coords.x,
      y: coords.y,
      top: coords.top,
      wordCenter: wordCenterAt(trigger.from, trigger.to) ?? coords.x,
    };
  }

  async function onPickerInsert(sel: PickerSelection): Promise<void> {
    if (!view) return;
    const span = picker?.trigger ?? null;
    // Spannen-Verifikation: hat sich der Text seit der Erkennung geändert,
    // an der Selektion einfügen statt mit veralteten Positionen.
    let trigger = span;
    if (span) {
      const current = view.state.doc.textBetween(span.from, span.to, "\n", "");
      if (current !== picker?.query) trigger = null;
    }
    const result = await insertReference(
      view.state,
      view.dispatch,
      { book: sel.book, body: sel.body },
      { trigger, quoteOverride: sel.quoteOverride },
    );
    dismissedToken = "";
    closePicker();
    view.focus();
    if (result.missingNwt) importPrompt = true;
  }

  function onPickerClose(): void {
    // Wegdrücken lässt den Text unverändert (Spec); Token merken, damit
    // dasselbe Token nicht sofort wieder aufplatzt.
    if (picker) dismissedToken = picker.query;
    closePicker();
  }

  function openToolbarPicker(): void {
    if (!view) return;
    const pos = view.state.selection.from;
    const coords = caretCoords(pos);
    dismissedToken = "";
    closeBubble();
    picker = { query: "", trigger: null, x: coords.x, y: coords.y };
  }

  /** Blasen-Knopf: öffnet den Picker an der getippten Spanne. Der Knopf
   *  nimmt dem Tap den Fokuswechsel (`pointerdown`-PreventDefault im
   *  Markup) — die Tastatur bleibt offen, bis der Picker-Filter übernimmt. */
  function openBubblePicker(): void {
    if (!bubble) return;
    const { query, trigger, x, y } = bubble;
    bubble = null;
    picker = { query, trigger, x, y };
  }

  /** Blasen-Breite gemessen — Viewport-Clamping und Pfeil-Position brauchen
   *  die echte Breite (jsdom/Fallback: 200). */
  let bubbleEl: HTMLDivElement | undefined = $state(undefined);
  let bubbleW = $state(0);
  $effect(() => {
    if (bubble && bubbleEl) bubbleW = bubbleEl.offsetWidth;
  });

  // Blasen-Position (Nutzer-Feedback Dez 2026): linke Kante im Viewport
  // halten und den Pfeil (--tail-x) auf die Wortmitte setzen. Vorher wurde
  // die rechte Kante an den Cursor geankert und per Clamping weit nach
  // rechts geschoben — bei Words am Zeilenanfang zeigte der starre Pfeil
  // dann rechts vom Wort in den Leerraum.
  const bubbleStyle = $derived.by(() => {
    if (!bubble) return "";
    const bw = bubbleW > 0 ? bubbleW : 200;
    const vw = Math.max(window.innerWidth, 8);
    const left = Math.min(
      Math.max(bubble.wordCenter - 48, 8),
      Math.max(8, vw - 8 - bw),
    );
    const tail = Math.min(
      Math.max(bubble.wordCenter - left, 14),
      Math.max(14, bw - 14),
    );
    const top = Math.max(bubble.top - 6, 44);
    return `left:${left}px;top:${top}px;--tail-x:${tail}px;`;
  });

  // --- Inline-Referenz-Klick (Task 7.6) --------------------------------------

  function onEditorClick(e: MouseEvent): void {
    if (!view) return;
    const removeBtn =
      e.target instanceof Element ? e.target.closest("[data-quote-remove]") : null;
    if (removeBtn) {
      e.preventDefault();
      const bq = removeBtn.closest("blockquote[data-quote-reference]");
      if (!bq) return;
      const pos = view.posAtDOM(bq, 0);
      const doc = view.state.doc;
      let from = -1;
      let node: typeof doc.firstChild = null;
      const resolved = doc.resolve(pos);
      for (let depth = resolved.depth; depth > 0; depth--) {
        if (resolved.node(depth).type === noteSchema.nodes.bibleQuote) {
          node = resolved.node(depth);
          from = resolved.before(depth);
          break;
        }
      }
      if (!node && resolved.nodeAfter?.type === noteSchema.nodes.bibleQuote) {
        from = pos;
        node = resolved.nodeAfter;
      } else if (!node && resolved.nodeBefore?.type === noteSchema.nodes.bibleQuote) {
        node = resolved.nodeBefore;
        from = pos - node.nodeSize;
      }
      if (node && from >= 0) {
        view.dispatch(view.state.tr.delete(from, from + node.nodeSize));
        view.focus();
      }
      return;
    }
    const target = e.target instanceof Element ? e.target.closest(".bible-ref") : null;
    if (!target) return;
    const key = target.getAttribute("data-ref-key");
    const book = Number(target.getAttribute("data-ref-book"));
    if (!key || !Number.isFinite(book)) return;
    // Aktivierung markieren (Deko-Refresh) und nach oben melden.
    view.dispatch(view.state.tr.setMeta(REFRESH_META, key));
    const from = Number(target.getAttribute("data-ref-from") ?? "0");
    // Vollständiger Körper aus der Deko (Fallback: erneutes Parsen des
    // Textknotens, falls die Deko ohne `data-ref-body` entstanden ist).
    let body: ReferenceBody | null = null;
    const raw = target.getAttribute("data-ref-body");
    if (raw) {
      try {
        body = JSON.parse(raw) as ReferenceBody;
      } catch {
        body = null;
      }
    }
    if (!body) {
      const text = target.textContent ?? "";
      const parsed = parseReferences(text, undefined, settings.wholeWordsOnly);
      body = parsed.references[0]?.body ?? null;
    }
    if (!body) return;
    caretTouched = true;
    onReferenceActivate?.({ book, from, to: from, body });
  }

  // --- Live-Editor-API für Leseflächen/Bibel-Bereich (Task 8.7) ------------

  const insertApi: NoteEditorApi = {
    insert: async (target, opts = {}) => {
      if (!view) {
        return { ok: false, quoteIncluded: false, missingNwt: false };
      }
      const st = view.state;
      // Cursor nie gesetzt (der Nutzer hat nie getippt/klickt): am
      // Dokumentende einfügen statt am Standard-Anker.
      if (!caretTouched && st.selection.empty) {
        try {
          const near = TextSelection.near(st.doc.resolve(st.doc.content.size), -1);
          view.dispatch(st.tr.setSelection(near));
        } catch {
          // Fallback: bestehenden Selektions-Anker nutzen.
        }
      }
      const result = await insertReference(view.state, view.dispatch, target, opts);
      view.focus();
      refreshActive();
      return result;
    },
  };

  // --- Tippvorschläge (Task 7.10) --------------------------------------------

  function scheduleSuggestionCheck(): void {
    clearTimeout(suggestionTimer);
    suggestionTimer = setTimeout(checkSuggestion, 250);
  }

  function checkSuggestion(): void {
    if (!view || !settings.typoSuggestions) {
      suggestion = null;
      return;
    }
    const holder: {
      found: { from: number; to: number; label: string; replacement: string; key: string } | null;
    } = { found: null };
    view.state.doc.descendants((node, pos) => {
      if (holder.found) return false;
      if (!node.isText || !node.text) return true;
      const parsed = parseReferences(node.text, undefined, settings.wholeWordsOnly);
      const s: Suggestion | undefined = parsed.suggestions[0];
      if (!s) return true;
      const from = pos + s.tokenSpan[0];
      const to = pos + (s.tail !== null ? s.spanEnd : s.tokenSpan[1]);
      const tokenText = node.text.slice(s.tokenSpan[0], s.tokenSpan[1]);
      const label = `Meintest du ${s.name}${s.tail !== null ? ` ${formatBody(s.tail)}` : ""}?`;
      // Ersetzung folgt `Referenz-Format` (Kurz = Kurzform, Lang = Langform).
      const replacement =
        s.tail !== null
          ? (formatReference(s.book, s.tail, settings.referenceFormat) ??
            `${s.name} ${formatBody(s.tail)}`)
          : s.name;
      // Ignorieren gilt pro Buch+Token — nicht pro Position (Positionen
      // wandern bei jeder Tasteneingabe).
      holder.found = { from, to, label, replacement, key: `${s.book}:${tokenText}` };
      return false;
    });
    if (holder.found && holder.found.key === dismissedSuggestionKey) {
      suggestion = null;
      return;
    }
    suggestion = holder.found;
  }

  function applySuggestion(): void {
    if (!view || !suggestion) return;
    // Ersetzt NUR die fehlerhafte Referenz-Spanne (Buch + Zahl-Teil) —
    // niemals den umgebenden Text („Übernehmen" ist keine Auto-Korrektur).
    view.dispatch(
      view.state.tr.replaceRangeWith(
        suggestion.from,
        suggestion.to,
        noteSchema.text(suggestion.replacement),
      ),
    );
    dismissedSuggestionKey = suggestion.key;
    suggestion = null;
    view.focus();
  }

  function ignoreSuggestion(): void {
    if (suggestion) dismissedSuggestionKey = suggestion.key;
    suggestion = null;
  }

  // --- Auswahl-Werkzeugleiste (Task 6.5) -----------------------------------
  function hideSelBar(): void {
    if (selBar.visible) selBar = { visible: false, x: 0, y: 0, text: "" };
  }

  function onSelectionChange(): void {
    if (!view) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
      hideSelBar();
      // Auch am Cursor (leere Selektion) den Werkzeugleisten-Status melden —
      // z. B. damit die Farb-/Größen-Anzeige mitläuft (Task 4.2).
      refreshActive();
      // Blase: Wanderte der Cursor (Tap/Pfeiltasten) ohne Textänderung,
      // wird der Trigger neu geprüft — sonst hängte sie am alten Wort,
      // bis die nächste Taste kommt.
      if (bubble) scheduleTriggerCheck();
      return;
    }
    const range = sel.getRangeAt(0);
    let node: Node | null = range.commonAncestorContainer;
    if (node.nodeType === Node.TEXT_NODE) node = node.parentElement;
    if (!node || !view.dom.contains(node)) {
      hideSelBar(); // Tap außerhalb des Editors
      return;
    }
    const text = sel.toString();
    if (!text) {
      hideSelBar();
      return;
    }
    // jsdom (und einige Polyfills) kennen Range.getBoundingClientRect nicht.
    const rect =
      typeof range.getBoundingClientRect === "function"
        ? range.getBoundingClientRect()
        : { left: 0, top: 0, width: 0, height: 0 };
    const x = Math.min(Math.max(rect.left + rect.width / 2, 90), window.innerWidth - 90);
    selBar = { visible: true, x, y: Math.max(rect.top, 44), text };
    refreshActive();
  }

  async function copySelection(): Promise<void> {
    try {
      await navigator.clipboard.writeText(selBar.text);
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = false), 1600);
    } catch {
      // Ohne Clipboard-Berechtigung bleibt die Auswahl erhalten.
    }
  }

  // --- Externe Suche (Task 9.x, OpenSpec external-search) ------------------
  // Übergabe ausschließlich an den Systembrowser (Rust `external_open_search`
  // baut die Google-Such-URL und öffnet sie). Kein Fetch, kein eingebetteter
  // Inhalt, keine stores; Abbrechen/Fehler lassen Notiz und Auswahl unverändert.

  /** Startet die externe Suche: Direct-Open oder Bestätigungsdialog. */
  function startExternalSearch(): void {
    const cleaned = cleanSelectionText(selBar.text);
    if (!cleaned) return; // Leere Auswahl: keine Aktion (Spec).
    if (settings.externalSearchDirectOpen) {
      void runExternalSearch(cleaned);
      return;
    }
    extSearch = { open: true, busy: false, error: "" };
  }

  /** Übergibt die bereinigte Suche an den Browser; meldet Fehler klar. */
  async function runExternalSearch(text: string): Promise<void> {
    extSearch = { open: extSearch.open, busy: true, error: "" };
    try {
      await externalOpenSearch(text);
      extSearch = { open: false, busy: false, error: "" };
      extSearchBanner = "";
    } catch (e) {
      const message =
        e instanceof Error && e.message
          ? e.message
          : "Der Standardbrowser konnte nicht geöffnet werden.";
      if (extSearch.open) {
        // Bestätigung bleibt offen: Nutzer kann erneut bestätigen oder
        // abbrechen — kein Retry über einen anderen Dienst.
        extSearch = { open: true, busy: false, error: message };
      } else {
        extSearchBanner = message;
      }
    }
  }

  /** Bricht ab: Dialog zu, Auswahl und Notiz unverändert (Spec). */
  function cancelExternalSearch(): void {
    extSearch = { open: false, busy: false, error: "" };
  }

  /** Bestätigt; „Immer direkt öffnen" wird hier persistiert (Task 9.4). */
  function confirmExternalSearch(always: boolean): void {
    if (always) setBool("externalSearchDirectOpen", true);
    void runExternalSearch(cleanSelectionText(selBar.text));
  }

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape") {
      // Der Externe-Suche-Dialog fängt Escape selbst ab und lässt die
      // Auswahl erhalten — hier nicht zusätzlich die Werkzeugleiste blenden.
      if (extSearch.open) return;
      hideSelBar();
      // Offenes Style-/Link-Popover (Task 4.2) ebenfalls schließen.
      pop = null;
      // Blase: Escape dismissed sie und merkt sich das Token (wie der
      // Picker — sonst würde sie beim nächsten Tastendruck sofort
      // wiederkommen).
      if (bubble) {
        dismissedToken = bubble.query;
        closeBubble();
      }
      // Den Picker schließt dessen eigener Fenster-Handler (und merkt sich
      // dort das weggedrückte Token) — hier nicht doppelt schließen.
    } else {
      caretTouched = true;
    }
  }

  onMount(() => {
    if (!mountEl) return;
    let doc;
    try {
      doc = noteSchema.nodeFromJSON(value ?? emptyDocJSON());
    } catch {
      doc = noteSchema.nodeFromJSON(emptyDocJSON());
    }
    const rules = [
      inputRules({
        rules: [
          // `> ` → Zitatblock; `# `–`### ` → Überschriften. Listen werden
          // bewusst nur per Toolbar geschaltet (verschachtelte List-Struktur).
          wrappingInputRule(/^\s*>\s$/, noteSchema.nodes.blockquote),
          textblockTypeInputRule(/^(#{1,3})\s$/, noteSchema.nodes.heading, (m) => ({
            level: m[1].length,
          })),
        ],
      }),
    ];
    // Undo/Redo per Tastatur nur auf Desktop (#24); auf Mobile übernimmt
    // das Betriebssystem die Tastenkürzel bzw. die Editor-Toolbar.
    const plugins: Plugin[] = [history()];
    if (platform() === "desktop") {
      plugins.push(
        keymap({
          "Mod-z": undoNoScroll,
          "Mod-Shift-z": redoNoScroll,
          "Mod-y": redoNoScroll,
        }),
      );
    }
    editorPlugins = [...plugins, keymap(baseKeymap), refPlugin, ...rules];
    view = new EditorView(mountEl, {
      state: EditorState.create({
        doc,
        schema: noteSchema,
        plugins: editorPlugins,
      }),
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Notiztext",
        "data-testid": testid,
      },
    });
    // Kanonische Form für die Dedup in emitChange/applyValue (Meta-Trs wie
    // Deko-Refresh dürfen den Entwurf nicht als „geändert" melden).
    lastEmitted = JSON.stringify(view.state.doc.toJSON());
    // Jede Transaktion (Tasten, Toolbar, Paste) über emitChange melden;
    // Trigger-/Vorschlags-Checks laufen gedehnt dahinter.
    const baseDispatch = view.dispatch.bind(view);
    view.dispatch = (...args: Parameters<EditorView["dispatch"]>) => {
      baseDispatch(...args);
      emitChange();
      scheduleTriggerCheck();
      scheduleSuggestionCheck();
    };
    view.dom.addEventListener("click", onEditorClick);
    document.addEventListener("selectionchange", onSelectionChange);
    document.addEventListener("keydown", onKeydown);
    // Fokus-Schutz (3.2): Capture-Phase, damit die Sperre vor dem
    // Fokuswechsel des Browsers gesetzt ist.
    document.addEventListener("pointerdown", onKeyboardGuardPointerDown, true);
    refreshActive();
    scheduleSuggestionCheck();
    // Lebenden Editor für Einfügen aus Leseflächen registrieren (8.7).
    registerInsertApi?.(insertApi);
  });

  onDestroy(() => {
    registerInsertApi?.(null);
    document.removeEventListener("selectionchange", onSelectionChange);
    document.removeEventListener("keydown", onKeydown);
    document.removeEventListener("pointerdown", onKeyboardGuardPointerDown, true);
    clearTimeout(copyTimer);
    clearTimeout(triggerTimer);
    clearTimeout(suggestionTimer);
    view?.destroy();
    view = undefined;
  });

  // Externe Wertänderung (Notizwechsel/-laden) übernehmen.
  $effect(() => {
    const v = value;
    if (view) applyValue(v);
  });

  // Einstellungen sofort wirksam machen (7.6): Dekorationen neu berechnen.
  $effect(() => {
    // Diese Lesen registrieren die Werte als Abhängigkeiten (Svelte-5-Runes):
    // Änderungen an Highlight/Ganz-Wörter/Tippvorschläge rechnen Dekos und
    // Vorschläge sofort neu.
    void settings.highlightReferences;
    void settings.wholeWordsOnly;
    void settings.typoSuggestions;
    if (!view) return;
    view.dispatch(view.state.tr.setMeta(REFRESH_META, ""));
    scheduleSuggestionCheck();
  });
</script>

<svelte:window onmousedown={onOutsideMousedown} />
<div class={["editor-root", compact && "compact"]}>
  <div
    class="editor-toolbar"
    role="toolbar"
    aria-label="Formatieren"
    bind:this={toolbarEl}
    data-testid="editor-toolbar"
  >
    <button
      type="button"
      class={["tool-btn", active.bold && "active"]}
      aria-pressed={active.bold}
      aria-label="Fett"
      title="Fett (Strg+B)"
      data-testid="fmt-bold"
      onclick={() => run(toggleMark(noteSchema.marks.strong))}
    ><b>B</b></button>
    <button
      type="button"
      class={["tool-btn", active.italic && "active"]}
      aria-pressed={active.italic}
      aria-label="Kursiv"
      title="Kursiv (Strg+I)"
      data-testid="fmt-italic"
      onclick={() => run(toggleMark(noteSchema.marks.em))}
    ><i>I</i></button>
    <button
      type="button"
      class={["tool-btn", active.underline && "active"]}
      aria-pressed={active.underline}
      aria-label="Unterstrichen"
      title="Unterstrichen"
      data-testid="fmt-underline"
      onclick={() => run(toggleMark(noteSchema.marks.underline))}
    ><u>U</u></button>
    <span class="tool-sep" aria-hidden="true"></span>
    <button
      type="button"
      class={["tool-btn", active.h1 && "active"]}
      aria-pressed={active.h1}
      aria-label="Überschrift 1"
      data-testid="fmt-h1"
      style="font-size:0.6875rem;font-weight:800"
      onclick={() => toggleHeading(1)}
    >H1</button>
    <button
      type="button"
      class={["tool-btn", active.h2 && "active"]}
      aria-pressed={active.h2}
      aria-label="Überschrift 2"
      data-testid="fmt-h2"
      style="font-size:0.75rem;font-weight:700"
      onclick={() => toggleHeading(2)}
    >H2</button>
    <span class="tool-sep" aria-hidden="true"></span>
    <button
      type="button"
      class={["tool-btn", active.ul && "active"]}
      aria-pressed={active.ul}
      aria-label="Aufzählungsliste"
      data-testid="fmt-ul"
      onclick={() => run(toggleListCommand("bullet_list"))}
    >
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13" /><circle cx="3.5" cy="6" r="1" /><circle cx="3.5" cy="12" r="1" /><circle cx="3.5" cy="18" r="1" /></svg>
    </button>
    <button
      type="button"
      class={["tool-btn", active.ol && "active"]}
      aria-pressed={active.ol}
      aria-label="Nummerierte Liste"
      data-testid="fmt-ol"
      style="font-size:0.6875rem"
      onclick={() => run(toggleListCommand("ordered_list"))}
    >1.</button>
    <button
      type="button"
      class={["tool-btn tool-quote", active.quote && "active"]}
      aria-pressed={active.quote}
      aria-label="Zitat"
      data-testid="fmt-quote"
      onclick={toggleQuote}
    >„ “</button>
    <span class="tool-sep" aria-hidden="true"></span>
    <!-- Rückgängig/Wiederholen (Task 4.2; Tastatur: Strg+Z / Strg+Y). -->
    <button
      type="button"
      class="tool-btn"
      aria-label="Rückgängig (Strg+Z)"
      title="Rückgängig (Strg+Z)"
      disabled={!active.undo}
      aria-disabled={!active.undo}
      data-testid="btn-undo"
      onclick={runUndo}
    >
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg>
    </button>
    <button
      type="button"
      class="tool-btn"
      aria-label="Wiederholen (Strg+Y)"
      title="Wiederholen (Strg+Y)"
      disabled={!active.redo}
      aria-disabled={!active.redo}
      data-testid="btn-redo"
      onclick={runRedo}
    >
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></svg>
    </button>
    <span class="tool-sep" aria-hidden="true"></span>
    <!-- Einrückung (Task 4.1/4.2). -->
    <button
      type="button"
      class="tool-btn"
      aria-label="Einrückung verringern"
      title="Einrückung verringern"
      disabled={active.indent <= 0}
      aria-disabled={active.indent <= 0}
      data-testid="btn-indent-out"
      onclick={() => changeIndent(-1)}
    >
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 12h12M9 18h12" /><path d="m7 9-4 3 4 3" /></svg>
    </button>
    <button
      type="button"
      class="tool-btn"
      aria-label="Einrückung erhöhen"
      title="Einrückung erhöhen"
      disabled={active.indent >= MAX_INDENT}
      aria-disabled={active.indent >= MAX_INDENT}
      data-testid="btn-indent"
      onclick={() => changeIndent(1)}
    >
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 12h12M9 18h12" /><path d="m3 9 4 3-4 3z" /></svg>
    </button>
    <span class="tool-sep" aria-hidden="true"></span>
    <!-- Link, Farbe, Hintergrund, Größe (Task 4.2; Popovers unten). -->
    <button
      type="button"
      class="tool-btn"
      aria-label="Link einfügen oder entfernen"
      title="Link"
      data-testid="btn-link"
      onclick={() => openPop("link")}
    >
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></svg>
    </button>
    <button
      type="button"
      class="tool-btn tool-color"
      aria-label="Textfarbe"
      title="Textfarbe"
      data-testid="btn-text-color"
      onclick={() => openPop("color")}
    ><span class="tt-a" aria-hidden="true">A</span><span class="tt-bar" aria-hidden="true"></span></button>
    <button
      type="button"
      class="tool-btn tool-color"
      aria-label="Text-Hintergrundfarbe"
      title="Text-Hintergrundfarbe"
      data-testid="btn-text-background"
      onclick={() => openPop("background")}
    ><span class="tt-a tt-a-bg" aria-hidden="true">A</span></button>
    <button
      type="button"
      class="tool-btn tool-size"
      aria-label="Schriftgröße"
      title="Schriftgröße"
      data-testid="btn-text-size"
      onclick={() => openPop("size")}
    ><span class="tt-a tt-a-small" aria-hidden="true">A</span><span class="tt-a" aria-hidden="true">A</span></button>
    <span class="tool-sep" aria-hidden="true"></span>
    <!-- Ausrichtung (Task 4.1/4.2). -->
    <button
      type="button"
      class={["tool-btn", active.align === "left" && "active"]}
      aria-pressed={active.align === "left"}
      aria-label="Links ausrichten"
      title="Links ausrichten"
      data-testid="btn-align-left"
      onclick={() => setAlign("left")}
    >
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h14" /></svg>
    </button>
    <button
      type="button"
      class={["tool-btn", active.align === "center" && "active"]}
      aria-pressed={active.align === "center"}
      aria-label="Zentriert ausrichten"
      title="Zentriert"
      data-testid="btn-align-center"
      onclick={() => setAlign("center")}
    >
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M5 18h14" /></svg>
    </button>
    <button
      type="button"
      class={["tool-btn", active.align === "right" && "active"]}
      aria-pressed={active.align === "right"}
      aria-label="Rechts ausrichten"
      title="Rechts ausrichten"
      data-testid="btn-align-right"
      onclick={() => setAlign("right")}
    >
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M10 12h10M6 18h14" /></svg>
    </button>
    <button
      type="button"
      class={["tool-btn", active.align === "justify" && "active"]}
      aria-pressed={active.align === "justify"}
      aria-label="Blocksatz"
      title="Blocksatz"
      data-testid="btn-align-justify"
      onclick={() => setAlign("justify")}
    >
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
    </button>
    <span class="spacer" style="flex:1"></span>
    <button
      type="button"
      class="tool-btn insert-bible"
      aria-label="Bibelstelle einfügen"
      title="Bibelstelle einfügen"
      data-testid="insert-bible-quote"
      onclick={openToolbarPicker}
    >
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      <span class="insert-label insert-label-full">Bibelstelle einfügen</span>
      <span class="insert-label insert-label-short">Bibelstelle hinzufügen</span>
    </button>
  </div>
  {#if pop}
    <!-- Style-/Link-Popover (Task 4.2): unter der Werkzeugleiste verankert,
         außerhalb geklickt oder mit Escape geschlossen. -->
    <div
      class="rt-pop"
      bind:this={popEl}
      role="dialog"
      aria-label={pop === "link"
        ? "Link"
        : pop === "size"
          ? "Schriftgröße"
          : pop === "background"
            ? "Hintergrundfarbe"
            : "Textfarbe"}
      data-testid={pop === "color"
        ? "pop-textcolor"
        : pop === "background"
          ? "pop-textbackground"
          : pop === "size"
            ? "pop-textsize"
            : "link-prompt"}
    >
      {#if pop === "color" || pop === "background"}
        <div class="rt-pop-row">
          <span class="rt-pop-current" data-testid="color-current">
            {#if colorKind() === "color" ? active.color : active.background}
              Aktuell: {colorKind() === "color" ? active.color : active.background}
            {:else}
              Aktuell: Standard
            {/if}
          </span>
          <button
            type="button"
            class="rt-pop-clear"
            data-testid="color-clear"
            onclick={() => clearStyleColor(colorKind())}
          >Standard</button>
        </div>
        <div class="rt-swatches">
          {#each PALETTE as c (c)}
            <button
              type="button"
              class="rt-swatch"
              style={`background: ${c};`}
              aria-label={`Farbe ${c}`}
              title={c}
              data-testid={`color-swatch-${c}`}
              onclick={() => applyStyleColor(colorKind(), c)}
            ></button>
          {/each}
        </div>
      {:else if pop === "size"}
        <div class="rt-pop-row">
          <span class="rt-pop-current" data-testid="size-current">
            {#if active.size}Aktuell: {active.size} px{:else}Aktuell: Standard{/if}
          </span>
          <button type="button" class="rt-pop-clear" data-testid="size-clear" onclick={clearSize}>
            Standard
          </button>
        </div>
        <div class="rt-sizes">
          {#each SIZES as s (s)}
            <button
              type="button"
              class="rt-size"
              style={`font-size: ${Math.min(s, 20)}px;`}
              aria-label={`Schriftgröße ${s} px`}
              data-testid={`size-swatch-${s}`}
              onclick={() => applySize(s)}
            >{s}</button>
          {/each}
        </div>
      {:else}
        <div class="rt-link-row">
          <input
            type="url"
            class="rt-link-input"
            data-testid="link-href"
            aria-label="Link-Ziel (URL)"
            placeholder="https://…"
            bind:value={linkHref}
            onkeydown={onLinkKeydown}
          />
          <button type="button" data-testid="link-apply" onclick={applyLink}>Übernehmen</button>
          <button type="button" data-testid="link-remove" onclick={removeLink}>Entfernen</button>
          <!-- Mobile-Polish (5.5): m-swap — Desktop „Abbrechen“, Mobil X-Icon. -->
          <button
            type="button"
            class="m-swap"
            aria-label="Abbrechen"
            data-testid="link-cancel"
            onclick={() => { pop = null; }}
          >
            <ActionIcon name="x" />
            <span class="btn-text">Abbrechen</span>
          </button>
        </div>
      {/if}
    </div>
  {/if}
  {#if importPrompt}
    <!-- 7.9: NWT fehlte beim Einfügen — Referenz steht, jetzt Import anbieten. -->
    <div class="import-banner" role="status" data-testid="import-prompt-banner">
      <span>NWT nicht importiert — die Referenz wurde ohne Vers-Text eingefügt.</span>
      <button type="button" data-testid="import-prompt-btn" onclick={() => {
        importPrompt = false;
        setActiveArea("import");
      }}>
        NWT importieren
      </button>
      <button
        type="button"
        class="banner-close"
        aria-label="Hinweis schließen"
        onclick={() => { importPrompt = false; }}
      >✕</button>
    </div>
  {/if}
  {#if suggestion && settings.typoSuggestions}
    <!-- 7.10: Vorschlag nur — Übernehmen ersetzt die Spanne bewusst,
         Ignorieren lässt den Text unverändert. -->
    <div class="suggestion-bar" role="status" data-testid="ref-suggestion">
      <span class="suggestion-text">{suggestion.label}</span>
      <button type="button" data-testid="suggestion-apply" onclick={applySuggestion}>
        Übernehmen
      </button>
      <button type="button" data-testid="suggestion-ignore" onclick={ignoreSuggestion}>
        Ignorieren
      </button>
    </div>
  {/if}
  <!-- ProseMirror rendert in diese Fläche (attribute: role=textbox). -->
  <div
    class={["editor-mount", isEmpty && "is-empty"]}
    bind:this={mountEl}
    style={`--ph: "${placeholder}";`}
  ></div>
</div>

{#if bubble}
  <!-- Tipp-Blase (Nutzer-Feedback Dez 2026): statt des Direkt-Pickers ein
       kleiner Knopf über dem getippten Wort. `pointerdown` nimmt dem Tap
       den Fokuswechsel — die Tastatur bleibt offen, solange die Blase
       sichtbar ist. -->
  <div
    class="ref-bubble"
    style={bubbleStyle}
    bind:this={bubbleEl}
    data-testid="ref-bubble"
  >
    <button
      type="button"
      data-testid="ref-bubble-insert"
      onpointerdown={(e) => e.preventDefault()}
      onclick={openBubblePicker}
    >
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      Bibelstelle hinzufügen
    </button>
  </div>
{/if}

{#if picker}
  <ReferencePicker
    query={picker.query}
    x={picker.x}
    y={picker.y}
    compact={currentLayout() === "compact"}
    onClose={onPickerClose}
    onInsert={onPickerInsert}
    onImport={() => {
      closePicker();
      setActiveArea("import");
    }}
  />
{/if}

{#if selBar.visible && settings.selectionToolbar}
  <div
    class="selection-toolbar"
    style="left:{selBar.x}px;top:{selBar.y - 8}px;transform:translate(-50%,-100%)"
    role="toolbar"
    aria-label="Textauswahl"
    data-testid="selection-toolbar"
  >
    <!-- Mobile-Polish (5.4): m-swap — Desktop „Kopieren", Mobil
         Kopier-Icon; aria-label bleibt stabil („Kopiert ✓" ist nur die
         Status-Rückmeldung im Text). -->
    <button
      type="button"
      class="m-swap"
      aria-label="Kopieren"
      data-testid="sel-copy"
      onclick={copySelection}
    >
      <ActionIcon name="copy" />
      <span class="btn-text">{copied ? "Kopiert ✓" : "Kopieren"}</span>
    </button>
    {#if settings.externalSearchEnabled}
      <!-- Slot nur bei aktivierter Option (Spec: ohne Opt-in keine Aktion).
           Die Aktion selbst läuft erst nach Klick + Bestätigung. -->
      <span data-testid="sel-external-slot">
        <button
          type="button"
          data-testid="sel-external-search"
          aria-label="Auf jw.org suchen"
          onclick={startExternalSearch}
        >Auf jw.org suchen</button>
      </span>
    {/if}
  </div>
{/if}

{#if extSearch.open}
  <ExternalSearchDialog
    text={selBar.text}
    error={extSearch.error}
    busy={extSearch.busy}
    onCancel={cancelExternalSearch}
    onConfirm={confirmExternalSearch}
  />
{/if}

{#if extSearchBanner}
  <div class="ext-search-banner" role="alert" data-testid="external-search-banner">
    {extSearchBanner}
  </div>
{/if}

<style>
  .editor-root {
    display: flex;
    flex-direction: column;
    min-width: 0;
    /* Anker für die Style-/Link-Popover (Task 4.2). */
    position: relative;
  }
  /* Vollhöhe im Phone-Layout: der Root wächst in den freien Pane-Rest,
     die Editierfläche füllt den Root — Tippen unterhalb des Textes setzt
     den Cursor ans Ende statt ins Leere. Die Werkzeugleiste sitzt bei
     kompakt oben über dem Text (mobile-polish-einschub 4.1). */
  .editor-root.compact {
    flex-grow: 1;
  }
  .editor-root.compact .editor-mount {
    flex-grow: 1;
    display: flex;
    flex-direction: column;
  }
  .editor-root.compact .editor-mount :global(.ProseMirror) {
    flex-grow: 1;
  }
  /* Fehlerbanner der externen Suche (Task 9.5): fester Hinweis, wenn der
     Browser nicht geöffnet werden konnte — Notiz und Auswahl bleiben. */
  .ext-search-banner {
    position: fixed;
    left: 50%;
    bottom: 18px;
    transform: translateX(-50%);
    z-index: 70;
    max-width: min(420px, calc(100vw - 32px));
    padding: 10px 14px;
    border-radius: 12px;
    border: 1px solid color-mix(in srgb, var(--danger) 40%, var(--line));
    background: var(--panel);
    color: var(--danger);
    box-shadow: var(--shadow);
    font-size: 0.78125rem;
    font-weight: 600;
    line-height: 1.45;
  }
  .insert-label {
    font-weight: 650;
  }
  .insert-label-short {
    display: none;
  }
  /* Phone: Kurzlabel am Einfüge-Knopf (volle Breite, enge Toolbar). */
  .editor-root.compact .insert-label-full {
    display: none;
  }
  .editor-root.compact .insert-label-short {
    display: inline;
  }
  /* Tipp-Blase (Nutzer-Feedback Dez 2026): über dem getippten Wort
     verankert (Viewport-Koordinaten aus `coordsAtPos`, wie die
     Auswahl-Werkzeugleiste); Akzent-Knopf wie der Einfüge-Knopf der
     Toolbar. Die linke Kante sitzt in `bubbleStyle` im Viewport, der
     Pfeil (--tail-x) zeigt auf die Wortmitte. */
  .ref-bubble {
    position: fixed;
    z-index: 65;
    transform: translateY(calc(-100% - 6px));
  }
  .ref-bubble::after {
    content: "";
    position: absolute;
    left: var(--tail-x, 24px);
    margin-left: -5px;
    bottom: -4px;
    width: 10px;
    height: 10px;
    transform: rotate(45deg);
    background: var(--accent);
    border-radius: 2px;
  }
  .ref-bubble button {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 32px;
    padding: 0 12px;
    border: 0;
    border-radius: 10px;
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: var(--accent-shadow);
    font-family: inherit;
    font-size: 0.78125rem;
    font-weight: 650;
    cursor: pointer;
  }
  .ref-bubble .ico {
    width: 15px;
    height: 15px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
  }
  /* Glow-Puls (Nutzer-Entscheidung Dez 2026): nach dem Erscheinen pulst
     einmal ein weicher Akzent-Ring aus der Blase — dezent auffallen, ohne
     zu animieren-überdrehen. Bei `prefers-reduced-motion` entfällt der
     Puls komplett. */
  @media (prefers-reduced-motion: no-preference) {
    .ref-bubble button {
      animation: ref-bubble-glow 0.7s ease-out 0.12s 1;
    }
  }
  @keyframes ref-bubble-glow {
    from {
      box-shadow: var(--accent-shadow),
        0 0 0 0 color-mix(in srgb, var(--accent) 45%, transparent);
    }
    to {
      box-shadow: var(--accent-shadow),
        0 0 0 14px color-mix(in srgb, var(--accent) 0%, transparent);
    }
  }
  /* Import-Aufforderung (7.9) und Tippvorschlag (7.10): dezente Leisten
     zwischen Toolbar und Text. */
  .import-banner,
  .suggestion-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 14px;
    font-size: 0.875rem;
    border-bottom: 1px solid var(--line);
    background: var(--accent-soft);
    color: var(--text);
  }
  .import-banner span,
  .suggestion-text {
    flex: 1;
    min-width: 0;
  }
  .import-banner button,
  .suggestion-bar button {
    min-height: 36px;
    padding: 4px 12px;
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    background: var(--panel);
    color: var(--text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .suggestion-bar button[data-testid="suggestion-apply"] {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
  }
  .banner-close {
    border: 0 !important;
    background: none !important;
    color: var(--muted) !important;
    font-size: 0.875rem;
  }
  /* Style-/Link-Popover (Task 4.2): unter der Werkzeugleiste verankert
     (die Leiste sitzt immer oben). Klick außerhalb/Escape schließt. */
  .rt-pop {
    position: absolute;
    top: 40px;
    left: 4px;
    z-index: 40;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--panel);
    box-shadow: var(--shadow);
  }
  .rt-pop-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 0.78125rem;
    color: var(--muted);
  }
  .rt-pop-clear {
    min-height: 28px;
    padding: 2px 10px;
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    background: var(--panel);
    color: var(--text);
    font: inherit;
    font-size: 0.78125rem;
    font-weight: 600;
    cursor: pointer;
  }
  .rt-swatches {
    display: grid;
    grid-template-columns: repeat(6, 26px);
    gap: 6px;
  }
  .rt-swatch {
    width: 26px;
    height: 26px;
    padding: 0;
    border: 1px solid var(--line-strong);
    border-radius: 6px;
    cursor: pointer;
  }
  .rt-sizes {
    display: flex;
    gap: 6px;
  }
  .rt-size {
    min-width: 34px;
    min-height: 30px;
    padding: 2px 6px;
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    background: var(--panel);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .rt-link-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .rt-link-input {
    min-width: 200px;
    min-height: 32px;
    padding: 4px 8px;
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    background: var(--panel-2);
    color: var(--text);
    font: inherit;
    font-size: 0.8125rem;
  }
  .rt-link-row button {
    min-height: 32px;
    padding: 4px 10px;
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    background: var(--panel);
    color: var(--text);
    font: inherit;
    font-size: 0.78125rem;
    font-weight: 600;
    cursor: pointer;
  }
  .rt-link-row button[data-testid="link-apply"] {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
  }
  /* Mobile-Polish (5.5): m-swap — Icon im Abbrechen-Knopf zentrieren. */
  .rt-link-row button.m-swap {
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  /* Glyphen der Farb-/Größen-Knöpfe (A mit Farbleiste bzw. zwei Größen). */
  .tool-color .tt-a {
    font-size: 0.8125rem;
    font-weight: 700;
    line-height: 1;
  }
  .tool-color .tt-bar {
    display: block;
    width: 14px;
    height: 3px;
    margin-top: 2px;
    border-radius: 2px;
    background: var(--accent);
  }
  .tool-color .tt-a-bg {
    padding: 2px 4px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--accent) 35%, transparent);
  }
  .tool-size .tt-a-small {
    font-size: 0.5625rem;
    font-weight: 700;
    line-height: 1;
  }
</style>