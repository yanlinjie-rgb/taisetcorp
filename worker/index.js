/**
 * TAISET API · Cloudflare Worker
 * Binding: D1 database (variable DB)
 * Secrets: ADMIN_KEY (back-office key) · API_V1_KEY (partner read-only API key)
 *
 * Partner read-only API v1 (header X-API-Key / Authorization: Bearer / ?key=)
 *   GET  /api/v1/categories
 *   GET  /api/v1/products?page=&per_page=&cat=&kind=&q=&updated_since=&light=
 *   GET  /api/v1/products/{id}
 *   GET  /api/v1/export?light=1
 *   GET  /api/v1/products.csv
 *   GET  /api/v1/facets?cat=&kind=&f=key:value
 *   GET  /api/v1/docs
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
  'Access-Control-Allow-Headers': 'Content-Type, x-admin-key, X-API-Key, Authorization',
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

/* =========================================================================
 * Partner API v1 — read-only product & product-parameter API
 * Spec: 《给品牌方：产品与产品参数 API 需求说明》
 * Auth: X-API-Key / Authorization: Bearer / ?key=   (Worker secret API_V1_KEY)
 *
 *   GET /api/v1                      health (no key)
 *   GET /api/v1/categories           categories / kinds / field definitions
 *   GET /api/v1/products             paged list (page, per_page, cat, kind, q, updated_since, light)
 *   GET /api/v1/products/{id}        single product
 *   GET /api/v1/export               full export (categories + products; light=1)
 *   GET /api/v1/products.csv         UTF-8 BOM CSV
 *   GET /api/v1/facets               cascading facet counts (cat, kind, f=key:value)
 *   GET /api/v1/docs                 HTML debugging reference
 * ========================================================================= */

const V1_FIELD_DEFS = {
  package:             { key: 'package',             name: '封装',               name_en: 'Package',               type: 'text' },
  frequency:           { key: 'frequency',           name: '频率',               name_en: 'Frequency',             type: 'text' },
  frequency_tol:       { key: 'frequency_tol',       name: '常温频差',           name_en: 'Frequency Tolerance',   type: 'text' },
  load_capacitance:    { key: 'load_capacitance',    name: '负载电容',           name_en: 'Load Capacitance',      type: 'text' },
  frequency_stability: { key: 'frequency_stability', name: '频率稳定度',         name_en: 'Frequency Stability',   type: 'text' },
  esr:                 { key: 'esr',                 name: '等效串联电阻(ESR)',  name_en: 'ESR',                   type: 'text' },
  operating_temp:      { key: 'operating_temp',      name: '工作温度',           name_en: 'Operating Temperature', type: 'text' },
  supply_voltage:      { key: 'supply_voltage',      name: '电源电压',           name_en: 'Supply Voltage',        type: 'text' },
};
const V1_FIELD_ORDER = ['package', 'frequency', 'frequency_tol', 'load_capacitance', 'frequency_stability', 'esr', 'operating_temp', 'supply_voltage'];

function v1Fields(keys) {
  return keys.map(function (k, i) {
    const f = V1_FIELD_DEFS[k];
    return { key: f.key, name: f.name, name_en: f.name_en, type: f.type, order: i + 1 };
  });
}

const V1_CATS = [
  {
    id: 'crystal', name: '石英晶体', name_en: 'Quartz Crystal Units',
    kinds: [
      { key: 'smd', name: '贴片晶振', name_en: 'SMD Crystal', fields: v1Fields(V1_FIELD_ORDER) },
      { key: 'thru_hole', name: '直插晶振', name_en: 'Through-hole Crystal',
        fields: v1Fields(['package', 'frequency', 'frequency_tol', 'load_capacitance', 'frequency_stability', 'esr', 'operating_temp']) },
    ],
  },
  {
    id: 'oscillator', name: '时钟振荡器', name_en: 'Clock Oscillators',
    kinds: [
      { key: 'default', name: '时钟振荡器', name_en: 'Clock Oscillator',
        fields: v1Fields(['package', 'frequency', 'frequency_tol', 'frequency_stability', 'supply_voltage', 'operating_temp']) },
    ],
  },
  {
    id: 'tcxo', name: '温补晶振(TCXO)', name_en: 'TCXO',
    kinds: [
      { key: 'default', name: '温补晶振(TCXO)', name_en: 'TCXO',
        fields: v1Fields(['package', 'frequency', 'frequency_stability', 'supply_voltage', 'operating_temp']) },
    ],
  },
];
const V1_DB_TO_CAT = { passive: 'crystal', active: 'oscillator', tcxo: 'tcxo' };
const V1_CSV_FIELDS = V1_FIELD_ORDER;

