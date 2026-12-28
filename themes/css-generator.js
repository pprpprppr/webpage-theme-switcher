(function (root) {
  "use strict";

  const Presets =
    typeof module !== "undefined" && module.exports && !root.ThemePresets
      ? require("./presets.js")
      : root.ThemePresets;

  function clampByte(n) {
    return Math.min(255, Math.max(0, Math.round(n)));
  }

  function hexToRgb(hex) {
    const clean = Presets.normalizeHexColor(hex, "#000000");
    return {
      r: parseInt(clean.slice(1, 3), 16),
      g: parseInt(clean.slice(3, 5), 16),
      b: parseInt(clean.slice(5, 7), 16),
    };
  }

  function rgbToHex(r, g, b) {
    const toHex = (val) => clampByte(val).toString(16).padStart(2, "0");
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  function relativeLuminance(hex) {
    const { r, g, b } = hexToRgb(hex);
    const channels = [r, g, b].map((c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  }

  function contrastRatio(hexA, hexB) {
    const lumA = relativeLuminance(hexA);
    const lumB = relativeLuminance(hexB);
    const lighter = Math.max(lumA, lumB);
    const darker = Math.min(lumA, lumB);
    return (lighter + 0.05) / (darker + 0.05);
  }

  function mixHex(hexA, hexB, weight) {
    const t = Math.min(1, Math.max(0, Number(weight) || 0));
    const a = hexToRgb(hexA);
    const b = hexToRgb(hexB);
    return rgbToHex(
      a.r * (1 - t) + b.r * t,
      a.g * (1 - t) + b.g * t,
      a.b * (1 - t) + b.b * t
    );
  }

  function adjustColor(hex, options = {}) {
    const { r: r0, g: g0, b: b0 } = hexToRgb(hex);
    let r = r0;
    let g = g0;
    let b = b0;

    // 1. W3C sepia filter matrix.
    const sepiaAmount =
      Math.min(100, Math.max(0, Number(options.sepia) || 0)) / 100;
    if (sepiaAmount > 0) {
      const sr = r * 0.393 + g * 0.769 + b * 0.189;
      const sg = r * 0.349 + g * 0.686 + b * 0.168;
      const sb = r * 0.272 + g * 0.534 + b * 0.131;
      r = r * (1 - sepiaAmount) + sr * sepiaAmount;
      g = g * (1 - sepiaAmount) + sg * sepiaAmount;
      b = b * (1 - sepiaAmount) + sb * sepiaAmount;
    }

    // 2. Linear contrast around midpoint 127.5.
    const contrastFactor =
      (options.contrast !== undefined ? Number(options.contrast) : 100) / 100;
    if (Number.isFinite(contrastFactor) && contrastFactor !== 1) {
      r = (r - 127.5) * contrastFactor + 127.5;
      g = (g - 127.5) * contrastFactor + 127.5;
      b = (b - 127.5) * contrastFactor + 127.5;
    }

    // 3. Linear brightness multiplier.
    const brightnessFactor =
      (options.brightness !== undefined ? Number(options.brightness) : 100) / 100;
    if (Number.isFinite(brightnessFactor) && brightnessFactor !== 1) {
      r *= brightnessFactor;
      g *= brightnessFactor;
      b *= brightnessFactor;
    }

    return rgbToHex(r, g, b);
  }

  function derivePalette(rule) {
    const normalized = Presets.normalizeRule(rule);
    const adjustments = {
      brightness: normalized.brightness,
      contrast: normalized.contrast,
      sepia: normalized.sepia,
    };

    const bg = adjustColor(normalized.bgTint, adjustments);
    const text = adjustColor(normalized.textColor, adjustments);
    const accent = adjustColor(normalized.accentColor, adjustments);
    const isDark = relativeLuminance(bg) < 0.45;
    const scheme = isDark ? "dark" : "light";

    // Derive elevated surfaces, subtle borders, muted text, and visited links cleanly.
    const surface = isDark
      ? mixHex(bg, "#ffffff", 0.08)
      : mixHex(bg, "#000000", 0.06);
    const surfaceAlt = isDark
      ? mixHex(bg, "#ffffff", 0.14)
      : mixHex(bg, "#000000", 0.11);
    const border = isDark
      ? mixHex(bg, text, 0.24)
      : mixHex(bg, text, 0.2);
    const muted = mixHex(bg, text, 0.68);
    const accentVisited = isDark
      ? mixHex(accent, "#c4b5fd", 0.45)
      : mixHex(accent, "#6d28d9", 0.45);
    const selectionText = contrastRatio(accent, "#0f172a") >= contrastRatio(accent, "#ffffff")
      ? "#0f172a"
      : "#ffffff";

    return {
      scheme,
      bg,
      surface,
      surfaceAlt,
      text,
      muted,
      accent,
      accentVisited,
      border,
      selectionText,
      contrastRatio: contrastRatio(bg, text),
    };
  }

  function hasColorChange(rule) {
    const base = Presets.DEFAULT_LIGHT_BASE;
    return (
      rule.presetId !== "default" ||
      rule.bgTint !== base.bgTint ||
      rule.textColor !== base.textColor ||
      rule.accentColor !== base.accentColor ||
      rule.contrast !== base.contrast ||
      rule.brightness !== base.brightness ||
      rule.sepia !== base.sepia
    );
  }

  function generateCss(resolvedOrRule) {
    if (!resolvedOrRule) {
      return "";
    }
    const isResolved =
      Object.prototype.hasOwnProperty.call(resolvedOrRule, "rule") &&
      Object.prototype.hasOwnProperty.call(resolvedOrRule, "excluded");

    if (isResolved && (resolvedOrRule.excluded || !resolvedOrRule.active)) {
      return "";
    }

    const rule = Presets.normalizeRule(
      isResolved ? resolvedOrRule.rule : resolvedOrRule
    );
    if (!Presets.hasVisualChanges(rule)) {
      return "";
    }

    const blocks = [];
    const applyColors = hasColorChange(rule);
    const fontStack = Presets.resolveFontStack(rule.fontFamily);

    if (applyColors) {
      const p = derivePalette(rule);
      blocks.push(`/* Webpage Theme Switcher */
:root {
  --wts-bg: ${p.bg};
  --wts-surface: ${p.surface};
  --wts-surface-alt: ${p.surfaceAlt};
  --wts-text: ${p.text};
  --wts-muted: ${p.muted};
  --wts-accent: ${p.accent};
  --wts-accent-visited: ${p.accentVisited};
  --wts-border: ${p.border};
  --wts-selection-text: ${p.selectionText};
  color-scheme: ${p.scheme} !important;
  background-color: var(--wts-bg) !important;
  color: var(--wts-text) !important;
}

html,
body {
  background-color: var(--wts-bg) !important;
  color: var(--wts-text) !important;
}

main,
article,
section,
aside,
header,
footer,
nav,
dialog,
details,
summary,
figure,
figcaption,
form,
fieldset,
table,
thead,
tbody,
tfoot,
tr,
th,
td,
ul,
ol,
dl,
blockquote {
  background-color: var(--wts-bg) !important;
  color: var(--wts-text) !important;
  border-color: var(--wts-border) !important;
}

header,
nav,
aside,
footer,
dialog,
thead,
th,
blockquote,
details,
summary {
  background-color: var(--wts-surface) !important;
}

p,
li,
dt,
dd,
h1,
h2,
h3,
h4,
h5,
h6,
label,
legend,
caption,
small,
strong,
em,
b,
i,
span:not([class*="icon"]):not([class*="badge"]):not([class*="pill"]):not([class*="tag"]):not([class*="token"]) {
  color: inherit !important;
}

a,
a:link {
  color: var(--wts-accent) !important;
}

a:visited {
  color: var(--wts-accent-visited) !important;
}

a:focus-visible,
button:focus-visible,
input:focus-visible,
select:focus-visible,
textarea:focus-visible,
[tabindex]:focus-visible {
  outline: 2px solid var(--wts-accent) !important;
  outline-offset: 2px !important;
}

pre,
code,
kbd,
samp {
  background-color: var(--wts-surface-alt) !important;
  color: var(--wts-text) !important;
  border-color: var(--wts-border) !important;
}

input:not([type="color"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="image"]),
textarea,
select,
button:not([role="switch"]) {
  background-color: var(--wts-surface) !important;
  color: var(--wts-text) !important;
  border-color: var(--wts-border) !important;
}

input::placeholder,
textarea::placeholder {
  color: var(--wts-muted) !important;
  opacity: 0.9 !important;
}

hr {
  border-color: var(--wts-border) !important;
  background-color: var(--wts-border) !important;
}

::selection {
  background-color: var(--wts-accent) !important;
  color: var(--wts-selection-text) !important;
}

/* Protect media and vector logos from double-inversion or muddy tinting */
img,
video,
picture,
canvas,
iframe,
embed,
object,
svg,
svg image,
[role="img"] {
  filter: none !important;
  mix-blend-mode: normal !important;
  background-color: transparent !important;
  opacity: 1 !important;
}`);
    }

    if (fontStack) {
      blocks.push(`html,
body,
p,
li,
dd,
dt,
blockquote,
td,
th,
h1,
h2,
h3,
h4,
h5,
h6,
input,
textarea,
select,
button {
  font-family: ${fontStack} !important;
}`);
    }

    return blocks.join("\n\n").trim();
  }

  const api = Object.freeze({
    hexToRgb,
    rgbToHex,
    relativeLuminance,
    contrastRatio,
    mixHex,
    adjustColor,
    derivePalette,
    hasColorChange,
    generateCss,
  });

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.ThemeCssGenerator = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
