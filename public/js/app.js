// FreshAF customer app — home, auth, booking (car wash, detailing, laundry), tracking, account.
let me = null;
let pricing = null;
let pricingFor = null; // whose answer `pricing` is: an account id, or null for signed out
let svc = 'carwash';
let sel = { package: null, unit: null, lat: null, lng: null };
let callout = null;
let map, pin;
let currentOrder = null;
let rateStars = 0;
let disconnectSse = null;

const VIEWS = ['view-home', 'view-login', 'view-register', 'view-service', 'view-order', 'view-track'];
const STEPS = ['searching', 'accepted', 'en_route', 'in_progress', 'completed'];
// Laundry has a drop-off of its own between laundering and delivered.
const STEPS_BY_SERVICE = {
  carwash: STEPS,
  detailing: STEPS,
  laundry: ['searching', 'accepted', 'en_route', 'in_progress', 'out_for_delivery', 'completed'],
};
const STEP_LABELS = {
  carwash: { searching: 'Searching', accepted: 'Accepted', en_route: 'En route', in_progress: 'Washing', completed: 'Done' },
  detailing: { searching: 'Searching', accepted: 'Accepted', en_route: 'En route', in_progress: 'Detailing', completed: 'Done' },
  laundry: { searching: 'Searching', accepted: 'Accepted', en_route: 'Collecting', in_progress: 'Laundering', out_for_delivery: 'Out for delivery', completed: 'Delivered' },
};
const PKG_ICONS = {
  express: 'droplet', wash_vac: 'spark', full_valet: 'shield',
  interior_detail: 'eye', exterior_detail: 'spark', full_detail: 'star', paint_ceramic: 'shield',
  wash_fold: 'shirt', wash_iron: 'spark', bedding: 'home',
};
const SVC_COPY = {
  carwash: { book: 'Book a wash', where: 'Where is the car?', notesPh: 'e.g. White Hilux, keys with security' },
  detailing: { book: 'Book a detail', where: 'Where is the car?', notesPh: 'e.g. Black Ranger, swirl marks on the bonnet, dog hair on the back seat' },
  laundry: { book: 'Book a laundry collection', where: 'Where do we collect?', notesPh: 'e.g. Bag at reception, gate code 4321' },
};

const show = (view) => switchView(VIEWS, view);

function decorate() {
  el('h-signin').insertAdjacentHTML('afterbegin', icon('user'));
  el('h-create').insertAdjacentHTML('afterbegin', icon('spark'));
  el('h-book').insertAdjacentHTML('afterbegin', icon('droplet'));
  el('h-orders').insertAdjacentHTML('afterbegin', icon('clock'));
  el('btn-geolocate').insertAdjacentHTML('afterbegin', icon('navigate'));
  el('btn-saved-address').insertAdjacentHTML('afterbegin', icon('home'));
  el('h-orders-2').insertAdjacentHTML('afterbegin', icon('clock'));
  el('btn-change-service').insertAdjacentHTML('afterbegin', icon('back'));
  el('seg-card').insertAdjacentHTML('afterbegin', icon('card'));
  el('seg-cash').insertAdjacentHTML('afterbegin', icon('cash'));
  el('btn-back-orders').insertAdjacentHTML('afterbegin', icon('back'));
  el('btn-retry-order').insertAdjacentHTML('afterbegin', icon('refresh'));
  el('rate-stars').innerHTML = [1, 2, 3, 4, 5].map((v) =>
    `<button data-v="${v}" aria-label="${v} star"><svg viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg></button>`).join('');
  initScrollChrome();
  el('rate-stars').querySelectorAll('button').forEach((s) => {
    s.onclick = () => {
      rateStars = Number(s.dataset.v);
      el('rate-stars').querySelectorAll('button').forEach((x) => x.classList.toggle('on', Number(x.dataset.v) <= rateStars));
    };
  });
}

function setTopbar() {
  el('btn-account').classList.toggle('hidden', !me);
  el('btn-logout').classList.toggle('hidden', !me);
  el('btn-go-login').classList.toggle('hidden', !!me);
  if (me) el('btn-account').innerHTML = `${icon('user')}<span class="acct-name">${escapeHtml(me.name.split(' ')[0])}</span>`;
}

async function boot() {
  try {
    decorate();
    const { user } = await api('/api/auth/me');
    if (user && user.role !== 'customer') {
      if (user.role === 'supplier') { goPage('/supplier'); return; }
      // Admin lives in the desktop app now, not on this site.
      await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
      alert('Admin accounts sign in through the FreshAF Admin app on your own computer.');
      goPage('/');
      return;
    }
    me = user;
    setTopbar();
    pricing = await api('/api/pricing');
    pricingFor = me ? me.id : null;
    if (!me) {
      renderHomeServices();
      show('view-home');
      hideSplash();
      // A manifest shortcut has to work for someone who has not signed in yet —
      // that is most of the people tapping it. chooseService remembers the choice
      // and sends them to sign-up with it still selected.
      // "Customer sign in" from the menu or the Customer | Pro switch on the pro page.
      if (new URLSearchParams(window.location.search).get('signin')) {
        history.replaceState({}, '', window.FRESHAF_NATIVE ? location.pathname : '/');
        show('view-login');
        return;
      }
      const want = new URLSearchParams(window.location.search).get('service');
      if (bookable(want)) {
        history.replaceState({}, '', '/');
        chooseService(want);
      }
      return;
    }
    await enterApp();
    hideSplash();
  } catch (e) {
    try { renderHomeServices(); } catch {}
    show('view-home');
    hideSplash();
  }
}

/* ---------- home ----------
   The logged-out home is deliberately just the two service blocks. Nothing below them. */
function renderHomeServices() {
  if (!pricing) return;
  renderCategoryCards();
}

/* ---------- auth navigation ---------- */
el('btn-go-login').onclick = () => show('view-login');

// The wordmark is always the way back to the main page. Route in-app rather than
// reloading, so a signed-in customer lands on the service chooser, not the marketing home.
el('brand-home').onclick = (e) => {
  e.preventDefault();
  if (!me) { show('view-home'); return; }
  currentOrder = null;
  renderCategoryCards();
  show('view-service');
  refreshOrders();
};
// Android back button (native.js): from any sub-screen go to the main screen, the same
// place the wordmark leads; on the main screen let Android close the app as usual.
window.FRESHAF_BACK = () => {
  const current = VIEWS.find((v) => !el(v).classList.contains('hidden'));
  const main = me ? 'view-service' : 'view-home';
  if (!current || current === main) return false;
  el('brand-home').click();
  return true;
};
el('link-to-register').onclick = (e) => { e.preventDefault(); show('view-register'); };
el('link-to-login').onclick = (e) => { e.preventDefault(); show('view-login'); };
el('link-back-home').onclick = (e) => { e.preventDefault(); show('view-home'); };

