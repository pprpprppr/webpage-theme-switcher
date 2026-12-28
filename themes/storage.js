(function (root) {
  "use strict";

  const Presets =
    typeof module !== "undefined" && module.exports && !root.ThemePresets
      ? require("./presets.js")
      : root.ThemePresets;

  function getChromeApi(customChrome) {
    if (customChrome) {
      return customChrome;
    }
    return typeof chrome !== "undefined" ? chrome : null;
  }

  function storageGet(area, key) {
    return new Promise((resolve, reject) => {
      try {
        area.get(key, (result) => {
          const err =
            typeof chrome !== "undefined" &&
            chrome.runtime &&
            chrome.runtime.lastError;
          if (err) {
            reject(new Error(err.message || "Storage get failed"));
            return;
          }
          resolve(result || {});
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  function storageSet(area, payload) {
    return new Promise((resolve, reject) => {
      try {
        area.set(payload, () => {
          const err =
            typeof chrome !== "undefined" &&
            chrome.runtime &&
            chrome.runtime.lastError;
          if (err) {
            reject(new Error(err.message || "Storage set failed"));
            return;
          }
          resolve();
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  const STORAGE_META_SUFFIX = "__updatedAt";

  function unwrapStoredValue(container, key) {
    if (!container || container[key] === undefined) {
      return null;
    }
    const raw = container[key];
    const tsKey = key + STORAGE_META_SUFFIX;
    const updatedAt =
      typeof container[tsKey] === "number" && Number.isFinite(container[tsKey])
        ? container[tsKey]
        : 0;
    return { raw, updatedAt };
  }

  async function loadSettings(customChrome) {
    const api = getChromeApi(customChrome);
    if (!api || !api.storage) {
      return {
        settings: Presets.createDefaultSettings(),
        backend: "memory",
        usedFallback: false,
      };
    }

    const keys = [Presets.STORAGE_KEY, Presets.STORAGE_KEY + STORAGE_META_SUFFIX];
    let syncEntry = null;
    let localEntry = null;
    let syncFailed = false;

    if (api.storage.sync) {
      try {
        const syncData = await storageGet(api.storage.sync, keys);
        syncEntry = unwrapStoredValue(syncData, Presets.STORAGE_KEY);
      } catch {
        syncFailed = true;
      }
    } else {
      syncFailed = true;
    }

    if (api.storage.local) {
      try {
        const localData = await storageGet(api.storage.local, keys);
        localEntry = unwrapStoredValue(localData, Presets.STORAGE_KEY);
      } catch {
        // Ignore local read failure if sync succeeded.
      }
    }

    // Prefer the newer copy if a prior sync.set failed and wrote only to local.
    if (localEntry && (!syncEntry || localEntry.updatedAt > syncEntry.updatedAt)) {
      return {
        settings: Presets.normalizeSettings(localEntry.raw),
        backend: "local",
        usedFallback: true,
      };
    }

    if (syncEntry) {
      return {
        settings: Presets.normalizeSettings(syncEntry.raw),
        backend: "sync",
        usedFallback: false,
      };
    }

    return {
      settings: Presets.createDefaultSettings(),
      backend: syncFailed ? "local" : "sync",
      usedFallback: syncFailed,
    };
  }

  async function saveSettings(rawSettings, customChrome) {
    const normalized = Presets.normalizeSettings(rawSettings);
    const api = getChromeApi(customChrome);
    if (!api || !api.storage) {
      return {
        settings: normalized,
        backend: "memory",
        usedFallback: false,
      };
    }

    const payload = {
      [Presets.STORAGE_KEY]: normalized,
      [Presets.STORAGE_KEY + STORAGE_META_SUFFIX]: Date.now(),
    };

    if (api.storage.sync) {
      try {
        await storageSet(api.storage.sync, payload);
        // Mirror to local best-effort so fallback reads stay fresh if sync later drops.
        if (api.storage.local) {
          storageSet(api.storage.local, payload).catch(() => {});
        }
        return {
          settings: normalized,
          backend: "sync",
          usedFallback: false,
        };
      } catch {
        // Fall back to local storage (e.g. quota exceeded or sync disabled).
      }
    }

    if (api.storage.local) {
      await storageSet(api.storage.local, payload);
      return {
        settings: normalized,
        backend: "local",
        usedFallback: true,
      };
    }

    return {
      settings: normalized,
      backend: "memory",
      usedFallback: true,
    };
  }

  // Persist last injected CSS string per tabId in session storage so removeCSS stays
  // accurate even after MV3 service worker restarts.
  const memoryCssMap = new Map();

  async function getAppliedCss(tabId, customChrome) {
    const key = String(tabId);
    const api = getChromeApi(customChrome);
    if (api && api.storage && api.storage.session) {
      try {
        const data = await storageGet(api.storage.session, Presets.SESSION_CSS_KEY);
        const mapObj = data[Presets.SESSION_CSS_KEY];
        if (mapObj && typeof mapObj === "object") {
          const css = typeof mapObj[key] === "string" ? mapObj[key] : "";
          if (css) {
            memoryCssMap.set(key, css);
          } else {
            memoryCssMap.delete(key);
          }
          return css;
        }
      } catch {
        // Use in-memory fallback.
      }
    }
    return memoryCssMap.get(key) || "";
  }

  async function setAppliedCss(tabId, cssText, customChrome) {
    const key = String(tabId);
    if (cssText) {
      memoryCssMap.set(key, cssText);
    } else {
      memoryCssMap.delete(key);
    }

    const api = getChromeApi(customChrome);
    if (api && api.storage && api.storage.session) {
      try {
        const data = await storageGet(api.storage.session, Presets.SESSION_CSS_KEY);
        const mapObj =
          data[Presets.SESSION_CSS_KEY] &&
          typeof data[Presets.SESSION_CSS_KEY] === "object"
            ? { ...data[Presets.SESSION_CSS_KEY] }
            : {};
        if (cssText) {
          mapObj[key] = cssText;
        } else {
          delete mapObj[key];
        }
        await storageSet(api.storage.session, { [Presets.SESSION_CSS_KEY]: mapObj });
      } catch {
        // Keep in-memory state.
      }
    }
  }

  async function clearAppliedCss(tabId, customChrome) {
    await setAppliedCss(tabId, "", customChrome);
  }

  const api = Object.freeze({
    loadSettings,
    saveSettings,
    getAppliedCss,
    setAppliedCss,
    clearAppliedCss,
  });

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.ThemeStorage = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
