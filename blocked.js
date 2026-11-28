import {
  findMatchingSite,
  getSites,
  safeHttpUrl,
  saveSites,
  siteMatchesHost
} from "./lib.js";

const params = new URLSearchParams(window.location.search);
const requestedUrl = safeHttpUrl(params.get("url"));
const requestedDomain = params.get("domain") || "";

const domainEl = document.getElementById("domain");
const hintEl = document.getElementById("hint");
const unblockBtn = document.getElementById("unblock");
const backBtn = document.getElementById("back");

let hostname = "";
if (requestedUrl) {
  try {
    hostname = new URL(requestedUrl).hostname;
  } catch {
    hostname = "";
  }
}

domainEl.textContent = hostname || requestedDomain || "Неизвестный сайт";

async function findBlockingSite() {
  if (!hostname) return null;

  const sites = await getSites();
  return findMatchingSite(sites, hostname, { includeDisabled: true });
}

async function renderHint() {
  if (!hostname && !requestedDomain) {
    hintEl.textContent = "Страница открыта без параметров блокировки.";
    return;
  }

  const site = await findBlockingSite();

  if (site) {
    hintEl.textContent =
      site.domain === hostname
        ? `Домен ${site.domain} добавлен в список блокировки.`
        : `Домен ${hostname} заблокирован правилом для ${site.domain}.`;
  } else {
    hintEl.textContent = "Этот сайт заблокирован расширением Site Blocker.";
  }
}

unblockBtn.addEventListener("click", () => {
  void (async () => {
    unblockBtn.disabled = true;

    try {
      const site = await findBlockingSite();

      if (site) {
        const sites = await getSites();
        await saveSites(sites.filter((item) => !siteMatchesHost(item.domain, hostname)));
      }

      if (requestedUrl) {
        window.location.replace(requestedUrl);
      } else {
        hintEl.textContent = "Сайт разблокирован. Можно вернуться к работе.";
        unblockBtn.hidden = true;
      }
    } catch (error) {
      console.error("Site Blocker: не удалось разблокировать сайт", error);
      unblockBtn.disabled = false;
    }
  })();
});

backBtn.addEventListener("click", () => {
  if (window.history.length > 1) {
    window.history.back();
    return;
  }

  void (async () => {
    try {
      const tab = await chrome.tabs.getCurrent();
      if (tab && tab.id != null) {
        await chrome.tabs.remove(tab.id);
        return;
      }
    } catch {
      // Ниже — резервный вариант.
    }
    window.close();
  })();
});

if (!requestedUrl) {
  unblockBtn.hidden = true;
}

void renderHint().catch((error) => {
  console.error("Site Blocker: не удалось определить правило блокировки", error);
});