async function enterApp() {
  // Always re-read, never reuse the copy loaded while signed out: the answer depends on who
  // is asking (payments_live is per account). boot() loads pricing before anyone has signed
  // in, so a demo account, the one Stitch's reviewer and the store reviewers use, signed in
  // and was shown "cash only" until the page was reloaded. Card checkout looked missing.
  if (!pricing || pricingFor !== (me ? me.id : null)) {
    pricing = await api('/api/pricing');
    pricingFor = me ? me.id : null;
  }
  // A service picked before signing up only preselects the booking form. Signing in or
  // registering always lands on the main chooser — being dropped straight into a wash
  // booking is disorienting when you have just typed in your details.
  const wanted = pendingService();
  setService(wanted || 'carwash');
  refreshPaymentMethods();
  refreshPointsRow();
  refreshSavedAddress();
  el('use-points').onchange = updateTotal;
  await refreshOrders();
  renderCategoryCards();
  if (wanted) { try { localStorage.removeItem(SVC_KEY); } catch {} }
  show('view-service');
  initMap();
  if (disconnectSse) disconnectSse();
  disconnectSse = connectEvents({
    quotes_update: (data) => {
      refreshBookingRequests().catch(() => {});
      if (data.request_id !== quoteRequestId) return;
      quotesList = data.quotes || [];
      el('quote-status').textContent = quotesList.length
        ? `${quotesList.length} price${quotesList.length === 1 ? '' : 's'} in`
        : 'Waiting for pros…';
      renderQuotes();
    },
    order_update: async (order) => {
      if (currentOrder && order.id === currentOrder.id) renderTrack(order);
      refreshOrders();
      if (order.status === 'completed') {
        const { user } = await api('/api/auth/me');
        me = user;
        refreshPointsRow();
        updateTotal();
      }
    },
  }, async () => {
    // Back in the app after the stream was down: prices and order updates sent meanwhile
    // were never delivered, so read them again.
    refreshBookingRequests().catch(() => {});
    refreshOrders().catch(() => {});
    if (quoteRequestId) {
      const r = await api(`/api/quote-requests/${quoteRequestId}`).catch(() => null);
      if (r && Array.isArray(r.quotes)) {
        quotesList = r.quotes;
        el('quote-status').textContent = quotesList.length
          ? `${quotesList.length} price${quotesList.length === 1 ? '' : 's'} in`
          : 'Waiting for pros…';
        renderQuotes();
      }
    }
    if (currentOrder && !el('view-track').classList.contains('hidden')) {
      const o = await api(`/api/orders/${currentOrder.id}`).catch(() => null);
      if (o) renderTrack(o.order || o);
    }
  });
  const params = new URLSearchParams(window.location.search);
  // Coming back from the payment page. Confirmation arrives by webhook, not from this
  // redirect, so open the tracker and let it update live rather than claiming success.
  // Stitch returns to /payment-complete?reference=FRESHAF-123&payment_id=... The older
  // ?paid= / ?cancelled= forms are kept so links already in the wild still work.
  const reference = params.get('reference');
  const refMatch = /^FRESHAF-(\d+)$/.exec(String(reference || '').trim());
  const paidId = refMatch ? refMatch[1] : params.get('paid');
  const cancelledId = params.get('cancelled');
  const trackId = params.get('track') || paidId || cancelledId;
  if (trackId) {
    history.replaceState({}, '', '/');
    openTrack(Number(trackId));
    if (cancelledId) {
      showError('order-error', 'That payment was not completed. You can pay again, or switch to cash.');
    }
  } else if (params.get('requests')) {
    history.replaceState({}, '', '/');
    await refreshBookingRequests().catch(() => {});
    setTimeout(() => el('requests-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
  } else if (params.get('service') && bookable(params.get('service'))) {
    // Home-screen shortcuts from the manifest land here. A shortcut that opens the
    // generic home screen is worse than no shortcut at all.
    const want = params.get('service');
    history.replaceState({}, '', '/');
    chooseService(want);
  } else if (window.location.pathname === '/payment-complete') {
    // Paid, but the reference did not come back in a shape we recognise. Do not strand
    // the customer on a blank booking form with no sign their money went anywhere.
    history.replaceState({}, '', '/');
    toast('Thanks — we are confirming your payment. Your order will appear in a moment.', 'info');
  }
}

/* ---------- service tabs ---------- */
// A service the customer can book right now. Detailing only exists in the catalogue while
// the owner has it switched on, so this is false for it otherwise.
function bookable(key) { return !!(key && pricing?.services?.[key]); }

function setService(key) {
  if (!bookable(key)) key = 'carwash';
  svc = key;
  sel.package = null; sel.unit = null;
  callout = null;
  const copy = SVC_COPY[key];
  el('h-book').innerHTML = `${icon(key === 'laundry' ? 'shirt' : key === 'detailing' ? 'spark' : 'droplet')} ${copy.book}`;
  applyBookAhead();
  applySupplyBlock();
  refreshPaymentMethods();
  el('unit-heading').textContent = pricing.services[key].unitLabel;
  el('where-heading').textContent = copy.where;
  el('order-notes').placeholder = copy.notesPh;
  // Return to a different address is a laundry option; switching away turns it off.
  el('return-block').classList.toggle('hidden', key !== 'laundry');
  if (key !== 'laundry' && el('return-toggle').checked) { el('return-toggle').checked = false; refreshReturnBlock(); }
  renderPickers();
  if (sel.lat != null) refreshCallout();
  updateTotal();
}
// Picking a service is the first thing anyone does. Logged out it sends them to sign up,
// and the choice is remembered only to preselect the booking form afterwards.
const SVC_KEY = 'freshaf_pending_svc';
function pendingService() {
  try { const v = localStorage.getItem(SVC_KEY); return ['carwash', 'laundry', 'detailing'].includes(v) ? v : null; } catch { return null; }
}
function chooseService(key) {
  if (!bookable(key)) return;
  if (!me) {
    try { localStorage.setItem(SVC_KEY, key); } catch {}
    show('view-register');
    return;
  }
  setService(key);
  show('view-order');
  // Leaflet mis-sizes itself when it was laid out inside a hidden view.
  if (map) setTimeout(() => map.invalidateSize(), 60);
}
document.querySelectorAll('.cat-card').forEach((c) => c.onclick = () => chooseService(c.dataset.svc));
el('btn-change-service').onclick = () => { renderCategoryCards(); show('view-service'); refreshOrders(); };

// The two categories, each with its own look and copy.
function renderCategoryCards() {
  if (!pricing) return;
  // Payment is stated as it is today: card only once it is live on the gateway.
  const pay = pricing.payments_live ? 'Card or cash' : 'Pay cash on completion';
  const bullets = {
    carwash: ['Washed where it stands', 'Vetted, rated washers', pay],
    laundry: ['Collected and delivered back', 'Wash, iron, duvets & bedding', pay],
    detailing: ['Approved detailers only', 'Interior, exterior, full detail, ceramic', 'Booked ahead at a time you choose'],
  };
  // The same two cards appear on the logged-out home and on the in-app chooser.
  const fill = (icoId, listId, key, ico) => {
    if (el(icoId)) el(icoId).innerHTML = icon(ico, 'lg');
    if (el(listId)) el(listId).innerHTML = bullets[key].map((b) => `<li>${icon('check')}${b}</li>`).join('');
  };
  fill('cat-ico-wash', 'cat-list-wash', 'carwash', 'car');
  fill('cat-ico-laundry', 'cat-list-laundry', 'laundry', 'shirt');
  fill('home-ico-wash', 'home-list-wash', 'carwash', 'car');
  fill('home-ico-laundry', 'home-list-laundry', 'laundry', 'shirt');
  fill('cat-ico-detailing', 'cat-list-detailing', 'detailing', 'spark');
  fill('home-ico-detailing', 'home-list-detailing', 'detailing', 'spark');
  // The card only shows while customers can actually book detailing.
  // It was display:none when the scroll-reveal observer first looked, so it would stay at
  // opacity 0 forever; mark it revealed as it appears.
  ['cat-detailing', 'home-cat-detailing'].forEach((id) => {
    const card = el(id);
    if (!card) return;
    card.classList.toggle('hidden', !bookable('detailing'));
    if (bookable('detailing')) card.classList.add('is-in');
  });
}

function renderPickers() {
  const cat = pricing.services[svc];
  const pg = el('pkg-grid');
  pg.innerHTML = cat.packages.map((p) => `
    <div class="pkg" data-pkg="${p.key}">
      <span class="tick">${icon('check')}</span>
      <div class="pkg-icon">${icon(PKG_ICONS[p.key] || 'droplet', 'lg')}</div>
      <div class="name">${p.name}</div>
      <div class="price"><small>from</small> ${rand(p.base)}</div>
      <div class="desc">${p.desc} · ${p.eta}${p.quote_only ? ' · priced by the detailer per car' : ''}</div>
    </div>`).join('');
  const vg = el('veh-grid');
  vg.innerHTML = cat.units.map((u) => `
    <div class="pkg" data-unit="${u.key}">
      <span class="tick">${icon('check')}</span>
      <div class="pkg-icon">${icon(svc === 'laundry' ? 'shirt' : 'car', 'lg')}</div>
      <div class="name">${u.name}</div>
      <div class="desc">${u.mult === 1 ? 'Standard price' : '+' + Math.round((u.mult - 1) * 100) + '% on the package price'}</div>
    </div>`).join('');
  pg.querySelectorAll('.pkg').forEach((n) => n.onclick = () => { sel.package = n.dataset.pkg; refreshSel(); });
  vg.querySelectorAll('.pkg').forEach((n) => n.onclick = () => { sel.unit = n.dataset.unit; refreshSel(); });
}

function refreshSel() {
  document.querySelectorAll('#pkg-grid .pkg').forEach((n) => n.classList.toggle('selected', n.dataset.pkg === sel.package));
  document.querySelectorAll('#veh-grid .pkg').forEach((n) => n.classList.toggle('selected', n.dataset.unit === sel.unit));
  refreshReturnWindow(); // a different package has a different turnaround
  invalidateQuotes();
  updateTotal();
}

/* ---------- choose your pro (one FreshAF price per pro) ---------- */
/* ---------- quotes ----------
   The customer logs one request; pros tell us what they would charge, and we show the
   customer OUR price for each of them. FreshAF sells the job; the pro performs it.
   Published prices answer automatically, so there is usually something bookable at once. */
let quoteRequestId = null;
// A booked request lives on after the form changes (it is in "Your booking requests"), so the
// customer can book a second car or another day without cancelling the first.
let quoteRequestBooked = false;
let quotesList = [];
let chosenQuote = null;

function quotesReady() {
  return !!(sel.package && sel.unit && sel.lat != null && el('order-address').value.trim() && returnReady());
}

/* ---------- laundry: return to a different address ---------- */
const ret = { lat: null, lng: null };
const RETURN_HOURS = [7, 18]; // daytime drop-offs only; the server holds the same rule
let returnMap = null;
const returnOn = () => svc === 'laundry' && el('return-toggle').checked;
function returnReady() {
  if (!returnOn()) return true;
  return ret.lat != null && el('return-address').value.trim() && el('return-receiver').value.trim()
    && el('return-window').value;
}
function turnaroundHours() {
  const p = pricing?.services?.laundry?.packages?.find((x) => x.key === sel.package);
  return p?.turnaround_h ?? 48;
}
// The earliest return is collection time plus the package's turnaround; the window can
// be set up to a week after that. Recomputed when the package or the collection time changes.
function refreshReturnWindow() {
  if (!returnOn()) return;
  const collect = scheduledValue() ? new Date(scheduledValue()) : new Date();
  const earliest = new Date(collect.getTime() + turnaroundHours() * 3600 * 1000);
  earliest.setMinutes(Math.ceil(earliest.getMinutes() / 30) * 30, 0, 0);
  // Returns happen in the day (RETURN_HOURS); a turnaround that ends at night rolls on
  // to the next morning.
  if (earliest.getHours() < RETURN_HOURS[0]) earliest.setHours(RETURN_HOURS[0], 0, 0, 0);
  if (earliest.getHours() * 60 + earliest.getMinutes() > RETURN_HOURS[1] * 60) {
    earliest.setDate(earliest.getDate() + 1);
    earliest.setHours(RETURN_HOURS[0], 0, 0, 0);
  }
  const input = el('return-window');
  input.min = localStamp(earliest);
  input.max = localStamp(new Date(earliest.getTime() + 7 * 24 * 3600 * 1000));
  if (!input.value || input.value < input.min || input.value > input.max) input.value = input.min;
  const pkgName = pricing.services.laundry.packages.find((x) => x.key === sel.package)?.name;
  el('return-window-hint').textContent = `${pkgName ? `${pkgName} takes ${turnaroundHours()} hours, so the` : 'The'} earliest return is ${whenLabel(input.min.replace('T', ' '))}. Returns are between ${RETURN_HOURS[0]}:00 and ${RETURN_HOURS[1]}:00, and we aim to arrive within two hours of the time you choose.`;
}
function setReturnPin(lat, lng) {
  ret.lat = lat; ret.lng = lng;
  returnMap.pin(lat, lng);
  el('return-pin-status').innerHTML = `${icon('pin')} Return pin set — ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  invalidateQuotes();
}
// The most a return trip can add, published before booking. Each pro sets their own rate up
// to this, and the exact amount is inside the total of every quote.
function returnPriceNote() {
  const r = pricing?.return_leg;
  if (!r) return;
  const perKm = (r.max_per_km_cents / 100).toFixed(2).replace(/\.00$/, '');
  el('return-price-note').textContent = `Return trip: the first ${r.free_km} km are free, then at most R${perKm} per km, `
    + `never more than R${Math.round(r.cap_cents / 100)}. Each pro sets their own rate up to that, and it is already in the total you see before you pay.`;
}

function refreshReturnBlock() {
  const on = returnOn();
  if (on) returnPriceNote();
  el('return-fields').classList.toggle('hidden', !on);
  if (on && !returnMap) {
    const start = sel.lat != null ? [sel.lat, sel.lng] : [-29.0, 24.5];
    returnMap = FreshMap.create('map-return', start, sel.lat != null ? 13 : 5, setReturnPin);
  }
  if (on && returnMap) setTimeout(() => returnMap.invalidateSize(), 60);
  if (on) refreshReturnWindow();
  invalidateQuotes();
  updateTotal();
}
el('return-toggle').onchange = refreshReturnBlock;
['return-notes', 'return-receiver', 'return-window'].forEach((id) => el(id).addEventListener('change', invalidateQuotes));
el('btn-return-geolocate').onclick = () => {
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude: lat, longitude: lng, accuracy } = pos.coords;
      returnMap.showMe(lat, lng, accuracy);
      setReturnPin(lat, lng);
      returnMap.flyTo(lat, lng, 17);
    },
    () => showError('order-error', 'Could not get your location — tap the second map instead.'),
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
  );
};
attachAutocomplete(el('return-address'), (r) => {
  if (!returnMap) return;
  setReturnPin(r.lat, r.lng);
  returnMap.flyTo(r.lat, r.lng, 16);
});

function resetQuotes(message) {
  quoteRequestId = null; quotesList = []; chosenQuote = null;
  el('quote-list').innerHTML = `<p class="empty">${message}</p>`;
  el('quote-status').textContent = '';
  updateTotal();
}

function renderQuotes() {
  const box = el('quote-list');
  if (!quotesList.length) {
    box.innerHTML = '<p class="empty">Waiting for pros to send their prices…</p>';
    chosenQuote = null;
    updateTotal();
    return;
  }
  if (!quotesList.some((q) => q.id === chosenQuote)) chosenQuote = quotesList[0].id;
  box.innerHTML = quotesList.map((q) => `
    <div class="pro-opt ${q.id === chosenQuote ? 'selected' : ''}" data-id="${q.id}">
      <div>
        <div class="who">${escapeHtml(q.business_name)}${q.top_tier ? ' <span class="pill ok" style="font-size:.62rem;vertical-align:middle">TOP TIER</span>' : ''}</div>
        <div class="meta">${q.distance_km} km away${q.rating ? ` · ★ ${q.rating} (${q.rating_count})` : ' · New pro'}</div>
        ${q.top_tier ? '<div class="meta">Police clearance on file with FreshAF</div>' : ''}
        ${q.availability ? `<div class="meta">${escapeHtml(q.availability)}</div>` : ''}
        ${q.note ? `<div class="meta">${escapeHtml(q.note)}</div>` : ''}
        <div class="verified-pro"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.3l2.4 2.4 4.6-5"/></svg>Verified professional</div>
      </div>
      <div class="amt">
        <strong>${rand(q.total_cents)}</strong>
        <span class="brk">all in, nothing added</span>
      </div>
    </div>`).join('');
  box.querySelectorAll('.pro-opt').forEach((n) => n.onclick = () => {
    chosenQuote = Number(n.dataset.id);
    box.querySelectorAll('.pro-opt').forEach((x) => x.classList.toggle('selected', x === n));
    updateTotal();
  });
  updateTotal();
}

/* ---------- when: now or scheduled ---------- */
// "2026-08-22 09:00" -> "Sat 22 Aug, 09:00"
function whenLabel(scheduledFor) {
  if (!scheduledFor) return 'As soon as possible';
  const d = scheduledFor instanceof Date ? scheduledFor : new Date(String(scheduledFor).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return String(scheduledFor);
  return d.toLocaleString('en-ZA', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

// Booked-ahead services (detailing) have no "as soon as possible": the slot picker is the
// only choice. Switching back to car wash or laundry gives the choice back.

/* ---------- what is at the address (30 Nov 2026) ----------
   A mobile pro without a tank runs off the customer's tap, and without a generator off
   their plug. Asking here means nobody is sent to a job they cannot do. Only for work
   done at the address: laundry is collected, so it never asks. */
function supplyNeeded() {
  return !!pricing?.services?.[svc]?.on_site;
}

function supplyAnswer(name) {
  const picked = document.querySelector(`input[name=${name}]:checked`);
  return picked ? picked.value === 'yes' : null;
}

function applySupplyBlock() {
  const block = el('supply-block');
  if (!block) return;
  block.classList.toggle('hidden', !supplyNeeded());
  if (!supplyNeeded()) return;
  // Pre-filled from their last booking, so a regular customer answers this once.
  const preset = (name, value) => {
    if (value == null || document.querySelector(`input[name=${name}]:checked`)) return;
    const box = document.querySelector(`input[name=${name}][value=${value ? 'yes' : 'no'}]`);
    if (box) box.checked = true;
  };
  preset('water', me?.home_has_water);
  preset('power', me?.home_has_power);
}

document.querySelectorAll('input[name=water], input[name=power]').forEach((r) => {
  r.onchange = () => invalidateQuotes(); // a different address setup is a different job
});

function applyBookAhead() {
  const ahead = !!pricing?.services?.[svc]?.book_ahead;
  const asap = document.querySelector('input[name=when][value=asap]');
  const later = document.querySelector('input[name=when][value=scheduled]');
  if (!asap || !later) return;
  asap.closest('label').classList.toggle('hidden', ahead);
  asap.disabled = ahead;
  if (ahead && !later.checked) {
    later.checked = true;
    el('when-picker').classList.remove('hidden');
    refreshWhenBounds();
  }
  el('when-hint').textContent = bookingHint();
  refreshQuotesIntro();
  // Each service has its own earliest slot, so re-check a time already picked.
  if (later.checked) refreshWhenBounds();
}

// Step 5's explanation depends on the choice: instant prices now, or pros accepting a time.
function refreshQuotesIntro() {
  const intro = el('quotes-intro');
  if (!intro) return;
  const noun = pricing?.services?.[svc]?.providerNoun || 'pro';
  intro.textContent = scheduledValue() || pricing?.services?.[svc]?.book_ahead
    ? `Your time goes to ${noun}s near you. Each one accepts with their price or declines, and we let you know as soon as one accepts.`
    : `Your request goes to ${noun}s who are online near you. Each one accepts with their price or declines, and you choose from those who accept.`;
}

// What the customer needs to know about booking a time.
function bookingHint() {
  const b = pricing?.booking;
  const hours = b ? `Booked times are between ${b.open} and ${b.close}. ` : '';
  const lead = svc === 'detailing' ? 'A detail takes a few hours, so it is always booked ahead. ' : '';
  const noun = pricing?.services?.[svc]?.providerNoun || 'pro';
  return `${lead}${hours}Each ${noun} accepts or declines your time, and we let you know as soon as one accepts. You can book up to 30 days ahead.`;
}

function scheduledValue() {
  const mode = document.querySelector('input[name=when]:checked')?.value;
  return mode === 'scheduled' ? (el('scheduled-for').value || null) : null;
}

// datetime-local wants local wall time, so build the min/max from the local clock
// rather than toISOString(), which would shift them by the UTC offset.
function localStamp(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`;
}
function refreshWhenBounds() {
  const input = el('scheduled-for');
  const soonest = new Date(Date.now() + 30 * 60 * 1000);
  soonest.setMinutes(Math.ceil(soonest.getMinutes() / 15) * 15, 0, 0);
  // Booked times follow business hours; the server says the earliest slot per service.
  const earliest = pricing?.booking?.earliest?.[svc];
  input.min = earliest || localStamp(soonest);
  if (input.value && input.value < input.min) input.value = '';
  input.max = localStamp(new Date(Date.now() + 30 * 24 * 3600 * 1000));
  if (!input.value) input.value = input.min;
}
document.querySelectorAll('input[name=when]').forEach((r) => r.onchange = () => {
  const scheduled = r.value === 'scheduled' && r.checked;
  el('when-picker').classList.toggle('hidden', !scheduled);
  if (scheduled) refreshWhenBounds();
  refreshQuotesIntro();
  refreshReturnWindow();
  invalidateQuotes(); // a different time is a different job — old prices no longer apply
});
el('scheduled-for').addEventListener('change', () => { refreshReturnWindow(); invalidateQuotes(); });

el('btn-get-quotes').onclick = () => withBusy(el('btn-get-quotes'), 'Asking pros…', async () => {
  if (!quotesReady()) {
    showError('order-error', returnOn() && !returnReady()
      ? 'For the return: drop the second pin, enter the return address, who receives it and when.'
      : 'Pick a package, a size, your location and an address first.');
    return;
  }
  if (supplyNeeded() && (supplyAnswer('water') === null || supplyAnswer('power') === null)) {
    showError('order-error', 'Tell us whether there is a tap and a plug point at this address — it decides which pros can take the job.');
    el('supply-block')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  try {
    const r = await api('/api/quote-requests', {
      method: 'POST',
      body: {
        service: svc, package: sel.package, vehicle: sel.unit,
        address: el('order-address').value, lat: sel.lat, lng: sel.lng,
        notes: el('order-notes').value,
        scheduled_for: scheduledValue(),
        ...(supplyNeeded() ? { has_water: supplyAnswer('water'), has_power: supplyAnswer('power') } : {}),
        return_to: returnOn() ? {
          enabled: true, address: el('return-address').value, lat: ret.lat, lng: ret.lng,
          notes: el('return-notes').value, receiver: el('return-receiver').value,
          window_start: el('return-window').value,
        } : null,
      },
    });
    quoteRequestId = r.request_id;
    quoteRequestBooked = !!r.book_ahead;
    quotesList = r.quotes || [];
    const noun = pricing?.services?.[svc]?.providerNoun || 'pro';
    el('quote-status').textContent = r.book_ahead
      ? (r.asked ? `Sent to ${r.asked} ${noun}${r.asked === 1 ? '' : 's'}. They have until ${r.answer_by} to accept. We will let you know as soon as one does, so you can close this page.`
        : `No ${noun}s cover your area yet.`)
      : r.asked
        ? (r.auto_quoted
          ? `${r.asked} ${noun}${r.asked === 1 ? '' : 's'} asked · ${r.auto_quoted} answered instantly`
          : `Sent to ${r.asked} ${noun}${r.asked === 1 ? '' : 's'} near you. Waiting for one to accept…`)
        : `No ${noun}s are online near you right now.`;
    renderQuotes();
    // Nobody was asked, so nobody can answer. The list used to say "Waiting for pros to send
    // their prices" under "No pros are online", a wait that could never end. Say what is
    // true and what the customer can do about it.
    if (!r.book_ahead && r.asked && !quotesList.length) {
      el('quote-list').innerHTML = `<p class="empty">Waiting for a ${noun} to accept. Each one who does appears here `
        + 'with their price, and you choose. We will also let you know if you leave this page.</p>';
    }
    if (r.book_ahead && r.asked && !quotesList.length) {
      el('quote-list').innerHTML = `<p class="empty">Waiting for ${noun}s to accept. You will find this request, `
        + `and every ${noun} who accepts it, under <strong>Your booking requests</strong> on the main screen.</p>`;
    }
    if (!r.asked && !quotesList.length) {
      el('quote-list').innerHTML = '<p class="empty">We are signing up pros across South Africa and none is '
        + 'online in your area at the moment. Try again a little later, or choose '
        + '<strong>Schedule a time</strong> above and ask again.</p>';
    }
  } catch (e) { showError('order-error', e.message); }
});

// Anything that changes the job invalidates the prices pros gave for it.
function invalidateQuotes() {
  if (!quoteRequestId) return;
  if (quoteRequestBooked) {
    // The booking request stays open for pros; the form is free for the next one.
    quoteRequestBooked = false;
    resetQuotes('Your booking request is still open under Your booking requests. Change the details and ask again to book another.');
    refreshBookingRequests().catch(() => {});
    return;
  }
  api(`/api/quote-requests/${quoteRequestId}/cancel`, { method: 'POST' }).catch(() => {});
  resetQuotes('The job changed — ask for prices again.');
}

// Card is only offered when a real gateway is configured. Without merchant keys the app
// falls back to an internal sandbox page — fine for testing, but sending a paying customer
// there would be a lie. Cash never touches the gateway, so it always works.
function refreshPaymentMethods() {
  const live = !!pricing?.payments_live;
  const cardInput = document.querySelector('#pay-seg input[name=pay][value="card"]');
  const cardLabel = cardInput?.closest('label');
  const cashInput = document.querySelector('#pay-seg input[name=pay][value="cash"]');
  if (cardLabel) cardLabel.classList.toggle('hidden', !live);
  // Detailing is paid by card only. It is only offered when card is open to this customer,
  // so here card is always there.
  const cardOnly = !!pricing?.services?.[svc]?.card_only;
  cashInput?.closest('label')?.classList.toggle('hidden', cardOnly);
  if (cashInput) cashInput.disabled = cardOnly;
  if (cardOnly && cardInput) {
    cardInput.checked = true;
    el('pay-note')?.remove();
    el('pay-seg').insertAdjacentHTML('afterend', '<p class="muted small-text mt" id="pay-note">Detailing is paid by card when you book.</p>');
    return;
  }
  if (!live) {
    const cash = document.querySelector('#pay-seg input[name=pay][value="cash"]');
    if (cash) cash.checked = true;
    if (!el('pay-note')) {
      el('pay-seg').insertAdjacentHTML('afterend',
        '<p class="muted small-text mt" id="pay-note">Pay your pro in cash when the job is done.</p>');
    }
  } else {
    el('pay-note')?.remove();
  }
}

function refreshPointsRow() {
  const balance = me?.points_cents || 0;
  el('points-row').classList.toggle('hidden', balance <= 0);
  el('points-label').textContent = `Use my rewards balance (${rand(balance)} available)`;
}

function refreshSavedAddress() {
  el('btn-saved-address').classList.toggle('hidden', me?.home_lat == null);
  if (me?.home_address && !el('order-address').value) el('order-address').value = me.home_address;
}

function updateTotal() {
  const q = quotesList.find((x) => x.id === chosenQuote);
  if (!q) {
    el('order-total').textContent = '—';
    el('price-note').textContent = quotesReady()
      ? 'Ask for prices above, then pick a pro.' : '';
    return;
  }
  const usePoints = el('use-points').checked;
  const discount = usePoints ? Math.min(me?.points_cents || 0, q.total_cents) : 0;
  animateRand(el('order-total'), q.total_cents - discount);
  const notes = [returnOn()
    ? `${q.business_name} · collection and return to your second address included`
    : `${q.business_name} · travel ${svc === 'laundry' ? 'and collection ' : ''}included`];
  if (discount > 0) notes.push(`rewards −${rand(discount)}`);
  el('price-note').textContent = notes.join(' · ');
}

/* ---------- map ---------- */
function initMap() {
  if (map) return;
  // With no saved address, open on the whole of South Africa; the address search, "Use my
  // location" or a tap then brings it down to the street.
  const startLat = me?.home_lat ?? -29.0, startLng = me?.home_lng ?? 24.5;
  map = FreshMap.create('map', [startLat, startLng], me?.home_lat != null ? 15 : 5, setPin);
  if (me?.home_lat != null) setPin(me.home_lat, me.home_lng);
}

function refreshCallout() {
  api(`/api/quote/callout?lat=${sel.lat}&lng=${sel.lng}&service=${svc}`)
    .then((q) => { callout = q; updateTotal(); })
    .catch(() => { callout = null; updateTotal(); });
}

function setPin(lat, lng) {
  sel.lat = lat; sel.lng = lng;
  map.pin(lat, lng);
  el('pin-status').innerHTML = `${icon('pin')} Pin set — ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  refreshCallout();
  invalidateQuotes();
}

el('btn-geolocate').onclick = () => {
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude: lat, longitude: lng, accuracy } = pos.coords;
      map.showMe(lat, lng, accuracy);
      setPin(lat, lng);
      map.flyTo(lat, lng, 17);
    },
    () => showError('order-error', 'Could not get your location — tap the map instead.'),
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
  );
};

el('btn-saved-address').onclick = () => {
  if (me?.home_lat == null) return;
  setPin(me.home_lat, me.home_lng);
  map.flyTo(me.home_lat, me.home_lng, 16);
  if (me.home_address) el('order-address').value = me.home_address;
};

// Booking address suggestions: picking one drops the pin and quotes the callout fee.
attachAutocomplete(el('order-address'), (r) => {
  if (!map) return;
  setPin(r.lat, r.lng);
  map.flyTo(r.lat, r.lng, 16);
});

/* ---------- auth actions ---------- */
// Address suggestions: registration stores the picked coordinates as the home pin.
let regGeo = null;
attachAutocomplete(el('reg-address'), (r) => { regGeo = { lat: r.lat, lng: r.lng }; });
el('reg-address').addEventListener('input', () => { regGeo = null; }); // typed edits invalidate the pick

// Real form submits: browsers only offer to save a password when a form is actually
// submitted, so these are submit handlers rather than button clicks.
el('login-form').onsubmit = (e) => { e.preventDefault(); return withBusy(el('btn-login'), 'Signing in…', async () => {
  try {
    const { user } = await api('/api/auth/login', { method: 'POST', body: { email: el('login-email').value.trim().toLowerCase(), password: el('login-password').value } });
    if (user.role === 'supplier') { goPage('/supplier'); return; }
    if (user.role !== 'customer') { goPage('/'); return; }
    me = user; setTopbar(); await enterApp();
    toast(`Welcome back, ${user.name.split(' ')[0]}`, 'ok');
  } catch (e) { showError('login-error', e.message); }
}); };

el('register-form').onsubmit = (e) => { e.preventDefault(); return withBusy(el('btn-register'), 'Creating your account…', async () => {
  try {
    if (el('reg-password').value !== el('reg-password2').value) throw new Error('The two passwords do not match. Type the same password in both boxes');
    if (!el('reg-terms').checked) throw new Error('Please accept the Terms & Conditions to continue');
    const { user } = await api('/api/auth/register', {
      method: 'POST',
      body: {
        role: 'customer', name: el('reg-name').value, email: el('reg-email').value.trim().toLowerCase(),
        phone: el('reg-phone').value, password: el('reg-password').value,
        home_address: el('reg-address').value, accept_terms: true,
        home_lat: regGeo?.lat, home_lng: regGeo?.lng,
      },
    });
    me = user; setTopbar(); await enterApp();
    toast('Account created — welcome to FreshAF', 'ok');
  } catch (e) { showError('reg-error', e.message); }
}); };

el('btn-logout').onclick = signOut;

/* ---------- account dialog (profile, rewards, deletion) ---------- */
el('btn-account').onclick = () => openAccount();

function openAccount() {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal">
      <h3>${icon('user')} My account</h3>
      <p style="margin-bottom:4px">Rewards balance: <strong style="color:var(--accent-dim)">${rand(me.points_cents || 0)}</strong></p>
      <label>Full name</label><input id="acc-name" value="${me.name.replace(/"/g, '&quot;')}">
      <label>Mobile number</label><input id="acc-phone" value="${(me.phone || '').replace(/"/g, '&quot;')}">
      <label>Preferred address</label><input id="acc-address" value="${(me.home_address || '').replace(/"/g, '&quot;')}">
      <div class="row mt" style="justify-content:space-between">
        <button class="ghost small" data-act="delete" style="color:var(--danger)">Delete account</button>
        <div class="row">
          <button class="ghost" data-act="close">Close</button>
          <button data-act="save">Save</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(backdrop);
  attachAutocomplete(backdrop.querySelector('#acc-address'));
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
  backdrop.querySelector('[data-act=close]').onclick = () => backdrop.remove();
  backdrop.querySelector('[data-act=save]').onclick = async () => {
    try {
      const { user } = await api('/api/auth/profile', {
        method: 'POST',
        body: {
          name: backdrop.querySelector('#acc-name').value,
          phone: backdrop.querySelector('#acc-phone').value,
          home_address: backdrop.querySelector('#acc-address').value,
        },
      });
      me = user; setTopbar(); refreshSavedAddress();
      backdrop.remove();
      toast('Profile updated', 'ok');
    } catch (e) { toast(e.message, 'error'); }
  };
  backdrop.querySelector('[data-act=delete]').onclick = async () => {
    backdrop.remove();
    const pw = await modal({
      title: 'Delete your account?',
      body: 'This permanently removes your personal details and rewards balance. Completed order records are kept anonymised as required by law. Enter your password to confirm.',
      input: 'Password', confirmText: 'Delete my account', danger: true,
    });
    if (pw === null) return;
    try {
      await api('/api/auth/delete-account', { method: 'POST', body: { password: pw } });
      toast('Your account has been deleted', 'info');
      setTimeout(() => window.location.reload(), 1200);
    } catch (e) { toast(e.message, 'error'); }
  };
}

/* ---------- ordering ---------- */
el('btn-place-order').onclick = async () => {
  try {
    if (!sel.package || !sel.unit) throw new Error('Choose a package and an option first');
    if (!chosenQuote) throw new Error('Ask for prices, then pick a pro before booking');
    const payment_method = document.querySelector('input[name=pay]:checked').value;
    // The quote IS the pro's commitment, so accepting it books the job outright.
    const data = await api(`/api/quotes/${chosenQuote}/accept`, {
      method: 'POST',
      body: { payment_method, use_points: el('use-points').checked },
    });
    if (data.payment_url) { window.location.href = data.payment_url; return; }
    const { user } = await api('/api/auth/me');
    me = user;
    refreshPointsRow();
    refreshSavedAddress();
    openTrackOrder(data.order);
  } catch (e) { showError('order-error', e.message); }
};

// Booked-ahead requests (detailing) waiting on detailers, or waiting on the customer to pick
// one. Detailers answer over hours, so this is where the customer comes back to book.
async function refreshBookingRequests() {
  const card = el('requests-card');
  if (!card) return;
  let requests = [];
  try { ({ requests } = await api('/api/quote-requests')); } catch { requests = []; }
  card.classList.toggle('hidden', !requests.length);
  if (!requests.length) { el('requests-list').innerHTML = ''; return; }
  // How this customer can pay: card-only services by card; others by card when it is live,
  // or cash on completion.
  const payButtons = (r, q) => {
    if (r.card_only) return `<button class="small" data-book-quote="${q.id}" data-pay="card">Book &amp; pay</button>`;
    return (pricing?.payments_live ? `<button class="small" data-book-quote="${q.id}" data-pay="card">Book, pay by card</button>` : '')
      + `<button class="${pricing?.payments_live ? 'secondary ' : ''}small" data-book-quote="${q.id}" data-pay="cash">${pricing?.payments_live ? 'Book, pay cash' : 'Book (pay cash when done)'}</button>`;
  };
  el('requests-list').innerHTML = requests.map((r) => `
    <div class="offer-card" style="margin-bottom:12px">
      <strong>${escapeHtml(r.service_name)}: ${escapeHtml(r.package_name)}</strong>
      <div class="small-text" style="color:var(--accent-dim);font-weight:700">${icon('clock')} ${escapeHtml(r.when_label)}</div>
      <div class="muted small-text">${escapeHtml(r.unit_name)} · ${escapeHtml(r.address)}</div>
      ${r.quotes.length ? r.quotes.map((q) => `
        <div class="row spread" style="padding:10px 0;border-top:1px solid var(--border-soft);margin-top:8px;gap:10px">
          <div style="min-width:0">
            <strong>${escapeHtml(q.business_name || q.name || 'Detailer')}</strong>
            ${q.top_tier ? '<span class="pill ok" style="font-size:.62rem">TOP TIER</span>' : ''}
            ${q.rating ? `<span class="muted small-text"> ${icon('star')} ${q.rating} (${q.rating_count})</span>` : ''}
            ${q.availability ? `<div class="muted small-text">${escapeHtml(q.availability)}</div>` : ''}
            ${q.note ? `<div class="muted small-text">${escapeHtml(q.note)}</div>` : ''}
          </div>
          <div class="row" style="flex-wrap:wrap;gap:8px;justify-content:flex-end">
            <strong>${rand(q.total_cents)}</strong>
            ${payButtons(r, q)}
          </div>
        </div>`).join('')
      : r.status === 'unanswered'
        ? `<p class="muted small-text mt">No ${escapeHtml(r.provider_noun || 'pro')} could take this time. Nothing was charged. Try another day or time.</p>`
        : `<p class="muted small-text mt">Waiting for ${escapeHtml(r.provider_noun || 'pro')}s to accept. They have until ${escapeHtml(r.answer_by)}.</p>`}
      <div class="row mt"><button class="ghost small" data-cancel-request="${r.id}" data-unanswered="${r.status === 'unanswered' ? 1 : 0}">${r.status === 'unanswered' ? 'Dismiss' : 'Cancel this request'}</button></div>
    </div>`).join('');
  el('requests-list').querySelectorAll('[data-book-quote]').forEach((b) => b.onclick = () => withBusy(b, 'Opening payment…', async () => {
    try {
      const data = await api(`/api/quotes/${b.dataset.bookQuote}/accept`, { method: 'POST', body: { payment_method: b.dataset.pay || 'card', use_points: false } });
      if (data.payment_url) { window.location.href = data.payment_url; return; }
      openTrackOrder(data.order);
    } catch (e) { showError('requests-error', e.message); }
  }));
  el('requests-list').querySelectorAll('[data-cancel-request]').forEach((b) => b.onclick = async () => {
    if (b.dataset.unanswered !== '1' && !confirm('Cancel this booking request? Pros who accepted will be told.')) return;
    try {
      await api(`/api/quote-requests/${b.dataset.cancelRequest}/cancel`, { method: 'POST' });
      refreshBookingRequests();
    } catch (e) { showError('requests-error', e.message); }
  });
}

async function refreshOrders() {
  refreshBookingRequests().catch(() => {});
  const { orders } = await api('/api/orders');
  if (!orders.length) {
    el('orders-list').innerHTML = '<p class="empty">No orders yet.</p>';
    if (el('orders-list-2')) el('orders-list-2').innerHTML = '<p class="empty">No orders yet.</p>';
    return;
  }
  const render = (o) => {
    const cat = pricing.services[o.service] || pricing.services.carwash;
    const pkgName = (cat.packages.find((p) => p.key === o.package) || {}).name || o.package;
    return `
    <div class="order-item">
      <div>
        <div class="title">${serviceName(o.service)} #${o.id} — ${pkgName}</div>
        <div class="sub">${escapeHtml(o.address)}</div>
      </div>
      <div class="row" style="flex-wrap:nowrap">
        <span class="pill ${statusPillClass(o.status)}">${statusLabel(o.status, o.service)}</span>
        <strong>${rand(o.price_cents)}</strong>
        <button class="secondary small" data-action="openTrack" data-arg="${o.id}">View</button>
      </div>
    </div>`;
  };
  const html = orders.map(render).join('');
  el('orders-list').innerHTML = html;
  if (el('orders-list-2')) el('orders-list-2').innerHTML = html;
}

async function openTrack(orderId) {
  const { order } = await api(`/api/orders/${orderId}`);
  openTrackOrder(order);
}
window.openTrack = openTrack;

function openTrackOrder(order) {
  currentOrder = order;
  show('view-track');
  renderTrack(order);
}

function renderTrack(order) {
  const prevStatus = currentOrder?.status;
  currentOrder = order;
  const noun = order.service === 'laundry' ? 'laundry pro' : 'washer';
  el('track-title').innerHTML = `${icon(order.service === 'laundry' ? 'shirt' : 'droplet')} ${serviceName(order.service)} order #${order.id}`;
  const pill = el('track-pill');
  pill.textContent = statusLabel(order.status, order.service);
  pill.className = `pill ${statusPillClass(order.status)}${['searching', 'en_route', 'in_progress', 'out_for_delivery'].includes(order.status) ? ' live' : ''}`;

  const steps = STEPS_BY_SERVICE[order.service] || STEPS;
  const idx = steps.indexOf(order.status);
  const labels = STEP_LABELS[order.service] || STEP_LABELS.carwash;
  el('track-timeline').classList.toggle('six', steps.length > 5); // narrow screens: see style.css
  el('track-timeline').innerHTML = steps.map((s, i) => {
    const cls = idx < 0 ? '' : i < idx ? 'done' : i === idx ? 'current' : '';
    return `<div class="step ${cls}">${labels[s]}</div>`;
  }).join('');

  let body = '';
  if (order.status === 'searching') {
    body += `<div class="radar"><div class="rings"><div class="r3"></div><div class="core">${icon('search')}</div></div>
      <p>Contacting the nearest available ${noun}…</p></div>`;
  }
  const breakdown = [];
  if (order.points_used_cents > 0) breakdown.push(`rewards applied −${rand(order.points_used_cents)}`);
  if (order.scheduled_for) {
    body += `<p class="mt" style="color:var(--accent-dim);font-weight:700">${icon('clock')} Booked for ${whenLabel(order.scheduled_for)}</p>`;
  }
  if (order.return_to) {
    const r = order.return_to;
    body += `<p class="muted">${icon('pin')} <strong>Collect from:</strong> ${escapeHtml(order.address)}</p>
      <p class="muted">${icon('pin')} <strong>Return to:</strong> ${escapeHtml(r.address)}</p>
      <p class="muted small-text" style="margin-left:22px">Received by ${escapeHtml(r.receiver || '')}${r.window_start ? ` · from ${whenLabel(r.window_start)}` : ''}${r.notes ? ` · ${escapeHtml(r.notes)}` : ''}</p>`;
  }
  if (order.handover) {
    body += `<p class="mt" style="color:var(--accent-dim);font-weight:600">${icon('check')} Handed over to ${escapeHtml(order.handover.receiver)}${order.handover.at ? `, ${whenLabel(new Date(order.handover.at.replace(' ', 'T') + 'Z'))}` : ''}</p>`;
    if (order.handover.has_photo) {
      body += `<img src="${apiUrl(`/api/orders/${order.id}/handover-photo`)}" alt="Photo taken at the handover" style="max-width:260px;width:100%;border-radius:12px;margin-top:8px;border:1px solid var(--border)">`;
    }
  }
  body += `<p class="muted"${order.return_to ? ' hidden' : ''}>${icon('pin')} ${escapeHtml(order.address)}</p>
    <p class="mt"><strong>${rand(order.amount_due_cents)}</strong> <span class="muted">· ${order.payment_method === 'cash' ? 'Cash on completion' : 'Paid by card'}${breakdown.length ? ' · ' + breakdown.join(' · ') : ''}</span></p>`;
  if (order.status === 'completed' && order.points_earned_cents > 0) {
    body += `<p class="mt" style="color:var(--accent-dim);font-weight:600">${icon('wallet')} You earned ${rand(order.points_earned_cents)} back in rewards.</p>`;
  }
  if (order.supplier) {
    body += `<div class="provider-box">
      <span class="avatar">${icon('user', 'lg')}</span>
      <div>
        <strong>${escapeHtml(order.supplier.business_name)}</strong> — ${escapeHtml(order.supplier.name)}
        ${order.supplier.rating ? `<span class="star-inline"><svg viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg></span> ${order.supplier.rating}` : '<span class="muted small-text">· New pro</span>'}
        ${order.supplier.phone ? `<a class="tel-link" href="tel:${escapeHtml(String(order.supplier.phone).replace(/[^+\d]/g, ''))}">${icon('phone')} Call ${escapeHtml(order.supplier.phone)}</a>` : ''}
      </div>
    </div>`;
  }
  if (order.status === 'no_providers') {
    body += `<p class="mt" style="color:var(--warn)">No ${noun}s are available near you right now. Try again in a few minutes.</p>`;
  }
  el('track-body').innerHTML = body;

  el('btn-cancel-order').classList.toggle('hidden', !['pending_payment', 'searching', 'no_providers', 'accepted'].includes(order.status));
  el('btn-retry-order').classList.toggle('hidden', order.status !== 'no_providers');
  el('rate-box').classList.toggle('hidden', order.status !== 'completed');

  if (prevStatus && prevStatus !== order.status) {
    if (order.status === 'accepted') toast(`A ${noun} accepted your order`, 'ok');
    if (order.status === 'en_route') toast(order.service === 'laundry' ? 'Your laundry pro is on the way to collect' : 'Your washer is on the way', 'info');
    if (order.status === 'out_for_delivery') toast('Your laundry is on its way back', 'info');
    if (order.status === 'completed') {
      toast(order.points_earned_cents > 0
        ? `Order complete — you earned ${rand(order.points_earned_cents)} in rewards`
        : 'Order complete', 'ok');
    }
  }
}

el('btn-back-orders').onclick = () => { currentOrder = null; renderCategoryCards(); show('view-service'); refreshOrders(); };

el('btn-cancel-order').onclick = async () => {
  const yes = await modal({
    title: 'Cancel this order?',
    body: 'The search will stop and the order will be closed. Any rewards used are refunded.',
    confirmText: 'Cancel order', cancelText: 'Keep it', danger: true,
  });
  if (!yes) return;
  await api(`/api/orders/${currentOrder.id}/cancel`, { method: 'POST' });
  const { user } = await api('/api/auth/me');
  me = user;
  refreshPointsRow();
  toast('Order cancelled', 'info');
  openTrack(currentOrder.id);
};

el('btn-retry-order').onclick = async () => {
  await api(`/api/orders/${currentOrder.id}/retry`, { method: 'POST' });
  openTrack(currentOrder.id);
};

el('btn-submit-rating').onclick = async () => {
  try {
    await api(`/api/orders/${currentOrder.id}/rate`, { method: 'POST', body: { stars: rateStars, comment: el('rate-comment').value } });
    el('rate-box').innerHTML = `<hr class="divider"><p style="color:var(--accent-dim)">${icon('check')} Thanks — your rating is in.</p>`;
    toast('Rating submitted', 'ok');
  } catch (e) { showError('order-error', e.message); }
};

boot();
