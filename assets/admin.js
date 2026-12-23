/* TAISET Back Office — admin logic (vanilla JS) */
(function () {
  'use strict';

  var K_KEY = 'taiset_admin_key';
  var K_BASE = 'taiset_api_base';
  var defaultBase = (location.hostname === 'localhost' || location.hostname === '127.0.0.1')
    ? 'http://localhost:8787'
    : 'https://api.taisetcorp.com';

  var API = (localStorage.getItem(K_BASE) || defaultBase).replace(/\/+$/, '');
  var key = localStorage.getItem(K_KEY) || '';

  var state = { tab: 'products', q: '', cat: '', page: 1, per: 50, total: 0, products: [], editing: null };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  function api(path, opts) {
    opts = opts || {};
    var headers = { 'x-admin-key': key };
    var init = { method: opts.method || 'GET', headers: headers };
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    return fetch(API + path, init).then(function (r) {
      return r.text().then(function (t) {
        var j = {};
        try { j = JSON.parse(t); } catch (e) { j = { raw: t }; }
        return { ok: r.ok, status: r.status, j: j };
      });
    });
  }

  function fmtTs(ts) {
    var d = new Date(ts);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function setConn(ok, text) {
    var el = $('conn');
    el.className = 'pill ' + (ok ? 'ok' : 'err');
    el.textContent = text;
  }

  /* ---------------- login ---------------- */
  function showLogin(err) {
    $('login').hidden = false;
    $('app').hidden = true;
    $('logout').hidden = true;
    $('apibase').value = API;
    if (err) { $('lerr').textContent = err; $('lerr').hidden = false; }
  }

  function tryLogin(k) {
    key = k;
    return api('/api/stats').then(function (r) {
      if (r.ok) {
        localStorage.setItem(K_KEY, key);
        localStorage.setItem(K_BASE, API);
        $('login').hidden = true;
        $('app').hidden = false;
        $('logout').hidden = false;
        setConn(true, 'Online · ' + API.replace(/^https?:\/\//, ''));
        loadStats();
        loadProducts();
        return true;
      }
      $('lerr').textContent = r.status === 401 ? 'Invalid admin key.' : ('API error ' + r.status);
      $('lerr').hidden = false;
      return false;
    }).catch(function (e) {
      $('lerr').textContent = 'Cannot reach API: ' + API + ' (' + e.message + ')';
      $('lerr').hidden = false;
      return false;
    });
  }

  $('enter').addEventListener('click', function () {
    var base = $('apibase').value.trim().replace(/\/+$/, '');
    if (base) API = base;
    $('lerr').hidden = true;
    tryLogin($('key').value.trim());
  });
  $('key').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('enter').click(); });

  $('logout').addEventListener('click', function () {
    localStorage.removeItem(K_KEY);
    key = '';
    showLogin();
  });

  /* ---------------- stats ---------------- */
  function loadStats() {
    api('/api/stats').then(function (r) {
      if (!r.ok) { setConn(false, 'API ' + r.status); return; }
      var j = r.j;
      $('s-prod').textContent = j.products == null ? '—' : j.products;
      $('s-inq').textContent = j.inquiries ? j.inquiries.total : '—';
      $('s-new').textContent = j.inquiries ? j.inquiries.new : '—';
      $('s-hit').textContent = j.hits ? j.hits.total : '—';
      $('s-today').textContent = j.hits ? j.hits.today : '—';
      var b = $('badge-new');
      if (j.inquiries && j.inquiries.new > 0) { b.textContent = j.inquiries.new; b.hidden = false; }
      else b.hidden = true;
    });
  }

  /* ---------------- tabs ---------------- */
  document.querySelectorAll('.tabs button').forEach(function (b) {
    b.addEventListener('click', function () {
      var t = b.getAttribute('data-tab');
      state.tab = t;
      document.querySelectorAll('.tabs button').forEach(function (x) { x.classList.toggle('on', x === b); });
      $('tab-products').hidden = t !== 'products';
      $('tab-inquiries').hidden = t !== 'inquiries';
      $('tab-traffic').hidden = t !== 'traffic';
      if (t === 'inquiries') loadInquiries();
      if (t === 'traffic') loadHits();
    });
  });

  /* ---------------- products ---------------- */
  var qtimer = null;
  $('pq').addEventListener('input', function () {
    clearTimeout(qtimer);
    qtimer = setTimeout(function () { state.q = $('pq').value.trim(); state.page = 1; loadProducts(); }, 220);
  });
  $('pcat').addEventListener('change', function () { state.cat = $('pcat').value; state.page = 1; loadProducts(); });

  function loadProducts() {
    var qs = '?page=' + state.page + '&per=' + state.per;
    if (state.q) qs += '&q=' + encodeURIComponent(state.q);
    if (state.cat) qs += '&cat=' + encodeURIComponent(state.cat);
    api('/api/admin/products' + qs).then(function (r) {
      if (!r.ok) { $('pbody').innerHTML = '<tr><td colspan="10" class="empty">API error ' + r.status + '</td></tr>'; return; }
      state.total = r.j.total || 0;
      state.products = r.j.products || [];
      renderProducts();
    }).catch(function (e) {
      $('pbody').innerHTML = '<tr><td colspan="10" class="empty">Cannot reach API: ' + esc(e.message) + '</td></tr>';
    });
  }

  function fmtTemp(p) {
    if (p.tmin == null || p.tmax == null) return '—';
    return p.tmin + '~+' + p.tmax + '°C';
  }

  function renderProducts() {
    var rows = state.products.map(function (p) {
      var inq = ['passive', 'active', 'tcxo'].indexOf(p.c) > -1 ? p.c : '';
      return '<tr>' +
        '<td class="thumb"><img loading="lazy" src="' + esc(p.img || 'assets/pkg/default.png') + '" alt=""></td>' +
        '<td class="mdl">' + esc(p.m) + '</td>' +
        '<td>' + esc(inq) + '</td>' +
        '<td>' + esc(p.p) + '</td>' +
        '<td>' + esc(p.f || '—') + '</td>' +
        '<td>' + (p.tol == null ? '—' : '±' + p.tol + 'ppm') + '</td>' +
        '<td>' + esc(fmtTemp(p)) + '</td>' +
        '<td>' + esc(p.price || '—') + '</td>' +
        '<td><span class="tag ' + (p.active ? 'on' : 'off') + '">' + (p.active ? 'Active' : 'Hidden') + '</span></td>' +
        '<td class="acts">' +
          '<button class="btn xs o" data-edit="' + esc(p.m) + '">Edit</button>' +
          '<button class="btn xs red" data-del="' + esc(p.m) + '">Delete</button>' +
        '</td>' +
        '</tr>';
    }).join('');
    $('pbody').innerHTML = rows || '<tr><td colspan="10" class="empty">No products found.</td></tr>';

    var pages = Math.max(1, Math.ceil(state.total / state.per));
    $('pinfo').textContent = 'Page ' + state.page + ' / ' + pages + ' · ' + state.total + ' products';
    $('pprev').disabled = state.page <= 1;
    $('pnext').disabled = state.page >= pages;

    $('pbody').querySelectorAll('[data-edit]').forEach(function (b) {
      b.addEventListener('click', function () {
        var m = b.getAttribute('data-edit');
        var p = state.products.filter(function (x) { return x.m === m; })[0];
        if (p) openEditor(p);
      });
    });
    $('pbody').querySelectorAll('[data-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        var m = b.getAttribute('data-del');
        if (!confirm('Delete ' + m + ' ?')) return;
        api('/api/admin/products/' + encodeURIComponent(m), { method: 'DELETE' }).then(function (r) {
          if (r.ok) { loadProducts(); loadStats(); } else alert('Delete failed: ' + r.status);
        });
      });
    });
  }

  $('pprev').addEventListener('click', function () { if (state.page > 1) { state.page--; loadProducts(); } });
  $('pnext').addEventListener('click', function () { state.page++; loadProducts(); });
  $('pnew').addEventListener('click', function () { openEditor(null); });

  /* ---------------- editor ---------------- */
  var F = ['m', 'c', 'p', 't', 'f', 'fm', 'tol', 'cl', 'sta', 'esr', 'tmin', 'tmax', 'vdd', 'price', 'img', 'd'];

  function openEditor(p) {
    state.editing = p ? p.m : null;
    $('mtitle').textContent = p ? 'Edit · ' + p.m : 'New product';
    $('merr').hidden = true;
    if (!p) p = { c: 'passive', img: 'assets/pkg/SMD3225-4P.png', active: 1 };
    $('f-m').value = p.m || '';
    $('f-m').readOnly = !!state.editing;
    $('f-c').value = p.c || 'passive';
    $('f-p').value = p.p || '';
    $('f-t').value = p.t || '';
    $('f-f').value = p.f || '';
    $('f-fm').value = p.fm == null ? '' : p.fm;
    $('f-tol').value = p.tol == null ? '' : p.tol;
    $('f-cl').value = p.cl == null ? '' : p.cl;
    $('f-sta').value = p.sta == null ? '' : p.sta;
    $('f-esr').value = p.esr == null ? '' : p.esr;
    $('f-tmin').value = p.tmin == null ? '' : p.tmin;
    $('f-tmax').value = p.tmax == null ? '' : p.tmax;
    $('f-vdd').value = p.vdd || '';
    $('f-price').value = p.price || '';
    $('f-img').value = p.img || '';
    $('f-active').value = p.active === 0 ? '0' : '1';
    $('f-d').value = p.d || '';
    $('modal').hidden = false;
  }

  function closeEditor() { $('modal').hidden = true; state.editing = null; }
  $('mclose').addEventListener('click', closeEditor);
  $('mcancel').addEventListener('click', closeEditor);

  $('msave').addEventListener('click', function () {
    var body = {};
    ['m', 'c', 'p', 't', 'f', 'vdd', 'price', 'img', 'd'].forEach(function (k) { body[k] = $('f-' + k).value.trim(); });
    ['fm', 'tol', 'cl', 'sta', 'esr', 'tmin', 'tmax'].forEach(function (k) {
      var v = $('f-' + k).value.trim();
      body[k] = v === '' ? null : Number(v);
    });
    body.active = $('f-active').value === '1' ? 1 : 0;

    if (!body.m) { $('merr').textContent = 'Model is required.'; $('merr').hidden = false; return; }

    api('/api/admin/products', { method: 'POST', body: body }).then(function (r) {
      if (r.ok) { closeEditor(); loadProducts(); loadStats(); }
      else { $('merr').textContent = 'Save failed: ' + r.status + ' ' + (r.j.error || ''); $('merr').hidden = false; }
    }).catch(function (e) {
      $('merr').textContent = 'Cannot reach API: ' + e.message; $('merr').hidden = false;
    });
  });

  /* ---------------- inquiries ---------------- */
  function loadInquiries() {
    api('/api/inquiries').then(function (r) {
      if (!r.ok) { $('ibody').innerHTML = '<tr><td colspan="6" class="empty">API error ' + r.status + '</td></tr>'; return; }
      var rows = (r.j.inquiries || []).map(function (q) {
        var req = [q.application, q.family, q.frequency, q.package, q.tolerance, q.volume, q.model]
          .filter(Boolean).join(' · ');
        var tags = '<span class="tag ' + (q.status === 'new' ? 'new' : q.status === 'replied' ? 'read' : '') + '">' + esc(q.status || 'new') + '</span>';
        return '<tr>' +
          '<td>' + fmtTs(q.ts) + '</td>' +
          '<td><b>' + esc(q.company || '') + '</b><br>' + esc(q.name || '') + (q.phone ? '<br>' + esc(q.phone) : '') + '</td>' +
          '<td>' + esc(q.email || '') + '</td>' +
          '<td style="max-width:340px">' + esc(req) + (q.message ? '<br><span style="color:#8A8A85">' + esc(q.message.slice(0, 200)) + '</span>' : '') + '</td>' +
          '<td>' + tags + '</td>' +
          '<td class="acts">' +
            '<button class="btn xs o" data-read="' + esc(q.id) + '">Read</button>' +
            '<button class="btn xs o" data-reply="' + esc(q.id) + '">Replied</button>' +
            '<button class="btn xs red" data-idel="' + esc(q.id) + '">Delete</button>' +
          '</td>' +
          '</tr>';
      }).join('');
      $('ibody').innerHTML = rows || '<tr><td colspan="6" class="empty">No inquiries yet.</td></tr>';

      $('ibody').querySelectorAll('[data-read]').forEach(function (b) {
        b.addEventListener('click', function () { setInq(b.getAttribute('data-read'), 'read'); });
      });
      $('ibody').querySelectorAll('[data-reply]').forEach(function (b) {
        b.addEventListener('click', function () { setInq(b.getAttribute('data-reply'), 'replied'); });
      });
      $('ibody').querySelectorAll('[data-idel]').forEach(function (b) {
        b.addEventListener('click', function () {
          if (!confirm('Delete this inquiry?')) return;
          api('/api/inquiries/' + b.getAttribute('data-idel'), { method: 'DELETE' }).then(function () { loadInquiries(); loadStats(); });
        });
      });
    }).catch(function (e) {
      $('ibody').innerHTML = '<tr><td colspan="6" class="empty">Cannot reach API: ' + esc(e.message) + '</td></tr>';
    });
  }

  function setInq(id, status) {
    api('/api/inquiries/' + id, { method: 'PATCH', body: { status: status } }).then(function () { loadInquiries(); loadStats(); });
  }

  /* ---------------- traffic ---------------- */
  function loadHits() {
    api('/api/hits').then(function (r) {
      if (!r.ok) { $('hbody').innerHTML = '<tr><td colspan="6" class="empty">API error ' + r.status + '</td></tr>'; return; }
      var rows = (r.j.hits || []).map(function (h) {
        return '<tr>' +
          '<td>' + fmtTs(h.ts) + '</td>' +
          '<td>' + esc(h.page || '') + '</td>' +
          '<td style="max-width:240px;overflow:hidden;text-overflow:ellipsis">' + esc(h.ref || '—') + '</td>' +
          '<td>' + esc(h.country || '—') + '</td>' +
          '<td>' + esc(h.ip || '—') + '</td>' +
          '<td>' + (h.stay ? h.stay + 's' : '—') + '</td>' +
          '</tr>';
      }).join('');
      $('hbody').innerHTML = rows || '<tr><td colspan="6" class="empty">No traffic yet.</td></tr>';
    }).catch(function (e) {
      $('hbody').innerHTML = '<tr><td colspan="6" class="empty">Cannot reach API: ' + esc(e.message) + '</td></tr>';
    });
  }

  /* ---------------- boot ---------------- */
  if (key) {
    api('/api/stats').then(function (r) {
      if (r.ok) {
        $('login').hidden = true;
        $('app').hidden = false;
        $('logout').hidden = false;
        setConn(true, 'Online · ' + API.replace(/^https?:\/\//, ''));
        loadStats(); loadProducts();
      } else {
        showLogin();
      }
    }).catch(function () { showLogin(); });
  } else {
    showLogin();
  }
})();
