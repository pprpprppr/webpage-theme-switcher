(function () {
  "use strict";

  const Presets = globalThis.ThemePresets;
  const CssGen = globalThis.ThemeCssGenerator;
  const Storage = globalThis.ThemeStorage;

  const els = {
    hostname: document.getElementById("hostname-display"),
    restrictedBanner: document.getElementById("restricted-banner"),
    scopeSite: document.getElementById("scope-site"),
    scopeGlobal: document.getElementById("scope-global"),
    ruleStateBadge: document.getElementById("rule-state-badge"),
    excludeRow: document.getElementById("exclude-row"),
    excludeToggle: document.getElementById("exclude-toggle"),
    presetGrid: document.getElementById("preset-grid"),
    contrastBadge: document.getElementById("contrast-badge"),
    controlsCard: document.querySelector(".controls-card"),
    bgTint: document.getElementById("bg-tint"),
    bgTintHex: document.getElementById("bg-tint-hex"),
    textColor: document.getElementById("text-color"),
    textColorHex: document.getElementById("text-color-hex"),
    accentColor: document.getElementById("accent-color"),
    accentColorHex: document.getElementById("accent-color-hex"),
    contrastSlider: document.getElementById("contrast-slider"),
    contrastValue: document.getElementById("contrast-value"),
    brightnessSlider: document.getElementById("brightness-slider"),
    brightnessValue: document.getElementById("brightness-value"),
    sepiaSlider: document.getElementById("sepia-slider"),
    sepiaValue: document.getElementById("sepia-value"),
    fontSelect: document.getElementById("font-select"),
    resetBtn: document.getElementById("reset-btn"),
    optionsBtn: document.getElementById("options-btn"),
    openOptionsIcon: document.getElementById("open-options-icon"),
    statusMsg: document.getElementById("status-msg"),
  };

  let state = {
    settings: Presets.createDefaultSettings(),
    activeTab: null,
    hostname: null,
    scope: "site", // "site" | "global"
    usedFallback: false,
  };

  let saveTimer = null;
  let statusTimer = null;
  let pendingDirty = false;

  function showStatus(text, durationMs = 2000) {
    els.statusMsg.textContent = text;
    if (statusTimer) {
      clearTimeout(statusTimer);
    }
    statusTimer = setTimeout(() => {
      els.statusMsg.textContent = "";
    }, durationMs);
  }

  function getCurrentRuleForEditing() {
    if (state.scope === "global" || !state.hostname) {
      return state.settings.globalRule;
    }
    const matched = Presets.findMatchingDomainKey(
      state.settings.domainRules,
      state.hostname
    );
    if (matched) {
      return state.settings.domainRules[matched];
    }
    return state.settings.globalRule;
  }

  function getMatchedSiteKey() {
    if (!state.hostname) {
      return null;
    }
    return Presets.findMatchingDomainKey(state.settings.domainRules, state.hostname);
  }

  function buildPresetButtons() {
    els.presetGrid.textContent = "";
    for (const preset of Presets.PRESETS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "preset-btn";
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", "false");
      btn.dataset.presetId = preset.id;
      btn.title = preset.description;

      const swatch = document.createElement("span");
      swatch.className = "swatch";
      swatch.style.backgroundColor = preset.defaults.bgTint;
      swatch.style.color = preset.defaults.textColor;
      swatch.setAttribute("aria-hidden", "true");

      const letter = document.createElement("span");
      letter.textContent = "Aa";

      const dot = document.createElement("span");
      dot.className = "swatch-dot";
      dot.style.backgroundColor = preset.defaults.accentColor;

      swatch.append(letter, dot);

      const label = document.createElement("span");
      label.className = "preset-name";
      label.textContent = preset.name;

      btn.append(swatch, label);
      btn.addEventListener("click", () => handlePresetSelect(preset.id));
      els.presetGrid.appendChild(btn);
    }
  }

  function buildFontOptions() {
    els.fontSelect.textContent = "";
    for (const opt of Presets.FONT_OPTIONS) {
      const optionEl = document.createElement("option");
      optionEl.value = opt.id;
      optionEl.textContent = opt.label;
      els.fontSelect.appendChild(optionEl);
    }
  }

  function updateContrastBadge(rule) {
    if (rule.excluded || !Presets.hasVisualChanges(rule)) {
      els.contrastBadge.textContent = "Original page";
      els.contrastBadge.className = "contrast-badge";
      return;
    }
    const palette = CssGen.derivePalette(rule);
    const ratio = palette.contrastRatio;
    const rounded = ratio.toFixed(1);
    if (ratio >= 7) {
      els.contrastBadge.textContent = `${rounded}:1 AAA`;
      els.contrastBadge.className = "contrast-badge good";
    } else if (ratio >= 4.5) {
      els.contrastBadge.textContent = `${rounded}:1 AA`;
      els.contrastBadge.className = "contrast-badge good";
    } else {
      els.contrastBadge.textContent = `${rounded}:1 Low`;
      els.contrastBadge.className = "contrast-badge low";
    }
  }

  function render() {
    const hasSite = Boolean(state.hostname);
    els.hostname.textContent = hasSite ? state.hostname : "Restricted page";
    els.restrictedBanner.hidden = hasSite;

    els.scopeSite.disabled = !hasSite;
    els.scopeSite.setAttribute("aria-selected", String(state.scope === "site"));
    els.scopeGlobal.setAttribute("aria-selected", String(state.scope === "global"));

    const matchedKey = getMatchedSiteKey();
    const rule = getCurrentRuleForEditing();
    const siteExcluded = Boolean(
      state.scope === "site" &&
        matchedKey &&
        state.settings.domainRules[matchedKey].excluded
    );

    if (state.scope === "global") {
      els.ruleStateBadge.textContent = "Global default";
      els.ruleStateBadge.className = "state-badge";
    } else if (siteExcluded) {
      els.ruleStateBadge.textContent = "Excluded";
      els.ruleStateBadge.className = "state-badge excluded";
    } else if (matchedKey) {
      els.ruleStateBadge.textContent =
        matchedKey === state.hostname ? "Site rule" : matchedKey;
      els.ruleStateBadge.className = "state-badge override";
    } else {
      els.ruleStateBadge.textContent = "Using global";
      els.ruleStateBadge.className = "state-badge";
    }

    const disableExclude = !hasSite || state.scope !== "site";
    els.excludeToggle.disabled = disableExclude;
    els.excludeToggle.checked = siteExcluded;
    els.excludeRow.classList.toggle("disabled", disableExclude);

    const disableControls = siteExcluded;
    const presetButtons = els.presetGrid.querySelectorAll(".preset-btn");
    presetButtons.forEach((btn) => {
      btn.setAttribute(
        "aria-checked",
        String(!siteExcluded && btn.dataset.presetId === rule.presetId)
      );
      btn.disabled = disableControls;
    });

    els.controlsCard.classList.toggle("is-disabled", disableControls);
    const controlEls = [
      els.bgTint,
      els.textColor,
      els.accentColor,
      els.contrastSlider,
      els.brightnessSlider,
      els.sepiaSlider,
      els.fontSelect,
    ];
    for (const control of controlEls) {
      control.disabled = disableControls;
    }

    els.bgTint.value = rule.bgTint;
    els.bgTintHex.textContent = rule.bgTint;
    els.textColor.value = rule.textColor;
    els.textColorHex.textContent = rule.textColor;
    els.accentColor.value = rule.accentColor;
    els.accentColorHex.textContent = rule.accentColor;

    els.contrastSlider.value = String(rule.contrast);
    els.contrastValue.textContent = `${rule.contrast}%`;
    els.brightnessSlider.value = String(rule.brightness);
    els.brightnessValue.textContent = `${rule.brightness}%`;
    els.sepiaSlider.value = String(rule.sepia);
    els.sepiaValue.textContent = `${rule.sepia}%`;
    els.fontSelect.value = rule.fontFamily || "";

    if (state.scope === "site" && matchedKey) {
      els.resetBtn.textContent = "Clear site rule";
    } else {
      els.resetBtn.textContent = "Reset to Default";
    }

    updateContrastBadge(rule);
  }

  function applyRuleToSettings(nextRule) {
    const normalizedRule = Presets.normalizeRule(nextRule);
    if (state.scope === "global" || !state.hostname) {
      normalizedRule.excluded = false;
      state.settings.globalRule = normalizedRule;
    } else {
      state.settings.domainRules[state.hostname] = normalizedRule;
    }
    if (!normalizedRule.excluded && normalizedRule.presetId !== "default") {
      state.settings.lastActivePresetId = normalizedRule.presetId;
    }
  }

  function sendApplyMessage() {
    if (!state.activeTab || !state.hostname) {
      return;
    }
    chrome.runtime.sendMessage(
      {
        type: "WTS_APPLY_TAB",
        tabId: state.activeTab.id,
        url: state.activeTab.url,
        settings: state.settings,
      },
      (response) => {
        if (chrome.runtime.lastError) {
          return;
        }
        if (response && !response.ok && !response.restricted) {
          showStatus(response.error || "Could not update tab", 2800);
        }
      }
    );
  }

  async function flushSave() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (!pendingDirty) {
      return;
    }
    pendingDirty = false;
    try {
      const result = await Storage.saveSettings(state.settings);
      state.settings = result.settings;
      if (result.usedFallback && !state.usedFallback) {
        state.usedFallback = true;
        showStatus("Saved locally (sync unavailable)", 2600);
      }
    } catch {
      showStatus("Failed to save settings", 2600);
    }
  }

  function scheduleSave(immediate = false) {
    pendingDirty = true;
    if (immediate) {
      flushSave();
      return;
    }
    if (saveTimer) {
      clearTimeout(saveTimer);
    }
    saveTimer = setTimeout(() => {
      flushSave();
    }, 180);
  }

  function handlePresetSelect(presetId) {
    const nextRule = Presets.createThemeRule(presetId, { excluded: false });
    applyRuleToSettings(nextRule);
    render();
    sendApplyMessage();
    scheduleSave(true);
    const preset = Presets.getPreset(presetId);
    showStatus(`Applied ${preset.name}`);
  }

  function handleExcludeToggle() {
    if (!state.hostname || state.scope !== "site") {
      return;
    }
    const excluded = els.excludeToggle.checked;
    const matched = getMatchedSiteKey();
    if (excluded) {
      const ruleToExclude = matched
        ? { ...state.settings.domainRules[matched], excluded: true }
        : Presets.createThemeRule("default", { excluded: true });
      state.settings.domainRules[matched || state.hostname] =
        Presets.normalizeRule(ruleToExclude);
      showStatus("Site excluded");
    } else {
      if (matched) {
        const existing = state.settings.domainRules[matched];
        if (Presets.hasVisualChanges({ ...existing, excluded: false })) {
          state.settings.domainRules[matched] = { ...existing, excluded: false };
        } else {
          delete state.settings.domainRules[matched];
        }
      }
      showStatus("Exclusion removed");
    }
    render();
    sendApplyMessage();
    scheduleSave(true);
  }

  function handleFieldChange(patch, immediateSave = false) {
    const current = getCurrentRuleForEditing();
    applyRuleToSettings({
      ...current,
      ...patch,
      excluded: false,
    });
    render();
    sendApplyMessage();
    scheduleSave(immediateSave);
  }

  function handleReset() {
    if (state.scope === "site" && state.hostname) {
      const matched = getMatchedSiteKey();
      if (matched) {
        delete state.settings.domainRules[matched];
        showStatus("Cleared site rule");
      } else {
        state.settings.domainRules[state.hostname] =
          Presets.createThemeRule("default");
        showStatus("Reset site to Default");
      }
    } else {
      state.settings.globalRule = Presets.createThemeRule("default");
      showStatus("Reset global to Default");
    }
    render();
    sendApplyMessage();
    scheduleSave(true);
  }

  function bindEvents() {
    els.scopeSite.addEventListener("click", () => {
      if (!state.hostname) {
        return;
      }
      state.scope = "site";
      render();
    });

    els.scopeGlobal.addEventListener("click", () => {
      state.scope = "global";
      render();
    });

    els.excludeToggle.addEventListener("change", handleExcludeToggle);

    els.bgTint.addEventListener("input", () =>
      handleFieldChange({ bgTint: els.bgTint.value }, false)
    );
    els.bgTint.addEventListener("change", () =>
      handleFieldChange({ bgTint: els.bgTint.value }, true)
    );

    els.textColor.addEventListener("input", () =>
      handleFieldChange({ textColor: els.textColor.value }, false)
    );
    els.textColor.addEventListener("change", () =>
      handleFieldChange({ textColor: els.textColor.value }, true)
    );

    els.accentColor.addEventListener("input", () =>
      handleFieldChange({ accentColor: els.accentColor.value }, false)
    );
    els.accentColor.addEventListener("change", () =>
      handleFieldChange({ accentColor: els.accentColor.value }, true)
    );

    els.contrastSlider.addEventListener("input", () =>
      handleFieldChange({ contrast: Number(els.contrastSlider.value) }, false)
    );
    els.contrastSlider.addEventListener("change", () =>
      handleFieldChange({ contrast: Number(els.contrastSlider.value) }, true)
    );

    els.brightnessSlider.addEventListener("input", () =>
      handleFieldChange({ brightness: Number(els.brightnessSlider.value) }, false)
    );
    els.brightnessSlider.addEventListener("change", () =>
      handleFieldChange({ brightness: Number(els.brightnessSlider.value) }, true)
    );

    els.sepiaSlider.addEventListener("input", () =>
      handleFieldChange({ sepia: Number(els.sepiaSlider.value) }, false)
    );
    els.sepiaSlider.addEventListener("change", () =>
      handleFieldChange({ sepia: Number(els.sepiaSlider.value) }, true)
    );

    els.fontSelect.addEventListener("change", () =>
      handleFieldChange({ fontFamily: els.fontSelect.value }, true)
    );

    els.resetBtn.addEventListener("click", handleReset);

    const openOptions = () => {
      flushSave().finally(() => {
        chrome.runtime.openOptionsPage();
      });
    };
    els.optionsBtn.addEventListener("click", openOptions);
    els.openOptionsIcon.addEventListener("click", openOptions);

    // Flush any debounced slider changes if popup closes abruptly.
    window.addEventListener("pagehide", () => {
      if (pendingDirty) {
        flushSave();
      }
    });
  }

  async function init() {
    buildPresetButtons();
    buildFontOptions();
    bindEvents();

    const [{ settings, usedFallback }, tabs] = await Promise.all([
      Storage.loadSettings(),
      chrome.tabs.query({ active: true, currentWindow: true }),
    ]);

    state.settings = settings;
    state.usedFallback = usedFallback;
    state.activeTab = tabs && tabs.length > 0 ? tabs[0] : null;
    state.hostname = state.activeTab
      ? Presets.getHostnameFromUrl(state.activeTab.url)
      : null;
    state.scope = state.hostname ? "site" : "global";

    render();

    if (usedFallback) {
      showStatus("Using local storage fallback", 2600);
    }
  }

  init().catch(() => {
    showStatus("Failed to load extension state", 3000);
  });
})();
