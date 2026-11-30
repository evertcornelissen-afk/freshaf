// FreshAF supplier portal.
let me = null;
let map, pin;
let loc = { lat: null, lng: null };
let online = false;
let disconnectSse = null;

const VIEWS = ['view-auth', 'view-status', 'view-dash'];
const show = (view) => { switchView(VIEWS, view); if (view === 'view-auth') ensureRegMap(); };

/* ---------- structured boarding inputs: vehicles + equipment ---------- */
const VEHICLE_TYPES = ['Car', 'Bakkie', 'Van / Kombi', 'Trailer rig', 'Motorbike'];
const EQUIPMENT = {
  carwash: [
    { key: 'pressure_washer', label: 'Pressure washer' },
    { key: 'water_tank', label: 'Water tank', qty: 'Litres' },
    { key: 'generator', label: 'Generator' },
    { key: 'vacuum', label: 'Vacuum cleaner' },
    { key: 'gazebo', label: 'Gazebo / shade cover' },
    { key: 'products', label: 'Own cleaning products' },
  ],
  detailing: [
    { key: 'polisher', label: 'Machine polisher' },
    { key: 'extractor', label: 'Wet / dry extractor' },
    { key: 'steamer', label: 'Steam cleaner' },
    { key: 'coatings', label: 'Ceramic or sealant coatings' },
    { key: 'inspection_light', label: 'Paint inspection light' },
  ],
  laundry: [
    { key: 'washing_machines', label: 'Washing machines', qty: 'Qty' },
    { key: 'tumble_dryers', label: 'Tumble dryers', qty: 'Qty' },
    { key: 'industrial', label: 'Industrial machines', qty: 'Qty' },
    { key: 'iron_station', label: 'Ironing station' },
    { key: 'packaging', label: 'Packaging / garment bags' },
  ],
};

/* ---------- service areas: nationwide, grouped by province, tick as many as you cover ---------- */
const SERVICE_AREAS = {
  'Gauteng': ['Johannesburg CBD', 'Sandton', 'Randburg', 'Roodepoort', 'Soweto', 'Midrand', 'Fourways',
    'Pretoria / Tshwane', 'Centurion', 'Ekurhuleni (East Rand)', 'Kempton Park', 'Benoni', 'Boksburg',
    'Germiston', 'Krugersdorp / West Rand', 'Vereeniging / Vaal'],
  'Western Cape': ['Cape Town CBD & Atlantic Seaboard', 'Southern Suburbs', 'Northern Suburbs', 'Cape Flats',
    'Blaauwberg / West Coast', 'Helderberg / Somerset West', 'Stellenbosch', 'Paarl / Wellington',
    'George', 'Mossel Bay', 'Knysna / Plettenberg Bay', 'Hermanus / Overberg', 'Worcester / Breede Valley'],
  'KwaZulu-Natal': ['Durban', 'Umhlanga', 'Ballito / North Coast', 'Pinetown / Westville', 'Amanzimtoti / South Coast',
    'Pietermaritzburg', 'Richards Bay', 'Newcastle', 'Port Shepstone'],
  'Eastern Cape': ['Gqeberha (Port Elizabeth)', 'East London', 'Mthatha', 'Makhanda', 'Jeffreys Bay'],
  'Free State': ['Bloemfontein', 'Welkom', 'Bethlehem', 'Sasolburg'],
  'Limpopo': ['Polokwane', 'Tzaneen', 'Thohoyandou', 'Mokopane', 'Bela-Bela'],
  'Mpumalanga': ['Mbombela (Nelspruit)', 'Emalahleni (Witbank)', 'Middelburg', 'Secunda'],
  'North West': ['Rustenburg', 'Mahikeng', 'Potchefstroom', 'Klerksdorp', 'Brits / Hartbeespoort'],
  'Northern Cape': ['Kimberley', 'Upington', 'Springbok'],
};
const escAttr = (t) => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function renderAreaPicker() {
  el('area-list').innerHTML = Object.entries(SERVICE_AREAS).map(([prov, towns]) => `
    <div class="area-group" data-prov="${escAttr(prov)}">
      <label class="area-prov"><input type="checkbox" class="area-all" data-prov="${escAttr(prov)}"> <span>${prov}: all areas</span></label>
      ${towns.map((t) => `<label class="area-opt"><input type="checkbox" class="area-check" data-prov="${escAttr(prov)}" value="${escAttr(t)}"> <span>${t}</span></label>`).join('')}
    </div>`).join('');
  el('area-list').addEventListener('change', (e) => {
    const box = e.target;
    if (box.classList.contains('area-all')) {
      document.querySelectorAll(`.area-check[data-prov="${CSS.escape(box.dataset.prov)}"]`).forEach((c) => { c.checked = box.checked; });
    }
    syncAreas();
  });
  el('area-search').addEventListener('input', () => {
    const q = el('area-search').value.trim().toLowerCase();
    document.querySelectorAll('.area-group').forEach((g) => {
      const provHit = g.dataset.prov.toLowerCase().includes(q);
      let any = false;
      g.querySelectorAll('.area-opt').forEach((o) => {
        const hit = !q || provHit || o.textContent.toLowerCase().includes(q);
        o.classList.toggle('hidden', !hit);
        any = any || hit;
      });
      g.classList.toggle('hidden', !any);
    });
  });
  // A chip's x unticks that area.
  el('area-chips').addEventListener('click', (e) => {
    const b = e.target.closest('.area-chip-x');
    if (!b) return;
    document.querySelectorAll('.area-check').forEach((c) => {
      if (b.dataset.prov ? c.dataset.prov === b.dataset.prov : c.value === b.dataset.area) c.checked = false;
    });
    syncAreas();
  });
  syncAreas();
}

function selectedAreas() {
  return [...document.querySelectorAll('.area-check:checked')].map((c) => c.value);
}

function syncAreas() {
  // A province box shows ticked only when every area in it is.
  document.querySelectorAll('.area-all').forEach((all) => {
    const boxes = [...document.querySelectorAll(`.area-check[data-prov="${CSS.escape(all.dataset.prov)}"]`)];
    const n = boxes.filter((c) => c.checked).length;
    all.checked = n === boxes.length;
    all.indeterminate = n > 0 && n < boxes.length;
  });
  const picked = selectedAreas();
  el('area-summary').textContent = picked.length
    ? `${picked.length} area${picked.length === 1 ? '' : 's'} selected`
    : 'Choose your service areas';
  // A whole province is one chip, not a dozen.
  const chip = (text, attr, val) => `<span class="area-chip">${text}<button type="button" class="area-chip-x" ${attr}="${escAttr(val)}" aria-label="Remove ${escAttr(text)}">${icon('x')}</button></span>`;
  const fullProv = new Set([...document.querySelectorAll('.area-all')].filter((a) => a.checked).map((a) => a.dataset.prov));
  el('area-chips').innerHTML = [
    ...[...fullProv].map((p) => chip(`${p} (all areas)`, 'data-prov', p)),
    ...[...document.querySelectorAll('.area-check:checked')].filter((c) => !fullProv.has(c.dataset.prov)).map((c) => chip(c.value, 'data-area', c.value)),
  ].join('');
}

// One line for the record: grouped by province, plus anything typed under "Other".
function serviceAreaText() {
  const byProv = {};
  document.querySelectorAll('.area-check:checked').forEach((c) => { (byProv[c.dataset.prov] ||= []).push(c.value); });
  const parts = Object.entries(byProv).map(([prov, towns]) =>
    towns.length === SERVICE_AREAS[prov].length ? `${prov} (all)` : `${prov}: ${towns.join(', ')}`);
  const other = el('reg-area-other').value.trim();
  if (other) parts.push(`Other: ${other}`);
  return parts.join('; ');
}

function addVehicleRow(prefill = {}) {
  const row = document.createElement('div');
  row.className = 'row vehicle-row';
  row.style.cssText = 'gap:8px;margin-bottom:9px;flex-wrap:nowrap;align-items:stretch';
  row.innerHTML = `
    <select class="v-type" style="width:130px;flex:none">${VEHICLE_TYPES.map((t) => `<option${t === prefill.type ? ' selected' : ''}>${t}</option>`).join('')}</select>
    <input class="v-model" placeholder="Make & model, e.g. Toyota Hilux" value="${prefill.model || ''}" style="flex:1">
    <input class="v-reg" placeholder="Registration" value="${prefill.reg || ''}" style="width:120px;flex:none">
    <button type="button" class="ghost small v-remove" style="flex:none;color:var(--danger)">${icon('x')}</button>`;
  row.querySelector('.v-remove').onclick = () => row.remove();
  el('vehicles-rows').appendChild(row);
}

function collectVehicles() {
  return [...document.querySelectorAll('.vehicle-row')].map((r) => ({
    type: r.querySelector('.v-type').value,
    model: r.querySelector('.v-model').value.trim(),
    reg: r.querySelector('.v-reg').value.trim(),
  })).filter((v) => v.reg || v.model);
}

/* The detailing tick is only on the form while FreshAF is taking detailing applications
   (the admin switch). Nothing about detailing is promised to a customer by this: it is the
   pro side only. */
async function showDetailingTick() {
  const wrap = el('svc-detailing-wrap'); const hint = el('svc-detailing-hint');
  if (!wrap) return;
  let open = false;
  try { open = !!(await api('/api/pricing')).detailing_signup_open; } catch { open = false; }
  wrap.style.display = open ? '' : 'none';
  if (hint) hint.style.display = open ? '' : 'none';
  if (!open && el('svc-detailing')) el('svc-detailing').checked = false;
}

function renderEquipmentList() {
  // Preserve current state across re-renders when services change.
  const prev = collectEquipmentState();
  const active = [];
  if (el('svc-carwash').checked) active.push(...EQUIPMENT.carwash);
  if (el('svc-detailing')?.checked) active.push(...EQUIPMENT.detailing);
  if (el('svc-laundry').checked) active.push(...EQUIPMENT.laundry);
  el('equipment-list').innerHTML = active.map((item) => {
    const p = prev[item.key] || {};
    return `
    <div class="row" style="padding:7px 0;border-bottom:1px solid var(--border-soft);gap:10px">
      <label style="margin:0;cursor:pointer;flex:1" class="row">
        <input type="checkbox" class="eq-check" data-key="${item.key}" data-label="${item.label}" ${p.checked ? 'checked' : ''} style="width:auto">
        <span style="font-size:.9rem">${item.label}</span>
      </label>
      ${item.qty ? `<input type="number" min="1" class="eq-qty" data-for="${item.key}" placeholder="${item.qty}" value="${p.qty || ''}" style="width:110px;flex:none">` : ''}
    </div>`;
  }).join('') || '<p class="empty">Select at least one service above.</p>';
}

