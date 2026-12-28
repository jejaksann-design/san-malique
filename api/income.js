// Income San: pelacak income mingguan pribadi.
// PIN halaman ini dibuat pemilik sekali di halaman, lalu disimpan di database
// sebagai scrypt hash bergaram. Repo publik tidak menyimpan PIN maupun hash-nya.
// Pembuatan PIN pertama kali butuh PIN admin VIP, dan hanya bisa sekali.
const kv = require('./_kv');
const crypto = require('crypto');
const ADMIN_HASH = 'a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3';
const KEY = 'sm:income';
const SET = 'sm:income:settings';
const AUTH = 'sm:income:auth';
const NUMS = ['digital', 'toa', 'remote', 'brand', 'yh', 'other', 'bills', 'savings', 'team', 'food', 'care', 'subs', 'spend'];

function clean(v, max) { return String(v == null ? '' : v).slice(0, max || 300); }
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s);
const scrypt = (pin, salt) => crypto.scryptSync(pin, salt, 32).toString('hex');

module.exports = async function (req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!kv.ready) return res.status(503).json({ ok: false, off: true });
  try {
    let b = req.body;
    if (typeof b === 'string') b = JSON.parse(b || '{}');
    b = b || {};

    // Tebakan salah dibatasi: 5 kali per 15 menit per IP.
    const ip = clean(req.headers['x-forwarded-for'] || 'x', 60).split(',')[0].trim();
    const lk = 'sm:income:lock:' + ip;
    const [lock, auth] = await kv.pipe([['GET', lk], ['GET', AUTH]]);
    if (req.method === 'GET' && req.query && req.query.probe) return res.status(200).json({ ok: true, setup: !auth });
    if (Number(lock || 0) >= 5) return res.status(429).json({ ok: false, locked: true });
    const fail = async () => { await kv.pipe([['INCR', lk], ['EXPIRE', lk, 900]]); return res.status(401).json({ ok: false }); };

    if (!auth) {
      // Belum ada PIN: hanya boleh membuat PIN, dengan PIN admin VIP.
      if (req.method !== 'POST' || b.op !== 'setup') return res.status(409).json({ ok: false, setup: true });
      const admin = clean(b.admin, 40).trim().toUpperCase();
      if (crypto.createHash('sha256').update(admin).digest('hex') !== ADMIN_HASH) return fail();
      const pin = clean(b.pin, 64);
      if (pin.length < 8 || !/[a-z]/i.test(pin) || !/\d/.test(pin)) return res.status(400).json({ ok: false, weak: true });
      const salt = crypto.randomBytes(16).toString('hex');
      const r = await kv.pipe([['SET', AUTH, salt + ':' + scrypt(pin, salt), 'NX']]);
      if (r[0] !== 'OK') return res.status(409).json({ ok: false });
      return res.status(200).json({ ok: true });
    }

    const [salt, hash] = String(auth).split(':');
    const given = clean(req.headers['x-pin'], 64);
    const ok = given && crypto.timingSafeEqual(Buffer.from(scrypt(given, salt), 'hex'), Buffer.from(hash, 'hex'));
    if (!ok) return fail();

    if (req.method === 'POST') {
      if (b.op === 'target') {
        const v = Math.max(0, Math.round(Number(b.v) || 0));
        await kv.pipe([['HSET', SET, 'target', String(v)]]);
        return res.status(200).json({ ok: true });
      }
      const id = clean(b.id, 60).replace(/[^\w-]/g, '');
      if (!id) return res.status(400).json({ ok: false });
      if (b.op === 'del') {
        await kv.pipe([['HDEL', KEY, id]]);
        return res.status(200).json({ ok: true });
      }
      if (b.op === 'set') {
        const d = b.doc || {};
        if (!isDate(d.start) || !isDate(d.end)) return res.status(400).json({ ok: false });
        const row = { id: id, start: d.start, end: d.end, month: d.start.slice(0, 7), note: clean(d.note, 300), at: Date.now() };
        NUMS.forEach(k => { row[k] = Math.max(0, Math.round(Number(d[k]) || 0)); });
        await kv.pipe([['HSET', KEY, id, JSON.stringify(row)]]);
        return res.status(200).json({ ok: true, row: row });
      }
      return res.status(400).json({ ok: false });
    }

    const r = await kv.pipe([['HVALS', KEY], ['HGET', SET, 'target']]);
    const rows = (r[0] || []).map(x => { try { return JSON.parse(x); } catch (e) { return null; } }).filter(Boolean);
    return res.status(200).json({ ok: true, rows: rows, target: Number(r[1] || 0) });
  } catch (e) { return res.status(500).json({ ok: false }); }
};
