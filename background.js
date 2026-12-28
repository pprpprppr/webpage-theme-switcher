"use strict";

importScripts("themes/presets.js", "themes/css-generator.js", "themes/storage.js");

const Presets = globalThis.ThemePresets;
const CssGen = globalThis.ThemeCssGenerator;
const Storage = globalThis.ThemeStorage;

const AUTO_APPLY_ORIGINS = ["http://*/*", "https://*/*"];

// Serialize CSS insert/remove operations per tabId so rapid slider updates never race.
const tabQueues = new Map();

function enqueueForTab(tabId, task) {
  const key = String(tabId);
  const prev = tabQueues.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  tabQueues.set(
    key,
    next.finally(() => {
      if (tabQueues.get(key) === next) {
        tabQueues.delete(key);
      }
    })
  );
  return next;
}

async function updateBadge(tabId, resolved) {
  const badge = Presets.getBadgeInfo(resolved);
  try {
    await chrome.action.setBadgeText({ tabId, text: badge.text });
    if (badge.text) {
      await chrome.action.setBadgeBackgroundColor({ tabId, color: badge.color });
      if (typeof chrome.action.setBadgeTextColor === "function") {
        const textColor =
          CssGen.contrastRatio(badge.color, "#0f172a") >=
          CssGen.contrastRatio(badge.color, "#ffffff")
            ? "#0f172a"
            : "#ffffff";
        await chrome.action.setBadgeTextColor({ tabId, color: textColor });
      }
    }
  } catch {
    // Tab may have closed before badge update completed.
  }
}

async function removeCssSafely(tabId, cssText) {
  if (!cssText) {
    return;
  }
  try {
    await chrome.scripting.removeCSS({
      target: { tabId },
      css: cssText,
      origin: "USER",
    });
  } catch {
    // Expected if the tab navigated, reloaded, or access was revoked.
  }
}

async function applyThemeToTab(tabId, url, settingsOverride, options = {}) {
  if (typeof tabId !== "number" || tabId < 0) {
    return { ok: false, error: "Invalid tab." };
  }

  return enqueueForTab(tabId, async () => {
    const hostname = Presets.getHostnameFromUrl(url);
    if (!hostname) {
      await Storage.clearAppliedCss(tabId);
      await updateBadge(tabId, null);
      return { ok: false, restricted: true, error: "This browser page cannot be themed." };
    }

    const settings = settingsOverride
      ? Presets.normalizeSettings(settingsOverride)
      : (await Storage.loadSettings()).settings;
    const resolved = Presets.resolveThemeForHost(settings, hostname);
    const nextCss = CssGen.generateCss(resolved);

    if (options.clearPrevious) {
      await Storage.clearAppliedCss(tabId);
    }

    const previousCss = options.clearPrevious
      ? ""
      : await Storage.getAppliedCss(tabId);

    if (previousCss === nextCss && !options.forceReinsert) {
      await updateBadge(tabId, resolved);
      return { ok: true, resolved, unchanged: true };
    }

    if (!nextCss) {
      await removeCssSafely(tabId, previousCss);
      await Storage.clearAppliedCss(tabId);
      await updateBadge(tabId, resolved);
      return { ok: true, resolved, applied: false };
    }

    try {
      // Insert new stylesheet before removing the old one to prevent white flashes during slider drags.
      await chrome.scripting.insertCSS({
        target: { tabId },
        css: nextCss,
        origin: "USER",
      });
    } catch (error) {
      return {
        ok: false,
        restricted: false,
        error: error && error.message ? error.message : "Could not inject theme CSS.",
      };
    }

    if (previousCss && previousCss !== nextCss) {
      await removeCssSafely(tabId, previousCss);
    }
    await Storage.setAppliedCss(tabId, nextCss);
    await updateBadge(tabId, resolved);
    return { ok: true, resolved, applied: true };
  });
}

async function applyToAllPermittedTabs(settingsOverride) {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({});
  } catch {
    return;
  }
  const settings = settingsOverride
    ? Presets.normalizeSettings(settingsOverride)
    : (await Storage.loadSettings()).settings;

  await Promise.all(
    tabs
      .filter((tab) => typeof tab.id === "number" && Presets.getHostnameFromUrl(tab.url))
      .map((tab) => applyThemeToTab(tab.id, tab.url, settings).catch(() => {}))
  );
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs && tabs.length > 0 ? tabs[0] : null;
}

