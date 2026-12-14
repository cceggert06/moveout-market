// MoveOut Market — app logic
// Reads from the Supabase views in views.sql, writes to the tables.
// No keys live in this file: the app asks for the Supabase URL and anon key
// the first time it opens and remembers them in this browser only.
{
  const KEY_URL = 'moveout_supabase_url';
  const KEY_ANON = 'moveout_supabase_key';
  const KEY_ME = 'moveout_me';

  const app = document.getElementById('app');
  let sb = null;          // the Supabase client
  let me = null;          // the signed-in demo user (a row of v_people)
  let people = [];
  let categories = [];
  let demo = false;       // true = running the in-browser demo copy, not our live Supabase
  const state = { cat: 'All', q: '', flash: '' };

  // ---------- small helpers ----------
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => { const x = Number(n); return '$' + (Number.isInteger(x) ? x : x.toFixed(2)); };
  const COND = { new: 'New', like_new: 'Like new', good: 'Good', fair: 'Fair' };
  const save = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } };
  const load = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const daysUntil = (d) => { const t = new Date(); t.setHours(0, 0, 0, 0); return Math.round((new Date(d + 'T00:00:00') - t) / 864e5); };
  const shortDate = (d) => new Date(d + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const leftLabel = (n) => n <= 0 ? 'Last day' : n === 1 ? '1 day left' : n + ' days left';

  // run a Supabase request; throw its error so screens can show it
  async function run(request) {
    const { data, error } = await request;
    if (error) throw error;
    return data;
  }

  // category placeholder photos (colour + simple icon)
  const CAT_STYLE = {
    Furniture: ['#DCE8E0', '<path d="M4 11V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4M3 11h18v5H3zM5 16v3M19 16v3"/>'],
    Appliances: ['#F4E3C1', '<rect x="6" y="3" width="12" height="18" rx="2"/><path d="M6 10h12M9 6v2M9 13v3"/>'],
    Electronics: ['#D9E6F2', '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17v4"/>'],
    Decor: ['#E6DDF0', '<path d="M9 3h6l-1 7h-4zM12 10v8M8 21h8"/>'],
    Kitchen: ['#F3D9CF', '<path d="M4 11h16a8 8 0 0 1-16 0zM9 4c0 2 2 2 2 4M14 4c0 2 2 2 2 4"/>'],
    Textbooks: ['#E2E8D3', '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5M8 7h7"/>'],
    'Bikes & Outdoor': ['#D7ECEA', '<circle cx="6" cy="16" r="4"/><circle cx="18" cy="16" r="4"/><path d="M6 16l4-8h5l3 8M10 8l2 8"/>'],
    'Bedding & Bath': ['#F1E1EA', '<path d="M3 18v-7h18v7M3 14h18M6 11V8a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/>']
  };
  const ph = (cat, cls = 'ph') => {
    const s = CAT_STYLE[cat] || ['#E3E1D9', ''];
    return `<div class="${cls}" style="background:${s[0]}" aria-hidden="true"><svg viewBox="0 0 24 24">${s[1]}</svg></div>`;
  };

  // ---------- setup: connect to Supabase ----------
  function renderSetup(message) {
    document.getElementById('top').hidden = true;
    document.getElementById('tabs').hidden = true;
    app.innerHTML = `
      <div style="padding-top:28px;display:flex;flex-direction:column;gap:6px">
        <h1>MoveOut Market</h1>
        <p class="muted small" style="margin:0">Connect to the team's Supabase project. The URL and key are saved in this browser only, never in the app's code.</p>
      </div>
      <form class="stack card" id="setupForm" style="padding:16px">
        <label>Project URL<input name="url" placeholder="https://xxxx.supabase.co" value="${esc(load(KEY_URL) || '')}" required></label>
        <label>Anon (public) key<input name="key" placeholder="eyJhbGciOi…" autocomplete="off" required></label>
        <p class="small muted" style="margin:0">Find both in Supabase: Project Settings → API. Never use the service_role key.</p>
        ${message ? `<p class="err" role="alert">${esc(message)}</p>` : ''}
        <button class="btn">Connect</button>
      </form>
      <button class="btn plain" data-demo>Explore the demo instead (no key needed)</button>`;
  }

  async function connect(url, key) {
    if (!window.supabase || !window.supabase.createClient) throw new Error('The Supabase library did not load. Check your internet connection.');
    demo = false;
    sb = window.supabase.createClient(url, key);
    await loadPeople();
  }

  // Demo mode: a copy of our database runs in this browser (see demo.js), so no key is needed
  async function startDemo() {
    document.getElementById('top').hidden = true;
    document.getElementById('tabs').hidden = true;
    app.innerHTML = `<p class="muted center pad">Loading the demo database in your browser…</p>`;
    const mod = window.MoveOutDemo || await import('./demo.js');
    sb = await mod.createDemoClient();
    demo = true;
    await loadPeople();
  }

  async function loadPeople() {
    people = await run(sb.from('v_people').select('*').order('id'));
    if (!people.length) throw new Error('Connected, but there are no users yet. Load the seed data first.');
    categories = await run(sb.from('categories').select('id, name').order('id'));
    me = people.find((p) => String(p.id) === load(KEY_ME)) || people[0];
    const sel = document.getElementById('userSel');
    sel.innerHTML = people.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} · ${esc(p.school)}</option>`).join('');
    sel.value = String(me.id);
    document.getElementById('top').hidden = false;
    document.getElementById('tabs').hidden = false;
  }

  function header() {
    const n = daysUntil(String(me.move_out_date).slice(0, 10));
    document.getElementById('countdown').textContent = n > 0 ? `Move-out in ${n} day${n === 1 ? '' : 's'}` : 'Move-out day';
  }

  // ---------- screens ----------
  async function browse() {
    let feed = sb.from('q1_available_listings').select('*').eq('school_id', me.school_id);   // Ava's Query 1
    if (state.cat !== 'All') feed = feed.eq('category', state.cat);
    if (state.q) feed = feed.ilike('title', `%${state.q}%`);
    const [rows, urgent] = await Promise.all([
      run(feed.order('price', { ascending: true }).limit(60)),
      run(sb.from('q5_expiring_soon').select('*').eq('school_id', me.school_id).limit(12))   // Ava's Query 5
    ]);
    const cats = ['All', ...categories.map((c) => c.name)];
    return `
      <label class="card search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
        <input type="search" id="q" placeholder="Search mini fridges, desks, textbooks…" aria-label="Search listings" value="${esc(state.q)}"></label>
      <div class="chips" role="group" aria-label="Category">${cats.map((c) => `<button class="chip" data-cat="${esc(c)}" aria-pressed="${c === state.cat}">${esc(c)}</button>`).join('')}</div>
      ${urgent.length ? `
        <div class="sechead"><h2>Ending soon</h2><span class="small muted">Nearest pickup deadlines</span></div>
        <div class="row-scroll">${urgent.map((r) => `
          <button class="mini" data-open="${esc(r.id)}">${ph(r.category)}
            <span style="display:flex;flex-direction:column;gap:2px"><span class="t">${esc(r.title)}</span><span class="price">${esc(money(r.price))}</span><span class="left">${esc(leftLabel(r.days_remaining))}</span></span>
          </button>`).join('')}</div>` : ''}
      <div class="sechead"><h2>${state.cat === 'All' ? 'Cheapest first' : esc(state.cat)}</h2><span class="small muted">${rows.length}${rows.length === 60 ? '+' : ''} available</span></div>
      ${rows.length ? `<div class="grid">${rows.map((r) => `
        <button class="item" data-open="${esc(r.id)}">${ph(r.category)}
          <span class="b"><span class="t">${esc(r.title)}</span>
            <span class="meta"><span class="price">${esc(money(r.price))}</span><span>${esc(COND[r.condition] || r.condition)}</span></span>
            <span class="meta"><span>${esc(r.dorm)}</span></span></span>
        </button>`).join('')}</div>` : `<p class="muted">Nothing matches. Try another category or search.</p>`}`;
  }

  async function detail(id) {
    const l = await run(sb.from('v_listing_detail').select('*').eq('id', id).maybeSingle());
    if (!l) return `<p>That listing no longer exists.</p><a href="#browse">Back to browse</a>`;
    const mine = l.seller_id === me.id;
    const [savedRows, thread] = await Promise.all([
      run(sb.from('saved_listings').select('user_id').eq('user_id', me.id).eq('listing_id', id)),
      run(sb.from('v_message_thread').select('*').eq('listing_id', id).order('sent_at'))
    ]);
    const saved = savedRows.length > 0;
    const msgs = mine ? thread : thread.filter((m) => m.sender_id === me.id || m.receiver_id === me.id);
    const n = l.days_left;
    return `
      <div><button class="btn plain" data-back>← Back</button></div>
      ${ph(l.category, 'ph hero')}
      <div style="display:flex;flex-direction:column;gap:8px">
        <div style="display:flex;gap:6px;flex-wrap:wrap"><span class="tag">${esc(l.category)}</span>
          ${l.status === 'available' && n <= 3 ? `<span class="tag amber">${esc(leftLabel(n))}</span>` : ''}
          ${l.status !== 'available' ? `<span class="tag">${l.status === 'sold' ? 'Sold' : 'Pending'}</span>` : ''}</div>
        <h1>${esc(l.title)}</h1>
        <p class="price" style="font:700 26px 'Space Grotesk',sans-serif;margin:0">${esc(money(l.price))}</p>
      </div>
      <div class="facts"><div><span>Condition</span>${esc(COND[l.condition] || l.condition)}</div><div><span>Pickup</span>${esc(l.pickup_location || '—')}</div><div><span>Available until</span>${esc(shortDate(String(l.available_until).slice(0, 10)))}</div></div>
      ${l.description ? `<p style="margin:0">${esc(l.description)}</p>` : ''}
      <div class="card seller"><div class="avatar">${esc(String(l.seller).slice(0, 1))}</div>
        <div style="flex:1"><b>${esc(l.seller)}${mine ? ' (you)' : ''}</b><div class="small muted">${esc(l.dorm)} · ${esc(l.seller_listing_count)} items listed</div></div>
        <span class="small muted">${esc(l.save_count)} ${Number(l.save_count) === 1 ? 'save' : 'saves'}</span></div>
      <div style="display:flex;gap:10px">
        ${mine
          ? (l.status !== 'sold' ? `<button class="btn" data-sold="${esc(l.id)}">Mark as sold</button>` : '')
          : `<button class="btn ${saved ? '' : 'ghost'}" data-save="${esc(l.id)}" data-saved="${saved}" aria-pressed="${saved}">${saved ? 'Saved' : 'Save'}</button>`}
      </div>
      <div class="card"><h3 style="padding:12px 12px 0">${mine ? 'Messages from buyers' : 'Message the seller'}</h3>
        <div class="thread" id="thread">${msgs.length ? msgs.map((m) => `<div class="msg ${m.sender_id === me.id ? 'me' : ''}">${mine && m.sender_id !== me.id ? `<small>${esc(m.sender)}</small>` : ''}${esc(m.body)}</div>`).join('') : `<p class="muted small" style="margin:0">No messages yet.</p>`}</div>
        ${!mine && l.status !== 'sold' ? `<form class="send" id="sendForm" data-id="${esc(l.id)}" data-seller="${esc(l.seller_id)}"><input id="msgBody" placeholder="Hi! Is this still available?" aria-label="Message" required><button class="btn">Send</button></form>` : ''}
      </div>`;
  }

  function sell() {
    const until = String(me.move_out_date).slice(0, 10);
    return `
      <div><h2>Sell something</h2><p class="muted small" style="margin:4px 0 0">Only students at ${esc(me.school)} will see it.</p></div>
      <form class="stack" id="postForm" novalidate>
        <label>Title<input name="title" placeholder="Mini fridge, 3.1 cu ft"></label>
        <div class="two">
          <label>Category<select name="cat">${categories.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>
          <label>Price ($)<input name="price" type="number" step="1" value="20"></label>
        </div>
        <div class="two">
          <label>Condition<select name="cond">${Object.entries(COND).map(([k, v]) => `<option value="${k}" ${k === 'good' ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <label>Available until<input name="until" type="date" value="${esc(until)}"></label>
        </div>
        <label>Pickup spot<input name="pickup" placeholder="${esc(me.dorm)} lobby"></label>
        <label>Description<textarea name="desc" placeholder="Condition, size, anything a buyer should know"></textarea></label>
        <p id="postMsg" role="status" class="err" hidden></p>
        <button class="btn">Post listing</button>
      </form>`;
  }

  async function mine() {
    const [rows, quiet] = await Promise.all([
      run(sb.from('v_listing_detail').select('*').eq('seller_id', me.id).order('created_at', { ascending: false })),
      run(sb.from('q2_listings_without_saves').select('*').eq('seller_id', me.id))   // Ava's Query 2
    ]);
    rows.sort((a, b) => (a.status === 'sold') - (b.status === 'sold'));
    const sold = rows.filter((r) => r.status === 'sold');
    const earned = sold.reduce((sum, r) => sum + Number(r.price), 0);
    const quietIds = new Set(quiet.map((q) => q.id));
    const flash = state.flash; state.flash = '';
    return `
      <h2>My listings</h2>
      ${flash ? `<p class="ok" role="status">${esc(flash)}</p>` : ''}
      <div class="stats">
        <div class="card stat"><b>${rows.length - sold.length}</b><span class="small muted">For sale</span></div>
        <div class="card stat"><b>${sold.length}</b><span class="small muted">Sold</span></div>
        <div class="card stat"><b>${esc(money(earned))}</b><span class="small muted">Earned</span></div>
      </div>
      ${quiet.length ? `<div class="banner"><b aria-hidden="true">!</b><div><b>${quiet.length} ${quiet.length === 1 ? 'listing has' : 'listings have'} no saves yet</b><div>${quiet.map((q) => esc(q.title)).join(', ')}. Nobody has saved these, so try a lower price or a better description.</div></div></div>` : ''}
      ${rows.length ? rows.map((r) => `
        <div class="card mine">${ph(r.category)}
          <div class="grow"><button class="linkish" data-open="${esc(r.id)}">${esc(r.title)}</button>
            <span class="price">${esc(money(r.price))}</span>
            <span class="small ${quietIds.has(r.id) ? 'left' : 'muted'}">${r.status === 'sold' ? 'Sold' : quietIds.has(r.id) ? 'No saves yet' : esc(r.save_count) + ' saves'} · ${esc(r.message_count)} messages</span></div>
          ${r.status === 'sold' ? `<span class="tag">Sold</span>` : `<button class="btn ghost" data-sold="${esc(r.id)}">Mark sold</button>`}
        </div>`).join('') : `<p class="muted">You haven't listed anything yet. <a href="#sell">Sell something</a>.</p>`}`;
  }

  function bars(rows, label, value, fmt) {
    const max = Math.max(1, ...rows.map((r) => Number(r[value])));
    return rows.map((r) => `<div class="bar"><span class="lab" title="${esc(r[label])}">${esc(r[label])}</span><div class="track"><div class="fill" style="width:${(Number(r[value]) / max * 100).toFixed(1)}%"></div></div><span class="val">${esc(fmt(r))}</span></div>`).join('');
  }

  async function insights() {
    const [byCat, status, prices] = await Promise.all([
      run(sb.from('q3_available_by_category').select('*')),   // Ava's Query 3
      run(sb.from('q4_status_breakdown').select('*')),        // Ava's Query 4
      run(sb.from('q6_avg_price_by_category').select('*'))    // Ava's Query 6
    ]);
    const top = byCat[0];
    const cheapest = prices[0];
    const sold = status.find((r) => r.status === 'sold');
    const STATUS_LABEL = { available: 'Available', pending: 'Pending', sold: 'Sold' };
    const statusRows = status.map((r) => ({ ...r, label: STATUS_LABEL[r.status] || r.status }));
    return `
      <div><h2>${top ? `Most available: ${esc(top.category)}, ${esc(top.total_listings)} listings` : 'Insights'}</h2>
        <p class="muted small" style="margin:4px 0 0">${cheapest ? `Most affordable on average: ${esc(cheapest.category)} at ${esc(money(cheapest.average_price))}. ` : ''}${sold ? `${esc(sold.percentage)}% of all listings have sold. ` : ''}Every chart is a live query.</p></div>
      <div class="card chart"><h3>Available listings by category</h3><span class="small muted">Query 3 · which categories have the most for sale</span>${bars(byCat, 'category', 'total_listings', (r) => r.total_listings)}</div>
      <div class="card chart"><h3>Listing status breakdown</h3><span class="small muted">Query 4 · share of all listings by status</span>${bars(statusRows, 'label', 'percentage', (r) => r.percentage + '% · ' + r.total_listings)}</div>
      <div class="card chart"><h3>Average price by category</h3><span class="small muted">Query 6 · cheapest categories first (low–high)</span>${bars(prices, 'category', 'average_price', (r) => money(r.average_price) + ' (' + money(r.lowest_price) + '–' + money(r.highest_price) + ')')}</div>
      <p class="small muted center"><a href="#settings">Connection settings</a></p>`;
  }

  function settings() {
    if (demo) return `
      <h2>Connection</h2>
      <div class="card" style="padding:14px;display:flex;flex-direction:column;gap:10px">
        <p class="small" style="margin:0">You're using the <b>demo copy</b> of our database, running in this browser. To use the live Supabase database, connect with the project URL and anon key.</p>
        <button class="btn" id="goLive">Connect to the live database</button>
      </div>`;
    return `
      <h2>Connection</h2>
      <div class="card" style="padding:14px;display:flex;flex-direction:column;gap:10px">
        <p class="small" style="margin:0">Connected to <b>${esc(load(KEY_URL) || '')}</b>. The key is stored in this browser only.</p>
        <button class="btn plain" id="disconnect">Disconnect and forget the key</button>
      </div>`;
  }

  // ---------- routing ----------
  async function render() {
    const tab = location.hash.slice(1) || 'browse';
    const m = /^listing-(\d+)$/.exec(tab);
    const active = m ? 'browse' : tab;
    document.querySelectorAll('nav.tabs a').forEach((a) => {
      if (a.dataset.tab === active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    header();
    try {
      const screens = { browse, sell, mine, insights, settings };
      const banner = demo ? `<div class="banner small"><div><b>Demo mode.</b> A copy of our Supabase database from Dec 13 is running in your browser, so no key is needed. Changes you make reset when you reload. <a href="#settings">Connect to the live database</a></div></div>` : '';
      app.innerHTML = banner + (m ? await detail(Number(m[1])) : await (screens[tab] || browse)());
    } catch (err) {
      app.innerHTML = `<p class="err" role="alert">Couldn't load this screen: ${esc(err.message)}</p><button class="btn plain" data-retry>Try again</button>`;
    }
  }
  const go = (hash) => { if (location.hash === '#' + hash) render(); else location.hash = hash; };

  // ---------- events ----------
  window.addEventListener('hashchange', () => { if (sb) { render(); window.scrollTo(0, 0); } });

  document.getElementById('userSel').addEventListener('change', (e) => {
    me = people.find((p) => String(p.id) === e.target.value) || me;
    save(KEY_ME, String(me.id));
    state.cat = 'All'; state.q = '';
    render();
  });

  let searchTimer = null;
  app.addEventListener('input', (e) => {
    if (e.target.id !== 'q') return;
    state.q = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(async () => {
      await render();
      const q = document.getElementById('q');
      if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
    }, 300);
  });

  app.addEventListener('click', async (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    try {
      if (t.dataset.open) { go('listing-' + t.dataset.open); return; }
      if (t.dataset.cat) { state.cat = t.dataset.cat; render(); return; }
      if ('back' in t.dataset) { history.length > 1 ? history.back() : go('browse'); return; }
      if ('retry' in t.dataset) { render(); return; }
      if (t.id === 'disconnect') { save(KEY_URL, null); save(KEY_ANON, null); sb = null; renderSetup(); return; }
      if (t.id === 'goLive') { renderSetup(); return; }
      if ('demo' in t.dataset) { await startDemo(); go('browse'); return; }
      if (t.dataset.save) {
        t.disabled = true;
        const id = Number(t.dataset.save);
        if (t.dataset.saved === 'true') await run(sb.from('saved_listings').delete().eq('user_id', me.id).eq('listing_id', id));
        else await run(sb.from('saved_listings').insert({ user_id: me.id, listing_id: id }));
        render(); return;
      }
      if (t.dataset.sold) {
        t.disabled = true;
        await run(sb.from('listings').update({ status: 'sold', sold_at: new Date().toISOString() }).eq('id', Number(t.dataset.sold)).eq('seller_id', me.id));
        state.flash = 'Marked as sold. The Insights charts now include it.';
        go('mine'); return;
      }
    } catch (err) {
      t.disabled = false;
      alertInline(err.message);
    }
  });

  function alertInline(message) {
    const p = document.createElement('p');
    p.className = 'err'; p.setAttribute('role', 'alert'); p.textContent = 'Something went wrong: ' + message;
    app.prepend(p);
  }

  app.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.id === 'setupForm') {
      const url = f.elements.url.value.trim(), key = f.elements.key.value.trim();
      try {
        await connect(url, key);
        save(KEY_URL, url); save(KEY_ANON, key);
        render();
      } catch (err) { renderSetup('Could not connect: ' + err.message); }
      return;
    }
    if (f.id === 'sendForm') {
      const body = document.getElementById('msgBody').value.trim();
      if (!body) return;
      try {
        await run(sb.from('messages').insert({ listing_id: Number(f.dataset.id), sender_id: me.id, receiver_id: Number(f.dataset.seller), body }));
        await render();
        const th = document.getElementById('thread'); if (th) th.scrollTop = th.scrollHeight;
      } catch (err) { alertInline(err.message); }
      return;
    }
    if (f.id === 'postForm') {
      const msg = document.getElementById('postMsg');
      const data = new FormData(f);
      const title = String(data.get('title') || '').trim();
      const listing = {
        seller_id: me.id,
        category_id: Number(data.get('cat')),
        title: title || null,
        description: String(data.get('desc') || '').trim() || null,
        price: data.get('price') === '' ? null : Number(data.get('price')),
        condition: data.get('cond'),
        pickup_location: String(data.get('pickup') || '').trim() || null,
        available_until: data.get('until') || null
      };
      try {
        const created = await run(sb.from('listings').insert(listing).select('id').single());
        await run(sb.from('listing_photos').insert({ listing_id: created.id, image_url: `photos/listing-${created.id}-1.jpg`, sort_order: 1 }));
        state.flash = `Posted “${title}”. It's live on Browse for ${me.school}.`;
        go('mine');
      } catch (err) {
        msg.hidden = false;
        msg.textContent = 'The database rejected it: ' + err.message;
      }
    }
  });

  // ---------- start ----------
  (async () => {
    const url = load(KEY_URL), key = load(KEY_ANON);
    if (!url || !key) {
      try { await startDemo(); render(); }
      catch (err) { renderSetup('The demo could not load (' + err.message + '). You can still connect to the live database.'); }
      return;
    }
    try { await connect(url, key); render(); }
    catch (err) { renderSetup('Could not connect: ' + err.message); }
  })();
}