/* ---------- helpers ---------- */

const v1Buckets = new Map();
function v1RateLimit(ip, limit) {
  const now = Date.now();
  const key = ip + ':' + limit;
  let arr = v1Buckets.get(key) || [];
  arr = arr.filter(function (t) { return now - t < 60000; });
  if (arr.length >= limit) return false;
  arr.push(now);
  v1Buckets.set(key, arr);
  return true;
}

function v1Hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16) + '-' + s.length.toString(16);
}
function v1Etag(seed) { return '"' + v1Hash(seed) + '"'; }

function v1Json(obj, status, etag) {
  const h = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'public, max-age=60',
  };
  if (etag) h['ETag'] = etag;
  return new Response(JSON.stringify(obj), { status: status || 200, headers: h });
}
function v1Err(status, msg) { return v1Json({ ok: false, error: msg }, status); }

function v1NotModified(request, etag) {
  const inm = request.headers.get('If-None-Match');
  if (inm && inm.split(',').map(function (x) { return x.trim(); }).indexOf(etag) > -1) {
    return new Response(null, { status: 304, headers: { 'ETag': etag, 'Access-Control-Allow-Origin': '*' } });
  }
  return null;
}

/* YYYY-MM-DD HH:MM:SS in UTC+8 (Asia/Shanghai) */
function v1Time(ms) {
  const t = Number(ms);
  if (!t) return '';
  const d = new Date(t + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}
function v1ParseTime(s) {
  s = String(s == null ? '' : s).trim();
  if (!s) return null;
  let iso = s;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) iso = s + 'T00:00:00+08:00';
  else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) iso = s.replace(' ', 'T') + '+08:00';
  const t = Date.parse(iso);
  return isNaN(t) ? null : t;
}

function v1Num(n) {
  const r = Math.round(Number(n) * 1000) / 1000;
  return String(r);
}
function v1TempSign(v) {
  const n = Number(v);
  return n > 0 ? '+' + n : String(n);
}
/* stable deterministic id: ts-<cat>-<12 hex> (hash of cat|model) */
function v1Id(cat, model) {
  const s = 'taiset|' + cat + '|' + model;
  let h1 = 0x811c9dc5, h2 = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 16777619);
    h2 = Math.imul(h2 ^ ch, 2246822519);
    h2 = (h2 + 0x165667b1) | 0;
  }
  const a = (h1 >>> 0).toString(16).padStart(8, '0');
  const b = (h2 >>> 0).toString(16).padStart(8, '0').slice(0, 4);
  return 'ts-' + cat + '-' + a + b;
}

function v1KindOf(r, cat) {
  if (cat === 'crystal') return r.t === '直插晶振' ? 'thru_hole' : 'smd';
  return 'default';
}

