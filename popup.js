/* =========================================================
   GITHUB API BASE
   ========================================================= */
const API = 'https://api.github.com';


/* =========================================================
   DOM SHORTCUTS
   ========================================================= */
const $  = sel => document.querySelector(sel);
const qs = sel => document.querySelectorAll(sel);


/* =========================================================
   STORAGE HELPERS
   ========================================================= */
async function getStoredUsername() {
  return new Promise(res => {
    browser.storage.local.get('gh_username').then(data => {
      res(data.gh_username || null);
    });
  });
}

async function setStoredUsername(u) {
  return browser.storage.local.set({ gh_username: u });
}


/* =========================================================
   UI SHOW / HIDE HELPERS
   ========================================================= */
function show(elem) { elem.classList.remove('hidden'); }
function hide(elem) { elem.classList.add('hidden'); }

function showOnboard() {
  hide($('#content'));
  hide($('#repoDetailView'));
  show($('#onboard'));
}

function showContent() {
  show($('#content'));
  hide($('#onboard'));
  hide($('#repoDetailView'));
}

function showRepoDetailView() {
  hide($('#content'));
  show($('#repoDetailView'));
}


/* =========================================================
   TAB HANDLING
   ========================================================= */
function setTab(tab) {
  qs('.tab').forEach(b => b.classList.remove('active'));
  tab.classList.add('active');

  hide($('#profileView'));
  hide($('#reposView'));

  if (tab.id === 'tabProfile') show($('#profileView'));
  else show($('#reposView'));
}


/* =========================================================
   UI INITIALIZATION (on DOM load)
   ========================================================= */
document.addEventListener('DOMContentLoaded', async () => {

  // Tab switching
  $('#tabProfile').addEventListener('click', e => setTab(e.target));
  $('#tabRepos').addEventListener('click', e => setTab(e.target));

  // Settings: change GitHub username
  $('#settingsBtn').addEventListener('click', () => {
    const promptName = prompt('Enter GitHub username:', window.currentUsername || '');
    if (promptName) {
      initForUser(promptName.trim());
    }
  });

  // Save username from onboarding screen
  $('#saveUser').addEventListener('click', async () => {
    const val = $('#usernameInput').value.trim();
    if (!val) return alert('Please enter a username.');
    await initForUser(val);
  });

  // Back button from repo detail
  $('#detailBack').addEventListener('click', () => {
    showContent();
  });

  // Open current repo on GitHub in new tab
  $('#openOnGitHub').addEventListener('click', () => {
    const url = $('#openOnGitHub').dataset.url;
    if (!url) return;
    // open in a new tab (browser API)
    browser.tabs.create({ url });
  });

  // Load stored username or show onboarding
  const stored = await getStoredUsername();
  if (!stored) {
    showOnboard();
  } else {
    $('#usernameInput').value = stored;
    await initForUser(stored);
  }
});


/* =========================================================
   DATA FETCHING HELPERS
   ========================================================= */
async function fetchJSON(url) {
  const r = await fetch(url, { headers: { 'Accept': 'application/vnd.github.v3+json' } });

  if (r.status === 404) throw new Error('not_found');
  if (!r.ok) throw new Error(`HTTP ${r.status}`);

  const json = await r.json();
  return { json, response: r };
}

async function getUserProfile(username) {
  const { json } = await fetchJSON(`${API}/users/${encodeURIComponent(username)}`);
  return json;
}

async function getUserRepos(username) {
  // Fetch up to 100 public repos owned by the user (sorted by updated)
  const { json } = await fetchJSON(
    `${API}/users/${encodeURIComponent(username)}/repos?per_page=100&type=owner&sort=updated`
  );
  return json;
}

