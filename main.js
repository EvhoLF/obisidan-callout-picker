'use strict';

const { Plugin, Modal, Setting, PluginSettingTab, Notice, setIcon } = require('obsidian');

// ─── CSS parsing ─────────────────────────────────────────────────────────────

function getCalloutsFromCSS(css) {
  const REGEX = /\[data-callout([^\]]*)\]/gmi;
  const ids = [];
  let m;
  while ((m = REGEX.exec(css)) !== null) {
    const attr = m[1];
    let str;
    if (attr.startsWith('='))       str = attr.slice(1);
    else if (attr.startsWith('^=')) str = attr.slice(2);
    else continue;
    const q = str.charAt(0);
    const inner = (q === "'" || q === '"')
      ? str.slice(1, str.lastIndexOf(q))
      : str.replace(/\].*/, '');
    if (inner && !ids.includes(inner)) ids.push(inner);
    REGEX.lastIndex = m.index + m[0].length;
  }
  return ids;
}

/**
 * Parse --callout-color and --callout-icon directly from CSS text with regex.
 * No DOM injection — avoids forced style recalculation per callout.
 */
function getCalloutPropsFromText(css, id) {
  const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const ruleRx = new RegExp(
    `\\.callout\\[[^\\]]*data-callout[^\\]]*[=^]=['"]?${escapedId}['"]?[^\\]]*\\][^{]*\\{([^}]*)\\}`,
    'gmi'
  );

  let color = '';
  let icon  = '';
  let match;

  while ((match = ruleRx.exec(css)) !== null) {
    const block = match[1];
    const colorM = block.match(/--callout-color\s*:\s*([^;]+)/);
    const iconM  = block.match(/--callout-icon\s*:\s*([^;]+)/);
    if (colorM) color = colorM[1].trim();
    if (iconM)  icon  = iconM[1].trim();
  }

  return { color, icon };
}

function getSnippetStyles(app) {
  const result = new Map();
  try {
    const customCss = app.customCss;
    const snippets  = customCss.snippets;
    const enabled   = customCss.enabledSnippets;
    const styleEls  = customCss.extraStyleEls;
    let elIdx = 0;
    for (let i = 0; i < snippets.length; i++) {
      const id = snippets[i];
      if (enabled.has(id)) {
        const el = styleEls[elIdx++];
        if (el) result.set(id, el.textContent ?? '');
      }
    }
  } catch (e) {
    console.warn('[Callout Picker] Could not read snippets:', e);
  }
  return result;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function colorToHue(colorStr) {
  const parts = colorStr.split(',').map(s => parseInt(s.trim(), 10));
  if (parts.length < 3 || parts.some(isNaN)) return 0;
  const [r, g, b] = parts.map(v => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max === min) return 0;
  const d = max - min;
  let h;
  if (max === r)      h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else                h = ((r - g) / d + 4) / 6;
  return h;
}

// ─── Defaults ────────────────────────────────────────────────────────────────

const DEFAULT_SETTINGS = {
  pinned:   [],
  sortMode: 'snippet',
};

// ─── Plugin ──────────────────────────────────────────────────────────────────

class CalloutPickerPlugin extends Plugin {
  async onload() {
    await this.loadSettings();

    // Parse snippets once and cache; invalidate when CSS changes
    this._calloutCache = null;
    this.registerEvent(
      this.app.workspace.on('css-change', () => { this._calloutCache = null; })
    );

    this.addCommand({
      id: 'open-callout-picker',
      name: 'Open Callout Picker',
      hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'c' }],
      editorCallback: (editor) => {
        new CalloutPickerModal(this.app, this, editor).open();
      },
    });

    this.addSettingTab(new CalloutPickerSettingTab(this.app, this));
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  /** Parse CSS only when cache is cold. Sorting is separate and cheap. */
  _getRawCallouts() {
    if (this._calloutCache) return this._calloutCache;

    const snippetStyles = getSnippetStyles(this.app);
    const seen = new Set();
    const callouts = [];

    for (const [snippetId, css] of snippetStyles.entries()) {
      const ids = getCalloutsFromCSS(css);
      for (const id of ids) {
        if (seen.has(id)) continue;
        seen.add(id);
        const props = getCalloutPropsFromText(css, id);
        callouts.push({
          id,
          color:   props.color || '99, 102, 241',
          icon:    props.icon  || '',
          snippet: snippetId,
        });
      }
    }

    this._calloutCache = callouts;
    return callouts;
  }

  /** Pure JS sort — no DOM touches. Runs <1ms even for 200 callouts. */
  getSortedCallouts() {
    const raw    = this._getRawCallouts();
    const pinned = this.settings.pinned;
    const mode   = this.settings.sortMode;

    let sorted = raw.map(c => ({ ...c, pinned: pinned.includes(c.id) }));

    if (mode === 'alpha') {
      sorted.sort((a, b) => a.id.localeCompare(b.id));
    } else if (mode === 'color') {
      sorted.sort((a, b) => colorToHue(a.color) - colorToHue(b.color));
    } else {
      sorted.sort((a, b) => a.snippet.localeCompare(b.snippet) || a.id.localeCompare(b.id));
    }

    sorted.sort((a, b) => {
      const pa = pinned.indexOf(a.id);
      const pb = pinned.indexOf(b.id);
      if (pa !== -1 && pb !== -1) return pa - pb;
      if (pa !== -1) return -1;
      if (pb !== -1) return  1;
      return 0;
    });

    return sorted;
  }

  togglePin(id) {
    const idx = this.settings.pinned.indexOf(id);
    if (idx === -1) this.settings.pinned.push(id);
    else            this.settings.pinned.splice(idx, 1);
    this.saveSettings();
  }
}

