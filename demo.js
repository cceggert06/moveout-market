// MoveOut Market — demo mode
// Runs a real PostgreSQL database (PGlite) inside the visitor's browser, loaded with
// our schema, a copy of our Supabase data (exported Dec 13, 2026) and the app's views.
// No Supabase key is needed, and nothing here can change our real database.
// It answers the same calls the app makes to Supabase: from().select().eq()... insert/update/delete.

const PGLITE_URL = 'https://cdn.jsdelivr.net/npm/@electric-sql/pglite@0.2.17/dist/index.js';

// Turn database values into the same shapes Supabase returns
function convert(rows, fields) {
  return rows.map((r) => {
    const o = {};
    for (const f of fields) {
      let v = r[f.name];
      if (v instanceof Date) v = f.dataTypeID === 1082 ? v.toISOString().slice(0, 10) : v.toISOString();
      else if (f.dataTypeID === 1700 && v != null) v = Number(v);
      else if (typeof v === 'bigint') v = Number(v);
      o[f.name] = v;
    }
    return o;
  });
}

const SAFE_NAME = /^[a-z_][a-z0-9_]*$/;
const safe = (name) => { if (!SAFE_NAME.test(name)) throw new Error('Bad name: ' + name); return name; };

class Query {
  constructor(db, table) {
    this.db = db; this.table = safe(table); this.op = 'select'; this.cols = '*';
    this.filters = []; this.orders = []; this.max = null; this.mode = null; this.returning = null;
  }
  select(cols) {
    const c = (cols || '*').split(',').map((s) => s.trim()).map((s) => (s === '*' ? '*' : safe(s))).join(', ');
    if (this.op === 'insert') this.returning = c; else this.cols = c;
    return this;
  }
  eq(col, val) { this.filters.push([safe(col), '=', val]); return this; }
  ilike(col, val) { this.filters.push([safe(col), 'ILIKE', val]); return this; }
  order(col, opts) { this.orders.push(`${safe(col)} ${opts && opts.ascending === false ? 'DESC' : 'ASC'}`); return this; }
  limit(n) { this.max = Number(n); return this; }
  single() { this.mode = 'single'; return this; }
  maybeSingle() { this.mode = 'maybe'; return this; }
  insert(row) { this.op = 'insert'; this.row = row; return this; }
  update(row) { this.op = 'update'; this.row = row; return this; }
  delete() { this.op = 'delete'; return this; }
  then(resolve, reject) { return this.run().then(resolve, reject); }

  async run() {
    const params = [];
    const p = (v) => { params.push(v); return '$' + params.length; };
    const where = this.filters.length ? ' WHERE ' + this.filters.map(([c, op, v]) => `${c} ${op} ${p(v)}`).join(' AND ') : '';
    let sql;
    if (this.op === 'select') {
      sql = `SELECT ${this.cols} FROM ${this.table}${where}`
        + (this.orders.length ? ' ORDER BY ' + this.orders.join(', ') : '')
        + (this.max != null ? ' LIMIT ' + this.max : '');
    } else if (this.op === 'insert') {
      const keys = Object.keys(this.row).map(safe);
      sql = `INSERT INTO ${this.table} (${keys.join(', ')}) VALUES (${keys.map((k) => p(this.row[k])).join(', ')}) RETURNING ${this.returning || '*'}`;
    } else if (this.op === 'update') {
      const keys = Object.keys(this.row).map(safe);
      sql = `UPDATE ${this.table} SET ${keys.map((k) => `${k} = ${p(this.row[k])}`).join(', ')}${where} RETURNING *`;
    } else {
      sql = `DELETE FROM ${this.table}${where} RETURNING *`;
    }
    try {
      const result = await this.db.query(sql, params);
      let data = convert(result.rows, result.fields || []);
      if (this.mode === 'single') {
        if (data.length !== 1) return { data: null, error: { message: 'Expected one row, got ' + data.length } };
        data = data[0];
      } else if (this.mode === 'maybe') {
        data = data[0] ?? null;
      }
      return { data, error: null };
    } catch (err) {
      return { data: null, error: { message: err.message } };
    }
  }
}

// Builds the demo database and returns a client the app can use like Supabase's.
// options.PGlite and options.sql let tests pass their own; in the browser both are fetched.
export async function createDemoClient(options = {}) {
  const PGlite = options.PGlite || (await import(PGLITE_URL)).PGlite;
  const sql = options.sql || await (await fetch(new URL('demo-db.sql', import.meta.url))).text();
  const db = new PGlite();
  await db.exec(sql);
  return { from: (table) => new Query(db, table) };
}
