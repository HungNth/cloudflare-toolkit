import "@fontsource-variable/inter";
import "./styles.css";

const THEME_STORAGE_KEY = "toolkit-site-theme";
const VALID_THEMES = new Set(["system", "dark", "light"]);
const THEME_ICON_PATHS = {
  system: "M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm8 13v4m-4 0h8",
  dark: "M20.9 13.35A9 9 0 0 1 10.65 3.1 9 9 0 1 0 20.9 13.35Z",
  light: "M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
};

function readStoredTheme() {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return VALID_THEMES.has(value) ? value : "system";
  } catch {
    return "system";
  }
}

function saveStoredTheme(preference) {
  try {
    if (preference === "system") {
      localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      localStorage.setItem(THEME_STORAGE_KEY, preference);
    }
  } catch {}
}

function setupThemeMenu() {
  const container = document.querySelector(".theme-control");
  const trigger = document.querySelector("#theme-trigger");
  const triggerIcon = document.querySelector("#theme-trigger-icon");
  const menu = document.querySelector("#theme-menu");
  const items = [...document.querySelectorAll("[data-theme-option]")];
  if (!container || !trigger || !triggerIcon || !menu || items.length === 0) return;

  let current = readStoredTheme();

  function applyTheme(preference, { persist }) {
    current = VALID_THEMES.has(preference) ? preference : "system";
    if (current === "system") {
      delete document.documentElement.dataset.theme;
    } else {
      document.documentElement.dataset.theme = current;
    }
    triggerIcon.setAttribute("d", THEME_ICON_PATHS[current]);
    for (const item of items) {
      item.setAttribute("aria-checked", String(item.dataset.themeOption === current));
    }
    if (persist) {
      saveStoredTheme(current);
    }
  }

  function isOpen() {
    return !menu.hidden;
  }

  function openMenu(focusTarget = "active") {
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    if (focusTarget === "last") {
      items[items.length - 1].focus();
      return;
    }
    const activeItem = items.find((item) => item.dataset.themeOption === current) ?? items[0];
    activeItem.focus();
  }

  function closeMenu({ restoreFocus = false } = {}) {
    if (!isOpen()) return;
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (restoreFocus) {
      trigger.focus();
    }
  }

  applyTheme(current, { persist: false });

  trigger.addEventListener("click", () => {
    if (isOpen()) {
      closeMenu();
    } else {
      openMenu("active");
    }
  });

  trigger.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      openMenu("active");
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      openMenu("last");
    }
  });

  for (const [index, item] of items.entries()) {
    item.addEventListener("click", () => {
      applyTheme(item.dataset.themeOption, { persist: true });
      closeMenu({ restoreFocus: true });
    });

    item.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        items[(index + 1) % items.length].focus();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        items[(index - 1 + items.length) % items.length].focus();
      } else if (event.key === "Home") {
        event.preventDefault();
        items[0].focus();
      } else if (event.key === "End") {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (event.key === "Escape") {
        event.preventDefault();
        closeMenu({ restoreFocus: true });
      } else if (event.key === "Tab") {
        closeMenu();
      }
    });
  }

  document.addEventListener("pointerdown", (event) => {
    if (isOpen() && !container.contains(event.target)) {
      closeMenu();
    }
  });

  container.addEventListener("focusout", (event) => {
    if (isOpen() && !container.contains(event.relatedTarget)) {
      closeMenu();
    }
  });
}

setupThemeMenu();