function collectEquipmentState() {
  const state = {};
  document.querySelectorAll('.eq-check').forEach((c) => {
    state[c.dataset.key] = {
      checked: c.checked,
      label: c.dataset.label,
      qty: document.querySelector(`.eq-qty[data-for="${c.dataset.key}"]`)?.value || null,
    };
  });
  return state;
}

function collectEquipment() {
  const items = Object.entries(collectEquipmentState())
    .filter(([, v]) => v.checked)
    .map(([key, v]) => ({ key, label: v.label, qty: v.qty ? Number(v.qty) : null }));
  return { items, other: el('reg-equipment-other').value.trim() };
}

function decorate() {
  el('h-signin').insertAdjacentHTML('afterbegin', icon('user'));
  el('h-apply').insertAdjacentHTML('afterbegin', icon('briefcase'));
  addVehicleRow();
  renderEquipmentList();
  renderAreaPicker();
  el('btn-reg-geolocate')?.insertAdjacentHTML('afterbegin', icon('navigate'));
  el('btn-reg-geolocate')?.addEventListener('click', () => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude: lat, longitude: lng, accuracy } = pos.coords;
        regMap?.showMe(lat, lng, accuracy);
        setRegPin(lat, lng);
        regMap?.flyTo(lat, lng, 16);
      },
      () => showRegError('Could not get your location — tap the map to drop your pin instead.', 'reg-map'),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  });
  const rr = el('reg-radius');
  if (rr) rr.oninput = () => { el('reg-radius-label').textContent = rr.value + ' km'; };
  el('btn-add-vehicle').onclick = () => addVehicleRow();
  el('svc-carwash').addEventListener('change', renderEquipmentList);
  el('svc-laundry').addEventListener('change', renderEquipmentList);
  el('svc-detailing')?.addEventListener('change', renderEquipmentList);
  showDetailingTick();
  el('h-docs').insertAdjacentHTML('afterbegin', icon('shield'));
  el('btn-enable-alerts').insertAdjacentHTML('afterbegin', icon('signal'));
  el('h-avail').insertAdjacentHTML('afterbegin', icon('signal'));
  el('h-offers').insertAdjacentHTML('afterbegin', icon('spark'));
  el('h-requests').insertAdjacentHTML('afterbegin', icon('wallet'));
  el('h-active').insertAdjacentHTML('afterbegin', icon('droplet'));
  el('h-earnings').insertAdjacentHTML('afterbegin', icon('wallet'));
  el('h-wa').insertAdjacentHTML('afterbegin', icon('signal'));
  el('h-history').insertAdjacentHTML('afterbegin', icon('clock'));
  el('btn-sup-geolocate').insertAdjacentHTML('afterbegin', icon('navigate'));
  initScrollChrome();
  addIphoneGuide();
}

// iPhone pros (9 Nov 2026): the App Store app waits on the D-U-N-S number, so on an iPhone the
// pro portal runs from Safari. Added to the Home Screen it opens full screen like an app, and
// (iOS 16.4+) can show job alerts, which a plain Safari tab never can. Shown only on an
// iPhone/iPad that is not already running it from the Home Screen, and not inside our app.
function addIphoneGuide() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = window.navigator.standalone === true
    || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  if (!ios || installed || window.FRESHAF_NATIVE) return;
  let dismissed = false;
  try { dismissed = localStorage.getItem('freshaf_ios_guide_done') === '1'; } catch (e) {}
  if (dismissed) return;
  const shareIcon = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
    + 'stroke-linecap="round" stroke-linejoin="round" aria-label="Share" style="vertical-align:-3px">'
    + '<path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';
  const html = `
    <div class="card ios-guide" role="region" aria-label="Add FreshAF Pro to your Home Screen">
      <h2 style="margin-top:0">Using an iPhone? Put FreshAF Pro on your Home Screen</h2>
      <p class="muted small-text" style="margin-top:-4px">The App Store app is coming soon. Until then this works like an app, and it is how job alerts reach your iPhone.</p>
      <ol class="ios-steps">
        <li>Open <strong>freshaf.io/supplier</strong> in <strong>Safari</strong>.</li>
        <li>Tap the Share button ${shareIcon} at the bottom of the screen.</li>
        <li>Scroll down, tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
        <li>Open <strong>FreshAF Pro</strong> from your Home Screen, sign in, and tap <strong>Enable job alerts</strong>.</li>
      </ol>
      <p class="muted small-text">Job alerts need iOS 16.4 or newer (Settings &gt; General &gt; About &gt; iOS Version).</p>
      <div class="mt"><button type="button" class="secondary small" data-ios-guide-done>Got it</button></div>
    </div>`;
  const spots = [
    [el('view-auth').querySelector('.hero'), 'afterend'],
    [el('view-status'), 'afterbegin'],
    [el('view-dash'), 'afterbegin'],
  ];
  spots.forEach(([node, where]) => { if (node) node.insertAdjacentHTML(where, html); });
  document.querySelectorAll('[data-ios-guide-done]').forEach((b) => {
    b.onclick = () => {
      try { localStorage.setItem('freshaf_ios_guide_done', '1'); } catch (e) {}
      document.querySelectorAll('.ios-guide').forEach((n) => n.remove());
    };
  });
}

function showCustomerNote(u) {
  const h = el('h-apply');
  if (!h || el('customer-note')) return;
  h.insertAdjacentHTML('afterend', `<div class="msg ok" id="customer-note" style="display:block">
    You are signed in to the customer app as <strong>${escapeHtml(u.email || u.name || '')}</strong>.
    A pro account is separate: apply below with a different email address.
    <a href="#" id="customer-note-back">Back to the customer app</a></div>`);
  el('customer-note-back').onclick = (e) => { e.preventDefault(); goPage('/'); };
}

function setWho() {
  el('who').textContent = me ? `${me.name} · ${me.supplier?.business_name || ''}` : '';
  el('btn-logout').classList.toggle('hidden', !me);
  // Signed out: always a clear Sign in in the header, never only the form further down.
  el('btn-go-login').classList.toggle('hidden', !!me);
  el('btn-go-login').onclick = () => {
    show('view-auth');
    const f = el('login-email');
    if (f) { f.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => f.focus(), 350); }
  };
}

async function boot() {
  try {
    decorate();
    const { user } = await api('/api/auth/me');
    if (user && user.role === 'admin') { goPage('/'); return; }
    // A signed-in CUSTOMER who taps "Become a pro" used to be sent straight back to the
    // customer app, so the menu seemed to do nothing (found 9 Nov 2026). Show the pro page
    // instead, with a note: a pro account is separate and needs its own email address.
    const customer = user && user.role !== 'supplier' ? user : null;
    me = customer ? null : user;
    setWho();
    if (!me) {
      show('view-auth');
      hideSplash();
      if (customer) showCustomerNote(customer);
      // Arriving from "Pro sign in" (menu or the Customer | Pro switch): straight to the form.
      if (/signin/.test(location.hash)) setTimeout(() => el('btn-go-login').click(), 150);
      // Arriving from "Become a pro": straight to the application form.
      // A jump, not an animation: on arrival nothing needs to glide, and a jump cannot be
      // interrupted by the page still settling.
      else if (/apply/.test(location.hash)) setTimeout(() => scrollToApply(false), 250);
      return;
    }
    await route();
    hideSplash();
  } catch (e) {
    me = null;
    setWho();
    show('view-auth');
    hideSplash();
  }
}

/* ---------- onboarding checklist ---------- */
// The list itself comes from the server (server/onboarding.js), so what the pro sees
// here is exactly what the admin dashboard and the email say.
async function renderDocs() {
  el('docs-card').classList.remove('hidden');
  const data = await api('/api/supplier/documents');
  const checklist = data.checklist || [];
  const asked = checklist.filter((c) => c.asked && !c.have);

  // When the team has asked for specific things, lead with those.
  const banner = el('docs-asked');
  if (asked.length) {
    banner.classList.remove('hidden');
    banner.innerHTML = `
      <strong style="display:block;margin-bottom:6px">${icon('alert')} We are waiting on ${asked.length === 1 ? 'one thing' : `${asked.length} things`} from you</strong>
      <ul style="margin:0;padding-left:19px;line-height:1.55">
        ${asked.map((c) => `<li><strong>${c.label}</strong> — <span class="muted">${c.ask}</span></li>`).join('')}
      </ul>
      ${data.info_note ? `<p style="margin:10px 0 0"><strong>Note from the team:</strong> ${escapeHtml(data.info_note)}</p>` : ''}
      <p class="muted small-text" style="margin:10px 0 0">Your application is still open — this is not a rejection.
        Anything that is not a file, reply to our email instead.</p>`;
  } else {
    banner.classList.add('hidden');
    banner.innerHTML = '';
  }

  // Top Tier, said once at the top: what it is and what it is worth to them.
  const tier = checklist.find((c) => c.top_tier);
  const tierBox = el('docs-tier');
  if (tierBox && tier) {
    tierBox.className = tier.have ? 'msg ok' : 'msg warn';
    tierBox.style.display = 'block';
    tierBox.innerHTML = tier.have
      ? `${icon('check')} <strong>You are a Top Tier pro.</strong> Customers see your Top Tier badge, and your quote is
         listed above pros without one.`
      : `${icon('spark')} <strong>Become a Top Tier pro.</strong> Send a police clearance (under 6 months old) and
         customers see a Top Tier badge on your quotes, listed above pros without one. It is optional — your
         application does not wait for it.`;
  }

  const docItems = checklist.filter((c) => c.kind === 'doc');
  el('docs-rows').innerHTML = docItems.map((c) => {
    const doc = (data.documents || []).find((d) => d.kind === c.key);
    // The ID and the bank letter are the must-haves. The police clearance is the upgrade:
    // it earns the Top Tier badge rather than holding the application up.
    const flag = c.asked && !c.have
      ? '<span class="pill warn" style="margin-left:7px;font-size:.68rem;padding:2px 9px">Requested</span>'
      : c.required ? '<span class="muted small-text" style="margin-left:7px">Required</span>'
      : c.top_tier ? `<span class="pill ${c.have ? 'ok' : 'warn'}" style="margin-left:7px;font-size:.68rem;padding:2px 9px">${c.have ? 'Top Tier' : 'Top Tier — optional'}</span>`
      : '';
    return `
    <div class="row spread" style="padding:11px 0;border-bottom:1px solid var(--border-soft)">
      <div style="min-width:0">
        <strong style="font-size:.9rem">${c.label}</strong>${flag}
        <div class="muted small-text">${doc ? `${icon('check')} ${escapeHtml(doc.original_name)}` : c.ask}</div>
      </div>
      <div>
        <input type="file" id="file-${c.key}" accept=".jpg,.jpeg,.png,.pdf" class="hidden">
        <button class="secondary small" data-action="openFilePicker" data-arg="file-${c.key}">${doc ? 'Replace' : 'Upload'}</button>
      </div>
    </div>`;
  }).join('');

  docItems.forEach(({ key: kind }) => {
    el(`file-${kind}`).onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const fd = new FormData();
        fd.append('kind', kind);
        fd.append('file', file);
        // Through apiUrl/authHeaders like every other call, so it also works inside the app.
        const res = await fetch(apiUrl('/api/supplier/documents'), {
          method: 'POST', body: fd, headers: authHeaders(), credentials: API_CREDENTIALS,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Upload failed');
        toast(data.request_settled
          ? 'That was the last outstanding item — your application is back in review'
          : 'Document uploaded', 'ok');
        renderDocs();
      } catch (err) { showError('docs-error', err.message); }
    };
  });
}

