const $app = document.getElementById('app');
const $nav = document.getElementById('nav');
const state = {
  token: localStorage.getItem('jp_token'),
  user: JSON.parse(localStorage.getItem('jp_user') || 'null'),
  returnTo: null, // page to go back to after logging in
};
const JOB_TYPES = ['full-time', 'part-time', 'contract', 'internship'];
const WORK_MODES = [['onsite', 'On-site'], ['hybrid', 'Hybrid'], ['remote', 'Remote']];
const modeTag = (j) => j.work_mode && j.work_mode !== 'onsite'
  ? `<span class="tag mode-tag">${esc(WORK_MODES.find(([v]) => v === j.work_mode)?.[1] ?? j.work_mode)}</span>` : '';

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => '₹' + Number(n).toLocaleString('en-IN');
const salary = (j) => j.salary_min || j.salary_max
  ? [j.salary_min && money(j.salary_min), j.salary_max && money(j.salary_max)].filter(Boolean).join(' – ') + ' / year'
  : 'Salary not listed';
const date = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const initials = (name) => String(name || 'JP').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'JP';

function jobSkeletons(count = 6) {
  return Array.from({ length: count }, () => `
    <div class="skeleton-card" aria-hidden="true">
      <div class="skeleton-card__top">
        <div class="skeleton-avatar"></div>
        <div class="skeleton-card__lines">
          <div class="skeleton-line skeleton-line--title"></div>
          <div class="skeleton-line skeleton-line--subtitle"></div>
        </div>
      </div>
      <div class="skeleton-card__tags">
        <div class="skeleton-pill"></div>
        <div class="skeleton-pill"></div>
        <div class="skeleton-pill"></div>
      </div>
      <div class="skeleton-card__footer">
        <div class="skeleton-pill"></div>
        <div class="skeleton-pill"></div>
      </div>
    </div>`).join('');
}

function pageSkeleton(count = 3) {
  return `<div class="skeleton-page" aria-busy="true" aria-label="Loading content">
    <div class="skeleton-line skeleton-line--short"></div>
    <div class="skeleton-line skeleton-line--title"></div>
    ${jobSkeletons(count)}
  </div>`;
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200);
}

