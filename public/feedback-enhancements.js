(function () {
  const app = document.getElementById('app');
  const toast = document.getElementById('toast');
  const jobModal = document.getElementById('job-modal');

  const statusIcons = {
    success: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 12 3.2 3.2L17.5 8"/></svg>',
    error: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v5M12 16.5v.1"/><circle cx="12" cy="12" r="9"/></svg>',
    warning: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 3.5 19h17L12 4ZM12 9v4M12 16v.1"/></svg>',
    info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.1"/></svg>',
  };

  function statusFor(message) {
    if (/fail|error|could not|unable|invalid|expired|incorrect|not match|required|exceeds/i.test(message)) return 'error';
    if (/verify|warning|check your email|attention/i.test(message)) return 'warning';
    if (/saved|sent|created|updated|published|applied|logged out|withdrawn|removed|deleted|verified|success/i.test(message)) return 'success';
    return 'info';
  }

  function escapeHtml(value) {
    const element = document.createElement('span');
    element.textContent = value;
    return element.innerHTML;
  }

  function decorateToast() {
    if (!toast.classList.contains('show') || toast.querySelector('.toast__message')) return;
    const message = toast.textContent.trim();
    if (!message) return;

    const status = statusFor(message);
    toast.classList.remove('toast--success', 'toast--error', 'toast--warning', 'toast--info');
    toast.classList.add(`toast--${status}`);
    toast.innerHTML = `<span class="toast__icon">${statusIcons[status]}</span><span class="toast__message">${escapeHtml(message)}</span><button class="toast__dismiss" type="button" aria-label="Dismiss notification">×</button>`;
    toast.querySelector('.toast__dismiss').addEventListener('click', () => toast.classList.remove('show'));
  }

  function emptyIcon(kind) {
    if (kind === 'search') {
      return `<span class="empty__icon" aria-hidden="true"><svg viewBox="0 0 48 48"><circle cx="21" cy="21" r="11"/><path d="m29 29 9 9M17 21h8"/></svg></span>`;
    }
    return `<span class="empty__icon" aria-hidden="true"><svg viewBox="0 0 48 48"><rect x="8" y="13" width="32" height="24" rx="4"/><path d="M17 13v-3a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3M8 23h32"/></svg></span>`;
  }

  function enhanceEmptyState(empty) {
    if (empty.dataset.emptyEnhanced) return;
    empty.dataset.emptyEnhanced = 'true';

    const text = empty.textContent.trim();
    const message = document.createElement('p');
    message.className = 'empty__message';
    message.append(...empty.childNodes);

    let title = 'Nothing here yet';
    let helper = 'New opportunities and updates will appear here when they become available.';
    let iconKind = 'default';

    if (/No jobs match/i.test(text)) {
      title = 'No matching jobs found';
      helper = 'Try removing a filter or broadening your keywords to discover more opportunities.';
      iconKind = 'search';
    } else if (/not applied/i.test(text)) {
      title = 'Your next opportunity awaits';
      helper = 'Explore open roles and submit your first application when you find the right fit.';
    } else if (/No saved jobs/i.test(text)) {
      title = 'Build your shortlist';
      helper = 'Save roles that catch your eye and return to them whenever you are ready.';
    } else if (/not posted any jobs/i.test(text)) {
      title = 'Create your first listing';
      helper = 'Publish an opportunity and start connecting with qualified candidates.';
    }

    const existingLink = message.querySelector('a');
    empty.innerHTML = `${emptyIcon(iconKind)}<h2>${title}</h2>`;
    empty.append(message);

    const helperText = document.createElement('p');
    helperText.className = 'empty__helper';
    helperText.textContent = helper;
    empty.append(helperText);

    const actions = document.createElement('div');
    actions.className = 'empty__actions';

    if (/No jobs match/i.test(text)) {
      const reset = document.createElement('button');
      reset.className = 'btn';
      reset.type = 'button';
      reset.dataset.resetFilters = '';
      reset.textContent = 'Reset filters';
      actions.append(reset);
    } else if (existingLink) {
      existingLink.classList.add('btn');
      if (/not applied|No saved jobs/i.test(text)) existingLink.textContent = 'Browse all jobs';
      actions.append(existingLink);
    } else if (/not posted any jobs/i.test(text)) {
      const post = document.createElement('a');
      post.className = 'btn';
      post.href = '#/post';
      post.textContent = 'Post a job';
      actions.append(post);
    }

    if (actions.childElementCount) empty.append(actions);
  }

  // ---------- Submit Button Loading State Synced to Fetch ----------
  const activeButtons = new Set();
  let inflightCount = 0;

  function setButtonLoading(button, loading) {
    if (!button || !button.isConnected) return;
    if (loading) {
      button.classList.add('is-loading');
      button.setAttribute('aria-busy', 'true');
      button.disabled = true;
      activeButtons.add(button);
    } else {
      button.classList.remove('is-loading');
      button.removeAttribute('aria-busy');
      button.disabled = false;
      activeButtons.delete(button);
    }
  }

  function clearCompletedButtons() {
    if (inflightCount > 0) return;
    activeButtons.forEach((btn) => setButtonLoading(btn, false));
  }

  const originalFetch = window.fetch.bind(window);
  window.fetch = async function (...args) {
    inflightCount++;
    try {
      return await originalFetch(...args);
    } finally {
      inflightCount = Math.max(0, inflightCount - 1);
      requestAnimationFrame(clearCompletedButtons);
    }
  };

  function enhanceFeedback() {
    app.querySelectorAll('.empty').forEach(enhanceEmptyState);
    [app, jobModal].forEach((root) => {
      root?.querySelectorAll('form .error:not(:empty)').forEach((error) => {
        error.closest('form')?.querySelectorAll('.is-loading').forEach((button) => setButtonLoading(button, false));
      });
    });
  }

  document.addEventListener('submit', function (event) {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || form.dataset.validationFailed === 'true') return;
    const button = event.submitter || form.querySelector('button[type="submit"], button:not([type])');
    if (!button) return;
    setButtonLoading(button, true);
    window.setTimeout(() => {
      if (inflightCount === 0) setButtonLoading(button, false);
    }, 8000);
  });

  document.addEventListener('click', function (event) {
    const reset = event.target.closest('[data-reset-filters]');
    if (!reset) return;
    const form = document.getElementById('f');
    form?.reset();
    form?.querySelector('.filter-drawer')?.removeAttribute('open');
    form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });

  const toastObserver = new MutationObserver(decorateToast);
  toastObserver.observe(toast, { attributes: true, attributeFilter: ['class'], childList: true });

  const appObserver = new MutationObserver(enhanceFeedback);
  appObserver.observe(app, { childList: true, subtree: true });
  if (jobModal) appObserver.observe(jobModal, { childList: true, subtree: true });
  enhanceFeedback();
})();