/* ---------- your prices (the pro sets what FreshAF pays them per job) ---------- */
let priceCat = null;
let returnTrip = null;

// Laundry pros choose their own rate for returning laundry to a second address, up to the
// maximum FreshAF publishes to customers. Blank = paid the maximum.
function returnTripHtml(t) {
  if (!t) return '';
  const max = (t.max_cents / 100).toFixed(2);
  return `
    <h3 style="margin-top:18px">Laundry return trip</h3>
    <p class="muted small-text">When a customer wants their laundry brought back to a different address.
      The first ${t.free_km} km are free; after that you charge your own rate per km, up to R${max}.
      The trip never pays more than R${Math.round(t.cap_cents / 100)}. Leave it blank to charge the maximum.</p>
    <div class="row" style="flex-wrap:nowrap;gap:8px;align-items:center;padding:10px 0">
      <label for="return-rate" style="margin:0;flex:1">Your rate per km</label>
      <span class="muted small-text">R</span>
      <input id="return-rate" type="number" min="0" max="${max}" step="0.5" style="width:110px" inputmode="decimal"
             value="${t.rate_cents != null ? (t.rate_cents / 100) : ''}" placeholder="${max}">
    </div>`;
}

/* The price card lives in the dashboard, but a pro whose application is still in review
   needs it too. There is only one card (one set of field ids), so it is moved between the
   two views: slotId to put it on the status page, null to put it back in the dashboard. */
function movePricesCard(slotId) {
  const card = el('prices-card');
  if (!card) return;
  if (slotId) {
    const slot = el(slotId);
    if (!slot) return;
    if (card.parentElement !== slot) slot.appendChild(card);
    card.style.maxWidth = '520px';
    card.style.margin = '18px auto 0';
  } else {
    const home = el('prices-home');
    if (home && card.previousElementSibling !== home) home.insertAdjacentElement('afterend', card);
    card.style.maxWidth = '';
    card.style.margin = '';
  }
}

async function renderPrices() {
  const data = await api('/api/supplier/prices');
  priceCat = data.services;
  returnTrip = data.return_trip || null;
  const svcKeys = Object.keys(priceCat);
  if (!svcKeys.length) { el('prices-box').innerHTML = '<p class="empty">No services on your account.</p>'; return; }
  el('prices-box').innerHTML = svcKeys.map((k) => {
    const s = priceCat[k];
    return `
    <h3 style="margin-top:14px">${s.name}</h3>
    ${s.pending_approval ? `<p class="muted small-text">Set these now. They are saved straight away and
      start earning the day FreshAF approves you for ${s.name.toLowerCase()} and opens it to customers.</p>` : ''}
    ${s.packages.map((p) => `
      <div class="row spread" style="padding:10px 0;border-bottom:1px solid var(--border-soft);gap:14px">
        <div style="flex:1;min-width:150px">
          <strong style="font-size:.92rem">${p.name}</strong>
          <div class="muted small-text">${p.desc}</div>
        </div>
        ${p.quote_only ? '<span class="muted small-text" style="max-width:150px;text-align:right">Quoted per car: you price each request</span>' : `
        <div class="row" style="flex-wrap:nowrap;gap:8px;align-items:center">
          <span class="muted small-text">R</span>
          <input type="number" min="20" max="20000" step="10" style="width:110px"
                 data-svc="${k}" data-pkg="${p.key}"
                 value="${p.price_cents != null ? Math.round(p.price_cents / 100) : ''}"
                 placeholder="${Math.round(p.suggested_cents / 100)}">
        </div>`}
      </div>`).join('')}
    <p class="muted small-text mt">${s.unitLabel} adjusts this automatically:
      ${s.units.map((u) => `${u.name} ×${u.mult}`).join(' · ')}</p>`;
  }).join('') + returnTripHtml(returnTrip);
}

el('btn-save-prices').onclick = () => withBusy(el('btn-save-prices'), 'Saving…', async () => {
  try {
    const prices = [...document.querySelectorAll('#prices-box input[data-pkg]')]
      .filter((i) => i.value !== '')
      .map((i) => ({ service: i.dataset.svc, package: i.dataset.pkg, price_cents: Math.round(Number(i.value) * 100) }));
    const body = { prices };
    const rateInput = el('return-rate');
    if (rateInput) {
      const v = rateInput.value.trim().replace(',', '.');
      if (v !== '' && !(Number(v) >= 0)) throw new Error('Enter your return-trip rate as a number of rand per km');
      if (v !== '' && returnTrip && Number(v) * 100 > returnTrip.max_cents) {
        throw new Error(`The most you can charge for the return trip is R${(returnTrip.max_cents / 100).toFixed(2)} per km`);
      }
      body.return_per_km_cents = v === '' ? null : Math.round(Number(v) * 100);
    }
    if (!prices.length && !rateInput) throw new Error('Enter at least one price so customers can book you');
    await api('/api/supplier/prices', { method: 'POST', body });
    const okBox = el('prices-ok');
    okBox.textContent = 'Prices saved — this is exactly what you get paid.';
    okBox.style.display = 'block';
    setTimeout(() => { okBox.style.display = 'none'; }, 4000);
    toast('Your prices are saved', 'ok');
    renderPrices();
  } catch (e) { showError('prices-error', e.message); }
});

/* ---------- detailing: apply, see the decision, choose car wash or not ----------
   A second approval on top of the normal one. The card lives on the dashboard for
   approved pros and under the documents for pros still in review, so a detailer can send
   both at once. It stays hidden until FreshAF opens detailing applications. */
const DETAILING_BOXES = ['detailing-card', 'detailing-card-status'];

