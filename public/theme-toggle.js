(function () {
  const storageKey = 'jp_theme';
  const root = document.documentElement;
  const systemPreference = window.matchMedia('(prefers-color-scheme: dark)');

  function getStoredTheme() {
    try {
      const theme = localStorage.getItem(storageKey);
      return theme === 'light' || theme === 'dark' ? theme : null;
    } catch {
      return null;
    }
  }

  function applyTheme(theme) {
    root.dataset.theme = theme;
    root.style.colorScheme = theme;

    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    metaThemeColor?.setAttribute('content', theme === 'dark' ? '#090b10' : '#f8fafc');

    const toggle = document.getElementById('theme-toggle');
    if (toggle) {
      const isDark = theme === 'dark';
      toggle.setAttribute('aria-checked', String(isDark));
      toggle.setAttribute('aria-label', `Switch to ${isDark ? 'light' : 'dark'} mode`);
      toggle.title = `Switch to ${isDark ? 'light' : 'dark'} mode`;
    }
  }

  // Apply synchronously before first paint to prevent theme flash.
  applyTheme(getStoredTheme() || (systemPreference.matches ? 'dark' : 'light'));

  document.addEventListener('DOMContentLoaded', function () {
    applyTheme(root.dataset.theme);

    requestAnimationFrame(function () {
      root.classList.add('theme-ready');
    });

    document.getElementById('theme-toggle')?.addEventListener('click', function () {
      const theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
      applyTheme(theme);
      try {
        localStorage.setItem(storageKey, theme);
      } catch {
        // The selected theme still applies for this page when storage is unavailable.
      }
    });
  });

  systemPreference.addEventListener('change', function (event) {
    if (!getStoredTheme()) applyTheme(event.matches ? 'dark' : 'light');
  });
})();
