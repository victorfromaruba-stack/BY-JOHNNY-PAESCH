// The deal scout's e-mail: what it says, who it may go to, and the SMTP conversation.
//
// SHADOW MODE (default on): the only address anything can be sent to is Victor's own, plus the exact addresses a caller lists in
// `allow`, each one approved by Victor for that sender (the fare watch passes its state/fare-watch-to.json: Victor, 20 Nov, "send
// the emails to him too"). The guard is in sendMail itself; members' addresses are not used in v1 at all. A refusal never repeats
// the address it refused: it lands in logs and cards.
// The app password is read by the caller (scout.mjs) from the locked box and handed in; it is never logged.

import net from 'node:net';
import tls from 'node:tls';

export const VICTOR = 'victorfromaruba@gmail.com';

/** Throws unless `to` may receive scout mail. Shadow: Victor, or an address in `allow`, exactly (case and spaces aside). */
export function assertRecipient(to, shadow = true, allow = []) {
  const list = [].concat(to);
  if (!list.length) throw new Error('no recipient');
  const norm = (a) => String(a).trim().toLowerCase();
  const ok = new Set([VICTOR, ...[].concat(allow || []).filter((a) => typeof a === 'string').map(norm)]);
  const refused = list.filter((a) => !ok.has(norm(a))).length;
  if (shadow && refused) throw new Error(`shadow mode: scout mail goes only to ${VICTOR}${ok.size > 1 ? ' and the addresses Victor approved for this sender' : ''}, refused ${refused} other address${refused > 1 ? 'es' : ''}`);
  return list;
}

/**
 * A subject is plain ASCII on one line. A resort's name goes into it, and names drift: the accented o in Barcelo made
 * sendMail's guard refuse the alert and the whole run die before it sent anything (27 Oct to 8 Nov 2026). Accents are folded
 * (the body keeps the real name), smart punctuation straightened, anything else dropped. sendMail still refuses what is left.
 */
export const asciiSubject = (s) => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-')
  .replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();

