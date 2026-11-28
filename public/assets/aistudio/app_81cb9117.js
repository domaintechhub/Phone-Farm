// PhoneFarm dashboard logic.
const $ = (s) => document.querySelector(s);
const grid = $('#grid');
const statusEl = $('#status');
const devices = new Map(); // id -> {info, ws, img, ...}

function setStatus(msg) { statusEl.textContent = msg || ''; }

async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data; try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!res.ok) throw new Error(data.error || res.statusText || ('HTTP ' + res.status));
  return data;
}

async function loadModels() {
  try {
    const { models } = await api('/models');
    window.__models = models || [];
    refreshModelSelect();
  } catch (e) { /* ignore */ }
}

function refreshModelSelect() {
  const platform = $('#platform').value;
  const sel = $('#model');
  const models = (window.__models || []).filter(m => m.platform === platform);
  sel.innerHTML = '';
  models.forEach(m => {
    const o = document.createElement('option');
    o.value = m.model; o.textContent = m.model;
    sel.appendChild(o);
  });
  // sensible defaults
  const def = platform === 'ios' ? 'iPhone 15' : 'Pixel 8';
  if (models.some(m => m.model === def)) sel.value = def;
}

$('#platform').addEventListener('change', () => {
  refreshModelSelect();
  $('#real-help').classList.toggle('hidden', $('#kind').value !== 'real');
});
$('#kind').addEventListener('change', () => {
  $('#real-help').classList.toggle('hidden', $('#kind').value !== 'real');
});

async function addDevice() {
  const platform = $('#platform').value;
  const model = $('#model').value || undefined;
  const kind = $('#kind').value;
  const url = $('#url').value.trim() || undefined;
  setStatus('Launching ' + platform + '…');
  try {
    let res;
    if (kind === 'emulated') {
      res = await api('/devices/emulated', { method: 'POST', body: { platform, model, url } });
    } else if (platform === 'android') {
      res = await api('/devices/android', { method: 'POST', body: { url } });
    } else {
      const wda = prompt('WebDriverAgent / Appium base URL (on a Mac):', 'http://127.0.0.1:8100');
      if (!wda) { setStatus('cancelled'); return; }
      res = await api('/devices/ios', { method: 'POST', body: { wda_base: wda, model, url } });
    }
    const info = res.device;
    addDeviceTile(info);
    connectStream(info.id);
    setStatus('Added ' + info.name);
  } catch (e) {
    setStatus('Error: ' + e.message);
    alert('Could not launch device:\n' + e.message);
  }
}

function screenCssPx(info) {
  const s = info.screen || { width: 1080, height: 2400, scale: 2.625 };
  return { w: Math.round(s.width / s.scale), h: Math.round(s.height / s.scale), physicalW: s.width, physicalH: s.height, scale: s.scale };
}

