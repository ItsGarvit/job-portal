(function () {
  const app = document.getElementById('app');
  const modal = document.getElementById('confirmation-modal');
  const title = document.getElementById('confirmation-title');
  const copy = document.getElementById('confirmation-copy');
  const cancel = document.getElementById('confirmation-cancel');
  const approve = document.getElementById('confirmation-confirm');

  const jobModal = document.getElementById('job-modal');
  const jobModalEyebrow = document.getElementById('job-modal-eyebrow');
  const jobModalTitle = document.getElementById('job-modal-title');
  const jobModalBody = document.getElementById('job-modal-body');
  const jobModalClose = document.getElementById('job-modal-close');

  const nativeConfirm = window.confirm.bind(window);
  let activeTrigger = null;
  let previousFocus = null;
  let replayTrigger = null;
  let approveOriginalConfirm = false;

  const confirmationContent = {
    delete: {
      title: 'Delete this job posting?',
      copy: 'The listing and every application connected to it will be permanently deleted. This cannot be undone.',
      action: 'Delete job',
    },
    withdraw: {
      title: 'Withdraw your application?',
      copy: 'Your application, resume, and submitted details will be removed. You can apply to this role again later.',
      action: 'Withdraw application',
    },
    resume: {
      title: 'Remove your saved resume?',
      copy: 'Your default resume will be removed. Applications you already submitted will keep their existing copy.',
      action: 'Remove resume',
    },
  };

  function escHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function formatMoney(n) {
    return '₹' + Number(n).toLocaleString('en-IN');
  }

  function formatSalary(j) {
    return j.salary_min || j.salary_max
      ? [j.salary_min && formatMoney(j.salary_min), j.salary_max && formatMoney(j.salary_max)].filter(Boolean).join(' – ') + ' / year'
      : 'Salary not listed';
  }

  function formatDate(d) {
    return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function getSession() {
    try {
      return {
        token: localStorage.getItem('jp_token'),
        user: JSON.parse(localStorage.getItem('jp_user') || 'null'),
      };
    } catch {
      return { token: null, user: null };
    }
  }

  async function modalApi(path, method = 'GET', body) {
    const { token } = getSession();
    const isMultipart = body instanceof FormData;
    const res = await fetch('/api' + path, {
      method,
      headers: {
        ...(isMultipart ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body ? (isMultipart ? body : JSON.stringify(body)) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  }

  function showToast(msg) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._jpTimer);
    t._jpTimer = window.setTimeout(() => t.classList.remove('show'), 3200);
  }

  window.confirm = function (message) {
    if (approveOriginalConfirm) {
      approveOriginalConfirm = false;
      return true;
    }
    return nativeConfirm(message);
  };

  function actionType(trigger) {
    if (trigger.matches('[data-del]')) return 'delete';
    if (trigger.matches('[data-withdraw]')) return 'withdraw';
    return 'resume';
  }

  function openModal(trigger) {
    const content = confirmationContent[actionType(trigger)];
    activeTrigger = trigger;
    previousFocus = document.activeElement;
    title.textContent = content.title;
    copy.textContent = content.copy;
    approve.textContent = content.action;
    modal.hidden = false;
    document.body.classList.add('modal-open');
    requestAnimationFrame(() => {
      modal.classList.add('is-open');
      cancel.focus();
    });
  }

  function closeModal() {
    modal.classList.remove('is-open');
    if (jobModal?.hidden !== false) document.body.classList.remove('modal-open');
    window.setTimeout(() => {
      modal.hidden = true;
      previousFocus?.focus();
      activeTrigger = null;
    }, 220);
  }

  // ---------- Job Details & Quick Apply Modal ----------
  function closeJobModal() {
    if (!jobModal || jobModal.hidden) return;
    jobModal.classList.remove('is-open');
    if (modal.hidden) document.body.classList.remove('modal-open');
    window.setTimeout(() => {
      jobModal.hidden = true;
      jobModalBody.innerHTML = '';
      previousFocus?.focus();
    }, 220);
  }

  async function openJobModal(jobId, triggerEl) {
    if (!jobModal) return;
    previousFocus = triggerEl || document.activeElement;
    jobModalEyebrow.textContent = 'Loading role';
    jobModalTitle.textContent = 'Job details';
    jobModalBody.innerHTML = `
      <div class="skeleton-page" aria-busy="true">
        <div class="skeleton-line skeleton-line--subtitle"></div>
        <div class="skeleton-line skeleton-line--title"></div>
        <div class="skeleton-line"></div>
        <div class="skeleton-line"></div>
      </div>`;
    jobModal.hidden = false;
    document.body.classList.add('modal-open');
    requestAnimationFrame(() => {
      jobModal.classList.add('is-open');
      jobModalClose.focus();
    });

    try {
      const job = await modalApi('/jobs/' + jobId);
      const { user } = getSession();
      const isSeeker = user?.role === 'seeker';
      const workModeLabels = { hybrid: 'Hybrid', remote: 'Remote' };
      const modePill = job.work_mode && job.work_mode !== 'onsite'
        ? `<span class="tag mode-tag">${escHtml(workModeLabels[job.work_mode] || job.work_mode)}</span>`
        : '';

      jobModalEyebrow.textContent = `${job.company_name} · ${job.location}`;
      jobModalTitle.textContent = job.title;

      let ctaMarkup = '';
      if (job.status === 'closed') {
        ctaMarkup = '<span class="tag closed">Closed — not accepting applications</span>';
      } else if (!user) {
        ctaMarkup = `<a class="btn" href="#/login" data-modal-nav>Log in to apply</a>`;
      } else if (!isSeeker) {
        ctaMarkup = `<a class="btn ghost" href="#/job/${job.id}" data-modal-nav>Open full posting</a>`;
      } else if (job.already_applied) {
        ctaMarkup = '<span class="tag shortlisted">You have applied to this job</span>';
      } else {
        ctaMarkup = `<button class="btn" type="button" id="modal-start-apply">Apply now</button>`;
      }

      jobModalBody.innerHTML = `
        <div class="modal-job-meta">
          <span class="tag">${escHtml(job.job_type)}</span>
          ${modePill}
          <span class="tag salary-tag">${escHtml(formatSalary(job))}</span>
          <span class="tag ${escHtml(job.status)}">${escHtml(job.status)}</span>
          <span class="job-posted">Posted ${escHtml(formatDate(job.created_at))}</span>
        </div>
        <div class="modal-job-desc">${escHtml(job.description)}</div>
        <div id="modal-apply-container"></div>
        <div class="modal-job-actions">
          <div class="actions" style="margin-top:0">
            ${isSeeker ? `<button class="btn small ghost" type="button" id="modal-save-btn">${job.already_saved ? '★ Saved' : '☆ Save job'}</button>` : ''}
            <a class="btn small ghost" href="#/job/${job.id}" data-modal-nav>Open full page</a>
          </div>
          <div>${ctaMarkup}</div>
        </div>`;

      const saveBtn = document.getElementById('modal-save-btn');
      if (saveBtn) {
        let saved = !!job.already_saved;
        saveBtn.setAttribute('aria-pressed', String(saved));
        saveBtn.addEventListener('click', async () => {
          saveBtn.disabled = true;
          try {
            await modalApi(`/jobs/${job.id}/save`, saved ? 'DELETE' : 'PUT');
            saved = !saved;
            saveBtn.textContent = saved ? '★ Saved' : '☆ Save job';
            saveBtn.setAttribute('aria-pressed', String(saved));
            showToast(saved ? 'Job saved' : 'Removed from saved jobs');
          } catch (err) {
            showToast(err.message);
          }
          saveBtn.disabled = false;
        });
      }

      const startApply = document.getElementById('modal-start-apply');
      if (startApply) {
        startApply.addEventListener('click', async () => {
          startApply.disabled = true;
          const profile = await modalApi('/profile').catch(() => null);
          const hasDefault = !!profile?.has_resume;
          const container = document.getElementById('modal-apply-container');
          startApply.hidden = true;
          container.innerHTML = `
            <form class="form wide" id="modal-ap" enctype="multipart/form-data" style="margin-bottom:1rem">
              <h3 style="margin-top:0">Submit your application</h3>
              <label for="m-an">Full name</label>
              <input id="m-an" name="applicant_name" maxlength="100" value="${escHtml(user.name)}" required>
              <label for="m-ae">Email</label>
              <input id="m-ae" name="applicant_email" type="email" maxlength="150" value="${escHtml(user.email)}" required>
              <label for="m-ph">Phone number</label>
              <input id="m-ph" name="phone" type="tel" maxlength="20" autocomplete="tel" placeholder="+91 9876543210" value="${escHtml(profile?.phone)}" required>
              <label for="m-al">Current location</label>
              <input id="m-al" name="location" maxlength="120" autocomplete="address-level2" value="${escHtml(profile?.location)}" required>
              ${hasDefault ? `<label class="check"><input type="checkbox" id="modal-usedef" name="use_default_resume" value="1" checked> Use my saved resume (${escHtml(profile.resume_name)})</label>` : ''}
              <div id="modal-resbox" ${hasDefault ? 'hidden' : ''}>
                <label for="modal-resume">Resume / CV (PDF or DOCX, max 5 MB)</label>
                <input id="modal-resume" name="resume" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" ${hasDefault ? 'disabled' : 'required'}>
              </div>
              <label for="m-cl">Cover letter (optional)</label>
              <textarea id="m-cl" name="cover_letter" maxlength="5000" placeholder="Briefly share why you're a great fit…"></textarea>
              <div class="error"></div>
              <div class="actions">
                <button class="btn" type="submit">Send application</button>
                <button class="btn ghost" type="button" id="modal-cancel-apply">Cancel</button>
              </div>
            </form>`;

          document.getElementById('modal-usedef')?.addEventListener('change', (e) => {
            const file = document.getElementById('modal-resume');
            document.getElementById('modal-resbox').hidden = e.target.checked;
            file.disabled = e.target.checked;
            file.required = !e.target.checked;
          });

          document.getElementById('modal-cancel-apply')?.addEventListener('click', () => {
            container.innerHTML = '';
            startApply.hidden = false;
            startApply.disabled = false;
          });

          document.getElementById('modal-ap')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
              await modalApi(`/jobs/${job.id}/apply`, 'POST', new FormData(e.target));
              showToast('Application sent');
              closeJobModal();
            } catch (err) {
              const errBox = e.target.querySelector('.error');
              if (errBox) errBox.textContent = err.message;
            }
          });
        });
      }
    } catch (err) {
      jobModalEyebrow.textContent = 'Error';
      jobModalTitle.textContent = 'Could not load job';
      jobModalBody.innerHTML = `<div class="error" style="display:block">${escHtml(err.message)}</div>`;
    }
  }

  document.addEventListener(
    'click',
    function (event) {
      const previewBtn = event.target.closest('[data-preview-job]');
      if (previewBtn) {
        openJobModal(previewBtn.dataset.previewJob, previewBtn);
        return;
      }

      if (event.target.closest('[data-modal-nav]')) {
        closeJobModal();
        return;
      }

      const trigger = event.target.closest('[data-del], [data-withdraw], #rrm');
      if (!trigger) return;
      if (replayTrigger === trigger) {
        replayTrigger = null;
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      openModal(trigger);
    },
    true,
  );

  cancel.addEventListener('click', closeModal);
  modal.addEventListener('click', function (event) {
    if (event.target === modal) closeModal();
  });

  jobModalClose?.addEventListener('click', closeJobModal);
  jobModal?.addEventListener('click', function (event) {
    if (event.target === jobModal) closeJobModal();
  });

  approve.addEventListener('click', function () {
    const trigger = activeTrigger;
    if (!trigger) return;
    closeModal();
    replayTrigger = trigger;
    approveOriginalConfirm = true;
    trigger.click();
    window.setTimeout(() => {
      replayTrigger = null;
      approveOriginalConfirm = false;
    });
  });

  function trapFocus(container, event) {
    const focusable = [...container.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      .filter((el) => el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  window.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      if (!modal.hidden) closeModal();
      else if (jobModal && !jobModal.hidden) closeJobModal();
      return;
    }
    if (event.key !== 'Tab') return;

    if (!modal.hidden) trapFocus(modal, event);
    else if (jobModal && !jobModal.hidden) trapFocus(jobModal, event);
  });

  function enhanceDescription(description) {
    if (description.dataset.readMoreEnhanced || description.textContent.trim().length < 420) return;
    description.dataset.readMoreEnhanced = 'true';
    const fullText = description.textContent.trim();
    const preview = document.createElement('p');
    preview.className = 'desc-preview';
    preview.textContent = `${fullText.slice(0, 280).trim()}…`;

    const panel = document.createElement('details');
    panel.className = 'read-more-panel';
    panel.innerHTML = `<summary><span>Read full description</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 10 4 4 4-4"/></svg></summary><div class="read-more-panel__content"></div>`;
    panel.querySelector('.read-more-panel__content').textContent = fullText;
    panel.addEventListener('toggle', function () {
      panel.querySelector('summary span').textContent = panel.open ? 'Show less' : 'Read full description';
      preview.hidden = panel.open;
    });

    description.textContent = '';
    description.append(preview, panel);
  }

  function enhancePanels() {
    app.querySelectorAll('.card.desc').forEach(enhanceDescription);
  }

  const observer = new MutationObserver(enhancePanels);
  observer.observe(app, { childList: true, subtree: true });
  enhancePanels();
})();