// ─── Modal ───────────────────────────────────────────────────────────────────

class CalloutPickerModal extends Modal {
  constructor(app, plugin, editor) {
    super(app);
    this.plugin   = plugin;
    this.editor   = editor;
    this.callouts = [];
    this.filtered = [];
    this.selected = 0;
    this.query    = '';
    this._itemEls = new Map(); // id → HTMLElement, reused across reorders
  }

  onOpen() {
    const { contentEl, modalEl } = this;
    modalEl.addClass('callout-picker-modal');
    contentEl.empty();

    // ── Header ──────────────────────────────────────────────────────────────
    const header = contentEl.createDiv({ cls: 'cp-header' });

    this._searchInput = header.createEl('input', {
      type: 'text',
      placeholder: 'Search callouts…',
      cls: 'cp-search',
    });

    const sortSelect = header.createEl('select', { cls: 'cp-sort' });
    [
      ['snippet', 'By snippet'],
      ['alpha',   'A → Z'],
      ['color',   'By color'],
    ].forEach(([val, label]) => {
      const opt = sortSelect.createEl('option', { text: label, value: val });
      if (val === this.plugin.settings.sortMode) opt.selected = true;
    });

    this.listEl = contentEl.createDiv({ cls: 'cp-list' });

    const hint = contentEl.createDiv({ cls: 'cp-hint' });
    ['↑↓ navigate', 'Enter insert', 'P pin/unpin', 'Esc close', 'Right-click pin']
      .forEach(t => hint.createSpan({ text: t }));

    // ── Events ───────────────────────────────────────────────────────────────
    this._searchInput.addEventListener('input', () => {
      this.query = this._searchInput.value.toLowerCase();
      this.selected = 0;
      this._applyFilter();
    });

    sortSelect.addEventListener('change', () => {
      this.plugin.settings.sortMode = sortSelect.value;
      this.plugin.saveSettings();
      this._rebuild();
    });

    this.scope.register([], 'ArrowDown', (e) => { e.preventDefault(); this._moveSelection(1); });
    this.scope.register([], 'ArrowUp',   (e) => { e.preventDefault(); this._moveSelection(-1); });
    this.scope.register([], 'Enter', () => this._insertSelected());
    this.scope.register([], 'p', () => this._pinSelected());
    this.scope.register([], 'P', () => this._pinSelected());

    this._rebuild();
    setTimeout(() => this._searchInput.focus(), 30);
  }

  // ── Core ──────────────────────────────────────────────────────────────────

  /** Full rebuild: re-sort, recreate element pool, reorder DOM. */
  _rebuild() {
    this.callouts = this.plugin.getSortedCallouts();
    this._itemEls = new Map();
    for (const callout of this.callouts) {
      this._itemEls.set(callout.id, this._createItemEl(callout));
    }
    this._applyFilter();
  }