function addDeviceTile(info) {
  const css = screenCssPx(info);
  const frameClass = info.platform === 'ios' ? 'frame-ios' : 'frame-android';
  const el = document.createElement('div');
  el.className = 'phone ' + frameClass;
  el.dataset.id = info.id;
  el.innerHTML = `
    <div class="meta">
      <span class="name">${escapeHtml(info.name)}</span>
      <span>
        <span class="badge ${info.platform}">${info.platform}</span>
        <span class="badge ${info.kind}">${info.kind}</span>
      </span>
    </div>
    <input class="urlbar" type="text" value="${escapeAttr(info.current_url || '')}" placeholder="URL" />
    <div class="screen-wrap" style="width:${css.w}px; aspect-ratio:${css.w}/${css.h}; max-width:100%;">
      <img class="screen" alt="screen" />
    </div>
    <div class="actions">
      <button data-act="go">Go</button>
      <button data-act="shot">Shot</button>
      <button data-act="back">Back</button>
      <button data-act="scrollup">▲</button>
      <button data-act="scrolldown">▼</button>
      <button data-act="remove">✕</button>
    </div>
  `;
  const img = el.querySelector('.screen');
  const urlbar = el.querySelector('.urlbar');

  // navigate
  const go = () => { const u = normalizeUrl(urlbar.value); if (u) api('/sessions/' + info.id + '/navigate', { method: 'POST', body: { url: u } }).catch(e => setStatus(e.message)); };
  el.querySelector('[data-act="go"]').addEventListener('click', go);
  urlbar.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });

  el.querySelector('[data-act="back"]').addEventListener('click', () => api('/sessions/' + info.id + '/input', { method: 'POST', body: { type: 'back' } }).catch(() => {}));
  el.querySelector('[data-act="scrollup"]').addEventListener('click', () => api('/sessions/' + info.id + '/input', { method: 'POST', body: { type: 'scroll', dx: 0, dy: -400 } }).catch(() => {}));
  el.querySelector('[data-act="scrolldown"]').addEventListener('click', () => api('/sessions/' + info.id + '/input', { method: 'POST', body: { type: 'scroll', dx: 0, dy: 400 } }).catch(() => {}));
  el.querySelector('[data-act="shot"]').addEventListener('click', () => { window.open('/api/sessions/' + info.id + '/screenshot', '_blank'); });
  el.querySelector('[data-act="remove"]').addEventListener('click', () => removeDevice(info.id));

  // tap forwarding: map click to device CSS px
  img.addEventListener('click', (e) => {
    const rect = img.getBoundingClientRect();
    // object-fit: contain — compute actual rendered image box
    const natW = img.naturalWidth || css.physicalW;
    const natH = img.naturalHeight || css.physicalH;
    const scale = Math.min(rect.width / natW, rect.height / natH);
    const dispW = natW * scale, dispH = natH * scale;
    const offX = (rect.width - dispW) / 2, offY = (rect.height - dispH) / 2;
    const px = (e.clientX - rect.left - offX) / scale;
    const py = (e.clientY - rect.top - offY) / scale;
    // screenshot is in physical px; CDP/WDA want CSS px on page. convert by device scale.
    const cssX = Math.round(px / css.scale);
    const cssY = Math.round(py / css.scale);
    api('/sessions/' + info.id + '/input', { method: 'POST', body: { type: 'tap', x: cssX, y: cssY } }).catch(() => {});
  });

  grid.appendChild(el);
  devices.set(info.id, { info, el, img, urlbar });
}

function connectStream(id) {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/api/sessions/${id}/stream`);
  const d = devices.get(id); if (d) d.ws = ws;
  ws.onmessage = (ev) => {
    let msg; try { msg = JSON.parse(ev.data); } catch { return; }
    const d = devices.get(id); if (!d) return;
    if (msg.type === 'frame') { d.img.src = 'data:image/png;base64,' + msg.png; }
    else if (msg.type === 'url') { if (document.activeElement !== d.urlbar) d.urlbar.value = msg.url || ''; }
  };
  ws.onclose = () => {};
}

async function removeDevice(id) {
  try { await api('/sessions/' + id, { method: 'DELETE' }); } catch {}
  const d = devices.get(id);
  if (d) { if (d.ws) d.ws.close(); d.el.remove(); }
  devices.delete(id);
}

async function openOnAll() {
  const url = normalizeUrl($('#url').value.trim());
  if (!url) return;
  for (const [id] of devices) {
    api('/sessions/' + id + '/navigate', { method: 'POST', body: { url } }).catch(() => {});
  }
  setStatus('Opening ' + url + ' on ' + devices.size + ' phones');
}

async function scrapeAll() {
  const kind = $('#scrape-kind').value;
  let spec;
  if (kind === 'selector') {
    const selector = $('#scrape-sel').value.trim() || 'body';
    spec = { kind: 'selector', selector, attr: null, limit: null };
  } else {
    spec = { kind };
  }
  setStatus('Scraping…');
  try {
    const { results } = await api('/scrape-all', { method: 'POST', body: spec });
    $('#scrape-json').textContent = JSON.stringify(results, null, 2);
    $('#scrape-out').classList.remove('hidden');
    setStatus('Scraped ' + results.length + ' phones');
  } catch (e) { setStatus('Scrape error: ' + e.message); }
}

function normalizeUrl(u) {
  if (!u) return '';
  if (/^[a-z]+:\/\//i.test(u) || u.startsWith('about:')) return u;
  return 'https://' + u;
}
function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function escapeAttr(s) { return escapeHtml(s); }

$('#add').addEventListener('click', addDevice);
$('#open-all').addEventListener('click', openOnAll);
$('#scrape-all').addEventListener('click', scrapeAll);
$('#scrape-close').addEventListener('click', () => $('#scrape-out').classList.add('hidden'));

loadModels();
