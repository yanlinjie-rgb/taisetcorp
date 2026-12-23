/**
 * TAISET API · Cloudflare Worker
 * Binding: D1 database (variable DB)
 * Secret:  ADMIN_KEY (back-office key)
 *
 * Public
 *   GET  /api/products             active catalogue
 *   GET  /api/settings             public site settings
 *   POST /api/inquiry              submit RFQ
 *   POST /api/hit                  page view beacon
 *
 * Admin (header x-admin-key)
 *   GET    /api/admin/products?q=&page=&per=&cat=
 *   POST   /api/admin/products            upsert one
 *   DELETE /api/admin/products/:model
 *   POST   /api/admin/products/bulk       { items:[...], mode:'merge'|'replace' }
 *   GET    /api/inquiries
 *   PATCH  /api/inquiries/:id
 *   DELETE /api/inquiries/:id
 *   GET    /api/hits
 *   GET    /api/stats
 *   PUT    /api/settings
 */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, x-admin-key',
  'Access-Control-Max-Age': '86400',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
  });
}

function isAdmin(request, env) {
  const k = request.headers.get('x-admin-key');
  return !!k && !!env.ADMIN_KEY && k === env.ADMIN_KEY;
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

const clean = (s, n) => String(s == null ? '' : s).slice(0, n);
const num = (v) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function rowToProd(r) {
  return {
    m: r.m, p: r.p, c: r.c, t: r.t || '',
    f: r.f || '', fm: r.fm, tol: r.tol, cl: r.cl, sta: r.sta, esr: r.esr,
    tmin: r.tmin, tmax: r.tmax, vdd: r.vdd || '', price: r.price || '',
    d: r.d || '', img: r.img || '', active: r.active,
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname.replace(/\/+$/, '') || '/';
    const m = request.method;

    if (m === 'OPTIONS') return new Response(null, { headers: CORS });

    try {
      /* ---------------- public ---------------- */
      if (p === '/' || p === '/api') {
        return json({ ok: true, service: 'taiset-api', time: Date.now() });
      }

      if (p === '/api/products' && m === 'GET') {
        const { results } = await env.DB.prepare(
          'SELECT * FROM products WHERE active = 1 ORDER BY sort, m'
        ).all();
        return json({ products: (results || []).map(rowToProd), count: (results || []).length });
      }

      if (p === '/api/settings' && m === 'GET') {
        const row = await env.DB.prepare('SELECT value FROM kv WHERE key = ?').bind('settings').first();
        return json({ settings: row ? JSON.parse(row.value) : {} });
      }

      if (p === '/api/inquiry' && m === 'POST') {
        const b = await request.json().catch(() => ({}));
        if (!clean(b.company, 160) || !clean(b.name, 80) || !clean(b.email, 120)) {
          return json({ error: 'company, name and email required' }, 400);
        }
        const rec = {
          id: uid(),
          ts: Date.now(),
          company: clean(b.company, 160),
          name: clean(b.name, 80),
          email: clean(b.email, 120),
          phone: clean(b.phone, 40),
          country: clean(b.country, 80),
          application: clean(b.application, 80),
          family: clean(b.family, 80),
          frequency: clean(b.frequency, 80),
          package: clean(b.package, 80),
          tolerance: clean(b.tolerance, 120),
          volume: clean(b.volume, 80),
          model: clean(b.model, 80),
          message: clean(b.message, 4000),
          page: clean(b.page, 300),
          status: 'new',
        };
        await env.DB.prepare(
          `INSERT INTO inquiries (id,ts,company,name,email,phone,country,application,family,frequency,package,tolerance,volume,model,message,page,status)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
        ).bind(
          rec.id, rec.ts, rec.company, rec.name, rec.email, rec.phone, rec.country,
          rec.application, rec.family, rec.frequency, rec.package, rec.tolerance,
          rec.volume, rec.model, rec.message, rec.page, rec.status
        ).run();
        return json({ ok: true, id: rec.id });
      }

      if (p === '/api/hit' && m === 'POST') {
        const b = await request.json().catch(() => ({}));
        const ip = request.headers.get('CF-Connecting-IP') || '';
        const country = (request.cf && request.cf.country) || '';
        await env.DB.prepare(
          'INSERT INTO hits (id, ts, ip, country, page, ref, ua, stay) VALUES (?,?,?,?,?,?,?,?)'
        ).bind(
          uid(), Date.now(), clean(ip, 45), clean(country, 4),
          clean(b.page, 300), clean(b.ref, 220), clean(b.ua, 120),
          Math.min(Number(b.stay) || 0, 7200)
        ).run();
        return json({ ok: true });
      }

      /* ---------------- admin ---------------- */
      if (p.startsWith('/api/admin') || p === '/api/inquiries' || p === '/api/hits' || p === '/api/stats' || p === '/api/settings') {
        if (m !== 'GET' && p === '/api/settings') {
          // handled below with auth
        }
        if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);
      }

      if (p === '/api/admin/products' && m === 'GET') {
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();
        const cat = url.searchParams.get('cat') || '';
        const per = Math.min(200, Math.max(10, Number(url.searchParams.get('per')) || 50));
        const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
        let where = 'WHERE 1=1';
        const args = [];
        if (cat) { where += ' AND c = ?'; args.push(cat); }
        if (q) { where += ' AND (lower(m) LIKE ? OR lower(p) LIKE ? OR lower(f) LIKE ?)'; args.push('%' + q + '%', '%' + q + '%', '%' + q + '%'); }
        const total = (await env.DB.prepare('SELECT COUNT(*) AS n FROM products ' + where).bind(...args).first()).n;
        const { results } = await env.DB.prepare(
          'SELECT * FROM products ' + where + ' ORDER BY sort, m LIMIT ? OFFSET ?'
        ).bind(...args, per, (page - 1) * per).all();
        return json({ total, page, per, products: (results || []).map(rowToProd) });
      }

      if (p === '/api/admin/products' && m === 'POST') {
        const b = await request.json();
        const rec = {
          m: clean(b.m, 60), p: clean(b.p, 40), c: clean(b.c, 20), t: clean(b.t, 20),
          f: clean(b.f, 40), fm: num(b.fm), tol: num(b.tol), cl: num(b.cl),
          sta: num(b.sta), esr: num(b.esr), tmin: num(b.tmin), tmax: num(b.tmax),
          vdd: clean(b.vdd, 20), price: clean(b.price, 40), d: clean(b.d, 2000),
          img: clean(b.img, 200), active: b.active === 0 ? 0 : 1,
        };
        if (!rec.m) return json({ error: 'model required' }, 400);
        await env.DB.prepare(
          `INSERT INTO products (m,p,c,t,f,fm,tol,cl,sta,esr,tmin,tmax,vdd,price,d,img,active,updated)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(m) DO UPDATE SET
             p=excluded.p, c=excluded.c, t=excluded.t, f=excluded.f, fm=excluded.fm,
             tol=excluded.tol, cl=excluded.cl, sta=excluded.sta, esr=excluded.esr,
             tmin=excluded.tmin, tmax=excluded.tmax, vdd=excluded.vdd, price=excluded.price,
             d=excluded.d, img=excluded.img, active=excluded.active, updated=excluded.updated`
        ).bind(
          rec.m, rec.p, rec.c, rec.t, rec.f, rec.fm, rec.tol, rec.cl, rec.sta, rec.esr,
          rec.tmin, rec.tmax, rec.vdd, rec.price, rec.d, rec.img, rec.active, Date.now()
        ).run();
        return json({ ok: true, model: rec.m });
      }

      const delM = p.match(/^\/api\/admin\/products\/([^/]+)$/);
      if (delM && m === 'DELETE') {
        const model = decodeURIComponent(delM[1]);
        await env.DB.prepare('DELETE FROM products WHERE m = ?').bind(model).run();
        return json({ ok: true });
      }

      if (p === '/api/admin/products/bulk' && m === 'POST') {
        const b = await request.json();
        const items = Array.isArray(b.items) ? b.items : [];
        if (!items.length) return json({ error: 'items required' }, 400);
        const mode = b.mode === 'replace' ? 'replace' : 'merge';
        if (mode === 'replace') await env.DB.prepare('DELETE FROM products').run();
        const stmt = env.DB.prepare(
          `INSERT OR REPLACE INTO products (m,p,c,t,f,fm,tol,cl,sta,esr,tmin,tmax,vdd,price,d,img,active,updated,sort)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
        );
        const batch = [];
        items.forEach((it, i) => {
          batch.push(stmt.bind(
            clean(it.m, 60), clean(it.p, 40), clean(it.c, 20), clean(it.t, 20),
            clean(it.f, 40), num(it.fm), num(it.tol), num(it.cl), num(it.sta), num(it.esr),
            num(it.tmin), num(it.tmax), clean(it.vdd, 20), clean(it.price, 40),
            clean(it.d, 2000), clean(it.img, 200), it.active === 0 ? 0 : 1, Date.now(),
            Number.isFinite(Number(it.sort)) ? Number(it.sort) : i
          ));
        });
        for (let i = 0; i < batch.length; i += 50) {
          await env.DB.batch(batch.slice(i, i + 50));
        }
        return json({ ok: true, count: items.length, mode });
      }

      if (p === '/api/inquiries' && m === 'GET') {
        const { results } = await env.DB.prepare('SELECT * FROM inquiries ORDER BY ts DESC LIMIT 500').all();
        return json({ inquiries: results || [] });
      }

      const inqM = p.match(/^\/api\/inquiries\/([A-Za-z0-9]+)$/);
      if (inqM) {
        const id = inqM[1];
        if (m === 'PATCH') {
          const b = await request.json().catch(() => ({}));
          const status = ['new', 'read', 'replied'].includes(b.status) ? b.status : 'read';
          await env.DB.prepare('UPDATE inquiries SET status = ? WHERE id = ?').bind(status, id).run();
          return json({ ok: true });
        }
        if (m === 'DELETE') {
          await env.DB.prepare('DELETE FROM inquiries WHERE id = ?').bind(id).run();
          return json({ ok: true });
        }
      }

      if (p === '/api/hits' && m === 'GET') {
        const { results } = await env.DB.prepare('SELECT * FROM hits ORDER BY ts DESC LIMIT 500').all();
        return json({ hits: results || [] });
      }

      if (p === '/api/stats' && m === 'GET') {
        const day = Date.now() - 86400000;
        const total = (await env.DB.prepare('SELECT COUNT(*) AS n FROM hits').first()).n;
        const today = (await env.DB.prepare('SELECT COUNT(*) AS n FROM hits WHERE ts > ?').bind(day).first()).n;
        const inq = (await env.DB.prepare('SELECT COUNT(*) AS n FROM inquiries').first()).n;
        const inqNew = (await env.DB.prepare("SELECT COUNT(*) AS n FROM inquiries WHERE status = 'new'").first()).n;
        const prod = (await env.DB.prepare('SELECT COUNT(*) AS n FROM products').first()).n;
        return json({ hits: { total, today }, inquiries: { total: inq, new: inqNew }, products: prod });
      }

      if (p === '/api/settings' && m === 'PUT') {
        const b = await request.json().catch(() => ({}));
        const cur = await env.DB.prepare('SELECT value FROM kv WHERE key = ?').bind('settings').first();
        const next = Object.assign(cur ? JSON.parse(cur.value) : {}, b.settings || {});
        await env.DB.prepare(
          'INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
        ).bind('settings', JSON.stringify(next)).run();
        return json({ ok: true, settings: next });
      }

      return json({ error: 'not found' }, 404);
    } catch (err) {
      return json({ error: 'server error', detail: String((err && err.message) || err) }, 500);
    }
  },
};
