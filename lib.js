// Общие функции для service worker и страниц расширения.

export const STORAGE_KEY = "sites";

// Без явного resourceTypes DNR не блокирует main_frame,
// поэтому перечисляем все типы ресурсов.
export const ALL_RESOURCE_TYPES = [
  "main_frame",
  "sub_frame",
  "stylesheet",
  "script",
  "image",
  "font",
  "object",
  "xmlhttprequest",
  "ping",
  "csp_report",
  "media",
  "websocket",
  "webtransport",
  "webbundle",
  "other"
];

const HOST_LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/**
 * Приводит ввод пользователя к домену: убирает схему, путь, порт, www
 * и завершающую точку. Возвращает null, если это не похоже на домен.
 */
export function normalizeDomain(input) {
  if (typeof input !== "string") return null;

  let value = input.trim().toLowerCase();
  if (!value || /\s/.test(value)) return null;

  if (value.startsWith("//")) value = "http:" + value;
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(value)) value = "http://" + value;

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;

  let host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("www.")) host = host.slice(4);

  return isValidHostname(host) ? host : null;
}

function isValidHostname(host) {
  if (!host || host.length > 253) return false;
  if (host === "localhost") return true;
  if (host.includes(":") || host.startsWith("[")) return false;

  const labels = host.split(".");
  if (labels.length < 2) return false;
  return labels.every((label) => HOST_LABEL.test(label));
}

/** Возвращает hostname для http(s)-URL или null. */
export function hostnameFromUrl(url) {
  if (typeof url !== "string") return null;

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.hostname.toLowerCase().replace(/\.$/, "") || null;
  } catch {
    return null;
  }
}

/** Пропускает только http(s)-URL, остальное — null. */
export function safeHttpUrl(url) {
  if (typeof url !== "string") return null;

  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/** Совпадает ли хост с доменом или его поддоменом. */
export function siteMatchesHost(domain, hostname) {
  if (!domain || !hostname) return false;

  const host = hostname.toLowerCase().replace(/\.$/, "");
  return host === domain || host.endsWith("." + domain);
}

/** Ищет сайт из списка, который блокирует данный хост. */
export function findMatchingSite(sites, hostname, { includeDisabled = false } = {}) {
  return (
    sites.find(
      (site) => (includeDisabled || site.enabled) && siteMatchesHost(site.domain, hostname)
    ) || null
  );
}

/** Приводит произвольный список к валидному виду и убирает дубликаты. */
export function normalizeSiteList(raw) {
  const map = new Map();
  const list = Array.isArray(raw) ? raw : [];

  for (const item of list) {
    const candidate = typeof item === "string" ? { domain: item } : item;
    if (!candidate || typeof candidate !== "object") continue;

    const domain = normalizeDomain(candidate.domain);
    if (!domain || map.has(domain)) continue;

    map.set(domain, {
      domain,
      enabled: candidate.enabled !== false,
      createdAt: Number.isFinite(candidate.createdAt) ? candidate.createdAt : Date.now()
    });
  }

  return [...map.values()];
}

export async function getSites() {
  const data = await chrome.storage.local.get({ [STORAGE_KEY]: [] });
  return normalizeSiteList(data[STORAGE_KEY]);
}

export async function setSites(sites) {
  await chrome.storage.local.set({ [STORAGE_KEY]: normalizeSiteList(sites) });
}

/**
 * Сохраняет список и дожидается, пока service worker пересоберёт правила DNR.
 * Нужно, чтобы после «Разблокировать» сайт открывался сразу, а не снова упирался
 * в ещё не обновлённое правило.
 */
export async function saveSites(sites) {
  await setSites(sites);

  try {
    await chrome.runtime.sendMessage({ type: "sites-updated" });
  } catch (error) {
    console.debug("Site Blocker: не удалось дождаться обновления правил", error);
  }
}

/** Русская форма слова «сайт» для числа. */
export function pluralSites(count) {
  const n = Math.abs(count) % 100;
  const n1 = n % 10;

  if (n > 10 && n < 20) return "сайтов";
  if (n1 === 1) return "сайт";
  if (n1 >= 2 && n1 <= 4) return "сайта";
  return "сайтов";
}
