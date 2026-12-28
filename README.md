# Webpage Theme Switcher (Chrome Extension — Manifest V3)

Dynamically change the visual theme of webpages with built-in presets, live color and filter sliders, font overrides, per-domain rules, exclusions, keyboard shortcuts, and JSON backup/restore.

## Features

- **Minimal permissions (Manifest V3)**: Requests only `storage`, `activeTab`, and `scripting` at install time. No broad `<all_urls>` host permission is required.
- **Optional auto-apply**: From the Options page, you can opt in to `optional_host_permissions` (`http://*/*`, `https://*/*`) to apply saved rules automatically on page load and navigation.
- **Clean stylesheet toggling**: Injects and removes `USER`-origin stylesheets via `chrome.scripting.insertCSS` / `chrome.scripting.removeCSS`, serializing updates per tab and tracking injected CSS in `chrome.storage.session` so toggling off restores the original page without reloading.
- **Sync storage with safe fallback**: Rules are persisted to `chrome.storage.sync` with automatic fallback to `chrome.storage.local` (for example, if sync is disabled or hits item/quota limits).
- **Built-in presets**:
  - **Default** (off — original webpage styling)
  - **Dark Slate**
  - **Sepia Reader**
  - **High Contrast**
  - **Solarized**
- **Live customization**:
  - Background tint, text color, and accent color pickers with live WCAG contrast readout (`AA` / `AAA` / `Low`)
  - Contrast (`50%–180%`), Brightness (`50%–150%`), and Sepia (`0%–100%`) sliders applied mathematically to the derived color palette rather than washing out photos
  - Optional font-family override (`Site default`, `System Sans`, `Georgia Serif`, `Verdana / Readable`, `Monospace`)
- **Media protection**: Keeps `img`, `video`, `picture`, `canvas`, `iframe`, `embed`, `object`, and `svg` logos free from double-inversion or muddy tinting.
- **Per-domain rules & exclusions**:
  - Exact hostname rules (`example.com`) and wildcard subdomain rules (`*.example.com`)
  - One-click **Exclude current site** toggle
- **Keyboard shortcuts**:
  - `Alt+Shift+T` — Cycle to the next built-in preset on the active tab
  - `Alt+Shift+D` — Toggle theming on/off for the active tab (customize shortcuts anytime at `chrome://extensions/shortcuts`)
- **Options page**: Manage global defaults, optional auto-apply permissions, saved domain rules, inline edits/exclusions/filtering, JSON export/import (merge or replace with validation), and full reset.

## Directory Structure

```text
webpage-theme-switcher/
├── manifest.json
├── background.js
├── README.md
├── icons/
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
├── themes/
│   ├── presets.js        # Built-in presets, rule resolution, validation & sanitization
│   ├── css-generator.js  # Color math (sepia/contrast/brightness/WCAG) & CSS generator
│   └── storage.js        # chrome.storage.sync wrapper with local fallback & session CSS tracking
├── popup/
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
├── options/
│   ├── options.html
│   ├── options.css
│   └── options.js
└── tests/
    └── theme-engine.test.js
```

## Load Unpacked in Chrome

1. Open Google Chrome (or any Chromium browser supporting Manifest V3).
2. Navigate to `chrome://extensions`.
3. Enable **Developer mode** using the toggle in the top-right corner.
4. Click **Load unpacked**.
5. Select the `webpage-theme-switcher` folder (the directory containing `manifest.json`).
6. Pin **Webpage Theme Switcher** from the puzzle-piece toolbar menu for quick access.

### Optional: Enable Auto-Apply on Page Load

By default, themes apply on demand when you open the popup or press a shortcut (`activeTab` permission). To automatically re-apply saved rules whenever pages load or navigate:

1. Open the extension popup and click **Options & rules →** (or open `chrome://extensions` → **Details** → **Extension options**).
2. Click **Enable auto-apply** and approve Chrome's optional site-access prompt.
3. You can click **Revoke auto-apply permission** anytime to return to active-tab-only mode.

## Running Unit Tests

Unit tests use Node's built-in test runner (`node:test`) with zero external dependencies:

```bash
node --test tests/theme-engine.test.js
```

## Edge Cases & Known Limitations

- **Restricted browser pages (`chrome://`, `edge://`, `about:`, `chrome-extension://`)**: Chrome blocks extension script/CSS injection on internal browser pages. The popup detects these URLs, displays a notice, and still lets you edit your **Global** default rule.
- **Chrome Web Store pages (`chromewebstore.google.com`, `chrome.google.com/webstore`)**: Chrome prohibits scripting/CSS injection on Web Store origins for security reasons.
- **Local `file://` URLs**: Not enabled by default unless the user explicitly allows file access in `chrome://extensions` → **Details** → **Allow access to file URLs** and grants host access.
- **Shadow DOM & Web Components**: Styles injected via `chrome.scripting.insertCSS` operate in the document's CSS scope and cannot pierce closed or encapsulated shadow roots (except via inherited CSS properties and `color-scheme` on `:host` descendants). Pages heavily built with Shadow DOM may retain original colors inside isolated components.
- **SPAs & Client-Side Navigation**:
  - In **active-tab-only mode**, changing routes inside an SPA keeps the already-injected stylesheet active for that tab until you reload or switch domains.
  - When **auto-apply** is enabled, `background.js` listens to `chrome.tabs.onUpdated` (`loading`, `complete`, and `changeInfo.url`) to swap or remove CSS automatically on SPA URL changes and full page reloads.
- **Same-origin / Cross-origin `<iframe>` embeds**: Stylesheets are injected into the top-level document frame only (`allFrames` is not forced), keeping embedded players, payment widgets, and third-party iframes intact and visually uncorrupted.
- **Heavily stylized components**: Utility classes with inline styles or icon fonts are partially preserved (`span` elements containing `icon`, `badge`, `pill`, `tag`, or `token` classes skip `color: inherit !important`), which protects syntax highlighting and badges while keeping prose readable.
- **`chrome.storage.sync` quotas**: Chrome limits each sync item to 8 KB and total sync storage to 100 KB. If a write fails (quota exceeded or sync unavailable), settings automatically save to `chrome.storage.local` with an updated timestamp so newer local data is never shadowed by a stale sync copy. Slider drags are also debounced in the popup to stay comfortably under Chrome's sync write-rate limit.