async function api(path, method = 'GET', body) {
  const isMultipart = body instanceof FormData;
  const res = await fetch('/api' + path, {
    method,
    headers: { ...(isMultipart ? {} : { 'Content-Type': 'application/json' }), ...(state.token ? { Authorization: 'Bearer ' + state.token } : {}) },
    body: body ? (isMultipart ? body : JSON.stringify(body)) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && state.token) { const back = state.returnTo; logout(false); state.returnTo = back; location.hash = '#/login'; }
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function setSession(d) {
  state.token = d.token; state.user = d.user;
  localStorage.setItem('jp_token', d.token); localStorage.setItem('jp_user', JSON.stringify(d.user));
}
function logout(go = true) {
  state.token = null; state.user = null; state.returnTo = null;
  localStorage.removeItem('jp_token'); localStorage.removeItem('jp_user');
  if (go) { location.hash = '#/'; toast('Logged out'); }
  renderNav();
}
// Re-reads the account from the server so the "verify your email" banner reflects the latest status.
async function refreshUser() {
  if (!state.token) return;
  try {
    const { user } = await api('/auth/me');
    state.user = user; localStorage.setItem('jp_user', JSON.stringify(user));
  } catch { /* an expired session is already handled inside api() */ }
  renderNav();
}
const formData = (form) => Object.fromEntries(new FormData(form));
const showError = (form, msg) => { form.querySelector('.error').textContent = msg; };

function renderNav() {
  const u = state.user;
  $nav.innerHTML = '<a href="#/">Browse jobs</a>' + (!u
    ? '<a href="#/login">Log in</a><a class="btn small" href="#/register">Sign up</a>'
    : u.role === 'employer'
      ? '<a href="#/dashboard">My jobs</a><a href="#/post">Post a job</a>'
      : '<a href="#/saved">Saved jobs</a><a href="#/applications">My applications</a><a href="#/profile">Profile</a>') +
    (u ? `<span class="meta" data-user-role="${esc(u.role)}" data-user-email="${esc(u.email)}">${esc(u.name)}</span><button id="logout">Log out</button>` : '');
  document.getElementById('logout')?.addEventListener('click', () => logout());
  const banner = document.getElementById('banner');
  banner.hidden = !(u && u.email_verified === false);
  if (!banner.hidden) {
    banner.innerHTML = `<span>Please verify your email (${esc(u.email)}) to apply for jobs or post listings.</span> <button id="resend" type="button">Resend email</button>`;
    document.getElementById('resend').addEventListener('click', async () => {
      const btn = document.getElementById('resend');
      if (btn) btn.disabled = true;
      try {
        const d = await api('/auth/resend-verification', 'POST');
        toast(d.already_verified ? 'Your email is already verified' : 'Verification email sent');
        if (d.already_verified) refreshUser();
      } catch (err) { toast(err.message); }
      if (btn) btn.disabled = false;
    });
  }
}

const needRole = (r) => {
  if (!state.user) { location.hash = '#/login'; return false; }
  if (state.user.role !== r) { location.hash = '#/'; return false; }
  return true;
};

// ---------- views ----------
async function viewHome() {
  $app.innerHTML = `<section class="jobs-hero">
    <div class="hero-badge"><span class="hero-badge__dot" aria-hidden="true"></span><span>Verified openings from modern teams</span></div>
    <h1>Find work that fits your ambition.</h1>
    <p>Discover transparent roles with salary ranges, remote flexibility, and direct team applications.</p>
  </section>
  <form class="filters" id="f">
    <div class="search-bar">
      <label class="search-field search-field--keywords">
        <span>Job title / Keywords</span>
        <input name="q" placeholder="e.g. Product designer, React" aria-label="Search">
      </label>
      <label class="search-field">
        <span>Location</span>
        <input name="location" placeholder="City or remote" aria-label="Location">
      </label>
      <label class="search-field">
        <span>Category / Job type</span>
        <select name="type" aria-label="Job type"><option value="">All categories</option>
          ${JOB_TYPES.map((t) => `<option value="${t}">${t[0].toUpperCase() + t.slice(1)}</option>`).join('')}</select>
      </label>
      <button class="btn search-submit" type="submit"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"></circle><path d="m16 16 4 4"></path></svg>Search jobs</button>
    </div>
    <div class="search-controls-row">
      <details class="filter-drawer">
        <summary><span>More filters</span><span class="filter-drawer__hint">Work mode, salary, date &amp; sort</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 10 4 4 4-4"/></svg></summary>
        <div class="filter-panel">
          <div class="filter-panel__heading"><span>Refine results</span><small>Choose what matters to you</small></div>
          <label>Work mode<select name="work_mode" aria-label="Work mode"><option value="">Any work mode</option>
            ${WORK_MODES.map(([v, label]) => `<option value="${v}">${label}</option>`).join('')}</select></label>
          <label>Minimum salary<input name="min_salary" type="number" min="0" step="50000" placeholder="₹ per year" aria-label="Minimum yearly salary in rupees"></label>
          <label>Date posted<select name="posted_within" aria-label="Posted within"><option value="">Posted any time</option>
            ${[1, 3, 7, 14, 30].map((d) => `<option value="${d}">Last ${d === 1 ? '24 hours' : d + ' days'}</option>`).join('')}</select></label>
          <label>Sort results<select name="sort" aria-label="Sort by"><option value="">Best match / newest</option>
            <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
            <option value="salary_high">Salary: high to low</option><option value="salary_low">Salary: low to high</option></select></label>
          <button class="btn ghost filter-apply" type="submit">Apply filters</button>
        </div>
      </details>
      <div class="filter-chips" id="active-filter-chips" aria-live="polite" hidden></div>
    </div>
  </form>
  <div id="list" class="job-list">${jobSkeletons(6)}</div>
  <nav class="pager" id="pager" aria-label="Pagination" hidden></nav>`;
  const $list = document.getElementById('list'), $pager = document.getElementById('pager');
  let filters = new URLSearchParams(); // filters as last submitted, so paging is not affected by unsent edits
  const readFilters = () => {
    const p = new URLSearchParams(formData(document.getElementById('f')));
    for (const [k, v] of [...p]) if (!v) p.delete(k);
    return p;
  };
  const load = async (page = 1) => {
    $list.innerHTML = jobSkeletons(6);
    const p = new URLSearchParams(filters);
    p.set('page', page);
    const data = await api('/jobs?' + p);
    $list.innerHTML = data.jobs.length ? `<div class="list-results-heading"><div><span class="eyebrow">Open positions</span><h2>Recommended roles</h2></div><p class="meta" aria-live="polite">${data.total} job${data.total === 1 ? '' : 's'} found</p></div>` + data.jobs.map((j) => `
      <article class="card job-card" data-job-id="${j.id}">
        <div class="job-card__top">
          <div class="company-badge" aria-hidden="true">${esc(initials(j.company_name))}</div>
          <div class="job-card__content">
            <div class="job-card__heading">
              <div>
                <a class="job-title" href="#/job/${j.id}">${esc(j.title)}</a>
                <div class="job-company">${esc(j.company_name)} <span>·</span> ${esc(j.location)}</div>
              </div>
              <span class="job-posted">${date(j.created_at)}</span>
            </div>
          </div>
        </div>
        <div class="job-card__tags">
          <span class="tag">${esc(j.job_type)}</span>
          ${modeTag(j)}
          <span class="tag salary-tag">${salary(j)}</span>
        </div>
        <div class="job-card__footer">
          <div class="job-card__cta-group">
            <button class="btn small ghost job-card__preview" type="button" data-preview-job="${j.id}">Quick view</button>
            <a class="btn small job-card__action" href="#/job/${j.id}">${state.user?.role === 'employer' ? 'View details' : 'Apply'}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></a>
          </div>
        </div>
      </article>`).join('')
      : '<div class="empty">No jobs match your search. Try a different keyword or clear the filters.</div>';
    $pager.hidden = data.totalPages <= 1;
    $pager.innerHTML = `<button class="btn small ghost" data-go="${data.page - 1}" ${data.page <= 1 ? 'disabled' : ''}>← Previous</button>
      <span class="meta">Page ${data.page} of ${data.totalPages}</span>
      <button class="btn small ghost" data-go="${data.page + 1}" ${data.page >= data.totalPages ? 'disabled' : ''}>Next →</button>`;
    if (page !== 1 || data.page !== 1) window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  $pager.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go && !go.disabled) load(Number(go.dataset.go)).catch((err) => toast(err.message));
  });
  document.getElementById('f').addEventListener('submit', (e) => {
    e.preventDefault(); filters = readFilters(); load(1).catch((err) => toast(err.message));
  });
  await load(1);
}