async function renderDetailing(boxId) {
  for (const id of DETAILING_BOXES) if (id !== boxId && el(id)) { el(id).innerHTML = ''; el(id).classList.add('hidden'); }
  const box = el(boxId);
  if (!box) return;
  let d;
  try { d = await api('/api/supplier/detailing'); } catch { box.classList.add('hidden'); return; }
  if (!d.signup_open && !d.status) { box.classList.add('hidden'); box.innerHTML = ''; return; }
  box.classList.remove('hidden');
  const head = `<h2>${icon('spark')} Detailing jobs</h2>`;
  const err = '<div class="msg error" id="detailing-error"></div>';

  if (d.status === 'pending') {
    box.innerHTML = `${head}
      <div class="msg warn" style="display:block">${icon('clock')} Your detailing application is being reviewed.</div>
      <p class="muted small-text">You can set your detailing prices under <strong>Your prices</strong> while you wait.
        FreshAF adds ${d.fee_pct}% on top for the customer, and you are paid your full price.</p>
      <p class="muted small-text">${d.photos.length} photos sent · ${escapeHtml(d.link || '')}</p>
      <p class="muted small-text">We will let you know here and by email as soon as it is decided.</p>`;
    return;
  }

  if (d.status === 'approved') {
    box.innerHTML = `${head}
      <div class="msg ok" style="display:block">${icon('check')} You are approved for detailing.</div>
      <p class="muted small-text">Set your detailing prices under <strong>Your prices</strong>. FreshAF adds ${d.fee_pct}% on top
        for the customer, and you are paid your full price. Detailing is always booked ahead, so every request
        comes with its date and time. Paint correction and ceramic are always quoted per car.</p>
      ${d.booking_open ? '' : '<p class="muted small-text"><strong>Customers cannot book detailing yet.</strong> We will tell you the day it opens.</p>'}
      ${err}
      <label class="row" style="gap:10px;align-items:center;margin-top:10px;font-weight:600">
        <input type="checkbox" id="detailing-carwash" style="width:auto" ${d.carwash ? 'checked' : ''}>
        Also send me everyday car wash requests
      </label>`;
    el('detailing-carwash').onchange = async (e) => {
      try {
        await api('/api/supplier/detailing/carwash', { method: 'POST', body: { enabled: e.target.checked } });
        toast(e.target.checked ? 'You will get car wash requests too' : 'Detailing requests only from now on', 'ok');
        renderPrices().catch(() => {});
      } catch (er) { e.target.checked = !e.target.checked; showError('detailing-error', er.message); }
    };
    return;
  }

  // Not applied yet, or declined and free to apply again.
  const enough = d.photos.length >= d.min_photos;
  box.innerHTML = `${head}
    ${d.intent && !d.status ? `<div class="msg warn" style="display:block">${icon('alert')} You told us you also do detailing.
      Add your photos below to apply — this is the only way detailing jobs reach you.</div>` : ''}
    ${d.status === 'declined' ? `<div class="msg error" style="display:block">Your last detailing application was not approved.
      ${d.reason ? `Reason: ${escapeHtml(d.reason)}` : ''} You can update it below and apply again.</div>` : ''}
    <p class="muted small-text">Do proper detailing: interior, machine polish, ceramic? Apply to get detailing requests.
      They are booked ahead and you set your own price. FreshAF adds ${d.fee_pct}% on top for the customer, and you are paid your full price.</p>
    <p class="muted small-text"><strong>We need:</strong> at least ${d.min_photos} photos of detailing work you did yourself
      (before and after is best), and a link to your Google reviews, website or Instagram.</p>
    ${err}
    <div id="detailing-photos">${d.photos.length
      ? d.photos.map((p) => `<div class="row spread" style="padding:8px 0;border-bottom:1px solid var(--border-soft)">
          <span class="small-text">${icon('check')} ${escapeHtml(p.original_name || 'photo')}</span>
          <button class="ghost small" data-remove-photo="${p.id}">Remove</button></div>`).join('')
      : '<p class="empty">No photos yet.</p>'}</div>
    <p class="muted small-text">${d.photos.length} of at least ${d.min_photos} photos · JPG or PNG, up to 5 MB each, ${d.max_photos} at most.</p>
    <input type="file" id="detailing-file" accept=".jpg,.jpeg,.png" multiple class="hidden">
    <div class="row mt"><button class="secondary small" id="btn-detailing-photos" ${d.photos.length >= d.max_photos ? 'disabled' : ''}>Add photos</button></div>
    <label for="detailing-link">Link to your reviews, website or Instagram</label>
    <input id="detailing-link" maxlength="300" placeholder="e.g. instagram.com/yourbusiness" value="${escapeHtml(d.link || '')}">
    <div class="row mt"><button id="btn-detailing-apply" ${enough ? '' : 'disabled'}>${d.status === 'declined' ? 'Apply again' : 'Apply for detailing'}</button></div>`;

  el('btn-detailing-photos').onclick = () => el('detailing-file').click();
  el('detailing-file').onchange = async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    let added = 0;
    for (const file of files) {
      const fd = new FormData();
      fd.append('photo', file);
      try {
        const res = await fetch(apiUrl('/api/supplier/detailing/photos'), {
          method: 'POST', body: fd, headers: authHeaders(), credentials: API_CREDENTIALS,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Upload failed');
        added++;
      } catch (er) { showError('detailing-error', `${file.name}: ${er.message}`); break; }
    }
    if (added) toast(`${added} photo${added === 1 ? '' : 's'} added`, 'ok');
    renderDetailing(boxId);
  };
  box.querySelectorAll('[data-remove-photo]').forEach((b) => b.onclick = async () => {
    try {
      await api(`/api/supplier/detailing/photos/${b.dataset.removePhoto}/remove`, { method: 'POST' });
      renderDetailing(boxId);
    } catch (er) { showError('detailing-error', er.message); }
  });
  el('btn-detailing-apply').onclick = () => withBusy(el('btn-detailing-apply'), 'Sending…', async () => {
    try {
      await api('/api/supplier/detailing/apply', { method: 'POST', body: { link: el('detailing-link').value } });
      toast('Detailing application sent', 'ok');
      renderDetailing(boxId);
    } catch (er) { showError('detailing-error', er.message); }
  });
}

el('radius-km').oninput = () => { el('radius-label').textContent = el('radius-km').value + ' km'; };

/* ---------- push job alerts ---------- */
async function subscribePush() {
  const reg = await navigator.serviceWorker.ready;
  const { key } = await api('/api/push/key');
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
}

async function refreshAlertsButton() {
  // Inside the iOS / Android app: native push, not web push.
  const np = window.FreshAFNative && window.FreshAFNative.push;
  if (np && np.available) {
    const st = await np.enable(false); // refreshes the token if already allowed
    const show = st === 'prompt' || st === 'denied' || st === 'off';
    el('btn-enable-alerts').classList.toggle('hidden', !show);
    el('alerts-hint').classList.toggle('hidden', !show);
    // The page's own hint ends "On iPhone, first add FreshAF Pro to your home screen". That
    // is the website's instruction; in the installed app it is wrong, so replace it.
    el('alerts-hint').textContent = 'Job alerts notify you of new offers even when this app is closed.';
    return;
  }
  const supported = 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
  el('btn-enable-alerts').classList.toggle('hidden', !supported || Notification.permission === 'granted');
  el('alerts-hint').classList.toggle('hidden', !supported || Notification.permission === 'granted');
  if (supported && Notification.permission === 'granted') {
    subscribePush().catch(() => {}); // keep the subscription fresh
  }
}

el('btn-enable-alerts').onclick = async () => {
  try {
    const np = window.FreshAFNative && window.FreshAFNative.push;
    if (np && np.available) {
      const st = await np.enable(true);
      if (st === 'denied') throw new Error('Notifications are switched off for FreshAF. Turn them on in your phone Settings > FreshAF > Notifications.');
      if (st !== 'granted') throw new Error('Job alerts are not available in the app yet. You will still get them on WhatsApp.');
      toast('Job alerts enabled. You will be notified even when the app is closed.', 'ok');
      refreshAlertsButton();
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Notifications were not allowed — enable them in your browser settings');
    await subscribePush();
    toast('Job alerts enabled — you will be notified even when the app is closed', 'ok');
    refreshAlertsButton();
  } catch (e) { showError('dash-error', e.message); }
};

async function route() {
  const s = me.supplier;
  if (!s || s.status === 'approved') { await enterDash(); return; }
  show('view-status');
  if (s.status === 'pending') renderDocs().catch(() => {});
  else el('docs-card').classList.add('hidden');
  if (s.status === 'pending') renderDetailing('detailing-card-status').catch(() => {});
  else { el('detailing-card-status').classList.add('hidden'); el('detailing-card-status').innerHTML = ''; }
  // A pro waiting on approval can already set their prices (detailing included, once they
  // have applied for it), so nothing is left to do on the day they are approved.
  if (s.status === 'pending') {
    movePricesCard('prices-slot'); renderPrices().catch(() => {}); renderBaseCard();
    moveSupplyCard('supply-slot'); renderSupply();
  } else {
    movePricesCard(null); el('base-card')?.classList.add('hidden'); moveSupplyCard(null);
  }
  const heading = el('status-heading'); const detail = el('status-detail'); const ic = el('status-icon');
  if (s.status === 'pending' && (s.info_needed || []).length) {
    // Pending, but we are waiting on them — say so here rather than leaving them to
    // believe the delay is on our side.
    ic.innerHTML = icon('alert', 'xl');
    ic.style.color = 'var(--warn)';
    heading.textContent = 'We need a few things from you';
    detail.textContent = 'Your application is still open. Send in the items listed below and it goes straight back into review.';
  } else if (s.status === 'pending') {
    ic.innerHTML = icon('clock', 'xl');
    ic.style.color = 'var(--warn)';
    heading.textContent = 'Application under review';
    detail.textContent = 'The FreshAF team is checking your details. You will be able to accept jobs as soon as you are approved — this page updates automatically.';
  } else if (s.status === 'rejected') {
    ic.innerHTML = icon('x', 'xl');
    ic.style.color = 'var(--danger)';
    heading.textContent = 'Application not approved';
    detail.textContent = s.status_reason ? `Reason: ${s.status_reason}` : 'Contact admin@freshaf.io for more information.';
  } else {
    ic.innerHTML = icon('alert', 'xl');
    ic.style.color = 'var(--danger)';
    heading.textContent = 'Account suspended';
    detail.textContent = s.status_reason ? `Reason: ${s.status_reason}` : 'Contact admin@freshaf.io.';
  }
  listenAccountUpdates();
}

function listenAccountUpdates() {
  if (disconnectSse) disconnectSse();
  disconnectSse = connectEvents({
    account_update: async () => {
      const { user } = await api('/api/auth/me');
      me = user;
      if (me.supplier?.status === 'approved') toast('Your account has been approved — welcome aboard', 'ok');
      route();
    },
  }, async () => {
    // Approved (or asked for a document) while the app was closed: show it on return.
    const before = `${me?.supplier?.status}|${me?.supplier?.info_needed || ''}`;
    const { user } = await api('/api/auth/me');
    me = user;
    if (`${me?.supplier?.status}|${me?.supplier?.info_needed || ''}` !== before) route();
  });
}

async function enterDash() {
  online = !!me.supplier?.online;
  if (me.supplier?.lat != null) loc = { lat: me.supplier.lat, lng: me.supplier.lng };
  const warn = el('no-base-warn');
  if (warn) {
    const missing = me.supplier?.lat == null;
    warn.style.display = missing ? 'block' : 'none';
    warn.textContent = missing
      ? 'No jobs can reach you yet. Tap the map above to mark where you work from, set how far you travel, then go online.'
      : '';
  }
  renderOnline();
  refreshAlertsButton();
  if (me.supplier?.radius_km) {
    el('radius-km').value = me.supplier.radius_km;
    el('radius-label').textContent = me.supplier.radius_km + ' km';
  }
  moveSupplyCard(null); renderSupply();
  movePricesCard(null); // back in the dashboard if a review page borrowed it
  await renderPrices(); // the job cards name packages from this catalogue
  renderDetailing('detailing-card').catch(() => {});
  await Promise.all([refreshOffers(), refreshJobs(), refreshEarnings(), refreshAlerts(), refreshRequests()]); // content first, then reveal
  show('view-dash');
  initMap();
  openDeepLink();
  maybeFirstRunSetup(); // app only: alerts + location, asked once with the reason
  if (disconnectSse) disconnectSse();
  disconnectSse = connectEvents({
    quote_request: (data) => {
      ping();
      toast(data.auto_quoted
        ? 'New request nearby — your published price was sent automatically'
        : 'New request nearby — accept or decline it', 'info');
      refreshRequests();
    },
    job_booked: (data) => {
      ping();
      toast(`New booking #${data.order_id} — you earn ${rand(data.earns_cents || 0)}. It is in your active jobs.`, 'ok');
      refreshJobs();
      refreshRequests();
      if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification(`New booking #${data.order_id} — you earn ${rand(data.earns_cents || 0)}`, {
            body: 'Tap to open FreshAF Pro', icon: '/img/icon-192.png', tag: `job-${data.order_id}`,
          });
        } catch {}
      }
    },
    job_reminder: (data) => {
      ping();
      toast(`Order #${data.order_id} is waiting for you. Tap “On my way” when you set off.`, 'error');
      refreshJobs();
    },
    quote_result: (data) => {
      // A win is announced by job_booked (with sound and a notification); this only refreshes.
      if (data.won) { refreshRequests(); refreshJobs(); return; }
      else if (data.pending_payment) toast('Customer chose you — waiting on their payment', 'info');
      refreshRequests();
      refreshJobs();
    },
    offer: (data) => {
      ping();
      toast('New job offer nearby', 'info');
      refreshOffers();
      // System notification when the tab is in the background.
      if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification(`New job — ${rand(data.order?.price_cents || 0)}`, {
            body: `${data.distance_km} km away · tap to view`,
            icon: '/img/icon-192.png', tag: `offer-${data.offer_id}`,
          });
        } catch {}
      }
    },
    offer_expired: () => refreshOffers(),
    job_cancelled: () => { toast('A job was cancelled by the customer', 'error'); refreshJobs(); refreshOffers(); },
    account_update: async () => { const { user } = await api('/api/auth/me'); me = user; route(); },
    order_update: () => refreshJobs(),
  }, () => Promise.all([refreshRequests(), refreshJobs(), refreshOffers(), refreshEarnings()]));
}