function v1Product(r) {
  const cat = V1_DB_TO_CAT[r.c] || 'crystal';
  const kind = v1KindOf(r, cat);
  const sp = {};
  if (r.p) sp.package = r.p;
  if (r.f) sp.frequency = r.f;
  if (cat === 'crystal') {
    if (r.tol != null) sp.frequency_tol = '±' + v1Num(r.tol) + 'ppm';
    if (r.cl != null) sp.load_capacitance = v1Num(r.cl) + 'pF';
    if (r.sta != null) sp.frequency_stability = '±' + v1Num(r.sta) + 'ppm';
    if (r.esr != null) sp.esr = v1Num(r.esr) + 'Ω';
    if (r.tmin != null && r.tmax != null) sp.operating_temp = v1TempSign(r.tmin) + '~' + v1TempSign(r.tmax) + '°C';
    if (r.vdd) sp.supply_voltage = r.vdd;
  } else if (cat === 'oscillator') {
    if (r.tol != null) sp.frequency_tol = '±' + v1Num(r.tol) + 'ppm';
    if (r.sta != null) sp.frequency_stability = '±' + v1Num(r.sta) + 'ppm';
    if (r.vdd) sp.supply_voltage = r.vdd;
    if (r.tmin != null && r.tmax != null) sp.operating_temp = v1TempSign(r.tmin) + '~' + v1TempSign(r.tmax) + '°C';
  } else {
    if (r.sta != null) sp.frequency_stability = '±' + v1Num(r.sta) + 'ppm';
    if (r.vdd) sp.supply_voltage = r.vdd;
    if (r.tmin != null && r.tmax != null) sp.operating_temp = v1TempSign(r.tmin) + '~' + v1TempSign(r.tmax) + '°C';
  }
  return {
    id: v1Id(cat, r.m),
    model: r.m,
    cat: cat,
    kind: kind,
    specs: sp,
    description: r.d || '',
    datasheet: null,
    status: 'active',
    updated: v1Time(r.updated),
  };
}

function v1Light(x) {
  const o = {};
  for (const k in x) if (k !== 'description') o[k] = x[k];
  return o;
}

async function v1Load(env) {
  const { results } = await env.DB.prepare('SELECT * FROM products WHERE active = 1 ORDER BY sort, m').all();
  const rows = results || [];
  let maxUpd = 0;
  const products = rows.map(function (r) {
    const u = Number(r.updated) || 0;
    if (u > maxUpd) maxUpd = u;
    return v1Product(r);
  });
  return { products: products, dataUpdated: v1Time(maxUpd) };
}

function v1Csv(products) {
  const header = ['ID', '型号', '大类', '子类'];
  for (const k of V1_CSV_FIELDS) header.push(V1_FIELD_DEFS[k].name);
  header.push('规格书', '状态', '更新时间');
  const esc = function (v) {
    const s = v == null ? '' : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [header.map(esc).join(',')];
  for (const p of products) {
    const row = [p.id, p.model, p.cat, p.kind];
    for (const k of V1_CSV_FIELDS) row.push(p.specs[k] || '');
    row.push(p.datasheet || '', p.status, p.updated);
    lines.push(row.map(esc).join(','));
  }
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}

function v1EscHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
  });
}

