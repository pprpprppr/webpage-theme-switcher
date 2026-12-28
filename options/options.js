(function () {
  "use strict";

  const Presets = globalThis.ThemePresets;
  const Storage = globalThis.ThemeStorage;
  const AUTO_APPLY_ORIGINS = ["http://*/*", "https://*/*"];

  const els = {
    storageBadge: document.getElementById("storage-badge"),
    toast: document.getElementById("toast"),
    globalPresetSelect: document.getElementById("global-preset-select"),
    globalPreview: document.getElementById("global-preview"),
    resetGlobalBtn: document.getElementById("reset-global-btn"),
    autoApplyStatus: document.getElementById("auto-apply-status"),
    autoApplyBtn: document.getElementById("auto-apply-btn"),
    ruleCountPill: document.getElementById("rule-count-pill"),
    addRuleForm: document.getElementById("add-rule-form"),
    domainInput: document.getElementById("domain-input"),
    domainPresetSelect: document.getElementById("domain-preset-select"),
    domainFormError: document.getElementById("domain-form-error"),
    filterInput: document.getElementById("filter-input"),
    clearOverridesBtn: document.getElementById("clear-overrides-btn"),
    rulesTbody: document.getElementById("rules-tbody"),
    emptyRules: document.getElementById("empty-rules"),
    exportBtn: document.getElementById("export-btn"),
    importMode: document.getElementById("import-mode"),
    importFile: document.getElementById("import-file"),
    importFeedback: document.getElementById("import-feedback"),
    resetAllBtn: document.getElementById("reset-all-btn"),
  };

  let state = {
    settings: Presets.createDefaultSettings(),
    backend: "sync",
    usedFallback: false,
    autoApplyGranted: false,
    filter: "",
  };

  let toastTimer = null;
  let clearConfirmTimer = null;
  let resetAllConfirmTimer = null;

  function showToast(message, isError = false) {
    els.toast.textContent = message;
    els.toast.className = isError ? "toast error" : "toast";
    els.toast.hidden = false;
    if (toastTimer) {
      clearTimeout(toastTimer);
    }
    toastTimer = setTimeout(() => {
      els.toast.hidden = true;
    }, 3200);
  }

  function populatePresetSelect(selectEl, includeExcludeOption = false) {
    selectEl.textContent = "";
    for (const preset of Presets.PRESETS) {
      const opt = document.createElement("option");
      opt.value = preset.id;
      opt.textContent = preset.name;
      selectEl.appendChild(opt);
    }
    if (includeExcludeOption) {
      const opt = document.createElement("option");
      opt.value = "__exclude__";
      opt.textContent = "Exclude site (disable theming)";
      selectEl.appendChild(opt);
    }
  }

  function formatRuleDetails(rule) {
    if (rule.excluded) {
      return "Site excluded from theming";
    }
    const parts = [];
    const preset = Presets.getPreset(rule.presetId);
    if (
      rule.bgTint !== preset.defaults.bgTint ||
      rule.textColor !== preset.defaults.textColor ||
      rule.accentColor !== preset.defaults.accentColor
    ) {
      parts.push("Custom colors");
    }
    if (
      rule.contrast !== preset.defaults.contrast ||
      rule.brightness !== preset.defaults.brightness ||
      rule.sepia !== preset.defaults.sepia
    ) {
      parts.push(`C ${rule.contrast}% · B ${rule.brightness}% · S ${rule.sepia}%`);
    }
    if (rule.fontFamily) {
      const fontOpt = Presets.FONT_OPTIONS.find((f) => f.id === rule.fontFamily);
      parts.push(fontOpt ? fontOpt.label : rule.fontFamily);
    }
    return parts.length > 0 ? parts.join(" · ") : "Preset defaults";
  }

  function renderStorageBadge() {
    if (state.usedFallback) {
      els.storageBadge.textContent = "Local storage fallback";
      els.storageBadge.className = "pill warn";
    } else if (state.backend === "sync") {
      els.storageBadge.textContent = "Synced (chrome.storage.sync)";
      els.storageBadge.className = "pill ok";
    } else {
      els.storageBadge.textContent = `Storage: ${state.backend}`;
      els.storageBadge.className = "pill";
    }
  }

  function renderAutoApply() {
    if (state.autoApplyGranted) {
      els.autoApplyStatus.textContent = "Auto-apply enabled";
      els.autoApplyStatus.className = "pill ok";
      els.autoApplyBtn.textContent = "Revoke auto-apply permission";
      els.autoApplyBtn.className = "btn btn-secondary";
    } else {
      els.autoApplyStatus.textContent = "Active-tab only";
      els.autoApplyStatus.className = "pill";
      els.autoApplyBtn.textContent = "Enable auto-apply";
      els.autoApplyBtn.className = "btn btn-primary";
    }
  }

  function renderGlobal() {
    const rule = state.settings.globalRule;
    els.globalPresetSelect.value = rule.presetId;

    els.globalPreview.textContent = "";
    const makeDot = (color, label) => {
      const dot = document.createElement("span");
      dot.className = "swatch-dot";
      dot.style.backgroundColor = color;
      dot.title = `${label}: ${color}`;
      return dot;
    };

    const preset = Presets.getPreset(rule.presetId);
    const label = document.createElement("span");
    label.textContent = `${preset.name} — ${formatRuleDetails(rule)}`;

    els.globalPreview.append(
      makeDot(rule.bgTint, "Background"),
      makeDot(rule.textColor, "Text"),
      makeDot(rule.accentColor, "Accent"),
      label
    );
  }

  function renderDomainRules() {
    const entries = Object.entries(state.settings.domainRules).sort(([a], [b]) =>
      a.localeCompare(b)
    );
    const total = entries.length;
    els.ruleCountPill.textContent = `${total} ${total === 1 ? "rule" : "rules"}`;

    const query = state.filter.trim().toLowerCase();
    const filtered = query
      ? entries.filter(([domain]) => domain.includes(query))
      : entries;

    els.rulesTbody.textContent = "";
    els.emptyRules.hidden = filtered.length > 0;
    els.emptyRules.textContent =
      total === 0
        ? "No per-domain overrides saved yet. Use the form above or click the toolbar icon on any website."
        : `No saved domains match "${state.filter}".`;

    for (const [domain, rule] of filtered) {
      const tr = document.createElement("tr");

      const domainTd = document.createElement("td");
      domainTd.className = "domain-cell";
      domainTd.textContent = domain;

      const ruleTd = document.createElement("td");
      const ruleWrap = document.createElement("div");
      ruleWrap.className = "rule-cell";

      if (rule.excluded) {
        const badge = document.createElement("span");
        badge.className = "pill warn";
        badge.textContent = "Excluded";
        ruleWrap.appendChild(badge);
      } else {
        const dot = document.createElement("span");
        dot.className = "swatch-dot";
        dot.style.backgroundColor = rule.bgTint;
        dot.setAttribute("aria-hidden", "true");

        const select = document.createElement("select");
        select.className = "input select-sm";
        select.setAttribute("aria-label", `Theme preset for ${domain}`);
        populatePresetSelect(select, false);
        select.value = rule.presetId;
        select.addEventListener("change", async () => {
          state.settings.domainRules[domain] = Presets.createThemeRule(
            select.value,
            { excluded: false }
          );
          await persistAndNotify(`Updated ${domain} to ${Presets.getPreset(select.value).name}.`);
        });
        ruleWrap.append(dot, select);
      }
      ruleTd.appendChild(ruleWrap);

      const detailsTd = document.createElement("td");
      detailsTd.className = "details-cell";
      detailsTd.textContent = formatRuleDetails(rule);

      const actionsTd = document.createElement("td");
      actionsTd.className = "col-actions";
      const actions = document.createElement("div");
      actions.className = "actions-group";

      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "btn btn-secondary btn-sm";
      toggleBtn.textContent = rule.excluded ? "Include" : "Exclude";
      toggleBtn.addEventListener("click", async () => {
        if (rule.excluded) {
          if (Presets.hasVisualChanges({ ...rule, excluded: false })) {
            state.settings.domainRules[domain] = { ...rule, excluded: false };
          } else {
            delete state.settings.domainRules[domain];
          }
          await persistAndNotify(`Removed exclusion for ${domain}.`);
        } else {
          state.settings.domainRules[domain] = { ...rule, excluded: true };
          await persistAndNotify(`Excluded ${domain}.`);
        }
      });

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "btn btn-danger-outline btn-sm";
      deleteBtn.textContent = "Delete";
      deleteBtn.setAttribute("aria-label", `Delete rule for ${domain}`);
      deleteBtn.addEventListener("click", async () => {
        delete state.settings.domainRules[domain];
        await persistAndNotify(`Deleted rule for ${domain}.`);
      });

      actions.append(toggleBtn, deleteBtn);
      actionsTd.appendChild(actions);

      tr.append(domainTd, ruleTd, detailsTd, actionsTd);
      els.rulesTbody.appendChild(tr);
    }

    els.clearOverridesBtn.disabled = total === 0;
  }

  function renderAll() {
    renderStorageBadge();
    renderAutoApply();
    renderGlobal();
    renderDomainRules();
  }

  async function persistAndNotify(toastMessage) {
    try {
      const result = await Storage.saveSettings(state.settings);
      state.settings = result.settings;
      state.backend = result.backend;
      state.usedFallback = result.usedFallback;
      renderAll();
      chrome.runtime.sendMessage(
        { type: "WTS_APPLY_OPEN_TABS", settings: state.settings },
        () => {
          void chrome.runtime.lastError;
        }
      );
      if (toastMessage) {
        showToast(toastMessage);
      }
    } catch {
      showToast("Failed to save settings.", true);
    }
  }

  function setImportFeedback(text, isError = false) {
    els.importFeedback.textContent = text;
    els.importFeedback.className = isError
      ? "import-feedback error"
      : "import-feedback";
    els.importFeedback.hidden = false;
  }

  async function refreshAutoApplyStatus() {
    try {
      state.autoApplyGranted = await chrome.permissions.contains({
        origins: AUTO_APPLY_ORIGINS,
      });
    } catch {
      state.autoApplyGranted = false;
    }
    renderAutoApply();
  }

  function bindEvents() {
    els.globalPresetSelect.addEventListener("change", async () => {
      const presetId = els.globalPresetSelect.value;
      state.settings.globalRule = Presets.createThemeRule(presetId);
      if (presetId !== "default") {
        state.settings.lastActivePresetId = presetId;
      }
      await persistAndNotify(
        `Global default set to ${Presets.getPreset(presetId).name}.`
      );
    });

    els.resetGlobalBtn.addEventListener("click", async () => {
      state.settings.globalRule = Presets.createThemeRule("default");
      await persistAndNotify("Global theme reset to Default.");
    });

    els.autoApplyBtn.addEventListener("click", async () => {
      try {
        if (state.autoApplyGranted) {
          const removed = await chrome.permissions.remove({
            origins: AUTO_APPLY_ORIGINS,
          });
          if (removed) {
            state.autoApplyGranted = false;
            showToast("Auto-apply host permission revoked.");
          }
        } else {
          const granted = await chrome.permissions.request({
            origins: AUTO_APPLY_ORIGINS,
          });
          state.autoApplyGranted = Boolean(granted);
          if (granted) {
            showToast("Auto-apply enabled for HTTP/HTTPS sites.");
            chrome.runtime.sendMessage(
              { type: "WTS_APPLY_OPEN_TABS", settings: state.settings },
              () => {
                void chrome.runtime.lastError;
              }
            );
          } else {
            showToast("Permission not granted; staying in active-tab mode.");
          }
        }
      } catch {
        showToast("Could not update site permission.", true);
      }
      renderAutoApply();
    });

    els.addRuleForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      els.domainFormError.hidden = true;
      const domain = Presets.normalizeDomainPattern(els.domainInput.value);
      if (!domain) {
        els.domainFormError.textContent =
          "Enter a valid domain such as example.com or *.example.com.";
        els.domainFormError.hidden = false;
        els.domainInput.focus();
        return;
      }

      const choice = els.domainPresetSelect.value;
      if (choice === "__exclude__") {
        state.settings.domainRules[domain] = Presets.createThemeRule("default", {
          excluded: true,
        });
      } else {
        state.settings.domainRules[domain] = Presets.createThemeRule(choice, {
          excluded: false,
        });
      }

      els.domainInput.value = "";
      await persistAndNotify(`Saved rule for ${domain}.`);
    });

    els.filterInput.addEventListener("input", () => {
      state.filter = els.filterInput.value;
      renderDomainRules();
    });

    els.clearOverridesBtn.addEventListener("click", async () => {
      if (!els.clearOverridesBtn.classList.contains("confirming")) {
        els.clearOverridesBtn.classList.add("confirming");
        els.clearOverridesBtn.textContent = "Click again to clear all";
        clearTimeout(clearConfirmTimer);
        clearConfirmTimer = setTimeout(() => {
          els.clearOverridesBtn.classList.remove("confirming");
          els.clearOverridesBtn.textContent = "Clear all overrides";
        }, 4000);
        return;
      }
      clearTimeout(clearConfirmTimer);
      els.clearOverridesBtn.classList.remove("confirming");
      els.clearOverridesBtn.textContent = "Clear all overrides";
      state.settings.domainRules = {};
      await persistAndNotify("All per-domain overrides cleared.");
    });

    els.exportBtn.addEventListener("click", () => {
      const payload = {
        schemaVersion: Presets.SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        settings: state.settings,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "webpage-theme-switcher-config.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("Configuration exported as JSON.");
    });

    els.importFile.addEventListener("change", async () => {
      const file = els.importFile.files && els.importFile.files[0];
      els.importFile.value = "";
      if (!file) {
        return;
      }
      if (file.size > 1024 * 1024) {
        setImportFeedback("Import rejected: file exceeds 1 MB.", true);
        return;
      }
      let text = "";
      try {
        text = await file.text();
      } catch {
        setImportFeedback("Could not read the selected file.", true);
        return;
      }

      const validation = Presets.validateImportPayload(text);
      if (!validation.ok) {
        setImportFeedback(`Import failed: ${validation.error}`, true);
        return;
      }

      const mode = els.importMode.value;
      state.settings =
        mode === "merge"
          ? Presets.mergeSettings(state.settings, validation.settings, {
              includeGlobal: validation.hasGlobalRule,
            })
          : validation.settings;

      await persistAndNotify(
        `Imported ${validation.importedDomainCount} domain rule(s) (${mode}).`
      );
      const skippedNote =
        validation.rejectedDomains.length > 0
          ? ` Skipped invalid entries: ${validation.rejectedDomains.join(", ")}.`
          : "";
      setImportFeedback(
        `Imported ${validation.importedDomainCount} domain rule(s) successfully.${skippedNote}`,
        false
      );
    });

    els.resetAllBtn.addEventListener("click", async () => {
      if (!els.resetAllBtn.dataset.confirming) {
        els.resetAllBtn.dataset.confirming = "1";
        els.resetAllBtn.textContent = "Confirm full reset";
        clearTimeout(resetAllConfirmTimer);
        resetAllConfirmTimer = setTimeout(() => {
          delete els.resetAllBtn.dataset.confirming;
          els.resetAllBtn.textContent = "Reset everything";
        }, 4000);
        return;
      }
      clearTimeout(resetAllConfirmTimer);
      delete els.resetAllBtn.dataset.confirming;
      els.resetAllBtn.textContent = "Reset everything";
      state.settings = Presets.createDefaultSettings();
      await persistAndNotify("All settings reset to defaults.");
    });

    // Keep options page live-synced if popup or shortcuts change settings.
    chrome.storage.onChanged.addListener(async (_changes, areaName) => {
      if (areaName === "sync" || areaName === "local") {
        const loaded = await Storage.loadSettings();
        state.settings = loaded.settings;
        state.backend = loaded.backend;
        state.usedFallback = loaded.usedFallback;
        renderAll();
      }
    });
  }

  async function init() {
    populatePresetSelect(els.globalPresetSelect, false);
    populatePresetSelect(els.domainPresetSelect, true);
    bindEvents();

    const loaded = await Storage.loadSettings();
    state.settings = loaded.settings;
    state.backend = loaded.backend;
    state.usedFallback = loaded.usedFallback;

    await refreshAutoApplyStatus();
    renderAll();
  }

  init().catch(() => {
    showToast("Failed to load extension options.", true);
  });
})();