async function getRepoInfo(owner, repo) {
  const { json } = await fetchJSON(`${API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);
  return json;
}

async function getRepoLanguages(owner, repo) {
  const { json } = await fetchJSON(`${API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/languages`);
  return json;
}

/* Get pull request count (use per_page=1 trick to read Link header) */
async function getPullCount(owner, repo) {
  try {
    const url = `${API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls?state=all&per_page=1`;
    const r = await fetch(url, { headers: { 'Accept': 'application/vnd.github.v3+json' } });
    if (!r.ok) {
      const arr = await r.json();
      return Array.isArray(arr) ? arr.length : 0;
    }

    const link = r.headers.get('Link');
    if (!link) {
      const arr = await r.json();
      return Array.isArray(arr) ? arr.length : 0;
    }

    // parse last page number
    const lastMatch = link.match(/&?page=(\d+)>; rel="last"/) || link.match(/page=(\d+)>; rel="last"/);
    if (lastMatch && lastMatch[1]) return parseInt(lastMatch[1], 10);

    const relLast = /<([^>]+)>;\s*rel="last"/.exec(link);
    if (relLast) {
      const u = new URL(relLast[1]);
      const p = u.searchParams.get('page');
      if (p) return parseInt(p, 10);
    }

    const arr = await r.json();
    return Array.isArray(arr) ? arr.length : 0;

  } catch (err) {
    console.warn('pull count error', owner, repo, err);
    return null;
  }
}

/* Get commit count (per_page=1 trick) */
async function getCommitCount(owner, repo) {
  try {
    const url = `${API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?per_page=1`;
    const r = await fetch(url, { headers: { 'Accept': 'application/vnd.github.v3+json' } });

    if (r.status === 409) {
      // empty repo
      return 0;
    }

    if (!r.ok) {
      const arr = await r.json();
      return Array.isArray(arr) ? arr.length : 0;
    }

    const link = r.headers.get('Link');
    if (!link) {
      const arr = await r.json();
      return Array.isArray(arr) ? arr.length : 0;
    }

    const lastMatch = link.match(/&?page=(\d+)>; rel="last"/) || link.match(/page=(\d+)>; rel="last"/);
    if (lastMatch && lastMatch[1]) return parseInt(lastMatch[1], 10);

    const relLast = /<([^>]+)>;\s*rel="last"/.exec(link);
    if (relLast) {
      const u = new URL(relLast[1]);
      const p = u.searchParams.get('page');
      if (p) return parseInt(p, 10);
    }

    const arr = await r.json();
    return Array.isArray(arr) ? arr.length : 0;

  } catch (err) {
    console.warn('commit count error', owner, repo, err);
    return null;
  }
}


/* =========================================================
   RENDER HELPERS: SVG OCTICONS (small set)
   ========================================================= */
function octiconStar() {
  return `<svg class="octicon" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor"
    d="M8 12.026L3.472 14l.932-4.044L1 7.528l4.26-.37L8 3.5l2.74 3.658 4.26.37-3.404 2.428L12.528 14z"></path></svg>`;
}

function octiconFork() {
  return `<svg class="octicon" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor"
    d="M5 3.09a1.91 1.91 0 1 0 0-3.82 1.91 1.91 0 0 0 0 3.82zM11 3.09a1.91 1.91 0 1 0 0-3.82 1.91 1.91 0 0 0 0 3.82zM11 5.5c.06 0 .12 0 .18-.01V8c0 1.1-.9 2-2 2H9v3.4c0 .88-.72 1.6-1.6 1.6h0c-.88 0-1.6-.72-1.6-1.6V10H6c-1.1 0-2-.9-2-2V5.49C4.12 5.5 7.5 5.5 11 5.5z"></path></svg>`;
}

function octiconIssue() {
  return `<svg class="octicon" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor"
    d="M8 0a8 8 0 1 0 0 16A8 8 0 0 0 8 0zm.75 4.75a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0zM8 6.5a.75.75 0 0 0-.75.75v3.75c0 .414.336.75.75.75s.75-.336.75-.75V7.25A.75.75 0 0 0 8 6.5z"></path></svg>`;
}

function octiconCommit() {
  return `<svg class="octicon" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor"
    d="M10.5 7A2.5 2.5 0 1 0 7 9.5 2.5 2.5 0 0 0 10.5 7zM12 3.5A1.5 1.5 0 1 0 10.5 2 1.5 1.5 0 0 0 12 3.5zM4 3.5A1.5 1.5 0 1 0 2.5 2 1.5 1.5 0 0 0 4 3.5zM4 12.5A1.5 1.5 0 1 0 2.5 11 1.5 1.5 0 0 0 4 12.5z"></path></svg>`;
}

function octiconLanguage() {
  return `<svg class="octicon" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor"
    d="M2 2h12v12H2z"></path></svg>`;
}

/* =========================================================
   RENDER: PROFILE
   ========================================================= */
function renderProfile(profile, totalStars) {
  const c = $('#profileCard');

  c.innerHTML = `
    <img class="avatar" src="${profile.avatar_url}" alt="avatar"/>
    <div class="profile-meta">
      <h3>${profile.name || profile.login}</h3>
      <div class="muted">@${profile.login}</div>
      <p>${profile.bio || ''}</p>

      <div class="stats-row">
        <div class="stat">${octiconStar()} ${totalStars} total stars</div>
        <div class="stat">Repos: ${profile.public_repos}</div>
        <div class="stat">Followers: ${profile.followers}</div>
        <div class="stat">Following: ${profile.following}</div>
      </div>
    </div>
  `;

  // extras
  const extras = [];
  if (profile.company) extras.push(`Company: ${escapeHtml(profile.company)}`);
  if (profile.location) extras.push(`Location: ${escapeHtml(profile.location)}`);
  if (profile.email) extras.push(`Email: ${escapeHtml(profile.email)}`);
  if (profile.blog) extras.push(`Website: ${escapeHtml(profile.blog)}`);
  extras.push(`Public gists: ${profile.public_gists}`);
  extras.push(`Account created: ${new Date(profile.created_at).toLocaleDateString()}`);

  $('#profileExtras').innerHTML = extras.map(e => `<div class="muted">${e}</div>`).join('');
}

/* =========================================================
   RENDER: REPOS SKELETON
   ========================================================= */
function renderReposSkeleton() {
  $('#reposList').innerHTML = `<div class="muted">Loading repos…</div>`;
}

/* =========================================================
   RENDER: REPO LIST
   ========================================================= */
async function renderRepos(repos, owner) {
  const list = $('#reposList');
  list.innerHTML = '';

  if (!repos || repos.length === 0) {
    list.innerHTML = `<div class="muted">No public repos found.</div>`;
    return;
  }

  // Only fetch commit/pull counts for the first N repos to avoid very many calls.
  const limit = 12;
  const toCount = repos.slice(0, limit);

  // Kick off commit & pull promises for top repos
  const commitPromises = toCount.map(r => getCommitCount(owner, r.name));
  const pullPromises   = toCount.map(r => getPullCount(owner, r.name));

  // Render each repo card (simple, uses repo object fields)
  for (let i = 0; i < repos.length; i++) {
    const r = repos[i];

    const repoEl = document.createElement('div');
    repoEl.className = 'repo';
    repoEl.dataset.owner = owner;
    repoEl.dataset.repo = r.name;

    const desc = r.description ? `<div class="desc">${escapeHtml(r.description)}</div>` : '';
    const stars = r.stargazers_count ?? 0;
    const forks = r.forks_count ?? 0;
    const issues = r.open_issues_count ?? 0;         // includes PRs
    const watchers = r.watchers_count ?? 0;
    const lang = r.language || '';

    // badges use octicons (no emoji)
    repoEl.innerHTML = `
      <div class="top">
        <div class="name">${escapeHtml(r.name)}</div>
        <div class="lang muted">${escapeHtml(lang)}</div>
      </div>

      ${desc}

      <div class="bottom">
        <div class="badge">${octiconStar()} ${stars}</div>
        <div class="badge">${octiconFork()} ${forks}</div>
        <div class="badge">${octiconIssue()} ${issues}</div>
        <div class="badge">${octiconCommit()} <span class="commit-badge">…</span></div>
        <div class="badge">${octiconLanguage()} ${watchers}</div>
      </div>
    `;

    // Click handler: open repo detail panel
    repoEl.addEventListener('click', async () => {
      await showRepoDetails(owner, r.name);
    });

    list.appendChild(repoEl);
  }

  // await commit & pull counts for top repos and fill commit badges
  const commitCounts = await Promise.all(commitPromises);
  const pullCounts   = await Promise.all(pullPromises);

  // find all commit-badge spans and set values for those first `limit` repos
  const commitBadges = document.querySelectorAll('.commit-badge');
  for (let i = 0; i < commitBadges.length; i++) {
    const val = commitCounts[i];
    commitBadges[i].textContent = val === null ? 'commits: ?' : `commits: ${val}`;
    commitBadges[i].classList.remove('muted');
  }

  // If there are more repos than counted, show note
  if (repos.length > limit) {
    const more = document.createElement('div');
    more.className = 'muted';
    more.style.marginTop = '8px';
    more.textContent = `Showing ${limit} of ${repos.length} repos — commit counts fetched for top ${limit} (to avoid rate limits).`;
    list.appendChild(more);
  }
}


/* =========================================================
   SHOW REPO DETAILS (panel inside popup)
   ========================================================= */
async function showRepoDetails(owner, repo) {
  try {
    // show loading UI in detail panel
    $('#repoDetail').innerHTML = `<div class="muted">Loading repository details…</div>`;
    showRepoDetailView();

    // fetch repo info, languages, commit & pull counts
    const repoInfo = await getRepoInfo(owner, repo);
    const languages = await getRepoLanguages(owner, repo);
    const commits = await getCommitCount(owner, repo);
    const pulls = await getPullCount(owner, repo);

    // render detail UI
    renderRepoDetails(repoInfo, languages, commits, pulls);

    // store the GitHub URL on the "Open on GitHub" button
    $('#openOnGitHub').dataset.url = repoInfo.html_url;

  } catch (err) {
    console.error('Failed loading repo detail', err);
    $('#repoDetail').innerHTML = `<div class="muted">Failed to load repository details.</div>`;
  }
}

function renderRepoDetails(info, languages, commits, pulls) {
  // languages -> top language string
  const langKeys = Object.keys(languages || {});
  const topLang = langKeys.length ? langKeys[0] : (info.language || '—');

  // License
  const license = info.license ? info.license.spdx_id || info.license.name : 'No license';

  // Size in KB -> convert to MB string
  const sizeKb = info.size || 0;
  const sizeStr = sizeKb >= 1024 ? (sizeKb / 1024).toFixed(2) + ' MB' : sizeKb + ' KB';

  // Build detail HTML
  $('#detailTitle').textContent = info.name;

  $('#repoDetail').innerHTML = `
    <div style="display:flex;gap:10px;align-items:center;">
      <img src="${info.owner.avatar_url}" alt="owner" style="width:36px;height:36px;border-radius:6px;object-fit:cover"/>
      <div style="flex:1">
        <div style="font-weight:700">${escapeHtml(info.full_name)}</div>
        <div class="muted" style="font-size:13px">${escapeHtml(info.description || '')}</div>
      </div>
    </div>

    <div class="repo-detail">
      <div class="row">
        <div class="label">⭐ Stars</div>
        <div class="value">${info.stargazers_count}</div>
      </div>

      <div class="row">
        <div class="label">🍴 Forks</div>
        <div class="value">${info.forks_count}</div>
      </div>

      <div class="row">
        <div class="label">🐛 Open issues</div>
        <div class="value">${info.open_issues_count}</div>
      </div>

      <div class="row">
        <div class="label">🔀 Pull requests (total)</div>
        <div class="value">${pulls === null ? '?' : pulls}</div>
      </div>

      <div class="row">
        <div class="label">🧾 Commits</div>
        <div class="value">${commits === null ? '?' : commits}</div>
      </div>

      <div class="row">
        <div class="label">📁 Size</div>
        <div class="value">${sizeStr}</div>
      </div>

      <div class="row">
        <div class="label">🧭 Default branch</div>
        <div class="value">${escapeHtml(info.default_branch)}</div>
      </div>

      <div class="row">
        <div class="label">🗓️ Created</div>
        <div class="value">${new Date(info.created_at).toLocaleString()}</div>
      </div>

      <div class="row">
        <div class="label">🕒 Last updated</div>
        <div class="value">${new Date(info.updated_at).toLocaleString()}</div>
      </div>

      <div class="row">
        <div class="label">📜 License</div>
        <div class="value">${escapeHtml(license)}</div>
      </div>

      <div class="row">
        <div class="label">💻 Top language</div>
        <div class="value">${escapeHtml(topLang)}</div>
      </div>
    </div>
  `;
}


/* =========================================================
   HELPERS
   ========================================================= */
function escapeHtml(s) {
  if (!s) return '';
  return s.replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

/* =========================================================
   MAIN INITIALIZER
   ========================================================= */
async function initForUser(username) {
  username = username.trim();
  if (!username) return;

  window.currentUsername = username;
  await setStoredUsername(username);

  showContent();
  hide($('#onboard'));

  try {
    // Loading indicators
    $('#profileCard').innerHTML = `<div class="muted">Loading profile…</div>`;
    renderReposSkeleton();

    // Fetch profile and repos
    const profile = await getUserProfile(username);
    const repos = await getUserRepos(username);

    // compute total stars across repos
    let totalStars = 0;
    for (const r of repos) totalStars += (r.stargazers_count || 0);

    // render UI
    renderProfile(profile, totalStars);

    // sort repos by stars desc then updated
    repos.sort((a, b) => (b.stargazers_count || 0) - (a.stargazers_count || 0));

    await renderRepos(repos, username);

  } catch (err) {
    console.error(err);

    if (err.message === 'not_found') {
      alert('User not found on GitHub. Check the username.');
      showOnboard();
    } else {
      alert('Error fetching data. Check your network or GitHub rate limits (unauthenticated requests are limited).');
      showOnboard();
    }
  }
}