function ping() {
  // Soft two-tone chime for a new offer.
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const g = ctx.createGain();
    g.connect(ctx.destination);
    g.gain.value = 0.06;
    [880, 1175].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = 'sine'; o.frequency.value = f; o.connect(g);
      o.start(ctx.currentTime + i * 0.14);
      o.stop(ctx.currentTime + i * 0.14 + 0.16);
    });
  } catch { /* no audio available */ }
}

function initMap() {
  if (map) return;
  map = FreshMap.create('sup-map', [loc.lat ?? -29.0, loc.lng ?? 24.5], loc.lat != null ? 15 : 5, setPin); // SA until set
  if (loc.lat != null) setPin(loc.lat, loc.lng);
}


/* ---------- home base on the application form ----------
   Jobs are offered by distance from a pin, so an approved pro with no pin can never be
   sent work. Asking for it here (23 Nov 2026) means a pro is dispatchable the moment
   they are approved, instead of waiting for them to open the app and tap the map. */
let regMap = null;
let regLoc = { lat: null, lng: null };

function setRegPin(lat, lng) {
  regLoc = { lat, lng };
  regMap?.pin(lat, lng);
  const box = el('reg-pin-status');
  if (box) box.innerHTML = `${icon('pin')} Pin set — ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

function ensureRegMap() {
  if (!el('reg-map')) return;
  if (regMap) { regMap.invalidateSize?.(); return; }
  regMap = FreshMap.create('reg-map', [regLoc.lat ?? -29.0, regLoc.lng ?? 24.5],
    regLoc.lat != null ? 15 : 5, setRegPin); // the whole of SA until they pick a spot
  if (regLoc.lat != null) setRegPin(regLoc.lat, regLoc.lng);
}

/* ---------- work area while the application is still in review ---------- */
let baseMap = null;
let baseLoc = { lat: null, lng: null };

function setBasePin(lat, lng) {
  baseLoc = { lat, lng };
  baseMap?.pin(lat, lng);
  const box = el('base-pin-status');
  if (box) box.innerHTML = `${icon('pin')} Pin set — ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

function renderBaseCard() {
  const card = el('base-card');
  if (!card) return;
  card.classList.remove('hidden');
  const s = me?.supplier;
  if (s?.lat != null) baseLoc = { lat: s.lat, lng: s.lng };
  if (s?.radius_km) {
    el('base-radius').value = s.radius_km;
    el('base-radius-label').textContent = s.radius_km + ' km';
  }
  if (!baseMap) {
    baseMap = FreshMap.create('base-map', [baseLoc.lat ?? -29.0, baseLoc.lng ?? 24.5],
      baseLoc.lat != null ? 15 : 5, setBasePin);
  } else baseMap.invalidateSize?.();
  if (baseLoc.lat != null) setBasePin(baseLoc.lat, baseLoc.lng);
}

el('base-radius').oninput = () => { el('base-radius-label').textContent = el('base-radius').value + ' km'; };

el('btn-base-geolocate').onclick = () => {
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude: lat, longitude: lng, accuracy } = pos.coords;
      baseMap?.showMe(lat, lng, accuracy);
      setBasePin(lat, lng);
      baseMap?.flyTo(lat, lng, 16);
    },
    () => showError('base-error', 'Could not get your location — tap the map instead.'),
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
  );
};

el('btn-base-save').onclick = () => withBusy(el('btn-base-save'), 'Saving…', async () => {
  try {
    if (baseLoc.lat == null) throw new Error('Tap the map to drop your pin first');
    await api('/api/supplier/base', { method: 'POST', body: {
      lat: baseLoc.lat, lng: baseLoc.lng, radius_km: Number(el('base-radius').value) } });
    if (me.supplier) { me.supplier.lat = baseLoc.lat; me.supplier.lng = baseLoc.lng; me.supplier.radius_km = Number(el('base-radius').value); }
    el('base-error').textContent = '';
    const ok = el('base-ok');
    ok.textContent = 'Saved. Jobs near this pin will reach you as soon as you are approved.';
    ok.style.display = 'block';
  } catch (e) { showError('base-error', e.message); }
});

/* ---------- what the pro brings (30 Nov 2026) ----------
   Mirrors the price card: one card, moved into the review page while an application is
   open and back onto the dashboard once they are approved. */
function moveSupplyCard(slotId) {
  const card = el('supply-card');
  if (!card) return;
  if (slotId) {
    const slot = el(slotId);
    if (!slot) return;
    if (card.parentElement !== slot) slot.appendChild(card);
    card.style.maxWidth = '520px'; card.style.margin = '18px auto 0';
  } else {
    const home = el('supply-home');
    if (home && card.previousElementSibling !== home) home.insertAdjacentElement('afterend', card);
    card.style.maxWidth = ''; card.style.margin = '';
  }
}

function renderSupply() {
  const s = me?.supplier;
  if (!s) return;
  if (el('sup-brings-water')) el('sup-brings-water').checked = !!s.brings_water;
  if (el('sup-brings-power')) el('sup-brings-power').checked = !!s.brings_power;
}

