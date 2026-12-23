/* ============================================================
   TAISET — catalog engine
   Renders the product finder (category.html) and product detail
   (product.html) from assets/data.js
   ============================================================ */

(function () {
  'use strict';

  var D = window.TAISET_DATA;
  if (!D) return;

  var P = D.products, META = D.meta, CATS = D.cats, PKGS = D.pkgs;
  var API_BASE = (window.TAISET_API_BASE || 'https://api.taisetcorp.com').replace(/\/+$/, '');

  /* pull live catalogue from taiset-api (falls back to static data.js) */
  function rebuildMeta() {
    var cc = {}, pc = {}, pcats = {};
    P.forEach(function (p) {
      cc[p.c] = (cc[p.c] || 0) + 1;
      pc[p.p] = (pc[p.p] || 0) + 1;
      (pcats[p.p] = pcats[p.p] || {})[p.c] = 1;
    });
    CATS.forEach(function (c) { c.n = cc[c.k] || 0; });
    PKGS = Object.keys(pc).map(function (k) {
      var first = P.filter(function (p) { return p.p === k; })[0];
      return { n: k, c: pc[k], cats: Object.keys(pcats[k]), img: first ? first.img : '' };
    }).sort(function (a, b) { return b.c - a.c; });
    META.total = P.length;
    var fms = P.map(function (p) { return p.fm; }).filter(function (v) { return v !== null && v !== undefined; });
    if (fms.length) { META.fmin = Math.min.apply(null, fms); META.fmax = Math.max.apply(null, fms); }
  }

  function loadRemote() {
    if (typeof fetch !== 'function') return Promise.resolve(false);
    var ctl = null, timer = null;
    try {
      ctl = new AbortController();
      timer = setTimeout(function () { ctl.abort(); }, 6000);
    } catch (e) {}
    return fetch(API_BASE + '/api/products', ctl ? { signal: ctl.signal } : {})
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        clearTimeout(timer);
        if (!j || !Array.isArray(j.products) || !j.products.length) return false;
        var cleaned = j.products.map(function (x) {
          return { m: x.m, p: x.p, c: x.c, t: x.t || '', f: x.f || '', fm: x.fm, tol: x.tol, cl: x.cl,
                   sta: x.sta, esr: x.esr, tmin: x.tmin, tmax: x.tmax, vdd: x.vdd || '',
                   price: x.price || '', d: x.d || '', img: x.img || '' };
        });
        D.products = cleaned; P = cleaned;
        rebuildMeta();
        return true;
      })
      .catch(function () { clearTimeout(timer); return false; });
  }
  var LANG = (function () {
    try { return localStorage.getItem('taiset-lang') || 'en'; } catch (e) { return 'en'; }
  })();

  function T(en, zh) { return LANG === 'zh' ? zh : en; }
  function im(src) { return src + '?v=5'; }
  function sizeOf(pkg) {
    var p = String(pkg).toUpperCase();
    var m = p.match(/^SMD(\d{2})(\d{2})/);
    if (m) return (parseInt(m[1], 10) / 10) + ' × ' + (parseInt(m[2], 10) / 10) + ' mm';
    if (p === 'HC-49S' || p === 'HC-49S-SMD') return '11.4 × 4.5 mm';
    var cyl = { 'DT-26': '⌀2.0 × 6.0 mm', 'TF-206': '⌀2.0 × 6.0 mm',
                'DT-38': '⌀3.0 × 8.0 mm', 'MC-306': '⌀3.0 × 8.0 mm',
                'MC-146': '⌀1.5 × 7.0 mm' };
    return cyl[p] || p;
  }
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  function fmtFreq(p) {
    if (!p.f) return '—';
    return p.f.replace(/\s+/g, '');
  }
  function fmtTol(v) { return v ? '±' + (v % 1 ? v : v.toFixed(0)) + ' ppm' : '—'; }
  function fmtCL(v) { return v ? (v % 1 ? v : v.toFixed(0)) + ' pF' : '—'; }
  function fmtESR(v) { return v ? (v >= 1000 ? (v / 1000).toFixed(v % 1000 ? 1 : 0) + ' kΩ' : v.toFixed(0) + ' Ω') : '—'; }
  function fmtTemp(p) {
    if (p.tmin === null || p.tmax === null) return '—';
    return p.tmin + ' ~ +' + p.tmax + ' °C';
  }
  function catName(k) {
    var c = CATS.filter(function (x) { return x.k === k; })[0];
    if (!c) return k;
    return LANG === 'zh' ? c.zh : c.en;
  }

  /* ---------- detail page ---------- */
  function initDetail() {
    var host = document.getElementById('pdetail');
    if (!host) return '';
    var model = (location.search.match(/[?&]model=([^&]+)/) || [])[1];
    model = model ? decodeURIComponent(model) : '';
    var p = P.filter(function (x) { return x.m === model; })[0];
    if (!p) { host.innerHTML = '<div class="wrap" style="padding:60px 40px"><h1>Not found</h1></div>'; return ''; }

    document.title = p.m + ' — TAISET';
    var rel = P.filter(function (x) { return x.p === p.p && x.m !== p.m; }).slice(0, 6);
    var rows = [
      [T('Model', '型號'), p.m],
      [T('Category', '類目'), catName(p.c)],
      [T('Package', '封裝'), p.p],
      [T('Mounting', '安裝方式'), p.t || '—'],
      [T('Frequency', '頻率'), fmtFreq(p)],
      [T('Tolerance', '常溫頻差'), fmtTol(p.tol)],
      [T('Frequency stability', '頻率穩定度'), fmtTol(p.sta)],
      [T('Load capacitance', '負載電容'), fmtCL(p.cl)],
      [T('ESR', '等效串聯電阻'), fmtESR(p.esr)],
      [T('Operating temperature', '工作溫度'), fmtTemp(p)],
      [T('Supply voltage', '工作電壓'), p.vdd || '—']
    ];

    host.innerHTML =
      '<div class="cr"><div class="wrap"><a href="index.html">' + T('Home', '首頁') + '</a><i>/</i>' +
      '<a href="products.html">' + T('Products', '產品') + '</a><i>/</i>' +
      '<a href="category.html?cat=' + p.c + '">' + esc(catName(p.c)) + '</a><i>/</i><span>' + esc(p.m) + '</span></div></div>' +
      '<div class="phead"><div class="wrap"><div class="phead-in">' +
      '<div class="idx">' + (p.c === 'passive' ? '01' : p.c === 'active' ? '02' : '03') + '</div>' +
      '<div class="tt"><h1 style="font-size:44px;word-break:break-all">' + esc(p.m) + '</h1>' +
      '<p>' + [p.f ? fmtFreq(p) : '', p.p, p.tol ? fmtTol(p.tol) : '', p.t].filter(Boolean).join(' &middot; ') + '</p></div>' +
      '<div class="sd"><b>' + T('View datasheet', '查看規格') + '</b><span>' + T('Full electrical data available on request. Samples ship in 48 hours.', '完整電性資料可依需求提供。樣品 48 小時內出貨。') + '</span></div>' +
      '</div></div></div>' +
      '<div class="wrap" style="padding-top:0"><div class="pdgrid">' +
      '<div class="pdimg"><img src="' + im(p.img) + '" alt="' + esc(p.p) + '"></div>' +
      '<div class="pdspec"><table class="t compact">' + rows.map(function (r) {
        return '<tr><td style="width:42%">' + esc(r[0]) + '</td><td>' + esc(r[1]) + '</td></tr>';
      }).join('') + '</table>' +
      '<div class="pdacts"><a href="contact.html" class="btn">' + T('Request sample', '索取樣品') + '</a>' +
      '<a href="category.html?pkg=' + encodeURIComponent(p.p) + '" class="btn o">' + T('More in this package', '同封裝其他料號') + '</a></div></div>' +
      '</div>' +
      (p.d ? '<div class="pddesc"><span class="lbl">' + T('Description', '產品說明') + '</span><p>' + esc(p.d) + '</p></div>' : '') +
      (rel.length ? '<div class="pdrel"><span class="lbl">' + T('Related — same package', '相關料號 — 同封裝') + '</span><div class="relgrid">' +
        rel.map(function (r) {
          return '<a href="product.html?model=' + encodeURIComponent(r.m) + '" class="relcard">' +
            '<img src="' + im(r.img) + '" alt=""><b>' + esc(r.m) + '</b><span>' + esc(fmtFreq(r)) + ' · ' + esc(fmtTol(r.tol)) + '</span></a>';
        }).join('') + '</div></div>' : '') +
      '</div>';
    return p.m;
  }

  /* ---------- finder ---------- */
  var FREQ_BANDS = [
    { k: 'k', en: '32.768 kHz', zh: '32.768 kHz', test: function (f) { return f < 1; } },
    { k: '1-16', en: '1 – 16 MHz', zh: '1 – 16 MHz', test: function (f) { return f >= 1 && f < 16; } },
    { k: '16-32', en: '16 – 32 MHz', zh: '16 – 32 MHz', test: function (f) { return f >= 16 && f < 32; } },
    { k: '32-60', en: '32 – 60 MHz', zh: '32 – 60 MHz', test: function (f) { return f >= 32 && f < 60; } },
    { k: '60-100', en: '60 – 100 MHz', zh: '60 – 100 MHz', test: function (f) { return f >= 60 && f < 100; } },
    { k: '100+', en: 'above 100 MHz', zh: '100 MHz 以上', test: function (f) { return f >= 100; } }
  ];
  var TOL_BANDS = [
    { k: 'a', en: '±10 ppm or better', zh: '±10 ppm 以內', test: function (v) { return v <= 10; } },
    { k: 'b', en: '±15 – ±20 ppm', zh: '±15 – ±20 ppm', test: function (v) { return v > 10 && v <= 20; } },
    { k: 'c', en: '±30 ppm and above', zh: '±30 ppm 以上', test: function (v) { return v > 20; } }
  ];
  var CL_BANDS = [
    { k: 'a', en: '7 pF and below', zh: '7 pF 以下', test: function (v) { return v <= 7; } },
    { k: 'b', en: '8 – 12 pF', zh: '8 – 12 pF', test: function (v) { return v > 7 && v <= 12; } },
    { k: 'c', en: '13 pF and above', zh: '13 pF 以上', test: function (v) { return v > 12; } }
  ];
  var TEMP_BANDS = [
    { k: '85', en: '+85 °C and above', zh: '+85 °C 以上', test: function (v) { return v >= 85; } },
    { k: '105', en: '+105 °C and above', zh: '+105 °C 以上', test: function (v) { return v >= 105; } },
    { k: '125', en: '+125 °C', zh: '+125 °C', test: function (v) { return v >= 125; } }
  ];

  var state = { cat: '', pkg: [], freq: [], tol: [], cl: [], temp: [], q: '', sort: 'def', page: 1, per: 40 };

  function initFinder() {
    var root = document.getElementById('finder');
    if (!root) return;

    var qs = location.search;
    var mc = qs.match(/[?&]cat=([^&]+)/);
    var mp = qs.match(/[?&]pkg=([^&]+)/);
    var mq = qs.match(/[?&]q=([^&]+)/);
    if (mc) state.cat = decodeURIComponent(mc[1]);
    if (mp) state.pkg = [decodeURIComponent(mp[1])];
    if (mq) state.q = decodeURIComponent(mq[1]).toLowerCase();

    var elPanel = document.getElementById('fpanel');
    var elBody = document.getElementById('fbody');
    var elCount = document.getElementById('fcount');
    var elChips = document.getElementById('fchips');
    var elPage = document.getElementById('fpager');
    var elTitle = document.getElementById('ftitle');
    var elSub = document.getElementById('fsub');
    var elSort = document.getElementById('fsort');
    var elSearch = document.getElementById('fsearch');

    if (elSearch) elSearch.value = state.q;

    function pass(p) {
      if (state.cat && p.c !== state.cat) return false;
      if (state.pkg.length && state.pkg.indexOf(p.p) < 0) return false;
      if (state.freq.length) {
        var ok = state.freq.some(function (k) {
          var b = FREQ_BANDS.filter(function (x) { return x.k === k; })[0];
          return b && p.fm !== null && b.test(p.fm);
        });
        if (!ok) return false;
      }
      if (state.tol.length) {
        var ok2 = state.tol.some(function (k) {
          var b = TOL_BANDS.filter(function (x) { return x.k === k; })[0];
          return b && p.tol !== null && b.test(p.tol);
        });
        if (!ok2) return false;
      }
      if (state.cl.length) {
        var ok3 = state.cl.some(function (k) {
          var b = CL_BANDS.filter(function (x) { return x.k === k; })[0];
          return b && p.cl !== null && b.test(p.cl);
        });
        if (!ok3) return false;
      }
      if (state.temp.length) {
        var ok4 = state.temp.some(function (k) {
          var b = TEMP_BANDS.filter(function (x) { return x.k === k; })[0];
          return b && p.tmax !== null && b.test(p.tmax);
        });
        if (!ok4) return false;
      }
      if (state.q) {
        var hay = (p.m + ' ' + p.p + ' ' + p.f + ' ' + p.d + ' ' + p.vdd).toLowerCase();
        if (hay.indexOf(state.q) < 0) return false;
      }
      return true;
    }

    function currentList() {
      var list = P.filter(pass);
      var k = state.sort;
      list.sort(function (a, b) {
        if (k === 'def') return 0;
        if (k === 'fm') return (a.fm === null ? 1e9 : a.fm) - (b.fm === null ? 1e9 : b.fm) || a.m.localeCompare(b.m);
        if (k === 'pkg') return a.p.localeCompare(b.p) || (a.fm || 0) - (b.fm || 0);
        if (k === 'tol') return (a.tol === null ? 999 : a.tol) - (b.tol === null ? 999 : b.tol);
        if (k === 'tmax') return (b.tmax || 0) - (a.tmax || 0);
        return 0;
      });
      return list;
    }

    function group(html, key, items, countFn) {
      var inner = items.map(function (it) {
        var n = countFn(it.k);
        if (!n && state[key].indexOf(it.k) < 0) return '';
        var on = state[key].indexOf(it.k) > -1;
        return '<label class="fopt"><input type="checkbox" data-key="' + key + '" value="' + it.k + '"' + (on ? ' checked' : '') + '>' +
          '<span>' + esc(LANG === 'zh' ? it.zh : it.en) + '</span></label>';
      }).join('');
      if (!inner) return '';
      return '<div class="fgrp"><div class="ft">' + html + '</div>' + inner + '</div>';
    }

    function renderPanel() {
      var base = P.filter(function (p) { return !state.cat || p.c === state.cat; });
      var pkgItems = PKGS.filter(function (x) { return !state.cat || x.cats.indexOf(state.cat) > -1; })
        .map(function (x) { return { k: x.n, en: x.n, zh: x.n }; });

      var html = '';
      if (!state.cat) {
        html += '<div class="fgrp"><div class="ft">' + T('Category', '類目') + '</div>' +
          CATS.map(function (c) {
            return '<label class="fopt"><input type="radio" name="fcat" value="' + c.k + '">' +
              '<span>' + esc(LANG === 'zh' ? c.zh : c.en) + '</span></label>';
          }).join('') + '</div>';
      }
      html += group(T('Package', '封裝'), 'pkg', pkgItems, function (k) {
        return base.filter(function (p) { return p.p === k; }).length;
      });
      html += group(T('Frequency', '頻率'), 'freq', FREQ_BANDS, function (k) {
        var b = FREQ_BANDS.filter(function (x) { return x.k === k; })[0];
        return base.filter(function (p) { return p.fm !== null && b.test(p.fm); }).length;
      });
      html += group(T('Tolerance', '常溫頻差'), 'tol', TOL_BANDS, function (k) {
        var b = TOL_BANDS.filter(function (x) { return x.k === k; })[0];
        return base.filter(function (p) { return p.tol !== null && b.test(p.tol); }).length;
      });
      html += group(T('Load capacitance', '負載電容'), 'cl', CL_BANDS, function (k) {
        var b = CL_BANDS.filter(function (x) { return x.k === k; })[0];
        return base.filter(function (p) { return p.cl !== null && b.test(p.cl); }).length;
      });
      html += group(T('Operating temperature', '工作溫度'), 'temp', TEMP_BANDS, function (k) {
        var b = TEMP_BANDS.filter(function (x) { return x.k === k; })[0];
        return base.filter(function (p) { return p.tmax !== null && b.test(p.tmax); }).length;
      });

      elPanel.querySelector('#fgroups').innerHTML = html;

      elPanel.querySelectorAll('input').forEach(function (cb) {
        cb.addEventListener('change', function () {
          var key = cb.getAttribute('data-key');
          if (cb.name === 'fcat') {
            state.cat = cb.checked ? cb.value : '';
            state.pkg = [];
            state.page = 1;
            renderPanel();
            renderAll();
            return;
          }
          var arr = state[key];
          if (cb.checked) { if (arr.indexOf(cb.value) < 0) arr.push(cb.value); }
          else { var i = arr.indexOf(cb.value); if (i > -1) arr.splice(i, 1); }
          state.page = 1;
          renderAll();
        });
      });
      updateCounts();
    }

    function selected(key, val) { return state[key] && state[key].indexOf(val) > -1; }

    function updateCounts() {
      var base = P.filter(function (p) { return !state.cat || p.c === state.cat; });
      elPanel.querySelectorAll('.fopt').forEach(function (lab) {
        var cb = lab.querySelector('input');
        if (!cb || cb.name === 'fcat') return;
        var key = cb.getAttribute('data-key');
        var val = cb.value;
        var n = 0;
        if (key === 'pkg') {
          n = base.filter(function (p) { return p.p === val; }).length;
        } else {
          var bands = key === 'freq' ? FREQ_BANDS : key === 'tol' ? TOL_BANDS : key === 'cl' ? CL_BANDS : key === 'temp' ? TEMP_BANDS : null;
          if (!bands) return;
          var b = bands.filter(function (x) { return x.k === val; })[0];
          if (!b) return;
          n = base.filter(function (p) {
            var v = key === 'freq' ? p.fm : key === 'tol' ? p.tol : key === 'cl' ? p.cl : p.tmax;
            return v !== null && v !== undefined && b.test(v);
          }).length;
        }
        lab.style.display = (n > 0 || selected(key, val)) ? '' : 'none';
      });
    }

    function renderHead() {
      if (state.cat) {
        var c = CATS.filter(function (x) { return x.k === state.cat; })[0];
        if (elTitle) elTitle.innerHTML = esc(LANG === 'zh' ? c.zh : c.en);
        if (elSub) elSub.innerHTML = esc(LANG === 'zh' ? c.d_zh : c.d_en);
      } else {
        if (elTitle) elTitle.innerHTML = T('All products', '全部產品');
        if (elSub) elSub.innerHTML = T('Filter the catalog by package, frequency, tolerance, load capacitance or operating temperature.',
          '依封裝、頻率、常溫頻差、負載電容或工作溫度篩選。');
      }
    }

    function renderChips() {
      var chips = [];
      function push(key, label) {
        chips.push('<span class="chip">' + esc(label) + ' <b data-key="' + key + '" data-val="' + esc(label) + '">&times;</b></span>');
      }
      state.pkg.forEach(function (v) { push('pkg:' + v, v); });
      state.freq.forEach(function (k) { var b = FREQ_BANDS.filter(function (x) { return x.k === k; })[0]; push('freq:' + k, LANG === 'zh' ? b.zh : b.en); });
      state.tol.forEach(function (k) { var b = TOL_BANDS.filter(function (x) { return x.k === k; })[0]; push('tol:' + k, LANG === 'zh' ? b.zh : b.en); });
      state.cl.forEach(function (k) { var b = CL_BANDS.filter(function (x) { return x.k === k; })[0]; push('cl:' + k, LANG === 'zh' ? b.zh : b.en); });
      state.temp.forEach(function (k) { var b = TEMP_BANDS.filter(function (x) { return x.k === k; })[0]; push('temp:' + k, LANG === 'zh' ? b.zh : b.en); });
      if (state.q) chips.push('<span class="chip">' + T('search', '搜尋') + ': ' + esc(state.q) + ' <b data-key="q" data-val="">&times;</b></span>');
      elChips.innerHTML = chips.join('');
      elChips.style.display = chips.length ? 'flex' : 'none';
      elChips.querySelectorAll('b').forEach(function (b) {
        b.addEventListener('click', function () {
          var parts = (b.getAttribute('data-key') || '').split(':');
          var k = parts[0], v = parts[1];
          if (k === 'q') { state.q = ''; if (elSearch) elSearch.value = ''; }
          else {
            var arr = state[k];
            var i = arr.indexOf(v);
            if (i > -1) arr.splice(i, 1);
          }
          state.page = 1;
          renderAll();
        });
      });
    }

    function renderTable(list) {
      var total = list.length;
      var pages = Math.max(1, Math.ceil(total / state.per));
      if (state.page > pages) state.page = pages;
      var start = (state.page - 1) * state.per;
      var rows = list.slice(start, start + state.per);

      elCount.innerHTML = total
        ? T('Showing', '顯示') + ' <b>' + (start + 1) + '–' + Math.min(start + state.per, total) + '</b>'
        : T('No matching parts', '沒有符合的料號');

      if (!rows.length) {
        elBody.innerHTML = '<tr><td colspan="8" style="padding:56px 20px;text-align:center;color:#8A8A85">' +
          T('No parts match this combination. Try removing one filter.', '沒有符合此組合的料號，請嘗試移除一項條件。') + '</td></tr>';
      } else {
        elBody.innerHTML = rows.map(function (p) {
          return '<tr>' +
            '<td class="timg"><a href="product.html?model=' + encodeURIComponent(p.m) + '"><img loading="lazy" src="' + im(p.img) + '" alt=""></a></td>' +
            '<td class="tmodel"><a href="product.html?model=' + encodeURIComponent(p.m) + '">' + esc(p.m) + '</a></td>' +
            '<td>' + esc(p.p) + '</td>' +
            '<td>' + esc(fmtFreq(p)) + '</td>' +
            '<td>' + esc(fmtTol(p.tol)) + '</td>' +
            '<td>' + esc(fmtCL(p.cl)) + '</td>' +
            '<td>' + esc(fmtESR(p.esr)) + '</td>' +
            '<td>' + esc(fmtTemp(p)) + '</td>' +
            '</tr>';
        }).join('');
      }

      // pager
      if (pages <= 1) { elPage.innerHTML = ''; return; }
      var html = '';
      html += '<button data-p="' + Math.max(1, state.page - 1) + '"' + (state.page === 1 ? ' disabled' : '') + '>&larr;</button>';
      var from = Math.max(1, state.page - 2), to = Math.min(pages, from + 4);
      from = Math.max(1, to - 4);
      if (from > 1) html += '<button data-p="1">1</button><span class="gap">…</span>';
      for (var i = from; i <= to; i++) html += '<button data-p="' + i + '"' + (i === state.page ? ' class="on"' : '') + '>' + i + '</button>';
      if (to < pages) html += '<span class="gap">…</span><button data-p="' + pages + '">' + pages + '</button>';
      html += '<button data-p="' + Math.min(pages, state.page + 1) + '"' + (state.page === pages ? ' disabled' : '') + '>&rarr;</button>';
      html += '<span class="pinfo">' + T('Page', '頁') + ' ' + state.page + ' / ' + pages + '</span>';
      elPage.innerHTML = html;
      elPage.querySelectorAll('button[data-p]').forEach(function (b) {
        b.addEventListener('click', function () {
          state.page = parseInt(b.getAttribute('data-p'), 10) || 1;
          renderTable(currentList());
          document.getElementById('finder').scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      });
    }

    function renderAll() {
      renderHead();
      updateCounts();
      renderChips();
      renderTable(currentList());
    }

    var resetBtn = document.getElementById('freset');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        state.cat = '';
        state.pkg = []; state.freq = []; state.tol = []; state.cl = []; state.temp = [];
        state.q = ''; state.page = 1;
        if (elSearch) elSearch.value = '';
        renderPanel();
        renderAll();
      });
    }
    if (elSort) {
      elSort.addEventListener('change', function () { state.sort = elSort.value; state.page = 1; renderTable(currentList()); });
    }
    if (elSearch) {
      var tmr = null;
      elSearch.addEventListener('input', function () {
        clearTimeout(tmr);
        tmr = setTimeout(function () { state.q = elSearch.value.trim().toLowerCase(); state.page = 1; renderAll(); }, 220);
      });
    }

    renderPanel();
    renderAll();

    // re-render on language switch
    var prev = window.setLang;
    if (typeof prev === 'function') {
      window.setLang = function (l) {
        prev(l);
        LANG = l;
        renderAll();
      };
    }

    return { rerender: function () { state.page = 1; renderPanel(); renderAll(); } };
  }

  /* ---------- products overview ---------- */
  function renderOverview() {
    var host = document.getElementById('ovcats');
    if (!host) return;

    host.innerHTML = CATS.map(function (c, i) {
      var sub = PKGS.filter(function (x) { return x.cats.indexOf(c.k) > -1; });
      var fmin = META.fmin, fmax = META.fmax;
      var mine = P.filter(function (p) { return p.c === c.k && p.fm !== null; });
      var mn = Math.min.apply(null, mine.map(function (p) { return p.fm; }));
      var mx = Math.max.apply(null, mine.map(function (p) { return p.fm; }));
      var tols = P.filter(function (p) { return p.c === c.k && p.tol !== null; }).map(function (p) { return p.tol; });
      var stas = P.filter(function (p) { return p.c === c.k && p.sta !== null; }).map(function (p) { return p.sta; });
      if (!tols.length) tols = stas;
      var temps = P.filter(function (p) { return p.c === c.k && p.tmax !== null; }).map(function (p) { return p.tmax; });
      var minTol = tols.length ? Math.min.apply(null, tols) : null;
      var maxTemp = temps.length ? Math.max.apply(null, temps) : null;
      function ff(v) { return v < 1 ? '32.768 kHz' : (v % 1 ? v.toFixed(3).replace(/0+$/, '') : v) + ' MHz'; }
      return '<a href="category.html?cat=' + c.k + '" class="catcard">' +
        '<span class="ccn">0' + (i + 1) + '</span>' +
        '<h3>' + esc(LANG === 'zh' ? c.zh : c.en) + '</h3>' +
        '<p>' + esc(LANG === 'zh' ? c.d_zh : c.d_en) + '</p>' +
        '<div class="cckv">' +
        '<div><b>' + ff(mn) + ' – ' + ff(mx) + '</b><span>' + T('range', '頻率範圍') + '</span></div>' +
        '<div><b>' + (minTol !== null ? '±' + minTol + ' ppm' : '—') + '</b><span>' + T('tightest', '最緊頻差') + '</span></div>' +
        '<div><b>' + (maxTemp !== null ? '+' + maxTemp + ' °C' : '—') + '</b><span>' + T('max temp.', '最高溫度') + '</span></div></div>' +
        '<span class="ccgo">' + T('Browse', '瀏覽') + ' &rarr;</span></a>';
    }).join('');

    var pk = document.getElementById('ovpkgs');
    if (pk) {
      var limit = parseInt(pk.getAttribute('data-limit') || '0', 10);
      var list = limit > 0 ? PKGS.slice(0, limit) : PKGS;
      pk.innerHTML = list.map(function (x) {
        return '<a href="category.html?pkg=' + encodeURIComponent(x.n) + '" class="pkgcard">' +
          '<div class="pkimg"><img loading="lazy" src="' + im(x.img) + '" alt="' + esc(x.n) + '"></div>' +
          '<b>' + esc(x.n) + '</b><span>' + sizeOf(x.n) + '</span></a>';
      }).join('');
    }
  }

  function initOverview() {
    renderOverview();
    var prev = window.setLang;
    if (typeof prev === 'function') {
      window.setLang = function (l) { prev(l); LANG = l; renderOverview(); };
    }
    return renderOverview;
  }

  function boot() {
    var isDetail = !!document.getElementById('pdetail');
    var ctx = initDetail();
    var finder = isDetail ? null : initFinder();
    var ov = initOverview();
    loadRemote().then(function (ok) {
      if (!ok) return;
      if (isDetail) { initDetail(); return; }
      if (finder) finder.rerender();
      if (typeof ov === 'function') ov();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
