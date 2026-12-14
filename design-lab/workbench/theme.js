"use strict";
const workspaceTheme = (() => {
  const key = "agent-alliance.workbench.theme";
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const valid = value => value === "light" || value === "dark";
  let choice;
  try { choice = localStorage.getItem(key); } catch {}

  function apply() {
    const theme = valid(choice) ? choice : system.matches ? "dark" : "light";
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#191b1d" : "#f6f7f8";
    document.querySelectorAll("[data-theme-choice]").forEach(button =>
      button.setAttribute("aria-pressed", String(button.dataset.themeChoice === theme)));
  }
  apply();
  system.addEventListener("change", apply);
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) {
      choice = event.newValue;
      apply();
    }
  });
  return {
    set(value) {
      if (!valid(value)) return;
      choice = value;
      try { localStorage.setItem(key, value); } catch {}
      apply();
    },
    control() {
      const icons = {
        light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
        dark: '<path d="M20.9 13a9 9 0 0 1-10-10 9 9 0 1 0 10 10Z"/>'
      };
      return '<div class="theme-switch" role="group" aria-label="界面主题">' +
        [["light","浅色"],["dark","深色"]].map(([theme,name]) =>
          '<button type="button" data-theme-choice="' + theme + '" data-act="theme:' + theme +
          '" title="' + name + '主题" aria-label="' + name + '主题" aria-pressed="' +
          (document.documentElement.dataset.theme === theme) + '"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
          icons[theme] + '</svg><span>' + name + '</span></button>').join("") + '</div>';
    }
  };
})();
