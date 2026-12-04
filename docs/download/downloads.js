(function () {
  'use strict';
  const REPOSITORY = 'BimbolsOFC/Jarvis-Updates';
  const API = 'https://api.github.com/repos/' + REPOSITORY + '/releases';
  const FALLBACK = {
    tag_name: 'Beta-4.6.3', draft: false, prerelease: false,
    html_url: 'https://github.com/' + REPOSITORY + '/releases/tag/Beta-4.6.3',
    assets: [
      {name: 'Jarvis-Setup-Beta-4.6.3.exe', state: 'uploaded', size: 300023353, browser_download_url: 'https://github.com/' + REPOSITORY + '/releases/download/Beta-4.6.3/Jarvis-Setup-Beta-4.6.3.exe'},
      {name: 'Jarvis-Linux-Beta-4.6.3.jarvis-update.zip', state: 'uploaded', size: 41782473, browser_download_url: 'https://github.com/' + REPOSITORY + '/releases/download/Beta-4.6.3/Jarvis-Linux-Beta-4.6.3.jarvis-update.zip'}
    ]
  };

  function versionOf(tag) {
    const match = /^(?:Beta-|v)?([0-9]+(?:\.[0-9]+){1,3})$/.exec(String(tag));
    return match ? match[1] : null;
  }
  function compare(a, b) {
    const first = a.split('.').map(Number), second = b.split('.').map(Number);
    for (let i = 0; i < 4; i++) { const difference = (first[i] || 0) - (second[i] || 0); if (difference) return difference; }
    return 0;
  }
  function approvedAsset(release, kind) {
    if (!release || release.draft !== false || release.prerelease !== false) return null;
    const version = versionOf(release.tag_name);
    if (!version || !Array.isArray(release.assets)) return null;
    const name = kind === 'windows' ? 'Jarvis-Setup-Beta-' + version + '.exe' : 'Jarvis-Linux-Beta-' + version + '.jarvis-update.zip';
    const expected = 'https://github.com/' + REPOSITORY + '/releases/download/' + encodeURIComponent(release.tag_name) + '/' + encodeURIComponent(name);
    const matches = release.assets.filter(asset => asset && asset.name === name && asset.state === 'uploaded' && Number.isSafeInteger(asset.size) && asset.size > 0 && asset.size < 650000000 && asset.browser_download_url === expected);
    if (matches.length !== 1) return null;
    return {version, name, size: matches[0].size, url: expected};
  }
  function newestInstaller(releases) {
    return releases.map(release => approvedAsset(release, 'windows')).filter(Boolean).sort((a, b) => compare(b.version, a.version))[0] || null;
  }
  function plainText(text) {
    return String(text).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*`]/g, '').slice(0, 330);
  }
  function render(latest, installer, live) {
    const version = versionOf(latest.tag_name);
    if (!version || !installer) return;
    document.querySelectorAll('[data-latest-version]').forEach(node => { node.textContent = 'Beta-' + version; });
    document.querySelectorAll('.download-windows').forEach(node => { node.href = installer.url; });
    document.getElementById('installer-meta').textContent = 'Windows installer · Beta-' + installer.version + ' · ' + Math.round(installer.size / 1000000) + ' MB · 64-bit';
    const status = document.getElementById('release-status');
    status.textContent = !live ? 'Live release check unavailable. This verified installer is still available.' : compare(version, installer.version) > 0 ? 'Latest app: Beta-' + version + '. This base installer checks for newer app updates on first launch.' : 'Latest Windows setup, directly from GitHub Releases.';
    document.getElementById('release-link').href = 'https://github.com/' + REPOSITORY + '/releases/tag/' + encodeURIComponent(latest.tag_name);
    const linux = approvedAsset(latest, 'linux');
    const linuxLink = document.getElementById('linux-link');
    linuxLink.href = linux ? linux.url : 'https://github.com/' + REPOSITORY + '/releases';
    linuxLink.textContent = linux ? 'Linux preview' : 'Find Linux releases';
    if (typeof latest.body === 'string') {
      const bullets = latest.body.split(/\r?\n/).filter(line => /^\s*[-*] /.test(line)).slice(0, 3).map(line => plainText(line.replace(/^\s*[-*] /, '')));
      if (bullets.length) {
        const list = document.getElementById('release-highlights'); list.replaceChildren();
        bullets.forEach(text => { const item = document.createElement('li'); item.textContent = text; list.appendChild(item); });
      }
    }
  }
  async function readFeed(path) {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(API + path, {headers: {Accept: 'application/vnd.github+json'}, cache: 'no-store', signal: controller.signal});
      if (!response.ok) throw new Error('Release feed unavailable');
      return await response.json();
    } finally { clearTimeout(timer); }
  }
  async function refreshDownloads() {
    render(FALLBACK, approvedAsset(FALLBACK, 'windows'), false);
    document.getElementById('release-status').textContent = 'Checking the latest GitHub release…';
    try {
      const latest = await readFeed('/latest');
      if (!versionOf(latest.tag_name) || latest.draft !== false || latest.prerelease !== false) throw new Error('Invalid release');
      let installer = approvedAsset(latest, 'windows');
      if (!installer) {
        try { const recent = await readFeed('?per_page=30'); if (Array.isArray(recent)) installer = newestInstaller(recent); } catch (_) { /* The verified base setup can still fetch signed app updates. */ }
      }
      render(latest, installer || approvedAsset(FALLBACK, 'windows'), true);
    } catch (_) { render(FALLBACK, approvedAsset(FALLBACK, 'windows'), false); }
  }
  function setupTabs() {
    const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
    function select(tab, focus) {
      tabs.forEach(item => {
        const chosen = item === tab; item.setAttribute('aria-selected', String(chosen)); item.tabIndex = chosen ? 0 : -1;
        document.getElementById(item.getAttribute('aria-controls')).hidden = !chosen;
      });
      if (focus) tab.focus();
    }
    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => select(tab, false));
      tab.addEventListener('keydown', event => {
        let next = index;
        if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = (index + 1) % tabs.length;
        else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = tabs.length - 1;
        else return;
        event.preventDefault(); select(tabs[next], true);
      });
    });
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = {versionOf, compare, approvedAsset, newestInstaller, plainText, FALLBACK};
  if (typeof document !== 'undefined') {
    setupTabs(); refreshDownloads();
    // Refresh an already-installed phone worker so it keeps the two pages separate.
    if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistration('../').then(registration => registration && registration.update()).catch(() => {});
  }
})();
