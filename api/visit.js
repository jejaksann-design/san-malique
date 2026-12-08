// Penghitung kunjungan sanmalique.com. Kunci berawalan "sm:" supaya tidak
// tercampur dengan website lain yang memakai database yang sama.
const kv = require('./_kv');
module.exports = async function (req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!kv.ready) return res.status(200).json({ off: true });
  try {
    const d = 'sm:v:d:' + kv.wib();
    let r;
    if (req.method === 'POST') r = await kv.pipe([['INCR', 'sm:v:total'], ['INCR', d], ['EXPIRE', d, 7776000]]);
    else if (req.query && req.query.days) {
      const n = Math.min(90, Math.max(1, parseInt(req.query.days, 10) || 7));
      const now = Date.now(), keys = [];
      for (let i = 0; i < n; i++) keys.push(new Date(now + 7 * 3600e3 - i * 864e5).toISOString().slice(0, 10).replace(/-/g, ''));
      const out = await kv.pipe(keys.map(k => ['GET', 'sm:v:d:' + k]));
      return res.status(200).json({ days: keys.map((k, i) => ({ date: k, visits: +out[i] || 0 })) });
    }
    else r = await kv.pipe([['GET', 'sm:v:total'], ['GET', d]]);
    res.status(200).json({ total: +r[0] || 0, today: +r[1] || 0 });
  } catch (e) { res.status(200).json({ off: true }); }
};