function v1DocsPage(url) {
  const key = url.searchParams.get('key') || '';
  const base = url.origin;
  const k = v1EscHtml(key);
  let catRows = '';
  V1_CATS.forEach(function (c) {
    const total = c.kinds.reduce(function (n, kd) { return n + kd.fields.length; }, 0);
    c.kinds.forEach(function (kd, i) {
      catRows += '<tr><td>' + (i === 0 ? '<code>' + v1EscHtml(c.id) + '</code><br>' + v1EscHtml(c.name) + ' / ' + v1EscHtml(c.name_en) : '') + '</td>' +
        '<td><code>' + v1EscHtml(kd.key) + '</code><br>' + v1EscHtml(kd.name) + ' / ' + v1EscHtml(kd.name_en) + '</td>' +
        '<td>' + kd.fields.map(function (f) { return v1EscHtml(f.name) + ' <code>' + v1EscHtml(f.key) + '</code>'; }).join('、') + '</td>' +
        '<td>' + kd.fields.length + '</td></tr>';
    });
  });
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>TAISET 产品与参数 API · 调试说明</title>' +
    '<style>body{font-family:system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;max-width:980px;margin:32px auto;padding:0 20px;line-height:1.7;color:#1d1d1f}' +
    'code,pre{background:#f4f4f2;padding:2px 6px;border-radius:4px}pre{padding:12px;overflow:auto;background:#fafaf8}' +
    'h2{margin-top:30px;border-top:1px solid #e5e5e2;padding-top:18px}table{border-collapse:collapse;width:100%;font-size:14px}' +
    'td,th{border:1px solid #ddd;padding:6px 10px;text-align:left;vertical-align:top}input{font-size:14px;padding:6px;width:380px}</style></head><body>' +
    '<h1>TAISET 产品与参数 API · 调试说明</h1>' +
    '<p>鉴权密钥：<input id="k" value="' + k + '" placeholder="X-API-Key"> （仅服务端使用，勿写入前端）</p>' +
    '<p>Base URL：<code>' + v1EscHtml(base) + '</code> · 所有接口返回 JSON（UTF-8），支持 <code>ETag</code> / <code>304</code>；无/错密钥返回 <code>401</code>。</p>' +
    '<h2>端点</h2><table><tr><th>方法</th><th>路径</th><th>说明</th></tr>' +
    '<tr><td>GET</td><td><code>/api/v1/categories</code></td><td>分类 / 子类 / 参数字段定义</td></tr>' +
    '<tr><td>GET</td><td><code>/api/v1/products?page=1&amp;per_page=50&amp;cat=&amp;kind=&amp;q=&amp;updated_since=</code></td><td>产品分页列表</td></tr>' +
    '<tr><td>GET</td><td><code>/api/v1/products/{id}</code></td><td>单产品详情</td></tr>' +
    '<tr><td>GET</td><td><code>/api/v1/export?light=1</code></td><td>全量导出（含 categories + products）</td></tr>' +
    '<tr><td>GET</td><td><code>/api/v1/products.csv</code></td><td>UTF-8 BOM CSV（Excel 可直接打开）</td></tr>' +
    '<tr><td>GET</td><td><code>/api/v1/facets?cat=&amp;kind=&amp;f=package:SMD3225-4P</code></td><td>参数联动聚合（可选）</td></tr>' +
    '<tr><td>GET</td><td><code>/api/v1/docs?key=&lt;密钥&gt;</code></td><td>本说明页</td></tr></table>' +
    '<h2>分类与字段</h2><table><tr><th>大类</th><th>子类</th><th>参数字段</th><th>字段数</th></tr>' + catRows + '</table>' +
    '<h2>调用示例</h2><pre>curl -H "X-API-Key: ' + k + '" "' + v1EscHtml(base) + '/api/v1/categories"\n' +
    'curl -H "X-API-Key: ' + k + '" "' + v1EscHtml(base) + '/api/v1/products?cat=crystal&amp;kind=smd&amp;page=1&amp;per_page=50"\n' +
    'curl -H "X-API-Key: ' + k + '" "' + v1EscHtml(base) + '/api/v1/export?light=1" -o taiset.json\n' +
    'curl -H "X-API-Key: ' + k + '" "' + v1EscHtml(base) + '/api/v1/products.csv" -o taiset-products.csv</pre>' +
    '<h2>错误格式</h2><p>无/错密钥 <code>401 {"ok":false,"error":"Unauthorized"}</code>；接口不存在 <code>404</code>；限流 <code>429</code>（普通接口 300 次/分，导出与 CSV 30 次/分）。所有错误均为 JSON，不返回 HTML 报错页。</p>' +
    '<h2>约定</h2><ul><li><code>specs</code> 中仅出现该型号有值的参数，没有的参数不出现（不会给空字符串）；所有键均在 <code>categories[].kinds[].fields</code> 中定义。</li>' +
    '<li>时间统一 <code>YYYY-MM-DD HH:MM:SS</code>（UTC+8）；<code>updated_since</code> 用于增量同步，格式 <code>2026-12-30 10:00:00</code> 或 <code>YYYY-MM-DD</code>。</li>' +
    '<li>分页：<code>page</code> 从 1 开始，<code>per_page</code> 默认 50、最大 500；返回 <code>total</code> / <code>page</code> / <code>per_page</code>。</li>' +
    '<li>产品 <code>id</code> 为确定性哈希（<code>ts-&lt;cat&gt;-&lt;12位hex&gt;</code>），稳定不复用；下架产品不再出现在列表与导出中。</li>' +
    '<li>本 API 仅返回数据，不包含任何指向 TAISET 官网产品页的跳转链接；<code>datasheet</code> 目前为 <code>null</code>（源数据暂无 PDF 直链）。</li></ul>' +
    '</body></html>';
}

