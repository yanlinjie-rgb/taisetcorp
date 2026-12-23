-- TAISET API · D1 schema
-- run: npx wrangler d1 execute taiset --remote --file=./schema.sql

CREATE TABLE IF NOT EXISTS products (
  m       TEXT PRIMARY KEY,        -- model (e.g. TSS3225010000E2400)
  p       TEXT NOT NULL,           -- package (SMD3225-4P ...)
  c       TEXT NOT NULL,           -- category: passive / active / tcxo
  t       TEXT,                    -- mounting type (貼片晶振 / 直插晶振)
  f       TEXT,                    -- frequency display (24MHz, 32.768kHz)
  fm      REAL,                    -- frequency in MHz (numeric, for sorting/filter)
  tol     REAL,                    -- tolerance ±ppm (25 °C)
  cl      REAL,                    -- load capacitance pF
  sta     REAL,                    -- frequency stability ±ppm
  esr     REAL,                    -- ESR Ω
  tmin    INTEGER,                 -- min operating temp °C
  tmax    INTEGER,                 -- max operating temp °C
  vdd     TEXT,                    -- supply voltage (oscillators)
  price   TEXT,                    -- price note (empty = "ask")
  d       TEXT,                    -- description
  img     TEXT,                    -- product image path
  active  INTEGER NOT NULL DEFAULT 1,
  updated INTEGER,
  sort    INTEGER
);

CREATE INDEX IF NOT EXISTS idx_products_cat   ON products(c);
CREATE INDEX IF NOT EXISTS idx_products_pkg   ON products(p);
CREATE INDEX IF NOT EXISTS idx_products_sort  ON products(sort);
CREATE INDEX IF NOT EXISTS idx_products_fm    ON products(fm);

CREATE TABLE IF NOT EXISTS inquiries (
  id          TEXT PRIMARY KEY,
  ts          INTEGER NOT NULL,
  company     TEXT NOT NULL,
  name        TEXT NOT NULL,
  email       TEXT NOT NULL,
  phone       TEXT,
  country     TEXT,
  application TEXT,
  family      TEXT,
  frequency   TEXT,
  package     TEXT,
  tolerance   TEXT,
  volume      TEXT,
  model       TEXT,
  message     TEXT,
  page        TEXT,
  status      TEXT DEFAULT 'new'
);

CREATE INDEX IF NOT EXISTS idx_inquiries_ts     ON inquiries(ts DESC);
CREATE INDEX IF NOT EXISTS idx_inquiries_status ON inquiries(status);

CREATE TABLE IF NOT EXISTS hits (
  id      TEXT PRIMARY KEY,
  ts      INTEGER NOT NULL,
  ip      TEXT,
  country TEXT,
  page    TEXT,
  ref     TEXT,
  ua      TEXT,
  stay    INTEGER
);

CREATE INDEX IF NOT EXISTS idx_hits_ts ON hits(ts DESC);
CREATE INDEX IF NOT EXISTS idx_hits_ip ON hits(ip);

CREATE TABLE IF NOT EXISTS kv (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
