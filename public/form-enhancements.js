(function () {
  const app = document.getElementById('app');
  const jobModal = document.getElementById('job-modal');
  const dashboardPages = new Set(['dashboard', 'applicants', 'applications', 'saved']);
  const MAX_RESUME_BYTES = 5 * 1024 * 1024;
  const ACCEPTED_EXT = /\.(pdf|docx)$/i;

  function eyeIcon(hidden) {
    return hidden
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 12s3-5 8.5-5 8.5 5 8.5 5-3 5-8.5 5-8.5-5-8.5-5Z"/><circle cx="12" cy="12" r="2.4"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 4 16 16M10.4 7.2A8.7 8.7 0 0 1 12 7c5.5 0 8.5 5 8.5 5a13 13 0 0 1-2.1 2.7M14.2 16.7A8 8 0 0 1 12 17c-5.5 0-8.5-5-8.5-5a13.2 13.2 0 0 1 2.4-3.1M10.3 10.3a2.4 2.4 0 0 0 3.4 3.4"/></svg>';
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function enhancePassword(input) {
    if (input.dataset.visibilityEnhanced) return;
    input.dataset.visibilityEnhanced = 'true';

    const wrapper = document.createElement('div');
    wrapper.className = 'password-field';
    input.before(wrapper);
    wrapper.append(input);

    const toggle = document.createElement('button');
    toggle.className = 'password-toggle';
    toggle.type = 'button';
    toggle.setAttribute('aria-label', 'Show password');
    toggle.setAttribute('aria-pressed', 'false');
    toggle.innerHTML = eyeIcon(true);
    wrapper.append(toggle);

    toggle.addEventListener('click', function () {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      toggle.setAttribute('aria-label', `${show ? 'Hide' : 'Show'} password`);
      toggle.setAttribute('aria-pressed', String(show));
      toggle.innerHTML = eyeIcon(!show);
      input.focus();
    });

    if (input.id === 'p' && input.getAttribute('autocomplete') === 'new-password') {
      const list = document.createElement('ul');
      list.className = 'password-checklist';
      list.setAttribute('aria-label', 'Password requirements');
      list.innerHTML = `
        <li data-rule="len">8+ characters</li>
        <li data-rule="alpha">1 letter</li>
        <li data-rule="num">1 number</li>`;
      wrapper.after(list);

      const updateChecklist = () => {
        const val = input.value || '';
        list.querySelector('[data-rule="len"]').classList.toggle('is-met', val.length >= 8);
        list.querySelector('[data-rule="alpha"]').classList.toggle('is-met', /[A-Za-z]/.test(val));
        list.querySelector('[data-rule="num"]').classList.toggle('is-met', /\d/.test(val));
      };
      input.addEventListener('input', updateChecklist);
      updateChecklist();
    }
  }

  // ---------- Classy Custom Dropdown for All <select> Elements ----------
  const nativeSelectValueDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');

  function closeAllCustomSelects(except) {
    document.querySelectorAll('.custom-select.is-open').forEach((cs) => {
      if (cs === except) return;
      cs.classList.remove('is-open', 'is-up');
      cs.querySelector('.custom-select__trigger')?.setAttribute('aria-expanded', 'false');
    });
  }

  function enhanceCustomSelect(select) {
    if (select.dataset.selectEnhanced) return;
    select.dataset.selectEnhanced = 'true';

    const isSearchField = Boolean(select.closest('.search-field'));
    const isStatusSelect = select.hasAttribute('data-app');

    const wrapper = document.createElement('div');
    wrapper.className = 'custom-select';
    if (isSearchField) wrapper.classList.add('custom-select--inline');
    if (isStatusSelect) wrapper.classList.add('custom-select--status');

    select.before(wrapper);
    wrapper.append(select);
    select.classList.add('custom-select__native');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'custom-select__trigger';
    if (isStatusSelect) trigger.classList.add('status-select');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    if (select.getAttribute('aria-label')) {
      trigger.setAttribute('aria-label', select.getAttribute('aria-label'));
    }

    const labelSpan = document.createElement('span');
    labelSpan.className = 'custom-select__value';
    const chevron = document.createElement('span');
    chevron.className = 'custom-select__chevron';
    chevron.setAttribute('aria-hidden', 'true');
    chevron.innerHTML = '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>';
    trigger.append(labelSpan, chevron);

    const menu = document.createElement('div');
    menu.className = 'custom-select__menu';
    menu.setAttribute('role', 'listbox');

    const optionButtons = [];
    [...select.options].forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'custom-select__option';
      btn.setAttribute('role', 'option');
      btn.dataset.value = opt.value;
      btn.dataset.index = String(idx);

      const textSpan = document.createElement('span');
      textSpan.className = 'custom-select__option-label';
      if (isStatusSelect) {
        const dot = document.createElement('span');
        dot.className = `status-dot status-dot--${opt.value.toLowerCase()}`;
        dot.setAttribute('aria-hidden', 'true');
        btn.append(dot);
      }
      textSpan.textContent = opt.textContent;

      const check = document.createElement('span');
      check.className = 'custom-select__check';
      check.setAttribute('aria-hidden', 'true');
      check.innerHTML = '<svg viewBox="0 0 24 24"><path d="m5 12 4.5 4.5L19 7"/></svg>';

      btn.append(textSpan, check);
      menu.append(btn);
      optionButtons.push(btn);
    });

    wrapper.append(trigger, menu);

    function syncFromNative() {
      const selectedOpt = select.options[select.selectedIndex] || select.options[0];
      const val = selectedOpt ? selectedOpt.value : '';
      labelSpan.textContent = selectedOpt ? selectedOpt.textContent : '';
      trigger.dataset.placeholder = String(val === '');
      trigger.disabled = select.disabled;
      if (isStatusSelect) {
        const st = val.toLowerCase();
        select.dataset.status = st;
        trigger.dataset.status = st;
      }
      optionButtons.forEach((btn) => {
        const isSelected = btn.dataset.value === val;
        btn.classList.toggle('is-selected', isSelected);
        btn.setAttribute('aria-selected', String(isSelected));
      });
    }

    if (nativeSelectValueDesc) {
      Object.defineProperty(select, 'value', {
        configurable: true,
        get() {
          return nativeSelectValueDesc.get.call(this);
        },
        set(next) {
          nativeSelectValueDesc.set.call(this, next);
          syncFromNative();
        },
      });
    }

    function openMenu() {
      if (select.disabled) return;
      closeAllCustomSelects(wrapper);
      const rect = trigger.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const shouldFlip = spaceBelow < 240 && rect.top > 240;
      wrapper.classList.toggle('is-up', shouldFlip);
      wrapper.classList.add('is-open');
      trigger.setAttribute('aria-expanded', 'true');
      const selectedBtn = menu.querySelector('.custom-select__option.is-selected') || optionButtons[0];
      selectedBtn?.scrollIntoView({ block: 'nearest' });
    }

    function closeMenu(focusTrigger = false) {
      wrapper.classList.remove('is-open', 'is-up');
      trigger.setAttribute('aria-expanded', 'false');
      if (focusTrigger) trigger.focus();
    }

    function chooseOption(btn) {
      if (!btn) return;
      const nextVal = btn.dataset.value;
      const changed = select.value !== nextVal;
      select.value = nextVal;
      closeMenu(true);
      if (changed) {
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }

    trigger.addEventListener('click', function () {
      if (wrapper.classList.contains('is-open')) closeMenu();
      else openMenu();
    });

    trigger.addEventListener('keydown', function (event) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault();
        openMenu();
        const target = menu.querySelector('.custom-select__option.is-selected') || optionButtons[0];
        target?.focus();
      }
    });

    menu.addEventListener('click', function (event) {
      const btn = event.target.closest('.custom-select__option');
      if (btn) chooseOption(btn);
    });

    menu.addEventListener('keydown', function (event) {
      const current = document.activeElement?.closest('.custom-select__option');
      const idx = optionButtons.indexOf(current);
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu(true);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        const next = optionButtons[Math.min(optionButtons.length - 1, idx + 1)] || optionButtons[0];
        next?.focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        const prev = optionButtons[Math.max(0, idx - 1)] || optionButtons[0];
        prev?.focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        optionButtons[0]?.focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        optionButtons[optionButtons.length - 1]?.focus();
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        chooseOption(current);
      } else if (event.key === 'Tab') {
        closeMenu(false);
      }
    });

    select.addEventListener('change', syncFromNative);
    select.addEventListener('focus', () => trigger.focus());
    select.form?.addEventListener('reset', () => requestAnimationFrame(syncFromNative));

    syncFromNative();
  }

  document.addEventListener('click', function (event) {
    if (!event.target.closest('.custom-select')) {
      closeAllCustomSelects();
    }
  });

  window.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closeAllCustomSelects();
  });

  function enhanceFileInput(input) {
    if (input.dataset.uploadEnhanced) return;
    input.dataset.uploadEnhanced = 'true';

    const zone = document.createElement('div');
    zone.className = 'file-upload-zone';
    input.before(zone);
    zone.innerHTML = `
      <div class="file-upload-zone__main">
        <div class="file-upload-zone__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M12 16V5M8 9l4-4 4 4M5 15v4h14v-4"/></svg>
        </div>
        <div class="file-upload-zone__copy">
          <strong class="file-upload-title">Drop your resume here, or click to browse</strong>
          <span class="file-upload-name">Maximum file size 5 MB</span>
          <div class="file-upload-zone__formats">
            <span class="file-format-pill">PDF</span>
            <span class="file-format-pill">DOCX</span>
          </div>
        </div>
      </div>
      <div class="file-upload-zone__actions" hidden>
        <button class="btn small ghost" type="button" data-file-replace>Replace</button>
        <button class="btn small danger" type="button" data-file-remove>Remove</button>
      </div>`;
    zone.prepend(input);

    const titleEl = zone.querySelector('.file-upload-title');
    const metaEl = zone.querySelector('.file-upload-name');
    const formatsEl = zone.querySelector('.file-upload-zone__formats');
    const actionsEl = zone.querySelector('.file-upload-zone__actions');
    const replaceBtn = zone.querySelector('[data-file-replace]');
    const removeBtn = zone.querySelector('[data-file-remove]');

    function syncFileUI() {
      const file = input.files?.[0];
      if (file) {
        const ext = (file.name.split('.').pop() || '').toUpperCase();
        titleEl.textContent = file.name;
        metaEl.textContent = `${formatBytes(file.size)}${ext ? ` · ${ext}` : ''}`;
        formatsEl.hidden = true;
        actionsEl.hidden = false;
        zone.classList.add('has-file');
      } else {
        titleEl.textContent = 'Drop your resume here, or click to browse';
        metaEl.textContent = 'Maximum file size 5 MB';
        formatsEl.hidden = false;
        actionsEl.hidden = true;
        zone.classList.remove('has-file');
      }
      validateField(input, Boolean(file));
    }

    input.addEventListener('change', syncFileUI);
    replaceBtn.addEventListener('click', () => input.click());

    removeBtn.addEventListener('click', function () {
      input.value = '';
      syncFileUI();
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.focus();
    });

    ['dragenter', 'dragover'].forEach((eventName) => {
      zone.addEventListener(eventName, function (event) {
        event.preventDefault();
        if (!input.disabled) zone.classList.add('is-dragging');
      });
    });

    ['dragleave', 'drop'].forEach((eventName) => {
      zone.addEventListener(eventName, function (event) {
        event.preventDefault();
        zone.classList.remove('is-dragging');
      });
    });

    zone.addEventListener('drop', function (event) {
      if (input.disabled) return;
      const dropped = event.dataTransfer?.files;
      if (!dropped || !dropped.length) return;
      try {
        const dt = new DataTransfer();
        dt.items.add(dropped[0]);
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      } catch {
        // Fallback: native input drop still handles files when DataTransfer is unavailable.
      }
    });
  }

  function errorAnchorFor(field) {
    return (
      field.closest('.password-field') ||
      field.closest('.file-upload-zone') ||
      field.closest('.custom-select') ||
      field
    );
  }

  function getFieldErrorElement(field) {
    const anchor = errorAnchorFor(field);
    let el = anchor.nextElementSibling;
    if (!el || !el.classList.contains('field-error')) {
      el = document.createElement('p');
      el.className = 'field-error';
      el.id = `err-${field.id || field.name || Math.random().toString(36).slice(2, 8)}`;
      el.setAttribute('role', 'alert');
      el.hidden = true;
      anchor.after(el);
    }
    return el;
  }

  function getValidationMessage(field) {
    if (field.disabled || field.type === 'hidden' || field.type === 'checkbox') return '';
    const form = field.form;
    const val = (field.value || '').trim();

    if (field.type === 'file') {
      const file = field.files?.[0];
      if (field.required && !file) return 'Please select a resume file to upload.';
      if (file) {
        if (!ACCEPTED_EXT.test(file.name)) return 'Unsupported file type. Upload a PDF or DOCX file.';
        if (file.size > MAX_RESUME_BYTES) return 'File exceeds 5 MB. Please upload a smaller resume.';
      }
      return '';
    }

    if (field.required && !val) return 'This field is required.';
    if (!val) return '';

    if (field.type === 'email' && !/^\S+@\S+\.\S+$/.test(val)) {
      return 'Enter a valid email address (e.g. name@company.com).';
    }

    if (field.type === 'tel') {
      const digits = val.replace(/\D/g, '').length;
      if (!/^\+?[\d\s().-]{7,20}$/.test(val) || digits < 7 || digits > 15) {
        return 'Enter a valid phone number with 7 to 15 digits.';
      }
    }

    if (field.type === 'password' && field.minLength >= 8) {
      if (val.length < 8) return 'Password must be at least 8 characters.';
      if (field.getAttribute('autocomplete') === 'new-password' && (!/[A-Za-z]/.test(val) || !/\d/.test(val))) {
        return 'Include at least one letter and one number.';
      }
    }

    if (field.name === 'confirm' && form?.elements.password) {
      if (field.value !== form.elements.password.value) return 'Passwords do not match.';
    }

    if (field.type === 'number') {
      const num = Number(val);
      if (Number.isNaN(num) || num < 0) return 'Enter a valid non-negative number.';
      if (field.name === 'salary_max' && form?.elements.salary_min?.value) {
        if (num < Number(form.elements.salary_min.value)) {
          return 'Maximum salary cannot be lower than minimum salary.';
        }
      }
    }

    return '';
  }

  function validateField(field, forceShow = false) {
    if (!field || !field.form || field.form.id === 'f') return true;
    const shouldValidate = forceShow || field.dataset.touched === 'true';
    const message = getValidationMessage(field);
    const errEl = getFieldErrorElement(field);
    const zone = field.closest('.file-upload-zone');
    const customTrigger = field.closest('.custom-select')?.querySelector('.custom-select__trigger');

    if (!shouldValidate) {
      field.removeAttribute('aria-invalid');
      customTrigger?.removeAttribute('aria-invalid');
      zone?.classList.remove('is-invalid');
      errEl.hidden = true;
      errEl.textContent = '';
      return !message;
    }

    if (message) {
      field.setAttribute('aria-invalid', 'true');
      customTrigger?.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', errEl.id);
      zone?.classList.add('is-invalid');
      errEl.textContent = message;
      errEl.hidden = false;
      return false;
    }

    field.removeAttribute('aria-invalid');
    customTrigger?.removeAttribute('aria-invalid');
    zone?.classList.remove('is-invalid');
    errEl.hidden = true;
    errEl.textContent = '';
    return true;
  }

  function enhanceValidation(form) {
    if (form.dataset.validationEnhanced || form.id === 'f') return;
    form.dataset.validationEnhanced = 'true';
    form.noValidate = true;

    form.addEventListener('blur', function (event) {
      const field = event.target;
      if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) return;
      field.dataset.touched = 'true';
      validateField(field, true);
    }, true);

    form.addEventListener('input', function (event) {
      const field = event.target;
      if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) return;
      if (field.dataset.touched === 'true') validateField(field, true);
      if (field.name === 'password' && form.elements.confirm?.dataset.touched === 'true') {
        validateField(form.elements.confirm, true);
      }
      if (field.name === 'salary_min' && form.elements.salary_max?.dataset.touched === 'true') {
        validateField(form.elements.salary_max, true);
      }
    });

    form.addEventListener('change', function (event) {
      const field = event.target;
      if (field.name === 'use_default_resume' && form.elements.resume) validateField(form.elements.resume, false);
      if (field.id === 'r' && form.elements.company_name) validateField(form.elements.company_name, false);
    });

    form.addEventListener(
      'submit',
      function (event) {
        const fields = [...form.querySelectorAll('input, select, textarea')];
        let firstInvalid = null;
        fields.forEach((field) => {
          field.dataset.touched = 'true';
          const ok = validateField(field, true);
          if (!ok && !firstInvalid) firstInvalid = field;
        });
        if (firstInvalid) {
          form.dataset.validationFailed = 'true';
          event.preventDefault();
          event.stopImmediatePropagation();
          firstInvalid.focus();
        } else {
          delete form.dataset.validationFailed;
        }
      },
      true,
    );
  }

  function syncStatus(select) {
    select.dataset.status = select.value.toLowerCase();
  }

  function enhanceStatusSelect(select) {
    if (select.dataset.statusEnhanced) return;
    select.dataset.statusEnhanced = 'true';
    select.classList.add('status-select');
    syncStatus(select);
    select.addEventListener('change', () => syncStatus(select));
  }

  function classifyView() {
    const page = (location.hash || '#/').split('/')[1];
    app.classList.toggle('dashboard-view', dashboardPages.has(page));
    app.classList.toggle('auth-view', ['login', 'register', 'forgot-password', 'reset-password'].includes(page));
    app.classList.toggle('application-view', page === 'job' && Boolean(app.querySelector('#ap')));

    if (dashboardPages.has(page)) {
      app.querySelectorAll('.card').forEach((card) => card.classList.add('dashboard-card'));
    }
  }

  function enhanceContainer(root) {
    if (!root) return;
    root.querySelectorAll('input[type="password"]').forEach(enhancePassword);
    root.querySelectorAll('input[type="file"]').forEach(enhanceFileInput);
    root.querySelectorAll('select[data-app]').forEach(enhanceStatusSelect);
    root.querySelectorAll('select').forEach(enhanceCustomSelect);
    root.querySelectorAll('form').forEach(enhanceValidation);
  }

  function enhanceForms() {
    enhanceContainer(app);
    enhanceContainer(jobModal);
    classifyView();
  }

  const observer = new MutationObserver(enhanceForms);
  observer.observe(app, { childList: true, subtree: true });
  if (jobModal) observer.observe(jobModal, { childList: true, subtree: true });
  window.addEventListener('hashchange', classifyView);
  enhanceForms();
})();