async function viewJob(id) {
  $app.innerHTML = pageSkeleton(2);
  const j = await api('/jobs/' + id);
  const isSeeker = state.user?.role === 'seeker';
  $app.innerHTML = `
  <section class="job-detail-header">
    <div class="job-detail-header__top">
      <div class="job-detail-header__identity">
        <div class="company-badge" aria-hidden="true">${esc(initials(j.company_name))}</div>
        <div>
          <h1>${esc(j.title)}</h1>
          <div class="job-company">${esc(j.company_name)} <span>·</span> ${esc(j.location)}</div>
        </div>
      </div>
      ${isSeeker ? '<button class="btn ghost" id="save" type="button"></button>' : ''}
    </div>
    <div class="job-card__tags">
      <span class="tag">${esc(j.job_type)}</span>
      ${modeTag(j)}
      <span class="tag salary-tag">${salary(j)}</span>
      <span class="tag ${j.status}">${j.status}</span>
      <span class="job-posted">Posted ${date(j.created_at)}</span>
    </div>
  </section>
  <div class="card desc">${esc(j.description)}</div>
  <div id="apply"></div>`;
  if (isSeeker) {
    const $save = document.getElementById('save');
    let saved = !!j.already_saved;
    const paint = () => { $save.textContent = saved ? '★ Saved' : '☆ Save job'; $save.setAttribute('aria-pressed', saved); };
    paint();
    $save.addEventListener('click', async () => {
      $save.disabled = true;
      try { await api(`/jobs/${id}/save`, saved ? 'DELETE' : 'PUT'); saved = !saved; paint(); toast(saved ? 'Job saved' : 'Removed from saved jobs'); }
      catch (err) { toast(err.message); }
      $save.disabled = false;
    });
  }
  const box = document.getElementById('apply');
  if (j.status === 'closed') box.innerHTML = '<div class="card meta">This job is no longer accepting applications.</div>';
  else if (!state.user) box.innerHTML = '<div class="card row"><div><strong>Ready to apply?</strong><div class="meta">Sign in or create a candidate account to submit your resume.</div></div><a class="btn" href="#/login">Log in to apply</a></div>';
  else if (!isSeeker) box.innerHTML = '<div class="card meta">Employer accounts cannot apply to jobs.</div>';
  else if (j.already_applied) box.innerHTML = '<div class="card"><span class="tag shortlisted">You have applied to this job</span></div>';
  else {
    const profile = await api('/profile').catch(() => null); // prefills the form and offers the saved resume
    const hasDefault = !!profile?.has_resume;
    box.innerHTML = `<form class="form wide" id="ap" enctype="multipart/form-data"><h2>Apply for this job</h2>
      <label for="an">Full name</label><input id="an" name="applicant_name" maxlength="100" value="${esc(state.user.name)}" required>
      <label for="ae">Email</label><input id="ae" name="applicant_email" type="email" maxlength="150" value="${esc(state.user.email)}" required>
      <label for="ph">Phone number</label><input id="ph" name="phone" type="tel" maxlength="20" autocomplete="tel" placeholder="+91 9876543210" value="${esc(profile?.phone)}" required>
      <label for="al">Current location</label><input id="al" name="location" maxlength="120" autocomplete="address-level2" value="${esc(profile?.location)}" required>
      ${hasDefault ? `<label class="check"><input type="checkbox" id="usedef" name="use_default_resume" value="1" checked> Use my saved resume (${esc(profile.resume_name)})</label>` : ''}
      <div id="resbox" ${hasDefault ? 'hidden' : ''}><label for="resume">Resume / CV (PDF or DOCX, max 5 MB)</label>
      <input id="resume" name="resume" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" ${hasDefault ? 'disabled' : 'required'}></div>
      <label for="cl">Cover letter (optional)</label><textarea id="cl" name="cover_letter" maxlength="5000" placeholder="Briefly share why you're a great fit for this role…"></textarea>
      <div class="error"></div><button class="btn" type="submit">Send application</button></form>`;
    document.getElementById('usedef')?.addEventListener('change', (e) => {
      const file = document.getElementById('resume');
      document.getElementById('resbox').hidden = e.target.checked;
      file.disabled = e.target.checked; file.required = !e.target.checked;
    });
    document.getElementById('ap').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await api(`/jobs/${id}/apply`, 'POST', new FormData(e.target)); toast('Application sent'); viewJob(id); }
      catch (err) { showError(e.target, err.message); }
    });
  }
}

