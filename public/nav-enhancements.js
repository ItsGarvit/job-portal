(function () {
  const nav = document.getElementById('nav');
  const navActions = document.getElementById('nav-actions');
  const menuToggle = document.getElementById('mobile-nav-toggle');
  const backdrop = document.getElementById('nav-backdrop');
  const searchTrigger = document.getElementById('nav-search');
  const app = document.getElementById('app');
  const listingStateKey = 'jp_listing_filters';
  const restoreFiltersKey = 'jp_restore_filters';
  const focusSearchKey = 'jp_focus_search';

  const icons = {
    browse: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7.5h16M7 4v3.5M17 4v3.5M5.5 11h5v4.5h-5zM14 11h4.5M14 14.5h4.5M5.5 19h13"/></svg>',
    saved: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 4.5h11v16l-5.5-3.4-5.5 3.4z"/></svg>',
    applications: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5h-2a2 2 0 0 0-2 2v12h16V7a2 2 0 0 0-2-2h-2M9 5V3.5h6V5M9 5h6v3H9zM4 12h16"/></svg>',
    dashboard: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></svg>',
    post: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  };

  function escapeText(value) {
    const el = document.createElement('span');
    el.textContent = value;
    return el.innerHTML;
  }

  function safeSessionGet(key) {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function safeSessionSet(key, value) {
    try {
      sessionStorage.setItem(key, value);
    } catch {
      // Navigation remains functional when session storage is unavailable.
    }
  }

  function safeSessionRemove(key) {
    try {
      sessionStorage.removeItem(key);
    } catch {
      // Nothing to clear when session storage is unavailable.
    }
  }

  function decorateLink(link) {
    const href = link.getAttribute('href');
    const route = {
      '#/': 'browse',
      '#/saved': 'saved',
      '#/applications': 'applications',
      '#/dashboard': 'dashboard',
      '#/post': 'post',
    }[href];

    if (!route) return;
    link.classList.add(`nav-link--${route}`);
    if (!link.querySelector('svg')) link.insertAdjacentHTML('afterbegin', icons[route]);
  }

  function profileMenu(profileLink, userLabel, logoutButton) {
    const details = document.createElement('details');
    details.className = 'profile-menu';

    const name = userLabel?.textContent?.trim() || 'Account';
    const role = userLabel?.dataset?.userRole || '';
    const email = userLabel?.dataset?.userEmail || '';
    const initials = name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase() || 'U';

    const summary = document.createElement('summary');
    summary.innerHTML = `<span class="profile-avatar" aria-hidden="true">${escapeText(initials)}</span><span class="profile-name">${escapeText(name)}</span>${role ? `<span class="role-pill">${escapeText(role)}</span>` : ''}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 10 4 4 4-4"/></svg>`;
    details.append(summary);

    const menu = document.createElement('div');
    menu.className = 'profile-menu__panel';

    const header = document.createElement('div');
    header.className = 'profile-menu__header';
    header.innerHTML = `<strong>${escapeText(name)}</strong>${email ? `<span>${escapeText(email)}</span>` : ''}`;
    menu.append(header);

    if (profileLink) menu.append(profileLink);
    if (logoutButton) menu.append(logoutButton);
    details.append(menu);
    return details;
  }

  function enhanceNav() {
    const oldDynamic = navActions.querySelector('.nav-dynamic');
    oldDynamic?.remove();

    const dynamic = document.createElement('div');
    dynamic.className = 'nav-dynamic';

    const links = [...nav.querySelectorAll(':scope > a')];
    links.forEach(decorateLink);

    const byHref = (href) => links.find((link) => link.getAttribute('href') === href);
    const profileLink = byHref('#/profile');
    const userLabel = nav.querySelector(':scope > .meta');
    const logoutButton = nav.querySelector(':scope > #logout');

    ['#/login', '#/register', '#/dashboard', '#/post'].forEach((href) => {
      const link = byHref(href);
      if (!link) return;
      if (href === '#/register' || href === '#/post') link.classList.add('nav-cta');
      dynamic.append(link);
    });

    if (profileLink || userLabel || logoutButton) {
      dynamic.append(profileMenu(profileLink, userLabel, logoutButton));
    }

    navActions.append(dynamic);
    updateActiveLink();
  }

  function updateActiveLink() {
    const page = (location.hash || '#/').split('/')[1];
    document.querySelectorAll('.top a[href^="#/"]').forEach((link) => {
      const href = link.getAttribute('href');
      const active =
        (href === '#/' && (!page || page === 'job')) ||
        (href === '#/dashboard' && ['dashboard', 'edit', 'applicants'].includes(page)) ||
        (href === '#/post' && page === 'post') ||
        href === `#/${page}`;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  function setDrawer(open) {
    document.body.classList.toggle('nav-open', open);
    menuToggle.setAttribute('aria-expanded', String(open));
    menuToggle.setAttribute('aria-label', `${open ? 'Close' : 'Open'} navigation`);
  }

  function closeProfileMenu() {
    document.querySelectorAll('.profile-menu[open]').forEach((menu) => menu.removeAttribute('open'));
  }

  function focusSearch() {
    const field = document.querySelector('#f input[name="q"]');
    if (field) {
      field.scrollIntoView({ behavior: 'smooth', block: 'center' });
      field.focus();
      safeSessionRemove(focusSearchKey);
      setDrawer(false);
      return;
    }
    safeSessionSet(focusSearchKey, 'true');
    location.hash = '#/';
    setDrawer(false);
  }

  function breadcrumbData() {
    const page = (location.hash || '#/').split('/')[1];
    const labels = {
      job: 'Job details',
      saved: 'Saved jobs',
      applications: 'My applications',
      profile: 'My profile',
      dashboard: 'Dashboard',
      post: 'Post a job',
      edit: 'Edit job',
      applicants: 'Applicants',
    };
    return labels[page] ? { page, label: labels[page] } : null;
  }

  function addBreadcrumbs() {
    if (!app.firstElementChild || app.querySelector(':scope > .breadcrumbs')) return;
    const current = breadcrumbData();
    if (!current) return;

    const crumbs = document.createElement('nav');
    crumbs.className = 'breadcrumbs';
    crumbs.setAttribute('aria-label', 'Breadcrumb');
    crumbs.innerHTML = `<a href="#/" data-restore-listing><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 7-5 5 5 5"/></svg>Browse jobs</a><span aria-hidden="true">/</span><span aria-current="page">${current.label}</span>`;
    app.prepend(crumbs);
  }

  function restoreListingState() {
    const form = document.getElementById('f');
    if (!form) return;

    if (safeSessionGet(focusSearchKey)) focusSearch();
    if (!safeSessionGet(restoreFiltersKey)) return;

    safeSessionRemove(restoreFiltersKey);
    const stored = safeSessionGet(listingStateKey);
    if (!stored) return;

    try {
      const values = JSON.parse(stored);
      Object.entries(values).forEach(([name, value]) => {
        if (form.elements[name]) form.elements[name].value = value;
      });
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    } catch {
      // Ignore invalid session state and show the default listing.
    }
  }

  // enhanceNav() moves links out of #nav, which is itself a change the observer would see. Every run (including
  // the first one below) therefore happens with the observer disconnected; otherwise the move triggers a second
  // run that throws away the links it just relocated (visitors lost their Log in / Sign up buttons).
  function runEnhanceNav() {
    navObserver.disconnect();
    enhanceNav();
    navObserver.observe(nav, { childList: true });
  }
  const navObserver = new MutationObserver(runEnhanceNav);

  const appObserver = new MutationObserver(function () {
    addBreadcrumbs();
    restoreListingState();
  });
  appObserver.observe(app, { childList: true });

  document.addEventListener('submit', function (event) {
    if (!event.target.matches('#f')) return;
    safeSessionSet(listingStateKey, JSON.stringify(Object.fromEntries(new FormData(event.target))));
  });

  document.addEventListener('click', function (event) {
    if (event.target.closest('[data-restore-listing]')) safeSessionSet(restoreFiltersKey, 'true');
    if (event.target.closest('.nav-shell a')) {
      setDrawer(false);
      closeProfileMenu();
    }
    if (!event.target.closest('.profile-menu')) closeProfileMenu();
  });

  window.addEventListener('hashchange', function () {
    updateActiveLink();
    setDrawer(false);
    closeProfileMenu();
  });

  window.addEventListener('keydown', function (event) {
    if ((event.metaKey || event.ctrlKey) && typeof event.key === 'string' && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      focusSearch();
    } else if (event.key === 'Escape') {
      setDrawer(false);
      closeProfileMenu();
    }
  });

  menuToggle.addEventListener('click', () => setDrawer(!document.body.classList.contains('nav-open')));
  backdrop.addEventListener('click', () => setDrawer(false));
  searchTrigger.addEventListener('click', focusSearch);

  runEnhanceNav();
  addBreadcrumbs();
  restoreListingState();
})();