  /**
   * Reorder DOM without recreating elements.
   * Uses a DocumentFragment — single reflow, no per-item layout thrash.
   */
  _applyFilter() {
    const q = this.query;
    this.filtered = q
      ? this.callouts.filter(c =>
          c.id.toLowerCase().includes(q) ||
          c.snippet.toLowerCase().includes(q)
        )
      : [...this.callouts];

    this.selected = Math.min(this.selected, Math.max(this.filtered.length - 1, 0));

    this.listEl.empty();

    if (this.filtered.length === 0) {
      this.listEl.createDiv({ cls: 'cp-empty', text: 'No callouts found.' });
      return;
    }

    const frag = document.createDocumentFragment();
    for (let i = 0; i < this.filtered.length; i++) {
      const el = this._itemEls.get(this.filtered[i].id);
      if (!el) continue;
      el.classList.toggle('cp-item--selected', i === this.selected);
      frag.appendChild(el);
    }
    this.listEl.appendChild(frag); // single DOM write

    const selEl = this._itemEls.get(this.filtered[this.selected]?.id);
    if (selEl) requestAnimationFrame(() => selEl.scrollIntoView({ block: 'nearest' }));
  }

  /** Create one item element. Called once per callout per rebuild. */
  _createItemEl(callout) {
    const item = document.createElement('div');
    item.className = 'cp-item';

    const preview = item.createDiv({ cls: 'cp-preview callout' });
    preview.setAttribute('data-callout', callout.id);

    const titleEl = preview.createDiv({ cls: 'callout-title' });

    if (callout.icon && callout.icon !== 'none' && callout.icon !== '') {
      const iconEl = titleEl.createDiv({ cls: 'callout-icon' });
      try { setIcon(iconEl, callout.icon.replace(/^lucide-/, '')); } catch (_) {}
    }

    titleEl.createDiv({ cls: 'callout-title-inner', text: callout.id });

    // Pin badge — toggled via display, not recreated
    const badge = titleEl.createDiv({ cls: 'cp-pin-badge' });
    setIcon(badge, 'pin');
    badge.style.display = callout.pinned ? 'flex' : 'none';
    item._cpPinBadge = badge;

    preview.createDiv({
      cls: 'callout-content',
      text: `snippet: ${callout.snippet}`,
    });

    item.addEventListener('click', () => {
      const idx = this.filtered.findIndex(c => c.id === callout.id);
      if (idx !== -1) { this._setSelected(idx); this._insertSelected(); }
    });

    item.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const idx = this.filtered.findIndex(c => c.id === callout.id);
      if (idx !== -1) this._setSelected(idx);
      this._pinSelected();
    });

    return item;
  }

  // ── Selection ─────────────────────────────────────────────────────────────

  _moveSelection(delta) {
    this._setSelected(Math.max(0, Math.min(this.selected + delta, this.filtered.length - 1)));
  }

  /** Swap CSS classes on two elements only — no list re-render. */
  _setSelected(idx) {
    const prev = this._itemEls.get(this.filtered[this.selected]?.id);
    if (prev) prev.classList.remove('cp-item--selected');

    this.selected = idx;

    const next = this._itemEls.get(this.filtered[this.selected]?.id);
    if (next) {
      next.classList.add('cp-item--selected');
      requestAnimationFrame(() => next.scrollIntoView({ block: 'nearest' }));
    }
  }

  // ── Pin ───────────────────────────────────────────────────────────────────

  _pinSelected() {
    const callout = this.filtered[this.selected];
    if (!callout) return;

    this.plugin.togglePin(callout.id);
    const isPinned = this.plugin.settings.pinned.includes(callout.id);

    // Update badge instantly on the existing element
    const el = this._itemEls.get(callout.id);
    if (el?._cpPinBadge) el._cpPinBadge.style.display = isPinned ? 'flex' : 'none';

    // Re-sort in memory, sync badges, reorder DOM — no element recreation
    this.callouts = this.plugin.getSortedCallouts();
    for (const c of this.callouts) {
      const itemEl = this._itemEls.get(c.id);
      if (itemEl?._cpPinBadge) {
        itemEl._cpPinBadge.style.display = c.pinned ? 'flex' : 'none';
      }
    }

    this._applyFilter();
    const newIdx = this.filtered.findIndex(x => x.id === callout.id);
    if (newIdx !== -1) this._setSelected(newIdx);
  }

  // ── Insert ────────────────────────────────────────────────────────────────

  _insertSelected() {
    const callout = this.filtered[this.selected];
    if (!callout) return;
    this.editor.replaceSelection(`> [!${callout.id}] Title\n> Your content here.\n`);
    this.close();
    new Notice(`Inserted [!${callout.id}]`);
  }

  onClose() {
    this.contentEl.empty();
    this._itemEls.clear();
  }
}