function viewAuth(mode) {
  const reg = mode === 'register';
  $app.innerHTML = `<h1>${reg ? 'Create your account' : 'Log in'}</h1>
  <form class="form" id="a">
    ${reg ? `<label for="n">Full name</label><input id="n" name="name" autocomplete="name" required>
    <label for="r">I am a</label><select id="r" name="role"><option value="seeker">Job seeker</option><option value="employer">Employer</option></select>
    <div id="co" hidden><label for="c">Company name</label><input id="c" name="company_name"></div>` : ''}
    <label for="e">Email</label><input id="e" name="email" type="email" autocomplete="email" required>
    <label for="p">Password</label><input id="p" name="password" type="password" ${reg ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"'} required>
    ${reg ? '<p class="meta">At least 8 characters, with a letter and a number.</p>' : ''}
    <div class="error"></div><button class="btn" type="submit">${reg ? 'Sign up' : 'Log in'}</button>
    ${reg ? '' : '<p class="meta"><a href="#/forgot-password">Forgot your password?</a></p>'}
    <p class="meta">${reg ? 'Already have an account? <a href="#/login">Log in</a>' : 'New here? <a href="#/register">Create an account</a>'}</p>
  </form>`;
  const f = document.getElementById('a');
  f.elements.role?.addEventListener('change', () => {
    const isEmployer = f.elements.role.value === 'employer';
    document.getElementById('co').hidden = !isEmployer;
    if (f.elements.company_name) f.elements.company_name.required = isEmployer;
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      setSession(await api('/auth/' + (reg ? 'register' : 'login'), 'POST', formData(f)));
      renderNav();
      if (reg) toast('Account created. Check your email to verify it.');
      const back = state.returnTo; state.returnTo = null;
      location.hash = back || (state.user.role === 'employer' ? '#/dashboard' : '#/');
    } catch (err) { showError(f, err.message); }
  });
}

