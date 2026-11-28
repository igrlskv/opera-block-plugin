import {
  getSites,
  normalizeDomain,
  normalizeSiteList,
  pluralSites,
  saveSites
} from "./lib.js";

const els = {
  addForm: document.getElementById("add-form"),
  addInput: document.getElementById("add-input"),
  addError: document.getElementById("add-error"),
  search: document.getElementById("search"),
  list: document.getElementById("site-list"),
  empty: document.getElementById("empty"),
  count: document.getElementById("count"),
  export: document.getElementById("export"),
  import: document.getElementById("import"),
  file: document.getElementById("file"),
  clear: document.getElementById("clear"),
  toast: document.getElementById("toast")
};

let sites = [];
let query = "";
let toastTimer = 0;

async function load() {
  sites = await getSites();
  render();
}

function render() {
  const visible = sites.filter((site) => !query || site.domain.includes(query));

  els.count.textContent = `${sites.length} ${pluralSites(sites.length)}`;
  els.list.replaceChildren();

  if (!visible.length) {
    els.empty.hidden = false;
    els.empty.textContent = sites.length
      ? "Ничего не найдено"
      : "Список пуст. Добавьте первый сайт выше.";
  } else {
    els.empty.hidden = true;
  }

  for (const site of visible) {
    els.list.append(createRow(site));
  }
}

function createRow(site) {
  const row = document.createElement("li");
  row.className = "site-row" + (site.enabled ? "" : " disabled");

  const main = document.createElement("div");
  main.className = "site-main";

  const domain = document.createElement("div");
  domain.className = "site-domain";
  domain.textContent = site.domain;

  const meta = document.createElement("div");
  meta.className = "site-meta";

  const date = new Date(site.createdAt);
  const dateText = Number.isNaN(date.getTime())
    ? "дата неизвестна"
    : `добавлен ${date.toLocaleDateString("ru-RU")}`;
  meta.textContent = `${dateText} · включает поддомены`;

  main.append(domain, meta);

  const controls = document.createElement("div");
  controls.className = "site-controls";

  const switchLabel = document.createElement("label");
  switchLabel.className = "switch";
  switchLabel.title = site.enabled ? "Блокировка включена" : "Блокировка выключена";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = site.enabled;
  checkbox.setAttribute("aria-label", `Блокировка ${site.domain}`);
  checkbox.addEventListener("change", () => {
    void setEnabled(site.domain, checkbox.checked);
  });

  const slider = document.createElement("span");
  switchLabel.append(checkbox, slider);

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "icon-btn danger";
  remove.title = "Удалить";
  remove.setAttribute("aria-label", `Удалить ${site.domain}`);
  remove.textContent = "✕";
  remove.addEventListener("click", () => {
    void removeSite(site.domain);
  });

  controls.append(switchLabel, remove);
  row.append(main, controls);

  return row;
}

async function setEnabled(domain, enabled) {
  sites = (await getSites()).map((site) =>
    site.domain === domain ? { ...site, enabled } : site
  );
  await saveSites(sites);
  render();
  toast(enabled ? `Блокировка включена: ${domain}` : `Блокировка выключена: ${domain}`);
}

async function removeSite(domain) {
  sites = (await getSites()).filter((site) => site.domain !== domain);
  await saveSites(sites);
  render();
  toast(`Удалено: ${domain}`);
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
  }, 2000);
}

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

els.search.addEventListener("input", () => {
  query = els.search.value.trim().toLowerCase();
  render();
});

els.export.addEventListener("click", () => {
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    sites: sites.map(({ domain, enabled, createdAt }) => ({ domain, enabled, createdAt }))
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = "site-blocker-sites.json";
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);

  toast("Файл со списком сохранён");
});

els.import.addEventListener("click", () => {
  els.file.click();
});

els.file.addEventListener("change", () => {
  void (async () => {
    const file = els.file.files && els.file.files[0];
    els.file.value = "";
    if (!file) return;

    try {
      const data = JSON.parse(await file.text());
      const incoming = Array.isArray(data)
        ? data
        : Array.isArray(data?.sites)
          ? data.sites
          : null;

      if (!incoming) throw new Error("Неверный формат файла");

      const normalized = normalizeSiteList(incoming);
      const current = await getSites();
      const existing = new Set(current.map((site) => site.domain));
      const added = normalized.filter((site) => !existing.has(site.domain));

      if (added.length) {
        sites = [...current, ...added];
        await saveSites(sites);
      } else {
        sites = current;
      }

      render();
      toast(added.length ? `Импортировано: ${added.length}` : "Новых сайтов нет");
    } catch {
      toast("Не удалось прочитать файл");
    }
  })();
});

els.clear.addEventListener("click", () => {
  void (async () => {
    if (!sites.length) return;
    if (!confirm("Удалить все сайты из списка?")) return;

    await saveSites([]);
    sites = [];
    render();
    toast("Список очищен");
  })();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || !changes.sites) return;

  sites = normalizeSiteList(changes.sites.newValue);
  render();
});

void load().catch((error) => {
  console.error("Site Blocker: не удалось загрузить настройки", error);
});
