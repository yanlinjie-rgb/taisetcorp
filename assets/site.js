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

    initForms();
    sendHit();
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
