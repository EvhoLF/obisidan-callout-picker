# Callout Picker

An [Obsidian](https://obsidian.md) plugin for browsing, pinning, and inserting callouts from your CSS snippets — without leaving the keyboard.

---

## What it does

If you have a CSS snippet with many custom callout types, finding and inserting the right one is tedious. Callout Picker gives you a live searchable modal where every callout is shown as a real preview — with its actual color and icon from your snippet — so you always see exactly what you're picking.

## Features

- **Live search** — filter by callout ID or snippet name as you type
- **Real previews** — each callout renders with its actual color and icon from your CSS
- **Pin to top** — pin frequently used callouts so they always appear first
- **Multiple sort modes** — sort by snippet, alphabetically, or by color
- **Keyboard-first** — open, navigate, insert, and pin entirely without a mouse
- **Zero lag** — CSS is parsed once and cached; DOM elements are reused on reorder, not recreated
- **CSS snippet aware** — automatically picks up all callouts from your enabled snippets; updates when you change them

## Installation

### Manual

1. Download
2. Extract into your vault's plugins folder: `.obsidian/plugins/callout-picker/`
3. The folder should contain `main.js` and `manifest.json`
4. Open Obsidian → Settings → Community plugins → enable **Callout Picker**

## Usage

### Open the picker

Press `Ctrl/Cmd + Shift + C` in any editor pane.

You can change the shortcut in **Settings → Hotkeys → "Callout Picker: Open Callout Picker"**.

### Keyboard controls

| Key           | Action                          |
| ------------- | ------------------------------- |
| `↑` / `↓`     | Navigate the list               |
| `Enter`       | Insert selected callout         |
| `P`           | Pin / unpin selected callout    |
| `Right-click` | Pin / unpin (mouse alternative) |
| `Esc`         | Close without inserting         |

### Sorting

Use the dropdown in the top-right corner of the modal:

| Mode       | Description                                    |
| ---------- | ---------------------------------------------- |
| By snippet | Groups callouts by the CSS file they come from |
| A → Z      | Alphabetical by callout ID                     |
| By color   | Sorted by hue across the color wheel           |

Pinned callouts always float to the top regardless of sort mode.

### Pinning

- Press `P` or right-click any item to toggle its pinned state
- Pinned callouts appear at the top in the order you pinned them
- You can also edit the pinned list manually in **Settings → Callout Picker → Pinned callouts**

### Inserting

Selecting a callout inserts this snippet at the cursor:

```
> [!callout-id] Title
> Your content here.
```

## Requirements

- Obsidian `1.0.0` or later
- At least one enabled CSS snippet with custom callout definitions

The plugin reads callouts from your snippets automatically. It does not require Callout Manager or any other plugin.

## How it reads your snippets

The plugin scans enabled CSS snippets for rules matching `.callout[data-callout='...']` and extracts `--callout-color` and `--callout-icon` directly from the CSS text. No DOM injection or `getComputedStyle` calls — parsing is instant even for large snippet files.

The parsed list is cached in memory and only re-parsed when Obsidian fires a `css-change` event (i.e. when you enable, disable, or edit a snippet).

## Settings

Open **Settings → Callout Picker**.

| Setting            | Description                               |
| ------------------ | ----------------------------------------- |
| Default sort order | The sort mode used when the picker opens  |
| Pinned callouts    | Editable list of pinned IDs, one per line |
