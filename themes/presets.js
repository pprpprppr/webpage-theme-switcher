(function (root) {
  "use strict";

  const SCHEMA_VERSION = 1;
  const STORAGE_KEY = "wtsConfigV1";
  const SESSION_CSS_KEY = "wtsAppliedCssByTab";

  const FONT_OPTIONS = Object.freeze([
    { id: "", label: "Site default", stack: "" },
    {
      id: "system-sans",
      label: "System Sans",
      stack: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    },
    {
      id: "editorial-serif",
      label: "Georgia Serif",
      stack: 'Georgia, "Times New Roman", Cambria, serif',
    },
    {
      id: "readable-sans",
      label: "Verdana / Readable",
      stack: 'Verdana, Geneva, Tahoma, sans-serif',
    },
    {
      id: "monospace",
      label: "Monospace",
      stack: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    },
  ]);

  const SLIDER_LIMITS = Object.freeze({
    contrast: { min: 50, max: 180, default: 100 },
    brightness: { min: 50, max: 150, default: 100 },
    sepia: { min: 0, max: 100, default: 0 },
  });

  const DEFAULT_LIGHT_BASE = Object.freeze({
    bgTint: "#ffffff",
    textColor: "#1f2937",
    accentColor: "#2563eb",
    contrast: 100,
    brightness: 100,
    sepia: 0,
    fontFamily: "",
  });

  const PRESETS = Object.freeze([
    {
      id: "default",
      name: "Default",
      description: "Original webpage styling (off)",
      scheme: "auto",
      badge: "",
      defaults: { ...DEFAULT_LIGHT_BASE },
    },
    {
      id: "dark-slate",
      name: "Dark Slate",
      description: "Deep slate surfaces with crisp cool text",
      scheme: "dark",
      badge: "DS",
      defaults: {
        bgTint: "#0f172a",
        textColor: "#e2e8f0",
        accentColor: "#38bdf8",
        contrast: 100,
        brightness: 100,
        sepia: 0,
        fontFamily: "",
      },
    },
    {
      id: "sepia-reader",
      name: "Sepia Reader",
      description: "Warm paper tones for long reading sessions",
      scheme: "light",
      badge: "SR",
      defaults: {
        bgTint: "#f4ecd8",
        textColor: "#3b3022",
        accentColor: "#9a4b19",
        contrast: 100,
        brightness: 100,
        sepia: 25,
        fontFamily: "",
      },
    },
    {
      id: "high-contrast",
      name: "High Contrast",
      description: "Pure black background with vivid accessible text",
      scheme: "dark",
      badge: "HC",
      defaults: {
        bgTint: "#000000",
        textColor: "#ffffff",
        accentColor: "#ffe600",
        contrast: 120,
        brightness: 100,
        sepia: 0,
        fontFamily: "",
      },
    },
    {
      id: "solarized",
      name: "Solarized",
      description: "Balanced Solarized dark palette with teal accents",
      scheme: "dark",
      badge: "SO",
      defaults: {
        bgTint: "#002b36",
        textColor: "#eee8d5",
        accentColor: "#2aa198",
        contrast: 100,
        brightness: 100,
        sepia: 0,
        fontFamily: "",
      },
    },
  ]);

  const PRESET_MAP = new Map(PRESETS.map((preset) => [preset.id, preset]));
  const ALLOWED_FONT_IDS = new Set(FONT_OPTIONS.map((opt) => opt.id));

  function getPreset(presetId) {
    return PRESET_MAP.get(presetId) || PRESETS[0];
  }

  function clampNumber(value, min, max, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num)) {
      return fallback;
    }
    return Math.min(max, Math.max(min, Math.round(num)));
  }

  function normalizeHexColor(value, fallback) {
    if (typeof value !== "string") {
      return fallback;
    }
    const trimmed = value.trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(trimmed)) {
      return trimmed;
    }
    if (/^#[0-9a-f]{3}$/.test(trimmed)) {
      return (
        "#" +
        trimmed[1] +
        trimmed[1] +
        trimmed[2] +
        trimmed[2] +
        trimmed[3] +
        trimmed[3]
      );
    }
    return fallback;
  }

  function sanitizeFontFamily(value) {
    if (typeof value !== "string") {
      return "";
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return "";
    }
    if (ALLOWED_FONT_IDS.has(trimmed)) {
      return trimmed;
    }
    // Allow custom safe font family strings while stripping CSS-breaking tokens.
    const cleaned = trimmed
      .replace(/[{};<>\\/`@!]/g, "")
      .replace(/[\r\n\t]+/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim()
      .slice(0, 120);
    return /^[a-zA-Z0-9 ,"'._-]+$/.test(cleaned) ? cleaned : "";
  }

  function resolveFontStack(fontFamily) {
    const sanitized = sanitizeFontFamily(fontFamily);
    if (!sanitized) {
      return "";
    }
    const presetOpt = FONT_OPTIONS.find((opt) => opt.id === sanitized);
    if (presetOpt) {
      return presetOpt.stack;
    }
    return sanitized;
  }

  function normalizeDomainPattern(input) {
    if (typeof input !== "string") {
      return null;
    }
    let raw = input.trim().toLowerCase();
    if (!raw) {
      return null;
    }
    const hasWildcard = raw.startsWith("*.");
    const stripped = hasWildcard ? raw.slice(2) : raw;

    // If user pasted a URL, parse hostname out of it.
    let candidate = stripped;
    if (candidate.includes("://") || candidate.includes("/")) {
      try {
        const parsed = new URL(
          candidate.includes("://") ? candidate : `https://${candidate}`
        );
        candidate = parsed.hostname.toLowerCase();
      } catch {
        return null;
      }
    }

    // Strip optional port and trailing dots.
    candidate = candidate.replace(/:\d+$/, "").replace(/\.+$/, "");
    if (!candidate || candidate.length > 253) {
      return null;
    }
    // Validate domain labels (allow localhost and IPv4 too).
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/.test(candidate)) {
      return null;
    }
    return hasWildcard ? `*.${candidate}` : candidate;
  }

  function getHostnameFromUrl(url) {
    if (typeof url !== "string") {
      return null;
    }
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return null;
      }
      // Chrome Web Store pages cannot be scripted by extensions.
      const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
      if (
        host === "chromewebstore.google.com" ||
        (host === "chrome.google.com" && parsed.pathname.startsWith("/webstore"))
      ) {
        return null;
      }
      return host || null;
    } catch {
      return null;
    }
  }

  function isRestrictedUrl(url) {
    return getHostnameFromUrl(url) === null;
  }

  function createThemeRule(presetId = "default", overrides = {}) {
    const preset = getPreset(presetId);
    const src = overrides && typeof overrides === "object" ? overrides : {};
    return {
      presetId: preset.id,
      excluded: Boolean(src.excluded),
      bgTint:
        src.bgTint !== undefined
          ? normalizeHexColor(src.bgTint, preset.defaults.bgTint)
          : preset.defaults.bgTint,
      textColor:
        src.textColor !== undefined
          ? normalizeHexColor(src.textColor, preset.defaults.textColor)
          : preset.defaults.textColor,
      accentColor:
        src.accentColor !== undefined
          ? normalizeHexColor(src.accentColor, preset.defaults.accentColor)
          : preset.defaults.accentColor,
      contrast: clampNumber(
        src.contrast !== undefined ? src.contrast : preset.defaults.contrast,
        SLIDER_LIMITS.contrast.min,
        SLIDER_LIMITS.contrast.max,
        preset.defaults.contrast
      ),
      brightness: clampNumber(
        src.brightness !== undefined ? src.brightness : preset.defaults.brightness,
        SLIDER_LIMITS.brightness.min,
        SLIDER_LIMITS.brightness.max,
        preset.defaults.brightness
      ),
      sepia: clampNumber(
        src.sepia !== undefined ? src.sepia : preset.defaults.sepia,
        SLIDER_LIMITS.sepia.min,
        SLIDER_LIMITS.sepia.max,
        preset.defaults.sepia
      ),
      fontFamily: sanitizeFontFamily(
        src.fontFamily !== undefined ? src.fontFamily : preset.defaults.fontFamily
      ),
    };
  }

  function normalizeRule(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const preset = getPreset(src.presetId);
    return createThemeRule(preset.id, src);
  }

  function createDefaultSettings() {
    return {
      schemaVersion: SCHEMA_VERSION,
      globalRule: createThemeRule("default"),
      domainRules: {},
      lastActivePresetId: "dark-slate",
    };
  }

  function normalizeSettings(raw) {
    const defaults = createDefaultSettings();
    if (!raw || typeof raw !== "object") {
      return defaults;
    }
    const globalRule = normalizeRule(raw.globalRule);
    globalRule.excluded = false;

    const domainRules = {};
    if (raw.domainRules && typeof raw.domainRules === "object") {
      for (const [key, value] of Object.entries(raw.domainRules)) {
        const domain = normalizeDomainPattern(key);
        if (!domain) {
          continue;
        }
        domainRules[domain] = normalizeRule(value);
      }
    }

    const candidatePreset = getPreset(raw.lastActivePresetId);
    const lastActivePresetId =
      candidatePreset.id !== "default"
        ? candidatePreset.id
        : defaults.lastActivePresetId;

    return {
      schemaVersion: SCHEMA_VERSION,
      globalRule,
      domainRules,
      lastActivePresetId,
    };
  }

  function hasVisualChanges(rule) {
    if (!rule || rule.excluded) {
      return false;
    }
    if (rule.presetId !== "default") {
      return true;
    }
    const base = DEFAULT_LIGHT_BASE;
    return (
      rule.bgTint !== base.bgTint ||
      rule.textColor !== base.textColor ||
      rule.accentColor !== base.accentColor ||
      rule.contrast !== base.contrast ||
      rule.brightness !== base.brightness ||
      rule.sepia !== base.sepia ||
      rule.fontFamily !== ""
    );
  }

  function findMatchingDomainKey(domainRules, hostname) {
    if (!domainRules || !hostname) {
      return null;
    }
    const cleanHost = hostname.trim().toLowerCase().replace(/\.+$/, "");
    if (!cleanHost) {
      return null;
    }
    if (Object.prototype.hasOwnProperty.call(domainRules, cleanHost)) {
      return cleanHost;
    }
    // Check wildcard parent domains from most specific to least specific.
    const parts = cleanHost.split(".");
    for (let i = 1; i < parts.length - 1; i += 1) {
      const wildcard = `*.${parts.slice(i).join(".")}`;
      if (Object.prototype.hasOwnProperty.call(domainRules, wildcard)) {
        return wildcard;
      }
    }
    return null;
  }

  function resolveThemeForHost(settings, hostname) {
    const normalized = normalizeSettings(settings);
    const cleanHost =
      typeof hostname === "string"
        ? hostname.trim().toLowerCase().replace(/\.+$/, "")
        : "";
    const matchedDomain = findMatchingDomainKey(normalized.domainRules, cleanHost);
    const hasDomainRule = Boolean(matchedDomain);
    const effectiveRule = hasDomainRule
      ? normalized.domainRules[matchedDomain]
      : normalized.globalRule;
    const preset = getPreset(effectiveRule.presetId);
    const excluded = Boolean(hasDomainRule && effectiveRule.excluded);
    const active = !excluded && hasVisualChanges(effectiveRule);

    return {
      hostname: cleanHost,
      matchedDomain,
      hasDomainRule,
      source: hasDomainRule ? "domain" : "global",
      excluded,
      active,
      preset,
      rule: { ...effectiveRule },
      lastActivePresetId: normalized.lastActivePresetId,
    };
  }

  function getNextPresetId(currentPresetId) {
    const idx = PRESETS.findIndex((preset) => preset.id === currentPresetId);
    const nextIdx = idx === -1 ? 1 : (idx + 1) % PRESETS.length;
    return PRESETS[nextIdx].id;
  }

  function validateImportPayload(jsonText) {
    let parsed;
    try {
      parsed = typeof jsonText === "string" ? JSON.parse(jsonText) : jsonText;
    } catch {
      return { ok: false, error: "Invalid JSON syntax." };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "Expected a JSON object containing theme settings." };
    }
    const candidate = parsed.settings && typeof parsed.settings === "object"
      ? parsed.settings
      : parsed;

    const hasGlobalRule = Object.prototype.hasOwnProperty.call(
      candidate,
      "globalRule"
    );
    const hasRecognizedKey =
      hasGlobalRule ||
      Object.prototype.hasOwnProperty.call(candidate, "domainRules");
    if (!hasRecognizedKey) {
      return {
        ok: false,
        error: "JSON must include 'globalRule' and/or 'domainRules'.",
      };
    }

    const rejectedDomains = [];
    const domainRules = {};
    if (candidate.domainRules !== undefined) {
      if (
        !candidate.domainRules ||
        typeof candidate.domainRules !== "object" ||
        Array.isArray(candidate.domainRules)
      ) {
        return { ok: false, error: "'domainRules' must be an object mapping domains to rules." };
      }
      for (const [domainKey, ruleVal] of Object.entries(candidate.domainRules)) {
        const cleanDomain = normalizeDomainPattern(domainKey);
        if (!cleanDomain) {
          rejectedDomains.push(domainKey);
          continue;
        }
        domainRules[cleanDomain] = normalizeRule(ruleVal);
      }
    }

    const settings = normalizeSettings({
      globalRule: candidate.globalRule,
      domainRules,
      lastActivePresetId: candidate.lastActivePresetId,
    });

    return {
      ok: true,
      hasGlobalRule,
      settings,
      importedDomainCount: Object.keys(settings.domainRules).length,
      rejectedDomains,
    };
  }

  function mergeSettings(baseSettings, incomingSettings, options = {}) {
    const base = normalizeSettings(baseSettings);
    const incoming = normalizeSettings(incomingSettings);
    const shouldReplaceGlobal = options.includeGlobal !== false;
    return {
      schemaVersion: SCHEMA_VERSION,
      globalRule: shouldReplaceGlobal ? incoming.globalRule : base.globalRule,
      domainRules: {
        ...base.domainRules,
        ...incoming.domainRules,
      },
      lastActivePresetId: shouldReplaceGlobal
        ? incoming.lastActivePresetId
        : base.lastActivePresetId,
    };
  }

  function getBadgeInfo(resolved) {
    if (!resolved || !resolved.active) {
      return { text: "", color: "#475569" };
    }
    const text = resolved.preset.badge || "FX";
    return {
      text,
      color: resolved.rule.accentColor || "#38bdf8",
    };
  }

  const api = Object.freeze({
    SCHEMA_VERSION,
    STORAGE_KEY,
    SESSION_CSS_KEY,
    FONT_OPTIONS,
    SLIDER_LIMITS,
    DEFAULT_LIGHT_BASE,
    PRESETS,
    getPreset,
    clampNumber,
    normalizeHexColor,
    sanitizeFontFamily,
    resolveFontStack,
    normalizeDomainPattern,
    getHostnameFromUrl,
    isRestrictedUrl,
    createThemeRule,
    normalizeRule,
    createDefaultSettings,
    normalizeSettings,
    hasVisualChanges,
    findMatchingDomainKey,
    resolveThemeForHost,
    getNextPresetId,
    validateImportPayload,
    mergeSettings,
    getBadgeInfo,
  });

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.ThemePresets = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