function viewForgot() {
  $app.innerHTML = `<h1>Forgot your password?</h1>
  <form class="form" id="a">
    <p class="meta">Enter your account email and we'll send you a link to choose a new password.</p>
    <label for="e">Email</label><input id="e" name="email" type="email" autocomplete="email" required>
    <div class="error"></div><button class="btn" type="submit">Send reset link</button>
    <p class="meta"><a href="#/login">Back to log in</a></p>
  </form>`;
  const f = document.getElementById('a');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const d = await api('/auth/forgot-password', 'POST', formData(f));
      $app.innerHTML = `<h1>Check your email</h1><div class="card">${esc(d.message)}</div><p><a href="#/login">Back to log in</a></p>`;
    } catch (err) { showError(f, err.message); }
  });
}

function viewReset(token) {
  $app.innerHTML = `<h1>Choose a new password</h1>
  <form class="form" id="a">
    <label for="p">New password</label><input id="p" name="password" type="password" minlength="8" autocomplete="new-password" required>
    <label for="p2">Confirm new password</label><input id="p2" name="confirm" type="password" minlength="8" autocomplete="new-password" required>
    <p class="meta">At least 8 characters, with a letter and a number.</p>
    <div class="error"></div><button class="btn" type="submit">Reset password</button>
  </form>`;
  const f = document.getElementById('a');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { password, confirm } = formData(f);
    if (password !== confirm) return showError(f, 'The two passwords do not match.');
    try {
      await api('/auth/reset-password', 'POST', { token, password });
      logout(false);
      toast('Password updated. Log in with your new password.');
      location.hash = '#/login';
    } catch (err) { showError(f, err.message + ' You can request a new link from the log in page.'); }
  });
}

async function viewVerify(token) {
  $app.innerHTML = pageSkeleton(1);
  try {
    await api('/auth/verify-email', 'POST', { token });
    $app.innerHTML = `<h1>Email verified</h1><div class="card">Thanks! Your email address is confirmed.</div>
      <p><a class="btn" href="${state.user ? '#/' : '#/login'}">${state.user ? 'Browse jobs' : 'Log in'}</a></p>`;
    refreshUser();
  } catch (err) {
    $app.innerHTML = `<h1>Verification failed</h1><div class="card">${esc(err.message)}</div><p><a href="#/login">Go to log in</a></p>`;
  }
}

async function viewDashboard() {
  if (!needRole('employer')) return;
  $app.innerHTML = pageSkeleton(3);
  const jobs = await api('/jobs/mine');
  const openCount = jobs.filter((j) => j.status === 'open').length;
  const applicantTotal = jobs.reduce((sum, j) => sum + Number(j.applicant_count || 0), 0);
  $app.innerHTML = `<div class="row"><h1>My jobs</h1><a class="btn" href="#/post">Post a job</a></div>` +
    (jobs.length ? `
    <div class="dashboard-stats">
      <div class="stat-card"><span class="stat-card__label">Total listings</span><span class="stat-card__value">${jobs.length}</span></div>
      <div class="stat-card"><span class="stat-card__label">Active open roles</span><span class="stat-card__value">${openCount}</span></div>
      <div class="stat-card"><span class="stat-card__label">Total applicants</span><span class="stat-card__value">${applicantTotal}</span></div>
    </div>` + jobs.map((j) => `<div class="card"><div class="row"><div>
      <a class="job-title" href="#/job/${j.id}">${esc(j.title)}</a>
      <div class="meta">${esc(j.location)} · ${esc(j.job_type)} · Posted ${date(j.created_at)}</div></div>
      <span class="tag ${j.status}">${j.status}</span></div>
      <div class="actions">
        <a class="btn small" href="#/applicants/${j.id}">Applicants (${j.applicant_count})</a>
        ${j.applicant_count ? `<span class="meta" title="Applicants by status">${APP_STATUSES.filter((s) => j[s + '_count']).map((s) => `${j[s + '_count']} ${s}`).join(' · ')}</span>` : ''}
        <a class="btn small ghost" href="#/edit/${j.id}">Edit</a>
        <button class="btn small ghost" data-toggle="${j.id}" data-s="${j.status === 'open' ? 'closed' : 'open'}">${j.status === 'open' ? 'Close job' : 'Reopen job'}</button>
        <button class="btn small danger" data-del="${j.id}">Delete</button></div></div>`).join('')
      : '<div class="empty">You have not posted any jobs yet. Post your first job to start receiving applications.</div>');
  $app.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await api(`/jobs/${b.dataset.toggle}/status`, 'PATCH', { status: b.dataset.s }); toast('Job status updated'); viewDashboard(); }
    catch (err) { toast(err.message); b.disabled = false; }
  }));
  $app.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Delete this job and all its applications?')) return;
    try { await api('/jobs/' + b.dataset.del, 'DELETE'); toast('Job deleted'); viewDashboard(); }
    catch (err) { toast(err.message); }
  }));
}