// ─── Settings tab ────────────────────────────────────────────────────────────

class CalloutPickerSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl('h2', { text: 'Callout Picker' });

    new Setting(containerEl)
      .setName('Default sort order')
      .setDesc('How to sort callouts in the picker by default.')
      .addDropdown(dd => {
        dd.addOption('snippet', 'By snippet');
        dd.addOption('alpha',   'Alphabetical');
        dd.addOption('color',   'By color');
        dd.setValue(this.plugin.settings.sortMode);
        dd.onChange(async (v) => {
          this.plugin.settings.sortMode = v;
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName('Pinned callouts')
      .setDesc('These always appear at the top. Pin/unpin in the picker with P or right-click.')
      .addTextArea(ta => {
        ta.setValue(this.plugin.settings.pinned.join('\n'));
        ta.inputEl.rows = 6;
        ta.onChange(async (v) => {
          this.plugin.settings.pinned = v.split('\n').map(s => s.trim()).filter(Boolean);
          await this.plugin.saveSettings();
        });
      });

    containerEl.createEl('h3', { text: 'Keyboard shortcut' });
    containerEl.createEl('p', {
      text: 'Default: Ctrl/Cmd + Shift + C. Reassign in Settings → Hotkeys → "Callout Picker: Open Callout Picker".',
      cls: 'setting-item-description',
    });
  }
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const STYLES = `
.callout-picker-modal {
  width: min(680px, 95vw) !important;
  max-height: 80vh;
}
.callout-picker-modal .modal-content {
  padding: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  max-height: 80vh;
}
.cp-header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px 10px;
  border-bottom: 1px solid var(--background-modifier-border);
  flex-shrink: 0;
}
.cp-search {
  flex: 1;
  font-size: 1em;
  background: var(--background-primary);
  border: 1px solid var(--background-modifier-border);
  border-radius: var(--radius-m);
  padding: 6px 10px;
  color: var(--text-normal);
}
.cp-search:focus {
  outline: none;
  border-color: var(--interactive-accent);
}
.cp-sort {
  font-size: 0.85em;
  padding: 5px 8px;
  border-radius: var(--radius-m);
  border: 1px solid var(--background-modifier-border);
  background: var(--background-primary);
  color: var(--text-muted);
  cursor: pointer;
}
.cp-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  will-change: contents;
}
.cp-empty {
  text-align: center;
  color: var(--text-faint);
  padding: 40px 0;
  font-style: italic;
}
.cp-item {
  border-radius: var(--radius-m);
  cursor: pointer;
  border: 2px solid transparent;
  transition: border-color 0.08s, box-shadow 0.08s;
}
.cp-item:hover {
  border-color: var(--background-modifier-border);
}
.cp-item--selected {
  border-color: var(--interactive-accent) !important;
  box-shadow: 0 0 0 2px rgba(var(--interactive-accent-rgb, 124,58,237), 0.15);
}
.cp-item .cp-preview.callout {
  margin: 0 !important;
  border-radius: calc(var(--radius-m) - 2px);
  pointer-events: none;
  user-select: none;
}
.cp-item .cp-preview .callout-title {
  display: flex;
  align-items: center;
  gap: 6px;
}
.cp-item .cp-preview .callout-title-inner {
  font-size: 0.95em;
  flex: 1;
}
.cp-item .cp-preview .callout-content {
  font-size: 0.8em;
  color: var(--text-muted);
  margin-top: 2px;
}
.cp-pin-badge {
  align-items: center;
  opacity: 0.55;
  margin-left: auto;
  flex-shrink: 0;
}
.cp-pin-badge svg { width: 13px; height: 13px; }
.cp-hint {
  padding: 6px 14px;
  font-size: 0.75em;
  color: var(--text-faint);
  border-top: 1px solid var(--background-modifier-border);
  flex-shrink: 0;
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.cp-hint span::before { content: '·'; margin-right: 6px; opacity: 0.4; }
.cp-hint span:first-child::before { content: ''; margin: 0; }
`;

(function injectStyles() {
  const id = 'callout-picker-styles';
  if (!document.getElementById(id)) {
    const el = document.createElement('style');
    el.id = id;
    el.textContent = STYLES;
    document.head.appendChild(el);
  }
})();

module.exports = CalloutPickerPlugin;
