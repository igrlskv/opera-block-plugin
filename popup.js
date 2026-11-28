import {
  findMatchingSite,
  getSites,
  hostnameFromUrl,
  normalizeDomain,
  normalizeSiteList,
  pluralSites,
  saveSites,
  siteMatchesHost
} from "./lib.js";

const els = {
  unavailable: document.getElementById("unavailable"),
  site: document.getElementById("site"),
  favicon: document.getElementById("favicon"),
  hostname: document.getElementById("hostname"),
  status: document.getElementById("site-status"),
  toggle: document.getElementById("toggle"),
  addForm: document.getElementById("add-form"),
  addInput: document.getElementById("add-input"),
  addError: document.getElementById("add-error"),
  count: document.getElementById("count"),
  toast: document.getElementById("toast"),
  settings: document.getElementById("open-options"),
  settingsFooter: document.getElementById("open-options-2")
};

let sites = [];
let currentHostname = null;
let toggleBusy = false;
let toastTimer = 0;

async function load() {
  sites = await getSites();

  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0] || null;
  currentHostname = hostnameFromUrl(tab?.url || "");

  updateFavicon(tab);
  render();
}

function updateFavicon(tab) {
  const iconUrl =
    tab && typeof tab.favIconUrl === "string" && /^(https?:|data:)/.test(tab.favIconUrl)
      ? tab.favIconUrl
      : "";

  if (iconUrl) {
    els.favicon.src = iconUrl;
    els.favicon.hidden = false;
  } else {
    els.favicon.removeAttribute("src");
    els.favicon.hidden = true;
  }
}

function render() {
  els.count.textContent = `${sites.length} ${pluralSites(sites.length)} в списке`;

  if (!currentHostname) {
    els.unavailable.hidden = false;
    els.site.hidden = true;
    return;
  }

  els.unavailable.hidden = true;
  els.site.hidden = false;
  els.hostname.textContent = currentHostname;

  const match = findMatchingSite(sites, currentHostname, { includeDisabled: true });
  const blocked = Boolean(match && match.enabled);

  els.status.className = "status";

  if (blocked) {
    els.status.textContent =
      match.domain === currentHostname
        ? "Заблокирован"
        : `Заблокирован правилом ${match.domain}`;
    els.status.classList.add("pill", "danger");
    els.toggle.textContent = "Разблокировать сайт";
    els.toggle.className = "btn success";
  } else if (match) {
    els.status.textContent = "Есть в списке, но блокировка выключена";
    els.status.classList.add("pill", "muted");
    els.toggle.textContent = "Включить блокировку";
    els.toggle.className = "btn primary";
  } else {
    els.status.textContent = "Не заблокирован";
    els.status.classList.add("pill", "ok");
    els.toggle.textContent = "Заблокировать сайт";
    els.toggle.className = "btn danger";
  }

  els.toggle.disabled = false;
}

async function toggleCurrentSite() {
  if (!currentHostname || toggleBusy) return;

  toggleBusy = true;
  els.toggle.disabled = true;

  try {
    sites = await getSites();
    const match = findMatchingSite(sites, currentHostname, { includeDisabled: true });

    if (match && match.enabled) {
      sites = sites.filter((site) => !siteMatchesHost(site.domain, currentHostname));
      await saveSites(sites);
      toast(`Разблокировано: ${match.domain}`);
    } else if (match) {
      sites = sites.map((site) =>
        site.domain === match.domain ? { ...site, enabled: true } : site
      );
      await saveSites(sites);
      toast(`Включена блокировка: ${match.domain}`);
    } else {
      const domain = normalizeDomain(currentHostname);
      if (!domain) return;

      sites = [{ domain, enabled: true, createdAt: Date.now() }, ...sites];
      await saveSites(sites);
      toast(`Заблокировано: ${domain}`);
    }
  } catch (error) {
    console.error("Site Blocker: не удалось изменить список", error);
    toast("Не удалось изменить список");
  } finally {
    toggleBusy = false;
    render();
  }
}

function showError(text) {
  els.addError.textContent = text;
  els.addError.hidden = false;
}

function toast(text) {
  els.toast.textContent = text;
  els.toast.hidden = false;
  els.toast.classList.add("visible");

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.remove("visible");
    setTimeout(() => {
      els.toast.hidden = true;
    }, 180);
  }, 1800);
}

els.toggle.addEventListener("click", () => {
  void toggleCurrentSite();
});

els.addForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void (async () => {
    els.addError.hidden = true;

    const domain = normalizeDomain(els.addInput.value);
    if (!domain) {
      showError("Введите корректный домен, например example.com");
      return;
    }

    sites = await getSites();
    if (sites.some((site) => site.domain === domain)) {
      showError(`Домен ${domain} уже в списке`);
      return;
    }

    sites = [{ domain, enabled: true, createdAt: Date.now() }, ...sites];
    await saveSites(sites);

    els.addInput.value = "";
    render();
    toast(`Добавлено: ${domain}`);
  })();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || !changes.sites) return;

  sites = normalizeSiteList(changes.sites.newValue);
  render();
});

for (const button of [els.settings, els.settingsFooter]) {
  button.addEventListener("click", () => {
    void chrome.runtime.openOptionsPage();
    window.close();
  });
}

els.favicon.addEventListener("error", () => {
  els.favicon.hidden = true;
});

void load().catch((error) => {
  console.error("Site Blocker: не удалось загрузить popup", error);
});