const usd = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
const day = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short', ...(iso.slice(0, 4) === new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 4) ? {} : { year: 'numeric' }), timeZone: 'UTC' });
const arubaStamp = (ms) => new Date(ms - 4 * 3600e3).toLocaleString('en-US', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' });
const SOURCE_NAME = { vakaymood: 'VakayMood', redweek: 'RedWeek', interval: 'Interval', travelzoo: 'Travelzoo', holidaypirates: 'HolidayPirates', secretflying: 'Secret Flying' };

/** How a price compares with the Circle's own rate for the same room, or '' when that rate is not known. Said once, for deals and weeks. */
const oursLine = (total, ours) => (!(ours > 0) ? ''
  : ours < total ? `For those nights the Circle's own rate is ${usd(ours)}, which is lower, so this is under the public rate but not a bargain for us.`
    : `The Circle's own rate for those nights is ${usd(ours)}, so this is ${usd(ours - total)} under it.`);

/** The facts of one deal, said once. The plain-text paragraph and the HTML card both read them from here. `d` is a state item with its find; `seenMs` is when the scout last saw it. */
function dealFacts(d) {
  const f = d.find;
  const trap = f.source === 'vakaymood'
    ? (f.fees > 0 ? `Includes ${usd(f.fees)} of fees. Resort fees at the desk can add to it.` : 'An owner renting the week. Resort fees paid at the desk are not always in the price.')
    : 'Check that taxes and resort fees are in that price before you count on it.';
  const pct = Math.round(d.pct * 100);
  return {
    resort: f.resortName,
    when: `${f.nights} nights, ${day(f.from)} to ${day(f.to)}${f.unit && f.source === 'vakaymood' ? ` (${f.unit})` : ''}`,
    perNight: `${usd(f.usdNightly)} a night, against ${usd(f.retailPrice)} at the public rate`,
    money: `${usd(f.usdTotal)} for the stay, ${usd(f.usdNightly)} a night, against ${usd(f.retailPrice)} at the public rate. ${pct}% under.`,
    seen: `From ${SOURCE_NAME[d.src] || d.src}, last seen ${arubaStamp(d.last)} Aruba time. That was then: it has to be checked again before anyone acts on it.`,
    ours: f.ourPrice && f.ourPrice < f.usdTotal ? oursLine(f.usdTotal, f.ourPrice) : '',      // a scout deal passed the gate, so this only speaks when it did not
    trap, url: d.url || f.url, total: usd(f.usdTotal), pct,
  };
}
/** One deal as a short paragraph. */
export function dealParagraph(d) {
  const x = dealFacts(d);
  return [`${x.resort}, ${x.when}`, x.money, x.seen, x.ours, x.trap, x.url].filter(Boolean).join('\n');
}
/** One deal as a renderEmail item. */
export function dealItem(d) {
  const x = dealFacts(d);
  return { heading: x.resort, lines: [x.when, x.perNight, x.seen, x.ours, x.trap].filter(Boolean), price: x.total, note: `for the stay, ${x.pct}% under the public rate`, link: x.url, linkLabel: 'Open the listing' };
}

/**
 * One week from the board (RedWeek, VakayMood, Interval) as a renderEmail item. `w` is { resort, unit, sleeps, from, to, nights,
 * usdTotal, usdNightly, retail, source, seenMs, url }. Interval sells whole weeks, so an Interval item shows the week's price and
 * no nightly rate. A week not seen for over two days says how many days ago, in words, instead of its time.
 */
export function weekItem(w, now = Date.now()) {
  const pct = w.retail > 0 ? Math.round((1 - w.usdTotal / w.retail) * 100) : null;
  const age = now - w.seenMs, days = Math.round(age / 864e5);
  const seen = `From ${SOURCE_NAME[w.source] || w.source}, last seen ${age > 48 * 3600e3 ? `${days} days ago (${arubaStamp(w.seenMs)} Aruba time)` : `${arubaStamp(w.seenMs)} Aruba time`}. That was then: it has to be checked again before anyone acts on it.`;
  const unit = [w.unit, w.sleeps ? `sleeps ${w.sleeps}` : ''].filter(Boolean).join(', ');
  return {
    heading: w.resort,
    lines: [`${w.nights} nights, ${day(w.from)} to ${day(w.to)}${unit ? ` (${unit})` : ''}`,
      w.source === 'interval' ? 'Interval sells whole weeks: this is the price for the week.' : `${usd(w.usdNightly)} a night${w.retail > 0 ? `, against ${usd(w.retail)} at the public rate` : ''}`,
      oursLine(w.usdTotal, w.ourPrice), seen].filter(Boolean),
    price: usd(w.usdTotal), note: `for the week${pct !== null ? `, ${pct}% under the public rate` : ''}`, link: w.url, linkLabel: `Open on ${SOURCE_NAME[w.source] || w.source}`,
  };
}

// ---------------------------------------------------------------- the look
const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** Only web addresses become links: a listing's address comes from somebody else's page. */
const webUrl = (u) => (/^https?:\/\/[^\s"'<>]+$/i.test(String(u || '').trim()) ? String(u).trim() : '');
const FONT = "-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',Helvetica,Arial,sans-serif";
const INK = '#1d1d1f', BODY = '#424245', MUTED = '#6e6e73', FAINT = '#86868b', PAPER = '#f5f5f7', CARD = '#ffffff', HAIR = '#e8e8ed', ACCENT = '#0071e3';

/**
 * renderEmail: the one place an alert e-mail gets its look. Clean, light, the system font stack, one accent colour, a big price and
 * one button per item, 600 px wide and readable on a phone. No tracking pixel, no remote font, no script. Everything passed in is
 * escaped, and only http(s) addresses become links or images.
 *
 *   renderEmail({ title, intro, items: [{ heading, lines, price, note, link, linkLabel, image }], footer }) -> { html, text }
 *
 * `lines` is an array of short strings; `price` is already formatted ("$3,333"); `note` sits under the price; `link` makes the one
 * button, labelled `linkLabel` (default "Open the listing"); `image` is an optional picture address. An item with only a `heading`
 * is a section label. Pass `html` to sendMail as `html` and `text` as `text`: the plain text stays in the same message.
 *
 * The fare watch builder imports this too (`import { renderEmail } from './scout-mail.mjs'`): keep this argument shape stable.
 */
export function renderEmail({ title = '', intro = '', items = [], footer = '' } = {}) {
  const font = `font-family:${FONT};`;
  const card = (it) => {
    const link = webUrl(it.link), img = webUrl(it.image);
    return `<tr><td style="padding:0 0 14px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CARD};border:1px solid ${HAIR};border-radius:18px;"><tr><td style="padding:22px 24px 24px 24px;${font}">`
      + (img ? `<img src="${esc(img)}" width="552" alt="" style="display:block;width:100%;max-width:552px;height:auto;border:0;border-radius:12px;margin:0 0 16px 0;">` : '')
      + `<div style="font-size:20px;line-height:1.25;font-weight:600;color:${INK};letter-spacing:-0.2px;">${esc(it.heading)}</div>`
      + (it.lines || []).map((l, i) => `<div style="font-size:15px;line-height:1.5;color:${i === 0 ? BODY : MUTED};margin-top:${i === 0 ? 6 : 4}px;">${esc(l)}</div>`).join('')
      + (it.price ? `<div style="font-size:34px;line-height:1.1;font-weight:600;color:${INK};letter-spacing:-0.6px;margin-top:18px;">${esc(it.price)}</div>` : '')
      + (it.note ? `<div style="font-size:13px;line-height:1.4;color:${FAINT};margin-top:4px;">${esc(it.note)}</div>` : '')
      + (link ? `<div style="margin-top:20px;"><a href="${esc(link)}" style="display:inline-block;background:${ACCENT};color:#ffffff;text-decoration:none;font-size:16px;font-weight:500;line-height:1;padding:13px 24px;border-radius:980px;">${esc(it.linkLabel || 'Open the listing')}</a></div>` : '')
      + '</td></tr></table></td></tr>';
  };
  const label = (it) => `<tr><td style="padding:16px 8px 8px 8px;${font}font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:${MUTED};">${esc(it.heading)}</td></tr>`;
  const isLabel = (it) => it.heading && !(it.lines || []).length && !it.price && !it.note && !it.link && !it.image;
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">'
    + `<title>${esc(title)}</title></head><body style="margin:0;padding:0;background:${PAPER};">`
    + `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${PAPER};">${esc(intro)}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAPER};"><tr><td align="center" style="padding:28px 12px 36px 12px;">`
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;">'
    + `<tr><td style="padding:0 8px 18px 8px;${font}"><div style="font-size:28px;line-height:1.15;font-weight:600;color:${INK};letter-spacing:-0.4px;">${esc(title)}</div>`
    + (intro ? `<div style="font-size:17px;line-height:1.45;color:${MUTED};margin-top:8px;">${esc(intro)}</div>` : '') + '</td></tr>'
    + items.map((it) => (isLabel(it) ? label(it) : card(it))).join('')
    + (footer ? `<tr><td style="padding:14px 8px 0 8px;${font}font-size:12px;line-height:1.5;color:${FAINT};">${esc(footer)}</td></tr>` : '')
    + '</table></td></tr></table></body></html>';
  const text = [title, intro, ...items.map((it) => (isLabel(it) ? `-- ${it.heading} --`
    : [it.heading, ...(it.lines || []), [it.price, it.note].filter(Boolean).join(' '), webUrl(it.link)].filter(Boolean).join('\n'))), footer].filter(Boolean).join('\n\n') + '\n';
  return { html, text };
}

const FOOT = '\nThis is the scout in test mode, so it is only coming to you. To stop these, tell Victor or reply "stop".';

/**
 * The 08:00 digest. `redweek` is the board's best new RedWeek weeks (weekItem input), already ranked and capped by the caller;
 * `more` is how many more qualified than were shown, `left` how many new ones did not pass the scout's gate.
 */
export function digestMail(deals, now = Date.now(), redweek = [], { more = 0, left = 0 } = {}) {
  const great = deals.filter((d) => d.cls === 'great').length;
  const n = deals.length + redweek.length;
  const lead = `${deals.length} deal${deals.length === 1 ? '' : 's'} the scout found since the last note${great ? `, ${great} of them well under the public rate` : ''}.`;
  const leftNote = left > 0 ? `${left} other new RedWeek week${left === 1 ? ' is' : 's are'} left out: each is dearer than the Circle's own rate for the same room, not 15% under the public rate, or could not be compared.` : '';
  const parts = [
    deals.length ? `${lead}\n\n${deals.map(dealParagraph).join('\n\n')}` : '',
    redweek.length ? `RedWeek weeks the watcher put on the board since the last note, best first:\n\n${redweek.map((w) => weekParagraph(w, now)).join('\n\n')}${more > 0 ? `\n\n${more} more RedWeek week${more === 1 ? ' is' : 's are'} on the board.` : ''}` : '',
    leftNote,
  ].filter(Boolean);
  const { html } = renderEmail({
    title: 'Circle deal scout', intro: n ? `${n} worth a look since the last note${great ? `, ${great} well under the public rate` : ''}.` : lead,
    items: [...(deals.length ? [{ heading: 'Scout finds' }, ...deals.map(dealItem)] : []),
      ...(redweek.length ? [{ heading: 'RedWeek, best first' }, ...redweek.map((w) => weekItem(w, now)), ...(more > 0 ? [{ heading: `${more} more on the board` }] : [])] : [])],
    footer: [leftNote, FOOT.trim()].filter(Boolean).join(' '),
  });
  return {
    subject: asciiSubject(`Circle deal scout: ${n} worth a look, ${day(new Date(now - 4 * 3600e3).toISOString().slice(0, 10))}`),
    text: `${parts.join('\n\n')}\n${FOOT}\n`, html,
  };
}
export function instantMail(d) {
  const x = dealFacts(d);
  const { html } = renderEmail({ title: 'A big one', intro: `${x.resort} is ${x.pct}% under the public rate.`, items: [dealItem(d)], footer: FOOT.trim() });
  return { subject: asciiSubject(`Circle deal: ${d.find.resortName}, ${day(d.find.from)} to ${day(d.find.to)}, ${Math.round(d.pct * 100)}% under public`), text: `A big one.\n\n${dealParagraph(d)}\n${FOOT}\n`, html };
}
/**
 * "Circle weeks right now": what is on the board, Interval first (and plain when it has none), then RedWeek and VakayMood best first.
 * `redweek` and `vakaymood` are bestWeeks' answer plus `live` (how many rows the board holds); `interval` is { weeks, live, lastPostedAt }.
 * The subject counts what is ON the board; the body shows the best, and says what was left out and why.
 */
export function weeksMail({ redweek, vakaymood, interval, now = Date.now() }) {
  const note = (n, name) => (n > 0 ? `${n} other ${name} week${n === 1 ? ' is' : 's are'} left out: each is dearer than the Circle's own rate for the same room, not 15% under the public rate, or could not be compared.` : '');
  const section = (name, r) => (r.live ? [{ heading: name }, ...r.weeks.map((w) => weekItem(w, now)), ...(r.total > r.weeks.length ? [{ heading: `${r.total - r.weeks.length} more on the board` }] : [])] : []);
  const stale = (redweek.stale || 0) + (vakaymood.stale || 0);
  const ivNone = [{ heading: 'No Interval weeks on the board', lines: [
    interval.lastPostedAt ? `The last Interval week was posted on ${arubaStamp(Date.parse(interval.lastPostedAt))} Aruba time.` : 'No Interval week has been posted yet.',
    'Interval is read only when a member opens Stays, one week at a time, never on a timer. Until then nothing is watching Interval for you.'] }];
  const footer = [note(redweek.left, 'RedWeek'), note(vakaymood.left, 'VakayMood'),
    stale > 0 ? `${stale} week${stale === 1 ? ' was' : 's were'} last seen more than two days ago and ${stale === 1 ? 'is' : 'are'} left out.` : '',
    'Sent only to you. Each week says when it was last seen, and nothing more than that.'].filter(Boolean).join(' ');
  const { html, text } = renderEmail({
    title: 'Circle weeks right now', intro: 'What is on the Circle board. Each price is what the source showed when it was last seen. That was then: check it again before anyone acts on it.',
    items: [{ heading: 'Interval' }, ...(interval.weeks.length ? interval.weeks.map((w) => weekItem(w, now)) : ivNone), ...section('RedWeek, best first', redweek), ...section('VakayMood', vakaymood)],
    footer,
  });
  return { subject: asciiSubject(`Circle weeks right now: ${interval.live} Interval, ${redweek.live} RedWeek, ${vakaymood.live} VakayMood, ${day(new Date(now - 4 * 3600e3).toISOString().slice(0, 10))}`), text, html };
}

const DEFAULT_FROM_NAME = 'Inner Hotel Circle deal scout';
/** A From display name: plain ASCII on one line, with nothing in it that could add an address or break the header. Empty falls back to the Circle's. */
export const asciiName = (s, fallback = DEFAULT_FROM_NAME) => asciiSubject(s ?? '').replace(/[()<>[\]:;@\\,."]/g, '').replace(/\s+/g, ' ').trim() || fallback;

/** One board week as a plain-text paragraph (the same facts weekItem shows). */
export function weekParagraph(w, now = Date.now()) {
  const it = weekItem(w, now);
  return [`${it.heading}, ${it.lines[0]}`, `${it.price} ${it.note}.`, ...it.lines.slice(1), it.link].filter(Boolean).join('\n');
}

/**
 * The message as it goes down the wire. With `html` it is multipart/alternative: the plain text stays as the first part and the
 * HTML is the last (the one a mail app shows); without it, exactly the single plain-text part it always was.
 * `fromName` is the From display name (default: the Circle's deal scout); another sender, like the fare watch, passes its own.
 */
export function buildMessage({ from, fromName, to, subject, text, html = null, date = new Date(), id = `${Date.now()}.${Math.random().toString(36).slice(2)}` }) {
  const b64 = (v) => Buffer.from(String(v).replace(/\r?\n/g, '\r\n')).toString('base64').replace(/(.{76})/g, '$1\r\n');
  const head = [`From: ${asciiName(fromName)} <${from}>`, `To: ${[].concat(to).join(', ')}`, `Subject: ${subject}`,
    `Date: ${date.toUTCString().replace('GMT', '+0000')}`, `Message-ID: <scout.${id}@circle>`, 'MIME-Version: 1.0'];
  if (!html) return [...head, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', b64(text)].join('\r\n');
  const boundary = `circle-${String(id).replace(/[^a-z0-9]/gi, '')}`;
  return [...head, `Content-Type: multipart/alternative; boundary="${boundary}"`, '',
    `--${boundary}`, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', b64(text),
    `--${boundary}`, 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '', b64(html),
    `--${boundary}--`, ''].join('\r\n');
}

/** SMTP over TLS (Gmail, port 465). Returns { subject, log } where log is the server's side of the conversation, password never in it. */
export async function sendMail({ to, subject, text, html = null, from = VICTOR, fromName, pass, shadow = true, allow = [], host = 'smtp.gmail.com', port = 587, connect = (h, p) => net.connect(p, h), upgrade = (s, h) => tls.connect({ socket: s, servername: h }) }) {
  assertRecipient(to, shadow, allow);
  subject = subject.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-');
  if (/[\r\n]/.test(subject) || /[^\x20-\x7e]/.test(subject)) throw new Error('subject must be plain ASCII on one line');
  const log = [];
  // Port 587 with STARTTLS: this server's outbound 465 times out (checked 23 Oct 2026).
  let sock = connect(host, port), buf = '';
  const waiters = [];
  const attach = (x) => {
    x.setTimeout(30000, () => x.destroy(new Error('SMTP timed out')));
    x.on('data', (c) => { buf += c; flush(); });
    x.on('error', (e) => { while (waiters.length) waiters.shift().rej(e); });
  };
  attach(sock);
  const flush = () => {
    const m = buf.match(/(?:^|\n)(\d{3}) [^\n]*\r?\n/);          // a final line: "250 text", not "250-text"
    if (m && waiters.length) { const end = m.index + m[0].length; const reply = buf.slice(0, end); buf = buf.slice(end); log.push(`S: ${reply.trim().replace(/\r?\n/g, ' | ')}`); waiters.shift().res({ code: +m[1], reply }); }
  };
  const reply = () => new Promise((res, rej) => { waiters.push({ res, rej }); flush(); });
  const say = async (line, secret) => { sock.write(`${line}\r\n`); log.push(`C: ${secret ? '(hidden)' : line}`); return reply(); };
  const ok = (r, ...codes) => { if (!codes.includes(r.code)) throw new Error(`SMTP said ${r.reply.trim().slice(0, 120)}`); };
  try {
    ok(await reply(), 220);
    ok(await say('EHLO circle-scout'), 250);
    ok(await say('STARTTLS'), 220);
    sock.removeAllListeners('data'); sock = upgrade(sock, host); buf = ''; attach(sock);
    ok(await say('EHLO circle-scout'), 250);
    ok(await say(`AUTH PLAIN ${Buffer.from(`\0${from}\0${pass}`).toString('base64')}`, true), 235);
    ok(await say(`MAIL FROM:<${from}>`), 250);
    for (const a of [].concat(to)) ok(await say(`RCPT TO:<${a}>`), 250, 251);
    ok(await say('DATA'), 354);
    const msg = buildMessage({ from, fromName, to, subject, text, html });
    sock.write(`${msg}\r\n.\r\n`); log.push('C: (message body, base64)');
    ok(await reply(), 250);
    await say('QUIT').catch(() => {});
    return { subject, log };
  } finally { sock.destroy(); }
}
