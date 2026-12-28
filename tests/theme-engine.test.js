"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const Presets = require("../themes/presets.js");
const CssGen = require("../themes/css-generator.js");
const Storage = require("../themes/storage.js");

const ROOT = path.resolve(__dirname, "..");

describe("manifest & repository structure", () => {
  it("uses Manifest V3 with minimal required permissions and no broad install-time host permissions", () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8")
    );
    assert.equal(manifest.manifest_version, 3);
    assert.deepEqual([...manifest.permissions].sort(), [
      "activeTab",
      "scripting",
      "storage",
    ]);
    assert.equal(manifest.host_permissions, undefined);
    assert.ok(Array.isArray(manifest.optional_host_permissions));
    assert.ok(manifest.commands["cycle-theme"]);
    assert.ok(manifest.commands["toggle-theme"]);
    assert.equal(manifest.background.service_worker, "background.js");
    assert.equal(manifest.action.default_popup, "popup/popup.html");
    assert.equal(manifest.options_page, "options/options.html");
  });

  it("references existing files for icons, popup, options, and background script", () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8")
    );
    const pathsToCheck = [
      manifest.background.service_worker,
      manifest.action.default_popup,
      manifest.options_page,
      ...Object.values(manifest.icons),
      ...Object.values(manifest.action.default_icon),
    ];
    for (const rel of pathsToCheck) {
      assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing file: ${rel}`);
    }
  });
});

describe("presets & sanitization", () => {
  it("includes the five required built-in presets", () => {
    const names = Presets.PRESETS.map((p) => p.name);
    assert.deepEqual(names, [
      "Default",
      "Dark Slate",
      "Sepia Reader",
      "High Contrast",
      "Solarized",
    ]);
  });

  it("cycles presets cleanly and wraps around", () => {
    assert.equal(Presets.getNextPresetId("default"), "dark-slate");
    assert.equal(Presets.getNextPresetId("dark-slate"), "sepia-reader");
    assert.equal(Presets.getNextPresetId("solarized"), "default");
  });

  it("normalizes hex colors and rejects invalid values", () => {
    assert.equal(Presets.normalizeHexColor("#ABC", "#000000"), "#aabbcc");
    assert.equal(Presets.normalizeHexColor("  #0F172A ", "#000000"), "#0f172a");
    assert.equal(Presets.normalizeHexColor("javascript:alert(1)", "#123456"), "#123456");
    assert.equal(Presets.normalizeHexColor("red", "#123456"), "#123456");
  });

  it("sanitizes font-family strings to prevent CSS injection", () => {
    assert.equal(Presets.sanitizeFontFamily("editorial-serif"), "editorial-serif");
    assert.equal(
      Presets.sanitizeFontFamily('Georgia; } body { background: red !important; }'),
      ""
    );
    assert.equal(Presets.sanitizeFontFamily(""), "");
    assert.equal(
      Presets.resolveFontStack("monospace"),
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
    );
  });

  it("clamps slider values within configured bounds", () => {
    const rule = Presets.createThemeRule("dark-slate", {
      contrast: 999,
      brightness: 10,
      sepia: -5,
    });
    assert.equal(rule.contrast, 180);
    assert.equal(rule.brightness, 50);
    assert.equal(rule.sepia, 0);
  });
});

describe("domain normalization & restricted URL detection", () => {
  it("normalizes domains, URLs, ports, and wildcards", () => {
    assert.equal(Presets.normalizeDomainPattern("EXAMPLE.COM."), "example.com");
    assert.equal(
      Presets.normalizeDomainPattern("https://Sub.Example.com:8443/path?a=1"),
      "sub.example.com"
    );
    assert.equal(
      Presets.normalizeDomainPattern("*.Docs.Example.com"),
      "*.docs.example.com"
    );
    assert.equal(Presets.normalizeDomainPattern("not a domain!"), null);
    assert.equal(Presets.normalizeDomainPattern(""), null);
  });

  it("flags restricted browser and Web Store URLs", () => {
    assert.equal(Presets.getHostnameFromUrl("https://en.wikipedia.org/wiki/CSS"), "en.wikipedia.org");
    assert.equal(Presets.getHostnameFromUrl("http://localhost:3000/app"), "localhost");
    assert.equal(Presets.getHostnameFromUrl("chrome://extensions"), null);
    assert.equal(Presets.getHostnameFromUrl("about:blank"), null);
    assert.equal(Presets.getHostnameFromUrl("edge://settings"), null);
    assert.equal(Presets.getHostnameFromUrl("file:///tmp/page.html"), null);
    assert.equal(Presets.isRestrictedUrl("https://chromewebstore.google.com/detail/abc"), true);
    assert.equal(Presets.isRestrictedUrl("https://chrome.google.com/webstore/detail/abc"), true);
  });
});

describe("rule resolution precedence", () => {
  it("prefers exact domain over wildcard over global", () => {
    const settings = Presets.normalizeSettings({
      globalRule: Presets.createThemeRule("dark-slate"),
      domainRules: {
        "*.example.com": Presets.createThemeRule("sepia-reader"),
        "app.example.com": Presets.createThemeRule("high-contrast"),
      },
    });

    const exact = Presets.resolveThemeForHost(settings, "app.example.com");
    assert.equal(exact.source, "domain");
    assert.equal(exact.matchedDomain, "app.example.com");
    assert.equal(exact.preset.id, "high-contrast");
    assert.equal(exact.active, true);

    const wildcard = Presets.resolveThemeForHost(settings, "docs.example.com");
    assert.equal(wildcard.source, "domain");
    assert.equal(wildcard.matchedDomain, "*.example.com");
    assert.equal(wildcard.preset.id, "sepia-reader");

    const global = Presets.resolveThemeForHost(settings, "other.org");
    assert.equal(global.source, "global");
    assert.equal(global.matchedDomain, null);
    assert.equal(global.preset.id, "dark-slate");
  });

  it("disables theming when a domain rule is excluded even if global is active", () => {
    const settings = Presets.normalizeSettings({
      globalRule: Presets.createThemeRule("solarized"),
      domainRules: {
        "mail.example.com": Presets.createThemeRule("default", { excluded: true }),
      },
    });

    const resolved = Presets.resolveThemeForHost(settings, "mail.example.com");
    assert.equal(resolved.excluded, true);
    assert.equal(resolved.active, false);
    assert.equal(CssGen.generateCss(resolved), "");
  });
});

describe("color math & CSS generation", () => {
  it("ensures every non-default built-in preset meets WCAG AA contrast (>= 4.5:1)", () => {
    for (const preset of Presets.PRESETS) {
      if (preset.id === "default") {
        continue;
      }
      const palette = CssGen.derivePalette(Presets.createThemeRule(preset.id));
      assert.ok(
        palette.contrastRatio >= 4.5,
        `${preset.name} contrast ratio ${palette.contrastRatio.toFixed(2)} < 4.5`
      );
    }
  });

  it("applies sepia, brightness, and contrast mathematically", () => {
    const warmWhite = CssGen.adjustColor("#ffffff", { sepia: 100 });
    assert.notEqual(warmWhite, "#ffffff");
    const rgbWarm = CssGen.hexToRgb(warmWhite);
    assert.ok(rgbWarm.r >= rgbWarm.g && rgbWarm.g >= rgbWarm.b);

    const dimmed = CssGen.adjustColor("#c8c8c8", { brightness: 50 });
    assert.equal(dimmed, "#646464");

    const higherContrast = CssGen.adjustColor("#a0a0a0", { contrast: 150 });
    assert.ok(CssGen.hexToRgb(higherContrast).r > 0xa0);
  });

  it("returns empty CSS for Default rule with no customizations", () => {
    assert.equal(CssGen.generateCss(Presets.createThemeRule("default")), "");
  });

  it("emits scoped CSS variables and media protection rules for active presets", () => {
    const css = CssGen.generateCss(
      Presets.createThemeRule("dark-slate", { fontFamily: "editorial-serif" })
    );
    assert.match(css, /--wts-bg:\s*#0f172a;/);
    assert.match(css, /color-scheme:\s*dark\s*!important;/);
    assert.match(css, /img,\s*\nvideo,\s*\npicture,\s*\ncanvas,/);
    assert.match(css, /svg,/);
    assert.match(css, /filter:\s*none\s*!important;/);
    assert.match(css, /font-family:\s*Georgia/);
  });

  it("emits only font-family rules when Default has a font override only", () => {
    const css = CssGen.generateCss(
      Presets.createThemeRule("default", { fontFamily: "monospace" })
    );
    assert.doesNotMatch(css, /--wts-bg:/);
    assert.match(css, /font-family:\s*ui-monospace/);
  });

  it("emits adjusted palette rules when Default has slider changes (e.g. sepia)", () => {
    const css = CssGen.generateCss(
      Presets.createThemeRule("default", { sepia: 40 })
    );
    assert.match(css, /--wts-bg:/);
    assert.doesNotMatch(css, /--wts-bg:\s*#ffffff;/);
  });
});

describe("JSON import validation & merge behavior", () => {
  it("rejects malformed JSON and missing keys", () => {
    assert.equal(Presets.validateImportPayload("{broken").ok, false);
    assert.equal(Presets.validateImportPayload("{}").ok, false);
    assert.equal(Presets.validateImportPayload('{"domainRules": []}').ok, false);
  });

  it("validates exported shape and tracks rejected domain entries", () => {
    const payload = JSON.stringify({
      schemaVersion: 1,
      settings: {
        domainRules: {
          "Good.Example.com": { presetId: "solarized" },
          "bad domain !!": { presetId: "dark-slate" },
        },
      },
    });
    const result = Presets.validateImportPayload(payload);
    assert.equal(result.ok, true);
    assert.equal(result.hasGlobalRule, false);
    assert.equal(result.importedDomainCount, 1);
    assert.deepEqual(result.rejectedDomains, ["bad domain !!"]);
    assert.equal(result.settings.domainRules["good.example.com"].presetId, "solarized");
  });

  it("preserves existing globalRule when merging a domain-only import", () => {
    const base = Presets.normalizeSettings({
      globalRule: Presets.createThemeRule("dark-slate"),
      domainRules: { "a.com": Presets.createThemeRule("sepia-reader") },
    });
    const validated = Presets.validateImportPayload(
      JSON.stringify({
        domainRules: { "b.com": { presetId: "high-contrast" } },
      })
    );
    const merged = Presets.mergeSettings(base, validated.settings, {
      includeGlobal: validated.hasGlobalRule,
    });
    assert.equal(merged.globalRule.presetId, "dark-slate");
    assert.equal(merged.domainRules["a.com"].presetId, "sepia-reader");
    assert.equal(merged.domainRules["b.com"].presetId, "high-contrast");
  });
});

describe("storage wrapper fallback & session CSS tracking", () => {
  function createFakeArea(shouldFailSet = false, shouldFailGet = false) {
    const store = new Map();
    return {
      store,
      get(keys, cb) {
        if (shouldFailGet) {
          throw new Error("sync disabled");
        }
        const result = {};
        const list = Array.isArray(keys) ? keys : [keys];
        for (const k of list) {
          if (store.has(k)) {
            result[k] = structuredClone(store.get(k));
          }
        }
        cb(result);
      },
      set(items, cb) {
        if (shouldFailSet) {
          throw new Error("quota exceeded");
        }
        for (const [k, v] of Object.entries(items)) {
          store.set(k, structuredClone(v));
        }
        cb();
      },
    };
  }

  it("falls back to local storage on sync failure and prefers newer local copy", async () => {
    const syncArea = createFakeArea(false, false);
    const localArea = createFakeArea(false, false);
    const sessionArea = createFakeArea(false, false);

    // First write succeeds in sync.
    const chromeOk = {
      storage: { sync: syncArea, local: localArea, session: sessionArea },
    };
    const first = Presets.normalizeSettings({
      globalRule: Presets.createThemeRule("dark-slate"),
    });
    const save1 = await Storage.saveSettings(first, chromeOk);
    assert.equal(save1.backend, "sync");
    assert.equal(save1.usedFallback, false);

    // Make sync fail on set while retaining stale older entry.
    await new Promise((r) => setTimeout(r, 5));
    const syncFailSet = {
      store: syncArea.store,
      get: syncArea.get.bind(syncArea),
      set() {
        throw new Error("QUOTA_BYTES_PER_ITEM exceeded");
      },
    };
    const chromeFallback = {
      storage: { sync: syncFailSet, local: localArea, session: sessionArea },
    };
    const newer = Presets.normalizeSettings({
      globalRule: Presets.createThemeRule("solarized"),
    });
    const save2 = await Storage.saveSettings(newer, chromeFallback);
    assert.equal(save2.backend, "local");
    assert.equal(save2.usedFallback, true);

    const loaded = await Storage.loadSettings(chromeFallback);
    assert.equal(loaded.backend, "local");
    assert.equal(loaded.usedFallback, true);
    assert.equal(loaded.settings.globalRule.presetId, "solarized");
  });

  it("tracks and clears applied CSS per tab in session storage", async () => {
    const sessionArea = createFakeArea();
    const fakeChrome = { storage: { session: sessionArea } };
    await Storage.setAppliedCss(42, ":root { color: red; }", fakeChrome);
    assert.equal(await Storage.getAppliedCss(42, fakeChrome), ":root { color: red; }");
    await Storage.clearAppliedCss(42, fakeChrome);
    assert.equal(await Storage.getAppliedCss(42, fakeChrome), "");
  });
});
