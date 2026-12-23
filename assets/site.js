/* ============================================================
   TAISET — shared site logic
   language switch (persisted) · mobile nav · product filter
   ============================================================ */

(function () {
  'use strict';

  var LANG_KEY = 'taiset-lang';

  function getLang() {
    try { return localStorage.getItem(LANG_KEY) || 'en'; } catch (e) { return 'en'; }
  }

  function applyLang(l) {
    document.querySelectorAll('[data-en]').forEach(function (el) {
      var v = el.getAttribute(l === 'en' ? 'data-en' : 'data-zh');
      if (v !== null) el.innerHTML = v;
    });
    document.querySelectorAll('[data-ph-en]').forEach(function (el) {
      var v = el.getAttribute(l === 'en' ? 'data-ph-en' : 'data-ph-zh');
      if (v !== null) el.setAttribute('placeholder', v);
    });
    document.documentElement.lang = (l === 'en') ? 'en' : 'zh-Hant';
    document.querySelectorAll('.langbtn').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-lang') === l);
    });
    try { localStorage.setItem(LANG_KEY, l); } catch (e) {}
  }

  window.setLang = applyLang;

  /* ---------- boot ---------- */
  function boot() {
    applyLang(getLang());

    /* mobile nav */
    var burger = document.querySelector('.burger');
    var hdr = document.querySelector('.hdr');
    if (burger && hdr) {
      burger.addEventListener('click', function () {
        hdr.classList.toggle('mob-open');
      });
    }

    initFilter();
    initForms();
    sendHit();
  }

  /* ---------- product filter ---------- */
  function initFilter() {
    var panel = document.getElementById('fpanel');
    var tbody = document.querySelector('#ptable tbody');
    if (!panel || !tbody) return;

    var rows = Array.prototype.slice.call(tbody.querySelectorAll('tr'));
    var countEl = document.getElementById('fcount');
    var chipsEl = document.getElementById('fchips');
    var sortEl = document.getElementById('fsort');
    var emptyEl = document.getElementById('fempty');

    function match(el, filter, group) {
      if (filter === 'freq') {
        var fmin = parseFloat(el.getAttribute('data-fmin'));
        var fmax = parseFloat(el.getAttribute('data-fmax'));
        if (isNaN(fmin) || isNaN(fmax)) return false;
        return group.some(function (b) {
          if (b === 'k') return fmax < 0.5 && fmax > 0;
          if (b === 'lt32') return fmin < 32 && fmax >= 0.5;
          if (b === '32-100') return fmin <= 100 && fmax >= 32;
          if (b === 'gt100') return fmax > 100;
          return false;
        });
      }
      var v = el.getAttribute('data-' + filter);
      if (v === null) return false;
      if (filter === 'tol') {
        var t = parseFloat(v);
        return group.some(function (b) {
          if (b === '8') return t <= 8;
          if (b === '10') return t > 8 && t <= 10;
          if (b === '20') return t > 10;
          return false;
        });
      }
      if (filter === 'temp') {
        var tp = parseFloat(v);
        return group.some(function (b) { return tp >= parseFloat(b); });
      }
      return group.indexOf(v) > -1;
    }

    function run() {
      var groups = {};
      panel.querySelectorAll('input[type=checkbox]:checked').forEach(function (i) {
        var g = i.getAttribute('data-g');
        (groups[g] = groups[g] || []).push(i.value);
      });

      var n = 0;
      rows.forEach(function (r) {
        var ok = true;
        for (var k in groups) {
          if (!ok) break;
          if (!match(r, k, groups[k])) ok = false;
        }
        r.style.display = ok ? '' : 'none';
        if (ok) n++;
      });

      if (countEl) countEl.textContent = n;
      if (emptyEl) emptyEl.style.display = n ? 'none' : 'block';

      /* chips */
      if (chipsEl) {
        chipsEl.innerHTML = '';
        var any = false;
        Object.keys(groups).forEach(function (k) {
          groups[k].forEach(function (v) {
            any = true;
            var cb = panel.querySelector('input[data-g="' + k + '"][value="' + v + '"]');
            var label = cb ? (cb.getAttribute('data-label') || v) : v;
            var c = document.createElement('span');
            c.className = 'chip';
            c.innerHTML = label + ' <b>&times;</b>';
            c.querySelector('b').addEventListener('click', function () {
              if (cb) { cb.checked = false; run(); }
            });
            chipsEl.appendChild(c);
          });
        });
        chipsEl.style.display = any ? 'flex' : 'none';
      }
    }

    panel.addEventListener('change', run);

    var reset = document.getElementById('freset');
    if (reset) {
      reset.addEventListener('click', function () {
        panel.querySelectorAll('input[type=checkbox]').forEach(function (i) { i.checked = false; });
        run();
      });
    }

    /* sorting */
    if (sortEl) {
      sortEl.addEventListener('change', function () {
        var k = sortEl.value;
        var sorted = rows.slice().sort(function (a, b) {
          var av = parseFloat(a.getAttribute('data-' + k)) || 0;
          var bv = parseFloat(b.getAttribute('data-' + k)) || 0;
          return av - bv;
        });
        sorted.forEach(function (r) { tbody.appendChild(r); });
      });
    }

    run();
  }

  /* ---------- API ---------- */
  var API_BASE = 'https://api.taisetcorp.com';

  /* ---------- forms ---------- */
  function initForms() {
    document.querySelectorAll('form[data-demo]').forEach(function (f) {
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var ok = f.querySelector('.ok') || document.querySelector('#' + f.getAttribute('data-demo'));
        if (ok) {
          ok.classList.add('show');
          ok.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        f.reset();
      });
    });

    document.querySelectorAll('form[data-api]').forEach(function (f) {
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var ep = f.getAttribute('data-api');
        var okEl = document.querySelector('#' + (f.getAttribute('data-ok') || 'ok'));
        var data = {};
        new FormData(f).forEach(function (v, k) { data[k] = v; });
        data.page = location.pathname;
        var btn = f.querySelector('button[type=submit]');
        if (btn) btn.disabled = true;

        fetch(API_BASE + '/api/' + ep, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data)
        }).then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; });
        }).then(function (res) {
          if (btn) btn.disabled = false;
          if (!res.ok) { alert((res.j && res.j.error) || 'Submission failed'); return; }
          if (okEl) {
            okEl.classList.add('show');
            okEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
          f.reset();
        }).catch(function () {
          if (btn) btn.disabled = false;
          alert('Could not send — please email sales@taisetcorp.com');
        });
      });
    });
  }

  /* ---------- page-view beacon (soft-fail) ---------- */
  function sendHit() {
    try {
      if (location.protocol === 'file:' || !navigator.sendBeacon) return;
      var body = JSON.stringify({ page: location.pathname + location.search, ref: document.referrer || '', ua: navigator.userAgent });
      navigator.sendBeacon(API_BASE + '/api/hit', new Blob([body], { type: 'application/json' }));
    } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