el('btn-supply-save').onclick = () => withBusy(el('btn-supply-save'), 'Saving…', async () => {
  try {
    const body = {
      brings_water: !!el('sup-brings-water').checked,
      brings_power: !!el('sup-brings-power').checked,
    };
    await api('/api/supplier/supply', { method: 'POST', body });
    if (me.supplier) { me.supplier.brings_water = body.brings_water; me.supplier.brings_power = body.brings_power; }
    el('supply-error').textContent = '';
    const ok = el('supply-ok');
    ok.textContent = body.brings_water && body.brings_power
      ? 'Saved. You can be sent to any address, with or without a tap and a plug.'
      : 'Saved. We will only send you addresses that have what you need.';
    ok.style.display = 'block';
  } catch (e) { showError('supply-error', e.message); }
});
function setPin(lat, lng) {
  loc = { lat, lng };
  map.pin(lat, lng);
  el('sup-pin-status').innerHTML = `${icon('pin')} Location — ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

el('btn-sup-geolocate').onclick = () => {
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude: lat, longitude: lng, accuracy } = pos.coords;
      map.showMe(lat, lng, accuracy);
      setPin(lat, lng);
      map.flyTo(lat, lng, 16);
    },
    () => showError('dash-error', 'Could not get your location — tap the map instead.'),
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
  );
};

function renderOnline() {
  const pill = el('online-pill');
  pill.textContent = online ? 'Online — receiving jobs' : 'Offline';
  pill.className = `pill ${online ? 'ok live' : 'bad'}`;
  el('btn-toggle-online').textContent = online ? 'Go offline' : 'Go online';
}

el('btn-toggle-online').onclick = async () => {
  try {
    if (!online && (loc.lat == null)) throw new Error('Set your location first (tap the map or use your location)');
    await api('/api/supplier/online', { method: 'POST', body: {
      online: !online, lat: loc.lat, lng: loc.lng, radius_km: Number(el('radius-km').value) } });
    online = !online;
    renderOnline();
    toast(online ? 'You are online — jobs will come to you' : 'You are offline', online ? 'ok' : 'info');
  } catch (e) { showError('dash-error', e.message); }
};

async function refreshOffers() {
  const { offers } = await api('/api/supplier/offers');
  if (!offers.length) {
    el('offers-box').innerHTML = '<p class="empty">No offers right now. Stay online — jobs appear here instantly.</p>';
    return;
  }
  el('offers-box').innerHTML = offers.map((o) => `
    <div class="offer-card">
      <div class="row spread">
        <strong>${svcBadge(o.order.service)} <span class="nowrap">Order #${o.order.id} — ${rand(o.order.price_cents)}</span></strong>
        <span class="pill warn">${o.distance_km} km away</span>
      </div>
      <p class="muted small-text" style="margin-top:8px">${icon('pin')} ${escapeHtml(o.order.address)}</p>
      <p class="small-text" style="margin-top:5px">${jobWhat(o.order)} · ${o.order.payment_method === 'cash' ? `Collect ${rand(o.order.amount_due_cents)} cash` : 'Paid online'}${o.order.callout_fee_cents > 0 ? ` · incl. ${rand(o.order.callout_fee_cents)} callout` : ''}</p>
      ${o.order.notes ? `<p class="muted small-text">Note: ${escapeHtml(o.order.notes)}</p>` : ''}
      ${supplyLine(o.order)}
      <div class="row mt">
        <button class="small" data-action="acceptOffer" data-arg="${o.offer_id}">Accept job</button>
        <button class="ghost small" data-action="declineOffer" data-arg="${o.offer_id}">Decline</button>
      </div>
    </div>`).join('');
}

window.acceptOffer = async (id) => {
  try {
    await api(`/api/supplier/offers/${id}/accept`, { method: 'POST' });
    toast('Job accepted — head to the customer', 'ok');
    await Promise.all([refreshOffers(), refreshJobs()]);
  } catch (e) { showError('dash-error', e.message); refreshOffers(); }
};
window.declineOffer = async (id) => {
  await api(`/api/supplier/offers/${id}/decline`, { method: 'POST' });
  refreshOffers();
};

const NEXT_LABEL = {
  carwash: { accepted: 'Start driving — en route', en_route: 'Arrived — start wash', in_progress: 'Finish job' },
  detailing: { accepted: 'Start driving — en route', en_route: 'Arrived — start detail', in_progress: 'Finish job' },
  laundry: { accepted: 'Start collection run', en_route: 'Collected — start laundering', in_progress: 'Laundered — out for delivery' },
};
// Turn-by-turn in the phone's own maps app.
// Only shown for work done at the customer's address; laundry is collected, so it never
// applies there. A tick is what IS there, not what the pro needs.
function supplyLine(o) {
  if (!o?.needs_supply) return '';
  const chip = (on, yes, no) => `<span class="pill ${on === 1 ? 'ok' : 'bad'}" style="margin-right:6px">${on === 1 ? yes : no}</span>`;
  if (o.has_water == null && o.has_power == null) return '';
  return `<div style="margin-top:6px">${chip(o.has_water, 'Tap on site', 'No tap')}${chip(o.has_power, 'Plug on site', 'No plug')}</div>`;
}

const navLink = (lat, lng, label) => (lat == null ? '' : `<a class="btn secondary small" target="_blank" rel="noopener"
  href="https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving">${icon('pin')} ${label}</a>`);

// Where this job goes next: the collection until it is collected, then the drop-off.
function jobAddresses(o) {
  const dropOff = o.return_to || { address: o.address, lat: o.lat, lng: o.lng };
  const collecting = ['accepted', 'en_route'].includes(o.status);
  let html = `<p class="muted small-text" style="margin-top:8px">${icon('pin')} ${o.service === 'laundry' ? '<strong>Collect:</strong> ' : ''}${escapeHtml(o.address)}</p>`;
  if (o.return_to) {
    const r = o.return_to;
    html += `<p class="muted small-text">${icon('pin')} <strong>Return to:</strong> ${escapeHtml(r.address)}</p>
      <p class="muted small-text">Receiver: ${escapeHtml(r.receiver || '')}${r.window_start ? ` · from ${escapeHtml(r.window_start)}` : ''}${r.notes ? ` · ${escapeHtml(r.notes)}` : ''}</p>`;
  }
  html += `<div class="row mt">${collecting
    ? navLink(o.lat, o.lng, o.service === 'laundry' ? 'Navigate to collection' : 'Navigate')
    : o.service === 'laundry' ? navLink(dropOff.lat, dropOff.lng, 'Navigate to drop-off') : ''}</div>`;
  return html;
}

// The laundry drop-off: a photo and who took it. Closes the job.
function handoverForm(o) {
  return `<div class="mt" data-handover="${o.id}">
    <label>Photo of the handover</label>
    <input type="file" accept="image/*" capture="environment" class="ho-photo">
    <label>Who received it?</label>
    <input class="ho-receiver" maxlength="80" value="${escapeHtml(o.return_to?.receiver || '')}" placeholder="Name of the person who took it">
    <div class="mt"><button data-action="submitHandover" data-arg="${o.id}">Handed over — finish job</button></div>
  </div>`;
}
window.submitHandover = async (orderId) => {
  const box = document.querySelector(`[data-handover="${orderId}"]`);
  const photo = box.querySelector('.ho-photo').files[0];
  const receiver = box.querySelector('.ho-receiver').value.trim();
  if (!photo) { showError('dash-error', 'Take a photo of the laundry being handed over'); return; }
  if (!receiver) { showError('dash-error', 'Enter the name of the person who received it'); return; }
  const fd = new FormData();
  fd.append('receiver', receiver);
  fd.append('photo', photo);
  try {
    const res = await fetch(apiUrl(`/api/supplier/jobs/${orderId}/handover`), {
      method: 'POST', body: fd, headers: authHeaders(), credentials: API_CREDENTIALS,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not save the handover');
    toast('Handed over — job complete, the customer has been told', 'ok');
    await Promise.all([refreshJobs(), refreshEarnings()]);
  } catch (e) { showError('dash-error', e.message); }
};
// What the job is, in the words the customer chose from: "Wash & Vacuum · SUV / Bakkie".
// The card used to print our internal keys ("wash vac · suv"). priceCat only lists the
// services this pro offers and loads with the dashboard, so fall back to the tidied key.
function jobWhat(o) {
  const svc = priceCat && priceCat[o.service];
  const pkg = svc && (svc.packages || []).find((p) => p.key === o.package);
  const unit = svc && (svc.units || []).find((u) => u.key === o.vehicle);
  const tidy = (k) => String(k || '').replace(/_/g, ' ');
  return `${escapeHtml(pkg ? pkg.name : tidy(o.package))} · ${escapeHtml(unit ? unit.name : tidy(o.vehicle))}`;
}
const svcBadge = (s) => `<span class="pill ${s === 'laundry' ? 'ok' : 'warn'}" style="margin-right:6px">${serviceName(s)}</span>`;

// Booked jobs: South African wall time, the same on any phone whatever its time zone.
const SET_OFF_HOURS = 2;
const bookedWall = (text) => Date.parse(`${String(text).replace(' ', 'T').slice(0, 16)}:00Z`);
const wallLabel = (ms) => new Date(ms).toLocaleString('en-ZA', {
  weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC',
});
// A booked job that is not due yet: shown with its time, and no "Start driving" until
// SET_OFF_HOURS before it (the server refuses earlier too).
const upcoming = (o) => o.status === 'accepted' && o.scheduled_for
  && Date.now() + 2 * 3600e3 < bookedWall(o.scheduled_for) - SET_OFF_HOURS * 3600e3;

async function refreshJobs() {
  const { active, history } = await api('/api/supplier/jobs');
  // Jobs to do now first, then bookings in time order.
  active.sort((a, b) => (upcoming(a) - upcoming(b))
    || (a.scheduled_for ? bookedWall(a.scheduled_for) : 0) - (b.scheduled_for ? bookedWall(b.scheduled_for) : 0));
  if (!active.length) {
    el('active-box').innerHTML = '<p class="empty">No jobs yet. Jobs you are booked for appear here.</p>';
  } else {
    el('active-box').innerHTML = active.map((o) => `
      <div data-job="${o.id}">
        <div class="row spread">
          <strong>${svcBadge(o.service)} <span class="nowrap">Order #${o.id} — ${rand(o.price_cents)}</span></strong>
          <span class="pill ${upcoming(o) ? 'ok' : 'warn live'}">${upcoming(o) ? 'Booked' : statusLabel(o.status, o.service)}</span>
        </div>
        ${o.scheduled_for ? `<p class="small-text" style="margin-top:6px;color:var(--accent-dim);font-weight:700">${icon('clock')} Booked for ${wallLabel(bookedWall(o.scheduled_for))}</p>` : ''}
        ${jobAddresses(o)}
        ${supplyLine(o)}
        <p class="small-text" style="margin-top:5px">${jobWhat(o)} · ${o.payment_method === 'cash' ? `Collect ${rand(o.amount_due_cents)} cash on completion` : 'Paid online'}${o.callout_fee_cents > 0 ? ` · incl. ${rand(o.callout_fee_cents)} callout` : ''}${o.return_leg_fee_cents > 0 ? ` · incl. ${rand(o.return_leg_fee_cents)} return trip` : ''}</p>
        ${o.notes ? `<p class="muted small-text">Note: ${escapeHtml(o.notes)}</p>` : ''}
        ${o.status === 'out_for_delivery'
          ? handoverForm(o)
          : upcoming(o)
            ? `<p class="muted small-text mt">Upcoming. You can set off from ${wallLabel(bookedWall(o.scheduled_for) - SET_OFF_HOURS * 3600e3)}.</p>`
            : `<div class="mt"><button data-action="advanceJob" data-arg="${o.id}">${(NEXT_LABEL[o.service] || NEXT_LABEL.carwash)[o.status] || 'Update'}</button></div>`}
      </div>`).join('<hr class="divider">');
  }
  if (!history.length) {
    el('history-box').innerHTML = '<p class="empty">Nothing yet.</p>';
  } else {
    el('history-box').innerHTML = '<div class="table-scroll"><table><thead><tr><th>Order</th><th>Status</th><th>Total</th></tr></thead><tbody>' +
      history.map((o) => `<tr><td>${serviceName(o.service)} #${o.id}</td><td><span class="pill ${statusPillClass(o.status)}">${statusLabel(o.status, o.service)}</span></td><td>${rand(o.price_cents)}</td></tr>`).join('') +
      '</tbody></table></div>';
  }
}

