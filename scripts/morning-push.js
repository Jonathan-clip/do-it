/* Morning push for Do It, run by GitHub Actions every 10 minutes (no paid Firebase plan needed).
   Once a day, at/after the time the user chose, it sends ONE push with today's anchors (tasks with a fixed start time).
   No anchors -> nothing is sent. Also answers the "send me a test" button (field testReq in pushUsers/{uid}).
   Needs the env var FIREBASE_SERVICE_ACCOUNT (JSON key, kept as a GitHub secret, never in the repo). */
'use strict';

const dateIn = (tz, d = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
  return { date: p.year + '-' + p.month + '-' + p.day, hm: p.hour + ':' + p.minute };
};

// should the daily push go out now? (not before the chosen time, not later than +3h, once per day)
function isDue(c, now) {
  const time = c.time || '07:30';
  const limit = String(Math.min(23, +time.slice(0, 2) + 3)).padStart(2, '0') + time.slice(2);
  return !!(c.enabled && (c.tokens || []).length && now.hm >= time && now.hm <= limit && c.lastSent !== now.date);
}

function anchorsFrom(docs, date) {
  const out = [];
  for (const x of docs) {
    if (!x || !x.d) continue;
    try { const t = JSON.parse(x.d); if (t && t.date === date && t.start && !t.done) out.push({ start: t.start, title: String(t.title || '') }); } catch (e) { /* skip */ }
  }
  return out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
}

function digest(list) {
  const shown = list.slice(0, 5).map((a) => a.start + ' ' + a.title);
  if (list.length > 5) shown.push('ועוד ' + (list.length - 5));
  return { title: list.length ? 'העוגנים של היום (' + list.length + ')' : 'אין עוגנים היום', body: list.length ? shown.join('\n') : 'היום אין פעולות עם שעה קבועה.' };
}

async function main() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) { console.log('No FIREBASE_SERVICE_ACCOUNT secret yet - nothing to do.'); return; }
  const admin = require('firebase-admin');
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
  const db = admin.firestore(), FV = admin.firestore.FieldValue;

  const send = async (tokens, list) => {
    const m = digest(list);
    const res = await admin.messaging().sendEachForMulticast({ tokens, data: { title: m.title, body: m.body, url: 'https://jonathan-clip.github.io/do-it/', tag: 'doit-morning' }, webpush: { headers: { Urgency: 'high', TTL: '7200' } } });
    const dead = [];
    res.responses.forEach((r, i) => { if (!r.success && r.error && /registration-token-not-registered|invalid-registration-token|invalid-argument/.test(r.error.code || '')) dead.push(tokens[i]); });
    console.log('sent', res.successCount, 'failed', res.failureCount);
    return dead;
  };
  const anchors = async (uid, date) => {
    const snap = await db.collection('users/' + uid + '/items').where('c', '==', 'tasks').get();
    return anchorsFrom(snap.docs.map((s) => s.data()), date);
  };

  const users = await db.collection('pushUsers').where('enabled', '==', true).get();
  console.log('users with push on:', users.size);
  for (const u of users.docs) {
    const c = u.data(), tz = c.tz || 'Asia/Jerusalem', now = dateIn(tz), tokens = c.tokens || [];
    if (!tokens.length) continue;
    const upd = {};

    // test request from the app (answered within one run, ignored when older than 3 hours)
    if (c.testReq && c.testReq > (c.testDone || 0)) {
      if (Date.now() - c.testReq < 3 * 3600 * 1000) { const dead = await send(tokens, await anchors(u.id, now.date)); if (dead.length) upd.tokens = FV.arrayRemove(...dead); }
      upd.testDone = c.testReq;
    }

    // the daily push
    if (isDue(c, now)) {
      const list = await anchors(u.id, now.date);
      if (list.length) { const dead = await send(tokens, list); if (dead.length) upd.tokens = FV.arrayRemove(...dead); }
      else console.log('no anchors today - nothing sent');
      upd.lastSent = now.date;
    }
    if (Object.keys(upd).length) await u.ref.set(upd, { merge: true });
  }
}

module.exports = { dateIn, isDue, anchorsFrom, digest };
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