async function viewJobForm(id) {
  if (!needRole('employer')) return;
  if (id) $app.innerHTML = pageSkeleton(1);
  const j = id ? await api('/jobs/' + id) : { job_type: 'full-time' };
  $app.innerHTML = `<h1>${id ? 'Edit job' : 'Post a job'}</h1>
  <form class="form wide" id="j">
    <label for="t">Job title</label><input id="t" name="title" maxlength="120" required value="${esc(j.title)}">
    <label for="l">Location</label><input id="l" name="location" maxlength="120" required value="${esc(j.location)}">
    <label for="y">Job type</label><select id="y" name="job_type">
      ${JOB_TYPES.map((t) => `<option value="${t}" ${t === j.job_type ? 'selected' : ''}>${t[0].toUpperCase() + t.slice(1)}</option>`).join('')}</select>
    <label for="w">Work mode</label><select id="w" name="work_mode">
      ${WORK_MODES.map(([v, label]) => `<option value="${v}" ${v === (j.work_mode || 'onsite') ? 'selected' : ''}>${label}</option>`).join('')}</select>
    <div class="two"><div><label for="a">Minimum salary (₹/year)</label><input id="a" name="salary_min" type="number" min="0" value="${j.salary_min ?? ''}"></div>
    <div><label for="b">Maximum salary (₹/year)</label><input id="b" name="salary_max" type="number" min="0" value="${j.salary_max ?? ''}"></div></div>
    <label for="d">Description</label><textarea id="d" name="description" required>${esc(j.description)}</textarea>
    ${id ? `<input type="hidden" name="status" value="${j.status}">` : ''}
    <div class="error"></div><button class="btn" type="submit">${id ? 'Save changes' : 'Publish job'}</button>
  </form>`;
  document.getElementById('j').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(id ? '/jobs/' + id : '/jobs', id ? 'PUT' : 'POST', formData(e.target));
      toast(id ? 'Changes saved' : 'Job published'); location.hash = '#/dashboard';
    } catch (err) { showError(e.target, err.message); }
  });
}

const APP_STATUSES = ['applied', 'shortlisted', 'rejected', 'hired'];