async function handleCycleThemeCommand() {
  const tab = await getActiveTab();
  if (!tab || typeof tab.id !== "number") {
    return;
  }
  const hostname = Presets.getHostnameFromUrl(tab.url);
  if (!hostname) {
    return;
  }

  const { settings } = await Storage.loadSettings();
  const resolved = Presets.resolveThemeForHost(settings, hostname);
  const currentPresetId = resolved.excluded ? "default" : resolved.rule.presetId;
  const nextPresetId = Presets.getNextPresetId(currentPresetId);
  const nextRule = Presets.createThemeRule(nextPresetId, { excluded: false });

  const updated = Presets.normalizeSettings(settings);
  if (resolved.hasDomainRule) {
    updated.domainRules[resolved.matchedDomain] = nextRule;
  } else {
    updated.globalRule = nextRule;
  }
  if (nextPresetId !== "default") {
    updated.lastActivePresetId = nextPresetId;
  }

  await Storage.saveSettings(updated);
  await applyThemeToTab(tab.id, tab.url, updated);
}

async function handleToggleThemeCommand() {
  const tab = await getActiveTab();
  if (!tab || typeof tab.id !== "number") {
    return;
  }
  const hostname = Presets.getHostnameFromUrl(tab.url);
  if (!hostname) {
    return;
  }

  const { settings } = await Storage.loadSettings();
  const updated = Presets.normalizeSettings(settings);
  const resolved = Presets.resolveThemeForHost(updated, hostname);

  if (resolved.active) {
    if (resolved.rule.presetId !== "default") {
      updated.lastActivePresetId = resolved.rule.presetId;
    }
    if (resolved.hasDomainRule) {
      updated.domainRules[resolved.matchedDomain] = {
        ...resolved.rule,
        excluded: true,
      };
    } else {
      updated.domainRules[hostname] = Presets.createThemeRule(
        resolved.rule.presetId,
        { ...resolved.rule, excluded: true }
      );
    }
  } else if (resolved.excluded) {
    // Re-enable the previously excluded site cleanly.
    const existing = updated.domainRules[resolved.matchedDomain];
    if (existing && Presets.hasVisualChanges({ ...existing, excluded: false })) {
      updated.domainRules[resolved.matchedDomain] = {
        ...existing,
        excluded: false,
      };
    } else {
      delete updated.domainRules[resolved.matchedDomain];
      if (!Presets.hasVisualChanges(updated.globalRule)) {
        updated.domainRules[hostname] = Presets.createThemeRule(
          updated.lastActivePresetId || "dark-slate"
        );
      }
    }
  } else {
    // Neither active nor excluded: enable last active preset for this site.
    const targetPresetId = updated.lastActivePresetId || "dark-slate";
    if (resolved.hasDomainRule) {
      updated.domainRules[resolved.matchedDomain] =
        Presets.createThemeRule(targetPresetId);
    } else {
      updated.domainRules[hostname] = Presets.createThemeRule(targetPresetId);
    }
  }

  await Storage.saveSettings(updated);
  await applyThemeToTab(tab.id, tab.url, updated);
}

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details && details.reason === "install") {
    const { settings } = await Storage.loadSettings();
    await Storage.saveSettings(settings);
  }
});

chrome.commands.onCommand.addListener((command) => {
  if (command === "cycle-theme") {
    handleCycleThemeCommand().catch(() => {});
  } else if (command === "toggle-theme") {
    handleToggleThemeCommand().catch(() => {});
  }
});

// Auto-apply only runs on tabs where the extension has host permission (e.g. user opted in).
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!tab || !tab.url) {
    return;
  }
  if (
    changeInfo.status === "loading" ||
    changeInfo.status === "complete" ||
    typeof changeInfo.url === "string"
  ) {
    const clearPrevious = changeInfo.status === "loading";
    applyThemeToTab(tabId, tab.url, undefined, { clearPrevious }).catch(() => {});
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  Storage.clearAppliedCss(tabId).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== "object") {
    return false;
  }

  if (message.type === "WTS_APPLY_TAB") {
    applyThemeToTab(message.tabId, message.url, message.settings, message.options || {})
      .then((result) => sendResponse(result))
      .catch((error) =>
        sendResponse({
          ok: false,
          error: error && error.message ? error.message : "Failed to apply theme.",
        })
      );
    return true;
  }

  if (message.type === "WTS_APPLY_OPEN_TABS") {
    applyToAllPermittedTabs(message.settings)
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === "WTS_GET_AUTO_APPLY_STATUS") {
    chrome.permissions
      .contains({ origins: AUTO_APPLY_ORIGINS })
      .then((granted) => sendResponse({ granted: Boolean(granted) }))
      .catch(() => sendResponse({ granted: false }));
    return true;
  }

  return false;
});
