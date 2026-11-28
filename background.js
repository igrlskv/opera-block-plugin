import {
  ALL_RESOURCE_TYPES,
  STORAGE_KEY,
  findMatchingSite,
  getSites,
  hostnameFromUrl,
  normalizeSiteList,
  setSites
} from "./lib.js";

/* ------------------------- Правила блокировки ------------------------- */

let rebuildChain = Promise.resolve();

function scheduleRebuild() {
  rebuildChain = rebuildChain.then(rebuildRules).catch((error) => {
    console.error("Site Blocker: не удалось обновить правила блокировки", error);
  });
  return rebuildChain;
}

async function rebuildRules() {
  const sites = await getSites();

  const rules = sites
    .filter((site) => site.enabled)
    .map((site, index) => ({
      id: index + 1,
      priority: 1,
      action: { type: "block" },
      condition: {
        requestDomains: [site.domain],
        resourceTypes: ALL_RESOURCE_TYPES
      }
    }));

  const existing = await chrome.declarativeNetRequest.getDynamicRules();

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existing.map((rule) => rule.id),
    addRules: rules
  });
}

async function ensureStorage() {
  const data = await chrome.storage.local.get({ [STORAGE_KEY]: null });

  if (data[STORAGE_KEY] === null) {
    await setSites([]);
    return;
  }

  const normalized = normalizeSiteList(data[STORAGE_KEY]);
  if (JSON.stringify(normalized) !== JSON.stringify(data[STORAGE_KEY])) {
    await setSites(normalized);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void (async () => {
    await ensureStorage();
    await scheduleRebuild();
  })();
});

chrome.runtime.onStartup.addListener(() => {
  void scheduleRebuild();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes[STORAGE_KEY]) {
    void scheduleRebuild();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== "sites-updated") return false;

  scheduleRebuild()
    .then(() => sendResponse({ ok: true }))
    .catch(() => sendResponse({ ok: false }));

  return true;
});

/* --------------------- Своя страница вместо ошибки --------------------- */

// Защита от двойного редиректа, когда срабатывают и onBeforeNavigate,
// и onErrorOccurred для одного и того же перехода.
const redirectMemory = new Map();

function wasRecentlyRedirected(tabId, url) {
  const key = `${tabId}|${url}`;
  const now = Date.now();
  const last = redirectMemory.get(key);

  redirectMemory.set(key, now);
  if (redirectMemory.size > 200) {
    for (const [entry, timestamp] of redirectMemory) {
      if (now - timestamp > 10_000) redirectMemory.delete(entry);
    }
  }

  return typeof last === "number" && now - last < 2_000;
}

async function showBlockedPage(tabId, url, domain) {
  if (tabId == null || tabId < 0) return;
  if (wasRecentlyRedirected(tabId, url)) return;

  const target = new URL(chrome.runtime.getURL("blocked.html"));
  target.searchParams.set("url", url);
  if (domain) target.searchParams.set("domain", domain);

  try {
    await chrome.tabs.update(tabId, { url: target.toString() });
  } catch (error) {
    console.debug("Site Blocker: не удалось открыть страницу блокировки", error);
  }
}

async function handleBlockedNavigation(tabId, url) {
  const hostname = hostnameFromUrl(url);
  if (!hostname) return;

  const sites = await getSites();
  const site = findMatchingSite(sites, hostname);
  if (!site) return;

  await showBlockedPage(tabId, url, site.domain);
}

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  if (details.frameId !== 0) return;
  void handleBlockedNavigation(details.tabId, details.url);
});

chrome.webNavigation.onErrorOccurred.addListener((details) => {
  if (details.frameId !== 0) return;
  if (details.error !== "net::ERR_BLOCKED_BY_CLIENT") return;
  void handleBlockedNavigation(details.tabId, details.url);
});