async function viewApplicants(id) {
  if (!needRole('employer')) return;
  $app.innerHTML = pageSkeleton(3);
  const [job, apps] = await Promise.all([api('/jobs/' + id), api(`/jobs/${id}/applications`)]);
  let filter = 'all'; // 'all' or one of APP_STATUSES
  const counts = () => Object.fromEntries(['all', ...APP_STATUSES].map((s) => [s, s === 'all' ? apps.length : apps.filter((a) => a.status === s).length]));
  const card = (a) => `<div class="card"><div class="row"><div><strong>${esc(a.name)}</strong>
      <div class="meta"><a href="mailto:${esc(a.email)}">${esc(a.email)}</a> · Applied ${date(a.created_at)}</div>
      ${a.phone ? `<div class="meta">Phone: ${esc(a.phone)}</div>` : ''}
      ${a.location ? `<div class="meta">Location: ${esc(a.location)}</div>` : ''}</div>
      <select data-app="${a.id}" aria-label="Status for ${esc(a.name)}">
        ${APP_STATUSES.map((s) => `<option ${s === a.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      ${a.has_resume ? `<button class="btn small ghost" data-resume="${a.id}" data-filename="${esc(a.resume_original_name || 'resume')}">Download resume</button>` : '<p class="meta">No resume was uploaded for this existing demo application.</p>'}
      ${a.cover_letter ? `<p class="desc">${esc(a.cover_letter)}</p>` : ''}</div>`;
  $app.innerHTML = `<a href="#/dashboard">← My jobs</a><h1>Applicants for ${esc(job.title)}</h1>
    <div class="status-filter" id="sf" role="group" aria-label="Filter applicants by status"></div><div id="applicants"></div>`;
  const $sf = document.getElementById('sf'), $list = document.getElementById('applicants');
  const renderTabs = () => {
    const c = counts();
    $sf.innerHTML = ['all', ...APP_STATUSES].map((s) =>
      `<button type="button" class="chip${s === filter ? ' active' : ''}" data-filter="${s}" aria-pressed="${s === filter}">${s === 'all' ? 'All' : s[0].toUpperCase() + s.slice(1)} (${c[s]})</button>`).join('');
  };
  // Changing a status updates the counts straight away but leaves the card where it is, so a mis-click is easy to undo.
  const renderList = () => {
    const shown = filter === 'all' ? apps : apps.filter((a) => a.status === filter);
    $list.innerHTML = shown.length ? shown.map(card).join('')
      : `<div class="empty">${apps.length ? `No ${esc(filter)} applicants.` : 'No one has applied yet.'}</div>`;
  };
  renderTabs(); renderList();
  $sf.addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (b) { filter = b.dataset.filter; renderTabs(); renderList(); }
  });
  $list.addEventListener('change', async (e) => {
    const s = e.target.closest('[data-app]');
    if (!s) return;
    const a = apps.find((x) => String(x.id) === s.dataset.app);
    try {
      await api(`/applications/${s.dataset.app}/status`, 'PATCH', { status: s.value });
      if (a) a.status = s.value;
      renderTabs(); toast('Status updated');
    } catch (err) { toast(err.message); if (a) s.value = a.status; }
  });
  $list.addEventListener('click', async (e) => {
    const button = e.target.closest('[data-resume]');
    if (!button) return;
    try {
      const response = await fetch(`/api/applications/${button.dataset.resume}/resume`, {
        headers: { Authorization: 'Bearer ' + state.token },
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Could not download resume.');
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = button.dataset.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) { toast(err.message); }
  });
}

async function viewMyApplications() {
  if (!needRole('seeker')) return;
  $app.innerHTML = pageSkeleton(3);
  const apps = await api('/applications/mine');
  $app.innerHTML = '<h1>My applications</h1>' + (apps.length ? apps.map((a) => `<div class="card"><div class="row"><div>
    <a class="job-title" href="#/job/${a.job_id}">${esc(a.title)}</a>
    <div class="meta">${esc(a.company_name)} · ${esc(a.location)} · Applied ${date(a.created_at)}</div></div>
    <span class="tag ${a.status}">${a.status}</span></div>
    ${['applied', 'shortlisted'].includes(a.status) ? `<div class="actions"><button class="btn small danger" data-withdraw="${a.id}">Withdraw application</button></div>` : ''}</div>`).join('')
    : '<div class="empty">You have not applied to any jobs yet. <a href="#/">Browse jobs</a></div>');
  $app.querySelectorAll('[data-withdraw]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Withdraw this application? Your resume and details will be removed. You can apply again later.')) return;
    try { await api('/applications/' + b.dataset.withdraw, 'DELETE'); toast('Application withdrawn'); viewMyApplications(); }
    catch (err) { toast(err.message); viewMyApplications(); }
  }));
}

async function viewSaved() {
  if (!needRole('seeker')) return;
  $app.innerHTML = pageSkeleton(3);
  const jobs = await api('/saved-jobs');
  $app.innerHTML = '<h1>Saved jobs</h1>' + (jobs.length ? jobs.map((j) => `<div class="card"><div class="row"><div>
    <a class="job-title" href="#/job/${j.id}">${esc(j.title)}</a>
    <div class="meta">${esc(j.company_name)} · ${esc(j.location)}</div></div>
    <div class="job-card__tags"><span class="tag">${esc(j.job_type)}</span>${modeTag(j)}<span class="tag ${j.status}">${j.status}</span></div></div>
    <div class="meta">${salary(j)} · Saved ${date(j.saved_at)}</div>
    <div class="actions"><a class="btn small" href="#/job/${j.id}">View &amp; apply</a>
    <button class="btn small ghost" data-unsave="${j.id}">Remove</button></div></div>`).join('')
    : '<div class="empty">No saved jobs yet. Open a job and choose <strong>Save job</strong> to keep it here. <a href="#/">Browse jobs</a></div>');
  $app.querySelectorAll('[data-unsave]').forEach((b) => b.addEventListener('click', async () => {
    try { await api(`/jobs/${b.dataset.unsave}/save`, 'DELETE'); toast('Removed from saved jobs'); viewSaved(); }
    catch (err) { toast(err.message); }
  }));
}

async function viewProfile() {
  if (!needRole('seeker')) return;
  $app.innerHTML = pageSkeleton(2);
  const p = await api('/profile');
  $app.innerHTML = `<h1>My profile</h1>
  <form class="form wide" id="pf">
    <label for="pn">Full name</label><input id="pn" name="name" maxlength="100" value="${esc(p.name)}" required>
    <label for="pe">Email</label><input id="pe" value="${esc(p.email)}" disabled>
    <label for="pp">Phone number</label><input id="pp" name="phone" type="tel" maxlength="20" autocomplete="tel" placeholder="+91 9876543210" value="${esc(p.phone)}">
    <label for="pl">Current location</label><input id="pl" name="location" maxlength="120" autocomplete="address-level2" value="${esc(p.location)}">
    <p class="meta">Your phone and location are pre-filled when you apply. Employers only see them on applications you send.</p>
    <div class="error"></div><button class="btn" type="submit">Save profile</button>
  </form>
  <h2>Default resume</h2><div class="card" id="res"></div>`;
  document.getElementById('pf').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('/profile', 'PUT', formData(e.target)); toast('Profile saved'); e.target.querySelector('.error').textContent = ''; refreshUser(); }
    catch (err) { showError(e.target, err.message); }
  });
  const $res = document.getElementById('res');
  const renderResume = () => {
    $res.innerHTML = `${p.has_resume
      ? `<div class="row"><div><strong>${esc(p.resume_name)}</strong><div class="meta">Used when you choose "Use my saved resume" on an application.</div></div>
         <div class="actions"><button class="btn small ghost" id="rdl" type="button">Download</button><button class="btn small danger" id="rrm" type="button">Remove</button></div></div>`
      : '<p class="meta">You have not saved a resume yet. Add one to apply faster.</p>'}
      <form id="rf" class="form wide"><label for="rfile">${p.has_resume ? 'Replace with a new file' : 'Upload a resume'} (PDF or DOCX, max 5 MB)</label>
      <input id="rfile" name="resume" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required>
      <div class="error"></div><button class="btn small" type="submit">${p.has_resume ? 'Replace resume' : 'Save resume'}</button></form>`;
    document.getElementById('rf').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const d = await api('/profile/resume', 'POST', new FormData(e.target));
        p.has_resume = true; p.resume_name = d.resume_name; toast('Resume saved'); renderResume();
      } catch (err) { showError(e.target, err.message); }
    });
    document.getElementById('rrm')?.addEventListener('click', async () => {
      if (!confirm('Remove your saved resume? Applications you already sent keep their own copy.')) return;
      try { await api('/profile/resume', 'DELETE'); p.has_resume = false; p.resume_name = null; toast('Resume removed'); renderResume(); }
      catch (err) { toast(err.message); }
    });
    document.getElementById('rdl')?.addEventListener('click', async () => {
      try {
        const response = await fetch('/api/profile/resume', { headers: { Authorization: 'Bearer ' + state.token } });
        if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'Could not download resume.');
        const url = URL.createObjectURL(await response.blob());
        const link = document.createElement('a');
        link.href = url; link.download = p.resume_name || 'resume'; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (err) { toast(err.message); }
    });
  };
  renderResume();
}

// ---------- router ----------
async function route() {
  renderNav();
  const [, page, id] = (location.hash || '#/').split('/');
  if (page && !['login', 'register', 'forgot-password', 'reset-password', 'verify-email'].includes(page)) state.returnTo = location.hash;
  try {
    if (!page) await viewHome();
    else if (page === 'job') await viewJob(id);
    else if (page === 'login' || page === 'register') viewAuth(page);
    else if (page === 'forgot-password') viewForgot();
    else if (page === 'reset-password') viewReset(id);
    else if (page === 'verify-email') await viewVerify(id);
    else if (page === 'dashboard') await viewDashboard();
    else if (page === 'post') await viewJobForm();
    else if (page === 'edit') await viewJobForm(id);
    else if (page === 'applicants') await viewApplicants(id);
    else if (page === 'applications') await viewMyApplications();
    else if (page === 'saved') await viewSaved();
    else if (page === 'profile') await viewProfile();
    else $app.innerHTML = '<div class="empty">Page not found. <a href="#/">Go to jobs</a></div>';
  } catch (err) {
    $app.innerHTML = `<div class="empty">${esc(err.message)} <br><a href="#/">Back to jobs</a></div>`;
  }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
route();
refreshUser();