// Links in WhatsApp, email and phone notifications: /supplier?job=42 opens FreshAF Pro on that
// job with its next step ("Start driving", "Arrived", …) highlighted, one tap from starting.
// ?offer=… (job alerts and price requests) opens on the requests and offers. A pro who is
// signed out signs in first; the link survives that, because sign-in does not reload the page.
function openDeepLink() {
  const params = new URLSearchParams(location.search);
  const job = params.get('job');
  const offer = params.get('offer');
  if (!job && !offer) return;
  history.replaceState(null, '', location.pathname); // a refresh should not jump again
  if (job) {
    const card = document.querySelector(`#active-box [data-job="${CSS.escape(job)}"]`);
    if (!card) {
      toast(`Order #${job} is no longer active — see your job history`, 'info');
      el('history-box').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    card.classList.add('job-focus');
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const btn = card.querySelector('button');
    if (btn) {
      btn.focus({ preventScroll: true });
      toast(`Order #${job}: tap “${btn.textContent.trim()}” when you set off`, 'info');
    }
    setTimeout(() => card.classList.remove('job-focus'), 6000);
    return;
  }
  const target = document.querySelector('#offers-box .offer, #offers-box > div:not(.empty)') ? el('offers-box') : el('requests-box');
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

window.advanceJob = async (orderId) => {
  try {
    const { order } = await api(`/api/supplier/jobs/${orderId}/advance`, { method: 'POST' });
    if (order.status === 'completed') toast('Job complete — earnings updated', 'ok');
    await Promise.all([refreshJobs(), refreshEarnings()]);
  } catch (e) { showError('dash-error', e.message); }
};

/* ---------- WhatsApp job alerts ---------- */
let waState = null;

async function refreshAlerts() {
  waState = await api('/api/supplier/alerts');
  if (!waState.whatsapp_available) { el('wa-card').classList.add('hidden'); return; }
  el('wa-card').classList.remove('hidden');
  const phone = (waState.phone || '').replace(/"/g, '&quot;');
  if (waState.phone_verified) {
    el('wa-box').innerHTML = `
      <div class="row spread">
        <div>
          <strong>${escapeHtml(waState.phone || '')}</strong>
          <div class="muted small-text">${waState.codes_enabled ? 'Verified: ' : ''}new bookings and job offers arrive on WhatsApp.</div>
        </div>
        <label class="row" style="cursor:pointer;margin:0">
          <input type="checkbox" id="wa-toggle" style="width:auto" ${waState.whatsapp_enabled ? 'checked' : ''}>
          <span class="small-text">WhatsApp alerts on</span>
        </label>
      </div>
      <div class="row mt"><button class="ghost small" id="wa-change">Use a different number</button></div>`;
    el('wa-toggle').onchange = async (e) => {
      try {
        await api('/api/supplier/alerts', { method: 'POST', body: { whatsapp_enabled: e.target.checked } });
        toast(e.target.checked ? 'WhatsApp alerts on' : 'WhatsApp alerts off', 'ok');
      } catch (err) { showError('wa-error', err.message); }
    };
    el('wa-change').onclick = () => renderWaEntry('');
    return;
  }
  renderWaEntry(phone);
}

function renderWaEntry(phone) {
  if (waState && !waState.codes_enabled) {
    el('wa-box').innerHTML = `
      <label>Your WhatsApp number</label>
      <input id="wa-phone" placeholder="e.g. 082 555 1234" value="${escAttr(phone || '')}" autocomplete="tel">
      <div class="row mt"><button class="small" id="wa-save">Save number</button></div>`;
    el('wa-save').onclick = () => withBusy(el('wa-save'), 'Saving…', async () => {
      try {
        await api('/api/supplier/phone', { method: 'POST', body: { phone: el('wa-phone').value } });
        toast('Saved. New bookings go to this WhatsApp number', 'ok');
        await refreshAlerts();
      } catch (e) { showError('wa-error', e.message); }
    });
    return;
  }
  el('wa-box').innerHTML = `
    <label>Your WhatsApp number</label>
    <input id="wa-phone" placeholder="e.g. 082 555 1234" value="${escAttr(phone || '')}" autocomplete="tel">
    <div class="row mt"><button class="small" id="wa-send">Send me a code</button></div>`;
  el('wa-send').onclick = () => withBusy(el('wa-send'), 'Sending…', async () => {
    try {
      const r = await api('/api/supplier/phone/verify/send', { method: 'POST', body: { phone: el('wa-phone').value } });
      renderWaConfirm(r.dry_run);
    } catch (e) { showError('wa-error', e.message); }
  });
}

function renderWaConfirm(dryRun) {
  el('wa-box').innerHTML = `
    <p class="muted small-text">We sent a 6-digit code to that number on WhatsApp. Enter it below.
      ${dryRun ? '<br><strong>Test mode:</strong> WhatsApp is not connected yet — the code is in the server log.' : ''}</p>
    <label>Code</label>
    <input id="wa-code" inputmode="numeric" maxlength="6" placeholder="123456">
    <div class="row mt">
      <button class="small" id="wa-confirm">Confirm</button>
      <button class="ghost small" id="wa-back">Change number</button>
    </div>`;
  el('wa-confirm').onclick = () => withBusy(el('wa-confirm'), 'Checking…', async () => {
    try {
      await api('/api/supplier/phone/verify/confirm', { method: 'POST', body: { code: el('wa-code').value } });
      toast('Number verified — WhatsApp job alerts are on', 'ok');
      await refreshAlerts();
    } catch (e) { showError('wa-error', e.message); }
  });
  el('wa-back').onclick = () => renderWaEntry('');
}

/* ---------- job requests (quote them) ---------- */
async function refreshRequests() {
  const data = await api('/api/supplier/quote-requests');
  const box = el('requests-box');
  const list = data.requests || [];
  if (!list.length) {
    box.innerHTML = '<p class="empty">No open requests near you right now. Booked jobs appear here even when you are offline; go online to get "as soon as possible" jobs too.</p>';
    return;
  }
  box.innerHTML = list.map((r) => {
    const quoted = r.my_quote && r.my_quote.status === 'open';
    // Booked ahead (detailing): the detailer accepts the slot at their price, or declines it.
    const ahead = !!r.book_ahead;
    // Every job is accepted by the pro (Evert, 21 Nov 2026); their price list only pre-fills it.
    const prefill = quoted ? Math.round(r.my_quote.price_cents / 100)
      : (r.my_listed_cents ? Math.round(r.my_listed_cents / 100) : '');
    const pill = quoted
      ? `Accepted at ${rand(r.my_quote.price_cents)}`
      : (ahead ? `Answer by ${escapeHtml(r.answer_by || '')}` : 'Waiting for you');
    return `
    <div class="offer-card" data-req="${r.id}" data-ahead="${ahead ? 1 : 0}">
      <div class="row spread">
        <div>
          <strong>${escapeHtml(r.package_name)}</strong>
          <div class="small-text" style="color:var(--accent-dim);font-weight:700">${icon('clock')} ${escapeHtml(r.when_label)}</div>
          <div class="muted small-text">${escapeHtml(r.unit_name)} · ${r.distance_km} km away</div>
          <div class="muted small-text">${escapeHtml(r.address)}</div>
          ${r.notes ? `<div class="muted small-text">Note: ${escapeHtml(r.notes)}</div>` : ''}
          ${supplyLine(r)}
          ${r.return_to ? `<div class="muted small-text"><strong>Return to:</strong> ${escapeHtml(r.return_to.address)} (${r.return_to.distance_km} km from you) · from ${escapeHtml(r.return_to.window_start || '')}</div>` : ''}
        </div>
        <span class="pill ${quoted ? 'ok' : 'warn'}">${pill}</span>
      </div>
      <div class="row mt" style="align-items:flex-end;gap:10px">
        <div style="flex:1;min-width:120px">
          <label style="margin-bottom:4px">Your price (R)</label>
          <input type="number" class="q-price" min="20" max="20000" step="10"
                 value="${prefill}"
                 placeholder="${r.suggested_cents ? Math.round(r.suggested_cents / 100) : '250'}">
        </div>
        <div style="flex:1;min-width:150px">
          <label style="margin-bottom:4px">${ahead ? 'Note for the customer (optional)' : r.scheduled_for ? 'Can you make that time?' : 'When can you come?'}</label>
          <input class="q-when" maxlength="80" value="${quoted ? escapeHtml(r.my_quote.availability || '') : ''}"
                 placeholder="${ahead ? 'e.g. I bring my own water' : r.scheduled_for ? 'e.g. Yes, that works' : 'e.g. Today within the hour'}">
        </div>
      </div>
      ${r.callout_fee_cents ? `<p class="muted small-text mt">Plus ${rand(r.callout_fee_cents)} callout, also yours.</p>` : ''}
      ${r.return_leg_fee_cents ? `<p class="muted small-text">Plus ${rand(r.return_leg_fee_cents)} for the return trip to the second address, also yours.</p>` : ''}
      ${ahead ? '<p class="muted small-text">This is a booked time: accept only if you can make it. The customer may hear from more than one pro and chooses. The job is yours once they book you; you get an alert straight away.</p>' : ''}
      <div class="row mt">
        <button class="small q-send">${quoted ? 'Update my price' : ahead ? 'Accept this booking' : 'Accept this job'}</button>
        <button class="ghost small q-skip">Decline</button>
        <span class="muted small-text q-preview"></span>
      </div>
    </div>`;
  }).join('');

  box.querySelectorAll('.offer-card').forEach((card) => {
    const id = card.dataset.req;
    const priceInput = card.querySelector('.q-price');
    const preview = card.querySelector('.q-preview');
    const showPreview = () => {
      const r = Math.round(Number(priceInput.value));
      preview.textContent = Number.isFinite(r) && r > 0
        ? `FreshAF pays you R${r} for this job` : '';
    };
    priceInput.addEventListener('input', showPreview);
    showPreview();
    card.querySelector('.q-send').onclick = (e) => withBusy(e.target, 'Sending…', async () => {
      try {
        const rands = Math.round(Number(priceInput.value));
        if (!Number.isFinite(rands) || rands <= 0) throw new Error('Enter your price first');
        await api(`/api/supplier/quote-requests/${id}/quote`, {
          method: 'POST',
          body: { price_cents: rands * 100, availability: card.querySelector('.q-when').value },
        });
        toast('Accepted. The customer has been told; the job is yours once they book you.', 'ok');
        await refreshRequests();
      } catch (err) { showError('req-error', err.message); }
    });
    card.querySelector('.q-skip').onclick = async () => {
      try {
        await api(`/api/supplier/quote-requests/${id}/decline`, { method: 'POST' });
        await refreshRequests();
      } catch (err) { showError('req-error', err.message); }
    };
  });
}

async function refreshEarnings() {
  const e = await api('/api/supplier/earnings');
  // FreshAF buys each job from the pro at the pro's own price plus the callout, so a pro
  // is never paid less than they quoted. The only thing they can owe us is the balance of
  // a cash job they collected on our behalf.
  const owed = e.fee_owed_cents > 0
    ? `<div class="stat"><div class="v" style="color:${e.cash_blocked ? '#c0392b' : '#c2711a'}">${rand(e.fee_owed_cents)}</div><div class="l">Owed to FreshAF from cash jobs${e.cash_cap_cents ? ` · limit ${rand(e.cash_cap_cents)}` : ''}</div></div>`
    : '';
  const blocked = e.cash_blocked
    ? `<div class="msg error" style="display:block;grid-column:1/-1">You are holding ${rand(e.fee_owed_cents)} of FreshAF's money from cash jobs, over the ${rand(e.cash_cap_cents)} limit. <strong>You will not be offered jobs until it is settled.</strong> Pay it in and we will clear it straight away.</div>`
    : '';
  el('earnings-box').innerHTML = `
    <div class="stat"><div class="v">${e.jobs}</div><div class="l">Jobs done</div></div>
    <div class="stat"><div class="v">${rand(e.earned_cents)}</div><div class="l">You earned — your price in full</div></div>` + owed + blocked;
}

el('login-form').onsubmit = (e) => { e.preventDefault(); return withBusy(el('btn-login'), 'Signing in…', async () => {
  try {
    const { user } = await api('/api/auth/login', { method: 'POST', body: { email: el('login-email').value.trim().toLowerCase(), password: el('login-password').value } });
    if (user.role !== 'supplier') { goPage('/'); return; }
    me = user; setWho(); route();
  } catch (e) { showError('login-error', e.message); }
}); };

// Sign-up: the pro confirms their WhatsApp number with a code, so new bookings reach them
// from the first one. Asked for only while WhatsApp is connected (see /api/auth/phone-code).
const regPhone = { required: false, sentTo: null, canSkip: false };
(async () => {
  try { regPhone.required = !!(await api('/api/auth/phone-code')).required; } catch { regPhone.required = false; }
  el('btn-reg-code').style.display = regPhone.required ? '' : 'none';
})();
const regPhoneHint = (text, isError) => {
  const h = el('reg-phone-hint');
  h.textContent = text;
  h.style.display = text ? '' : 'none';
  h.style.color = isError ? '#c0392b' : '';
};
el('reg-phone').addEventListener('input', () => {
  if (regPhone.sentTo && el('reg-phone').value !== regPhone.sentTo) {
    regPhoneHint('You changed the number. Tap "Send code" again.', false);
  }
});
el('btn-reg-code').onclick = () => withBusy(el('btn-reg-code'), 'Sending…', async () => {
  try {
    const r = await api('/api/auth/phone-code', { method: 'POST', body: { phone: el('reg-phone').value } });
    regPhone.sentTo = el('reg-phone').value;
    regPhone.canSkip = false;
    el('reg-code-row').style.display = '';
    regPhoneHint(r.dry_run
      ? 'Test mode: the code is in the server log, not on WhatsApp.'
      : 'Code sent. Open WhatsApp and look for the message from FreshAF.', false);
    el('reg-code').focus();
  } catch (e) {
    regPhone.canSkip = !!e.data?.can_skip;
    if (regPhone.canSkip) { regPhone.sentTo = el('reg-phone').value; el('reg-code-row').style.display = 'none'; }
    regPhoneHint(e.message, true);
  }
}).then(() => { if (regPhone.sentTo) el('btn-reg-code').textContent = 'Resend'; });

// Sign-up problems are shown NEXT TO the field that needs fixing, and the page scrolls there.
// Found 9 Nov 2026: the only message box sat at the top of this long form, ~1,400px above the
// Submit button on a phone, and hid itself after 6s, so a pro who missed one box saw nothing
// happen and reported that the app "froze" when they submitted.
const regFieldOf = (id) => ({
  services: el('svc-carwash').closest('.row'),
  area: el('area-chips'),
  base: el('reg-pin-status')?.closest('.row'),
  terms: el('reg-terms').closest('label'),
  phone: el('reg-phone').closest('.row'),
  code: el('reg-code-row').style.display === 'none' ? el('reg-phone').closest('.row') : el('reg-code'),
}[id] || el(id));
function clearRegErrors() {
  document.querySelectorAll('.reg-field-error').forEach((n) => n.remove());
  document.querySelectorAll('.field-invalid').forEach((n) => n.classList.remove('field-invalid'));
  const box = el('reg-error'); box.textContent = ''; box.style.display = '';
}
function showRegError(msg, field) {
  clearRegErrors();
  const after = field && regFieldOf(field);
  if (!after) {
    // No single field to point at (e.g. the server is down): right above the Submit button,
    // where the pro is looking, and it stays until they try again.
    const box = el('reg-error');
    box.textContent = msg;
    box.style.display = 'block';
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  const note = document.createElement('div');
  note.className = 'msg error reg-field-error';
  note.setAttribute('role', 'alert');
  note.style.display = 'block';
  note.textContent = msg;
  after.insertAdjacentElement('afterend', note);
  const input = /^(INPUT|SELECT|TEXTAREA)$/.test(after.tagName) ? after : null;
  if (input) input.classList.add('field-invalid');
  if (field === 'area') el('area-pick').open = true;
  note.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (input && input.type !== 'checkbox') setTimeout(() => input.focus({ preventScroll: true }), 400);
}
// Typing in a field clears its note.
el('view-auth').addEventListener('input', (e) => {
  if (!e.target.classList?.contains('field-invalid')) return;
  e.target.classList.remove('field-invalid');
  const n = e.target.nextElementSibling;
  if (n?.classList.contains('reg-field-error')) n.remove();
});
// Server answers matched to the field they are about.
function serverErrorField(msg) {
  if (/email/i.test(msg)) return 'reg-email';
  if (/password/i.test(msg)) return 'reg-password';
  if (/business name/i.test(msg)) return 'reg-business';
  if (/ID number/i.test(msg)) return 'reg-idnum';
  if (/service you offer/i.test(msg)) return 'services';
  if (/WhatsApp code|6-digit code|Send code|Resend/i.test(msg)) return 'code';
  if (/WhatsApp number/i.test(msg)) return 'phone';
  if (/Terms/i.test(msg)) return 'terms';
  if (/^Name, email/i.test(msg)) return 'reg-name';
  return null;
}
const fail = (msg, field) => Object.assign(new Error(msg), { field });

el('btn-register').onclick = () => withBusy(el('btn-register'), 'Submitting application…', async () => {
  clearRegErrors();
  try {
    if (!el('svc-carwash').checked && !el('svc-laundry').checked) {
      throw fail(el('svc-detailing')?.checked
        ? 'Also tick car wash: detailing is approved separately, so you need an everyday service while we review it'
        : 'Choose at least one service you offer', 'services');
    }
    if (!el('reg-name').value.trim()) throw fail('Enter your full name', 'reg-name');
    if (!el('reg-business').value.trim()) throw fail('Enter your business or trading name. Your own name is fine if you work alone', 'reg-business');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(el('reg-email').value.trim())) throw fail('Enter a valid email address', 'reg-email');
    if (!el('reg-phone').value.trim()) throw fail('Your WhatsApp number is required: new bookings are sent there', 'phone');
    if (regPhone.required) {
      if (!regPhone.sentTo) throw fail('Tap "Send code" to confirm your WhatsApp number', 'phone');
      if (el('reg-phone').value !== regPhone.sentTo) throw fail('You changed your WhatsApp number. Tap "Send code" again', 'phone');
      if (!regPhone.canSkip && !/^\d{6}$/.test(el('reg-code').value.trim())) {
        throw fail('Enter the 6-digit code we sent to your WhatsApp', 'code');
      }
    }
    const idNum = el('reg-idnum').value.replace(/\s/g, '');
    if (!/^\d{13}$/.test(idNum)) throw fail('Your SA ID number is 13 digits', 'reg-idnum');
    const serviceArea = serviceAreaText();
    if (!serviceArea) throw fail('Tick at least one service area, or type it under Other areas', 'area');
    if (regLoc.lat == null) throw fail('Drop a pin where you work from: jobs are offered by distance, so we cannot send you work without it', 'base');
    if (el('reg-password').value.length < 8) throw fail('Choose a password of at least 8 characters', 'reg-password');
    if (el('reg-password').value !== el('reg-password2').value) throw fail('The two passwords do not match. Type the same password in both boxes', 'reg-password2');
    if (!el('reg-terms').checked) throw fail('Please accept the Terms & Conditions to continue', 'terms');
    const services = [];
    if (el('svc-carwash').checked) services.push('carwash');
    if (el('svc-laundry').checked) services.push('laundry');
    const { user } = await api('/api/auth/register', {
      method: 'POST',
      body: {
        role: 'supplier', name: el('reg-name').value, email: el('reg-email').value.trim().toLowerCase(),
        phone: el('reg-phone').value, password: el('reg-password').value,
        business_name: el('reg-business').value, id_number: idNum,
        reg_number: el('reg-regno').value.trim(), vat_number: el('reg-vat').value.trim(),
        service_area: serviceArea,
        lat: regLoc.lat, lng: regLoc.lng, radius_km: Number(el('reg-radius').value),
        vehicles: collectVehicles(), equipment: collectEquipment(),
        services, detailing_intent: !!el('svc-detailing')?.checked, accept_terms: true,
        brings_water: !!el('reg-brings-water')?.checked, brings_power: !!el('reg-brings-power')?.checked,
        phone_code: regPhone.canSkip ? undefined : el('reg-code').value.trim(),
        bank_name: el('reg-bank').value, bank_account: el('reg-account').value, bank_branch: el('reg-branch').value,
      },
    });
    me = user; setWho(); route();
    window.scrollTo(0, 0);
    toast('Application submitted for review', 'ok');
  } catch (e) { showRegError(e.message, e.field || serverErrorField(e.message)); }
});

el('btn-logout').onclick = signOut;

el('btn-delete-account').onclick = async () => {
  const pw = await modal({
    title: 'Delete your account?',
    body: 'Your profile is anonymised permanently and you will stop receiving jobs. Complete or cancel any active job first. Enter your password to confirm.',
    input: 'Password', confirmText: 'Delete my account', danger: true,
  });
  if (pw === null) return;
  try {
    await api('/api/auth/delete-account', { method: 'POST', body: { password: pw } });
    toast('Your account has been deleted', 'info');
    setTimeout(() => window.location.reload(), 1200);
  } catch (e) { toast(e.message, 'error'); }
};

boot();