async function handleV1(request, env, url, p) {
  try {
    const m = request.method;
    if (m !== 'GET' && m !== 'HEAD') return v1Err(405, 'Method not allowed');

    if (p === '/api/v1') {
      const row = await env.DB.prepare('SELECT MAX(updated) AS u FROM products WHERE active = 1').first();
      return v1Json({ ok: true, name: 'TAISET Product API', version: '1.0', data_updated: v1Time(row && row.u) });
    }

    const supplied = request.headers.get('X-API-Key')
      || (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
      || url.searchParams.get('key');
    const expected = env.API_V1_KEY || '';
    if (!expected || supplied !== expected) return v1Err(401, 'Unauthorized');

    const ip = request.headers.get('CF-Connecting-IP') || 'local';

    if (p === '/api/v1/docs') {
      return new Response(v1DocsPage(url), {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }

    if (p === '/api/v1/categories') {
      const data = await v1Load(env);
      const etag = v1Etag('categories:' + data.dataUpdated + ':' + data.products.length);
      const nm = v1NotModified(request, etag);
      if (nm) return nm;
      return v1Json({ ok: true, data_updated: data.dataUpdated, categories: V1_CATS }, 200, etag);
    }

    if (p === '/api/v1/products') {
      if (!v1RateLimit(ip, 300)) return v1Err(429, 'Rate limit exceeded (300/min)');
      const data = await v1Load(env);
      const sp = url.searchParams;
      const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1);
      let per = parseInt(sp.get('per_page') || '50', 10) || 50;
      per = Math.min(500, Math.max(1, per));
      const cat = sp.get('cat') || '';
      const kind = sp.get('kind') || '';
      const q = (sp.get('q') || '').trim().toLowerCase();
      const sinceRaw = (sp.get('updated_since') || '').trim();
      const light = sp.get('light') === '1';
      let sinceMs = null;
      if (sinceRaw) {
        sinceMs = v1ParseTime(sinceRaw);
        if (sinceMs === null) return v1Err(400, 'Invalid updated_since (use YYYY-MM-DD HH:MM:SS)');
      }
      let rows = data.products;
      if (cat) rows = rows.filter(function (x) { return x.cat === cat; });
      if (kind) rows = rows.filter(function (x) { return x.kind === kind; });
      if (q) rows = rows.filter(function (x) { return x.model.toLowerCase().indexOf(q) > -1; });
      if (sinceMs !== null) rows = rows.filter(function (x) { return v1ParseTime(x.updated) > sinceMs; });
      const total = rows.length;
      const slice = rows.slice((page - 1) * per, page * per).map(light ? v1Light : function (x) { return x; });
      const etag = v1Etag('products:' + [page, per, cat, kind, q, sinceRaw, light ? '1' : ''].join('|') + ':' + data.dataUpdated + ':' + total);
      const nm = v1NotModified(request, etag);
      if (nm) return nm;
      return v1Json({ ok: true, total: total, page: page, per_page: per, data_updated: data.dataUpdated, products: slice }, 200, etag);
    }

    const detail = p.match(/^\/api\/v1\/products\/([^/]+)$/);
    if (detail) {
      if (!v1RateLimit(ip, 300)) return v1Err(429, 'Rate limit exceeded (300/min)');
      const id = decodeURIComponent(detail[1]);
      const data = await v1Load(env);
      const prod = data.products.filter(function (x) { return x.id === id; })[0];
      if (!prod) return v1Err(404, 'Product not found');
      return v1Json({ ok: true, data_updated: data.dataUpdated, product: prod });
    }

    if (p === '/api/v1/export') {
      if (!v1RateLimit(ip, 30)) return v1Err(429, 'Rate limit exceeded (30/min)');
      const light = url.searchParams.get('light') === '1';
      const data = await v1Load(env);
      const etag = v1Etag('export:' + (light ? 'light' : 'full') + ':' + data.dataUpdated + ':' + data.products.length);
      const nm = v1NotModified(request, etag);
      if (nm) return nm;
      const products = light ? data.products.map(v1Light) : data.products;
      return v1Json({ ok: true, data_updated: data.dataUpdated, total: products.length, categories: V1_CATS, products: products }, 200, etag);
    }

    if (p === '/api/v1/products.csv') {
      if (!v1RateLimit(ip, 30)) return v1Err(429, 'Rate limit exceeded (30/min)');
      const data = await v1Load(env);
      const etag = v1Etag('csv:' + data.dataUpdated + ':' + data.products.length);
      const nm = v1NotModified(request, etag);
      if (nm) return nm;
      return new Response(v1Csv(data.products), {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename=taiset-products.csv',
          'Access-Control-Allow-Origin': '*',
          'ETag': etag,
        },
      });
    }

    if (p === '/api/v1/facets') {
      if (!v1RateLimit(ip, 300)) return v1Err(429, 'Rate limit exceeded (300/min)');
      const data = await v1Load(env);
      const cat = url.searchParams.get('cat') || '';
      const kind = url.searchParams.get('kind') || '';
      const selected = {};
      url.searchParams.getAll('f').forEach(function (expr) {
        const i = expr.indexOf(':');
        if (i > 0) {
          const k = expr.slice(0, i), v = expr.slice(i + 1);
          (selected[k] = selected[k] || {})[v] = 1;
        }
      });
      const selKeys = Object.keys(selected);
      let rows = data.products;
      if (cat) rows = rows.filter(function (x) { return x.cat === cat; });
      if (kind) rows = rows.filter(function (x) { return x.kind === kind; });
      const matches = function (x, skip) {
        for (let i = 0; i < selKeys.length; i++) {
          const k = selKeys[i];
          if (k === skip) continue;
          const v = x.specs[k];
          if (!v || !selected[k][v]) return false;
        }
        return true;
      };
      const total = rows.filter(function (x) { return matches(x, null); }).length;
      const fields = {};
      V1_CATS.forEach(function (c) {
        if (cat && c.id !== cat) return;
        c.kinds.forEach(function (kd) {
          if (kind && kd.key !== kind) return;
          const base = rows.filter(function (x) { return x.cat === c.id && x.kind === kd.key; });
          kd.fields.forEach(function (f) {
            const cnt = {};
            for (let i = 0; i < base.length; i++) {
              const x = base[i];
              if (!matches(x, f.key)) continue;
              const v = x.specs[f.key];
              if (v) cnt[v] = (cnt[v] || 0) + 1;
            }
            if (Object.keys(cnt).length) {
              const cur = fields[f.key] = fields[f.key] || {};
              Object.keys(cnt).forEach(function (v) { cur[v] = (cur[v] || 0) + cnt[v]; });
            }
          });
        });
      });
      return v1Json({ ok: true, data_updated: data.dataUpdated, total: total, fields: fields });
    }

    return v1Err(404, 'Not found');
  } catch (e) {
    return v1Err(500, 'Internal error: ' + (e && e.message ? e.message : String(e)));
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname.replace(/\/+$/, '') || '/';
    const m = request.method;

    if (m === 'OPTIONS') return new Response(null, { headers: CORS });

    if (p === '/api/v1' || p.startsWith('/api/v1/')) return handleV1(request, env, url, p);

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
