(function () {
  const app = document.getElementById('app');
  const toast = document.getElementById('toast');

  const footer = document.createElement('footer');
  footer.className = 'site-footer';
  footer.setAttribute('aria-label', 'Site footer');
  footer.innerHTML = `
    <div class="site-footer__inner">
      <div class="site-footer__brand">
        <a class="footer-brand" href="#/" aria-label="Job Portal home">
          <span class="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              <rect x="3" y="7" width="18" height="13" rx="3" />
              <path d="M3 12h18" />
            </svg>
          </span>
          <span>Job Portal</span>
        </a>
        <p>Connecting ambitious people with work that moves them forward.</p>
      </div>
      <nav class="footer-column" aria-label="Explore">
        <h2>Explore</h2>
        <a href="#/">Browse Jobs</a>
        <a href="#/" data-category-link>Career Categories</a>
        <a href="#/saved">Saved Jobs</a>
      </nav>
      <nav class="footer-column" aria-label="For candidates">
        <h2>Candidates</h2>
        <a href="#/applications">My Applications</a>
        <a href="#/profile">My Profile</a>
        <a href="#/register">Create Account</a>
      </nav>
      <nav class="footer-column" aria-label="For employers and support">
        <h2>Employers</h2>
        <a href="#/post">Post a Job</a>
        <a href="#/dashboard">Dashboard</a>
        <a href="mailto:support@jobportal.example">Support</a>
      </nav>
    </div>
    <div class="site-footer__bottom">
      <span>© ${new Date().getFullYear()} Job Portal</span>
      <span>Built for transparent career connections.</span>
    </div>`;
  document.body.insertBefore(footer, toast);

  const backToTop = document.createElement('button');
  backToTop.className = 'back-to-top';
  backToTop.type = 'button';
  backToTop.setAttribute('aria-label', 'Back to top');
  backToTop.title = 'Back to top';
  backToTop.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 14 6-6 6 6"/></svg>';
  document.body.append(backToTop);

  let scrollFrame = null;
  function updateBackToTop() {
    scrollFrame = null;
    const pageIsLong = document.documentElement.scrollHeight > window.innerHeight * 1.35;
    backToTop.classList.toggle('is-visible', pageIsLong && window.scrollY > 420);
  }

  function requestBackToTopUpdate() {
    if (scrollFrame !== null) return;
    scrollFrame = requestAnimationFrame(updateBackToTop);
  }

  backToTop.addEventListener('click', function () {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  });

  // ---------- Quick-Clear Filter Chips ----------
  const filterLabels = {
    q: 'Keyword',
    location: 'Location',
    type: 'Type',
    work_mode: 'Mode',
    min_salary: 'Min salary',
    posted_within: 'Posted',
    sort: 'Sort',
  };

  function formatFilterValue(form, name, value) {
    if (name === 'min_salary') return `₹${Number(value).toLocaleString('en-IN')}+`;
    const field = form.elements[name];
    if (field && field.tagName === 'SELECT') {
      return field.options[field.selectedIndex]?.text || value;
    }
    return value;
  }

  // Snapshot of the filters as they were last submitted: [[name, value, label], ...]. Chips show this (not
  // half-typed text), and it is kept on the form so a freshly rendered form starts with no chips.
  function snapshotFilters(form) {
    form.__appliedFilters = [...new FormData(form).entries()]
      .filter(([, val]) => String(val).trim() !== '')
      .map(([name, value]) => [name, String(value), formatFilterValue(form, name, value)]);
  }

  // IMPORTANT: this runs from a MutationObserver that watches #app, and it changes the DOM inside #app. It must
  // therefore do nothing when the chips are already up to date, otherwise every change triggers another run
  // and the page freezes in an endless loop.
  function renderFilterChips() {
    const form = document.getElementById('f');
    const chipsBox = document.getElementById('active-filter-chips');
    if (!form || !chipsBox) return;

    const entries = form.__appliedFilters || [];
    const signature = JSON.stringify(entries);
    if (chipsBox.dataset.signature === signature) return;
    chipsBox.dataset.signature = signature;

    chipsBox.innerHTML = '';
    chipsBox.hidden = entries.length === 0;
    if (!entries.length) return;

    entries.forEach(([name, , label]) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'filter-chip';
      chip.dataset.clearField = name;
      chip.setAttribute('aria-label', `Clear ${filterLabels[name] || name} filter`);

      const labelSpan = document.createElement('span');
      labelSpan.textContent = `${filterLabels[name] || name}: ${label}`;

      const xSpan = document.createElement('span');
      xSpan.className = 'filter-chip__x';
      xSpan.setAttribute('aria-hidden', 'true');
      xSpan.textContent = '×';

      chip.append(labelSpan, xSpan);
      chipsBox.append(chip);
    });

    if (entries.length > 1) {
      const clearAll = document.createElement('button');
      clearAll.type = 'button';
      clearAll.className = 'filter-chip filter-chip--clear';
      clearAll.dataset.resetFilters = '';
      clearAll.textContent = 'Clear all';
      chipsBox.append(clearAll);
    }
  }

  document.addEventListener('click', function (event) {
    const clearChip = event.target.closest('[data-clear-field]');
    if (clearChip) {
      const form = document.getElementById('f');
      const field = form?.elements[clearChip.dataset.clearField];
      if (field) {
        field.value = '';
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }
      return;
    }

    if (!event.target.closest('[data-category-link]')) return;
    try {
      sessionStorage.setItem('jp_focus_category', 'true');
    } catch {
      // The link still returns to the listings when session storage is unavailable.
    }
    requestAnimationFrame(focusCategory);
  });

  document.addEventListener('submit', function (event) {
    if (!event.target.matches('#f')) return;
    snapshotFilters(event.target);
    renderFilterChips();
  });

  function focusCategory() {
    let shouldFocus = false;
    try {
      shouldFocus = sessionStorage.getItem('jp_focus_category') === 'true';
    } catch {
      return;
    }
    if (!shouldFocus) return;

    const category = document.querySelector('#f select[name="type"]');
    if (!category) return;
    sessionStorage.removeItem('jp_focus_category');
    category.scrollIntoView({ behavior: 'smooth', block: 'center' });
    category.focus();
  }

  const appObserver = new MutationObserver(function () {
    focusCategory();
    renderFilterChips();
    requestBackToTopUpdate();
  });
  appObserver.observe(app, { childList: true, subtree: true });

  window.addEventListener('scroll', requestBackToTopUpdate, { passive: true });
  window.addEventListener('resize', requestBackToTopUpdate);
  window.addEventListener('hashchange', requestBackToTopUpdate);
  focusCategory();
  renderFilterChips();
  updateBackToTop();
})();
