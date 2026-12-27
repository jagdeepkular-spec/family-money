{
const $ = (s, r = document) => r.querySelector(s);
// el('div.cls', {attrs}, ...children): text always goes in as text, never markup
const el = (t, a, ...kids) => {
  const [tag, ...cls] = t.split('.'), e = document.createElement(tag);
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(a || {})) {
    if (k.startsWith('on')) e[k] = v;
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(x => x != null && x !== false).map(x => x.nodeType ? x : String(x)));
  return e;
};

// Small line icons, so each kind of thing is easy to spot
const ICONS = {
  card: 'M3 6h18v12H3zM3 10h18M6 15h4', property: 'M5 21V4h9v17M14 9h5v12M3 21h18M8 8h3M8 12h3M8 16h3', home: 'M4 11l8-7 8 7M6 10v10h12V10M10 20v-6h4v6',
  doc: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6'
};
function icon(name) {
  const N = 'http://www.w3.org/2000/svg', s = document.createElementNS(N, 'svg'), p = document.createElementNS(N, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICONS[name] || ICONS.doc); s.append(p); return s;
}
const badge = kind => el('span.i.' + (ICONS[kind] ? kind : 'doc'), {}, icon(kind));
const BANKS = { hdfc: 'HD', icici: 'IC', indusind: 'II', axis: 'AX', hsbc: 'HS' };
const bankBadge = name => {
  const t = BANKS[(name || '').toLowerCase().split(' ')[0]];
  return el('span.i.bank' + (t ? '.' + t.toLowerCase() : ''), { 'aria-hidden': 'true' }, t || (name || '?').slice(0, 2).toUpperCase());
};

const S = { bills: null, accounts: [], funds: [], proposals: [], deposits: [], statements: [], inbox: [], meta: [], tab: 'home', who: 'all', bank: 'all', sort: 'date', edit: null };
try { S.sort = localStorage.getItem('fm-sort') || 'date'; } catch {}
const TYPES = { card: 'Credit card', property: 'Dubai property', home: 'Home and other' };
// Every bill sits in exactly one tab: cards together, the rest by where they are paid
const TABS = { cards: 'Credit cards', dubai: 'Dubai bills', canada: 'Canada bills', india: 'India bills', other: 'Other bills' };
const tabOf = b => b.type === 'card' ? 'cards' : b.currency === 'AED' ? 'dubai' : b.currency === 'CAD' ? 'canada' : b.type === 'property' ? 'dubai' : (b.currency || 'INR') === 'INR' ? 'india' : 'other';
const NEW = { cards: { type: 'card' }, dubai: { type: 'property', currency: 'AED' }, canada: { type: 'home', currency: 'CAD' }, india: { type: 'home', currency: 'INR' } }; // what Add starts with on each tab
const CUR = ['INR', 'AED', 'CAD', 'USD'];

// ---------- dates and money ----------
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const isDate = s => /^\d{4}-\d\d-\d\d$/.test(s || '');
const asDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const days = s => Math.round((asDate(s) - asDate(today())) / 864e5);
const show = s => isDate(s) ? asDate(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: Math.abs(days(s)) < 200 ? undefined : 'numeric' }) : '';
const full = s => isDate(s) ? asDate(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not known';
const when = s => { const n = days(s); return n < -1 ? `${-n} days late` : n === -1 ? '1 day late' : n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`; };
const num = v => { if (v == null || v === '') return null; const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^\d.-]/g, '')); return Number.isFinite(n) ? n : null; };
const money = (n, c) => {
  const s = Math.abs(n).toLocaleString(c === 'INR' ? 'en-IN' : 'en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
  return (n < 0 ? '−' : '') + (c === 'INR' ? '₹' : (c || '') + ' ') + s;
};
const totals = (list, f) => {
  const t = {};
  for (const x of list) { const n = f(x); if (n != null) t[x.currency || 'INR'] = (t[x.currency || 'INR'] || 0) + n; }
  return Object.entries(t).sort((a, b) => CUR.indexOf(a[0]) - CUR.indexOf(b[0]));
};

// ---------- views ----------
const open = () => S.bills.filter(b => b.status !== 'paid');
const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999');
const upcoming = () => open().filter(b => isDate(b.due) && days(b.due) >= 0).sort(byDue);
const late = () => open().filter(b => isDate(b.due) && days(b.due) < 0 && !b.autopay).sort(byDue);
const locked = () => [...open(), ...S.deposits.filter(d => !d.closed), ...pending()].filter(x => x.lock && !x.lock.queued);

function billRow(b) {
  const isPaid = b.status === 'paid', od = !isPaid && isDate(b.due) && days(b.due) < 0 && !b.autopay;
  const sub = [b.owner, b.property, b.autopay && !isPaid && 'Pays automatically'].filter(Boolean).join(' · ') || TYPES[b.type];
  const dueTxt = isPaid ? 'Paid' + (b.paidOn ? ' ' + show(b.paidOn) : '') : isDate(b.due) ? `${b.dueEstimated ? 'About ' : ''}${show(b.due)}, ${when(b.due)}` : 'No date yet';
  const n = isDate(b.due) ? days(b.due) : null, tone = isPaid ? '.ok' : od ? '.bad' : n != null && n >= 0 && n <= 3 ? '.soon' : '';
  return el('div.row', {}, badge(b.type),
    el('button.n', { onclick: () => billForm(b) }, b.biller, el('span', {}, sub)),
    el('div.a', {}, el('b', {}, b.amount != null ? money(b.amount, b.currency) : 'Amount needed'), el('span' + tone, {}, dueTxt)),
    b.lock?.queued && !isPaid ? el('span.m', {}, 'Being read') : b.lock && !isPaid ? el('button', { onclick: () => unlockForm(b.lock.group) }, 'Unlock')
      : el('button', { onclick: () => pay(b, !isPaid) }, isPaid ? 'Undo' : 'Mark paid'));
}
const section = (title, list, note) => list.length ? [el('h2', {}, title), note && el('p.m', {}, note), el('div.list', {}, list.map(billRow))] : [];
const sums = (label, pairs) => pairs.length ? [el('div', {}, el('small', {}, label), el('p', {}, pairs.map(([c, n]) => el('b', {}, money(n, c)))))] : [];

function unlockAsk() {
  const n = locked().length;
  if (!n) return null;
  return el('div.ask', {}, el('div', {}, el('b', {}, `${n} ${n === 1 ? 'document needs' : 'documents need'} a password`), el('p.m', {}, 'Type each password once and the amounts and dates fill in.')),
    el('button.go', { onclick: () => unlockForm() }, 'Unlock them'));
}

const views = {
  home() {
    const up = upcoming(), od = late(), next = od[0] || up.find(b => !b.autopay) || up[0];
    const month = [...od, ...up.filter(b => days(b.due) <= 30)];
    const unknown = month.filter(b => b.amount == null).length;
    const nodate = open().filter(b => !isDate(b.due));
    const total = month.length > 0 && sums('Due in the next 30 days', totals(month, b => b.amount));
    return [
      el('div.top', {}, el('h1', {}, 'Home'), el('span.m', {}, new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }))),
      confirmAsk(),
      el('div.panel' + (total?.length ? '.pair' : ''), {},
        next ? el('section.hero', {}, el('small', {}, od.length ? 'Check this first' : 'Next bill to pay'),
          el('div.big', {}, next.amount != null ? money(next.amount, next.currency) : next.biller),
          el('p', {}, next.amount != null ? next.biller + (next.property ? ', ' + next.property : '') : 'Amount needed'),
          el('p' + (days(next.due) < 0 ? '.late' : days(next.due) <= 3 ? '.warn' : '.m'), {}, `${next.dueEstimated ? 'Due about' : 'Due'} ${show(next.due)}, ${when(next.due)}`),
          el('div.act', {}, next.lock && !next.lock.queued ? el('button.gold', { onclick: () => unlockForm(next.lock.group) }, 'Unlock amount') : el('button.gold', { onclick: () => pay(next, true) }, 'Mark paid'),
            el('button', { onclick: () => billForm(next) }, 'Details')))
          : el('section.hero', {}, el('div.big', {}, 'Nothing due'), el('p.m', {}, 'New bills appear here when they reach your email or you add them.')),
        total?.length > 0 && el('div.sums', {}, total, unknown > 0 && el('p.m', {}, `${unknown} more ${unknown === 1 ? 'bill has' : 'bills have'} no amount yet, so the real total is higher.`))),
      unknown > 0 && !total?.length && el('p.m', {}, `${unknown} ${unknown === 1 ? 'bill is' : 'bills are'} due with no amount yet.`),
      unlockAsk() || (!vault.names().length && passwordsAsk()),
      ...section('Coming up', [...od, ...up].filter(b => b !== next).slice(0, 6)),
      ...section('Needs a look', nodate),
      savingsSums() && [el('h2', {}, 'Savings'), savingsSums()],
      syncNote()];
  },
  savings() {
    const all = [...S.deposits.filter(d => !d.closed), ...S.funds, ...S.accounts], who = whoChips(all), banks = bankNames(all);
    if (S.bank !== 'all' && !banks.has(S.bank)) S.bank = 'all';
    const f = x => (S.who === 'all' || x.owner === S.who) && (S.bank === 'all' || bankKey(x.bank) === S.bank) && !x.closed;
    const fd = S.deposits.filter(f).sort((a, b) => (a.maturity || '9' + (b.booked || '')).localeCompare(b.maturity || '9' + (a.booked || ''))).sort(SORTS[S.sort]?.[1]), ask = fd.filter(d => d.check), old = fd.filter(d => !d.check && matured(d)), now = fd.filter(d => !d.check && !matured(d));
    return [el('h1', {}, 'Savings'), savingsSums(f), who,
      banks.size > 1 && chips('bank', [['all', 'All banks'], ...[...banks].sort((a, b) => a[1].localeCompare(b[1]))]), unlockAsk(),
      el('div.head', {}, el('h2', {}, 'Fixed deposits'), fd.length > 1 && sortBox()),
      now.length ? S.sort === 'bank' ? byBank(now, banks) : fdList(now) : S.who !== 'all' || S.bank !== 'all' ? el('p.m', {}, 'None for this choice.') : el('p.m', {}, 'Upload a deposit advice to add your first one.'),
      ask.length > 0 && [el('h2', {}, 'Are these still running?'), el('p.m', {}, 'Your email does not say for sure, so they are not in the totals above. Answer once and they move to the right place.'), fdList(ask)],
      old.length > 0 && [el('h2', {}, 'Past their maturity date'), el('p.m', {}, 'These are not in the totals above, because the papers here are for the earlier term. If the bank renewed one, upload its new advice. If it was paid out, tap It was closed.'), fdList(old)],
      S.funds.some(f) && [el('h2', {}, 'Mutual funds'), el('div.list', {}, S.funds.filter(f).map(fundRow))],
      el('h2', {}, 'Bank accounts'),
      S.accounts.filter(f).length ? el('div.list', {}, S.accounts.filter(f).map(a => el('div.row', {}, bankBadge(a.bank),
        el('button.n', { onclick: () => acctForm(a) }, `${a.bank} ${a.last4 || ''}`, el('span', {}, a.owner || a.kind || 'Account')),
        el('div.a', {}, el('b', {}, a.balance != null ? money(a.balance, a.currency) : 'No balance'), el('span', {}, a.asOf ? 'on ' + show(a.asOf) : '')),
        el('button', { onclick: () => acctForm(a) }, 'Edit'))))
        : el('div.ask', {}, el('div', {}, el('b', {}, 'No bank accounts yet'), el('p.m', {}, 'Upload the latest statement for each account. The balance and transactions are read for you.')), el('button.go', { onclick: pick }, 'Upload statement'))];
  },
  documents() {
    const drop = el('div.drop', {}, el('b', {}, 'Drop statements, deposit advices or bills here'),
      el('p.m', {}, 'PDF, photo, Excel or CSV. Several at once is fine.'), el('button.go', { onclick: pick }, 'Choose files'));
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('on'); };
    drop.ondragleave = () => drop.classList.remove('on');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('on'); readFiles([...e.dataTransfer.files]); };
    const list = [...S.statements].sort((a, b) => (b.added || '').localeCompare(a.added || ''));
    return [el('h1', {}, 'Documents'), drop,
      el('p.m', {}, 'Each file is read right away. When the app is not certain, it shows you what it found before saving. It keeps the details, not your upload.'),
      passwordsAsk() || el('p', {}, el('button.t', { style: 'padding-left:0', onclick: passwordsForm }, 'Statement passwords')),
      S.inbox.length > 0 && el('h2', {}, 'Waiting to be read'),
      S.inbox.length > 0 && el('div.list', {}, S.inbox.map(d => el('div.row', {}, badge('doc'), el('div.n', {}, d.file, el('span', {}, 'Read at the next daily check')), el('span'), el('button', { onclick: guard(() => Store.remove('inbox/' + d.id)) }, 'Remove')))),
      list.length > 0 && el('h2', {}, 'Read so far'),
      list.length > 0 && el('div.list', {}, list.map(d => el('div.row', {}, badge('doc'), el('button.n', { onclick: () => docView(d) }, d.title || d.file, el('span', {}, [d.owner, d.from && d.to && `${show(d.from)} to ${show(d.to)}`].filter(Boolean).join(' · ') || d.file)),
        el('div.a', {}, el('b', {}, (d.txns || []).length ? `${d.txns.length} ${d.txns.length === 1 ? 'entry' : 'entries'}` : ''), el('span', {}, 'added ' + show(d.added))), el('button', { onclick: () => docView(d) }, 'View'))))];
  }
};
function billsView(tab) {
  const mine = S.bills.filter(b => tabOf(b) === tab), who = whoChips(mine), f = b => tabOf(b) === tab && (S.who === 'all' || b.owner === S.who);
  const up = upcoming().filter(f), paid = mine.filter(b => b.status === 'paid' && f(b)).sort((a, b) => (b.paidOn || b.due || '').localeCompare(a.paidOn || a.due || ''));
  const auto = open().filter(b => f(b) && b.autopay && isDate(b.due) && days(b.due) < 0), owed = open().filter(b => f(b) && !auto.includes(b)), unknown = owed.filter(b => b.amount == null).length;
  const body = [
    ...section('Past due', late().filter(f)),
    ...section('This week', up.filter(b => days(b.due) <= 7)),
    ...section('Later', up.filter(b => days(b.due) > 7)),
    ...section('No due date yet', open().filter(b => f(b) && !isDate(b.due))),
    ...section('Should have been paid automatically', auto),
    ...section('Paid', paid.slice(0, 40))];
  return [el('h1', {}, TABS[tab]), owed.some(b => b.amount != null) && el('div.sums', {}, sums('Still to pay', totals(owed, b => b.amount))),
    unknown > 0 && el('p.m', {}, `${unknown} ${unknown === 1 ? 'bill has' : 'bills have'} no amount yet, so the real total is higher.`),
    who, ...(body.length ? body : [el('p', {}, 'No bills here yet.')]), syncNote()];
}
for (const t of Object.keys(TABS)) views[t] = () => billsView(t);
function savingsSums(f = () => true) {
  const fd = S.deposits.filter(d => f(d) && !d.closed && !d.check && !matured(d)), known = fd.filter(d => d.maturityAmount != null).length;
  const all = [...sums('In fixed deposits', totals(fd, d => d.principal)), ...sums(known < fd.length ? `At maturity, for the ${known} of ${fd.length} known so far` : 'At maturity', totals(fd, d => d.maturityAmount)), ...sums('Invested in mutual funds', totals(S.funds.filter(f), x => x.principal)), ...sums('In bank accounts', totals(S.accounts.filter(f), x => x.balance))];
  return all.length ? el('div.sums', {}, all) : null;
}
function fundRow(m) {
  return el('div.row', {}, bankBadge(m.bank),
    el('button.n', { onclick: () => fundForm(m) }, m.name || `${m.bank} mutual funds`, el('span', {}, [m.owner, m.name && m.bank, isDate(m.booked) && 'since ' + full(m.booked)].filter(Boolean).join(' · '))),
    el('div.a', {}, el('b', {}, m.principal != null ? money(m.principal, m.currency) : 'Not known'), el('span', {}, m.value != null ? `worth ${money(m.value, m.currency)}${isDate(m.asOf) ? ' on ' + show(m.asOf) : ''}` : 'invested')),
    el('button', { onclick: () => fundForm(m) }, 'Edit'));
}
const matured = d => isDate(d.maturity) && days(d.maturity) < 0;
const fdList = list => el('div.list.table', {}, el('div.fdh', { 'aria-hidden': 'true' }, ['', 'Deposit', 'Deposited', 'Started', 'Matures', 'Maturity amount', ''].map((t, i) => el('span' + (i === 2 || i === 5 ? '.r' : ''), {}, t))), list.map(fdRow));
function fdRow(d) {
  const fact = (k, label, v, cls = '') => el('div.' + k, {}, el('dt', {}, label), el('dd' + cls, {}, v)), amount = n => n != null ? money(n, d.currency) : 'Not known';
  const done = !matured(d) && isDate(d.booked) && isDate(d.maturity) ? Math.min(100, Math.max(2, Math.round(100 * -days(d.booked) / Math.max(1, days(d.maturity) - days(d.booked))))) : null;
  return el('div.fd', {}, bankBadge(d.bank),
    el('button.n', { onclick: () => fdForm(d) }, `${d.bank} deposit ${d.last4 || ''}`, el('span', {}, [d.owner, rateOf(d) != null && (d.rate == null ? 'about ' : '') + rateOf(d) + '% a year', d.onMaturity].filter(Boolean).join(' · '))),
    d.lock?.queued ? el('span.m', {}, 'Being read') : d.lock ? el('button.edit', { onclick: () => unlockForm(d.lock.group) }, 'Unlock') : el('button.edit', { onclick: () => fdForm(d) }, 'Edit'),
    el('dl', {}, fact('principal', 'Deposited', amount(d.principal)), fact('began', 'Started', full(d.booked)), fact('ends', matured(d) ? 'Matured' : 'Matures', full(d.maturity), matured(d) ? '.late' : ''), fact('end', 'Maturity amount', amount(d.maturityAmount))),
    done != null && el('div.term', {}, el('div.bar' + (days(d.maturity) <= 30 ? '.near' : ''), { 'aria-hidden': 'true' }, el('i', { style: `width:${done}%` })), el('span', {}, days(d.maturity) === 0 ? 'Matures today' : days(d.maturity) === 1 ? '1 day left' : `${days(d.maturity)} days left`)),
    (d.check || matured(d)) && el('div.sure', {}, d.check && el('p', {}, d.check), d.check && el('button.go', { onclick: () => settle(d, { check: null }, 'is in your totals now') }, 'Still running'),
      el('button', { onclick: () => settle(d, { closed: true, check: null }, 'marked as closed') }, 'It was closed')));
}
function chips(key, opts) { return el('div.chips', { role: 'group' }, opts.map(([v, t]) => el('button', { 'aria-pressed': String(S[key] === v), onclick: () => { S[key] = v; render(); } }, t))); }
// "HDFC" and "HDFC Bank" are one bank. The shortest spelling in use is the one shown.
const bankKey = b => { const k = word(b).replace(/ (?:bank|ltd|limited)\b/g, '').trim(); return { 'state of india': 'sbi' }[k] || k || 'other'; };
function bankNames(list) {
  const m = new Map();
  for (const x of list) { const k = bankKey(x.bank), n = x.bank || 'Other'; if (!m.has(k) || n.length < m.get(k).length) m.set(k, n); }
  return m;
}
const SORTS = { date: ['Maturing soonest'], bank: ['Bank', (a, b) => bankKey(a.bank).localeCompare(bankKey(b.bank))],
  amount: ['Largest amount', (a, b) => (a.currency || 'INR').localeCompare(b.currency || 'INR') * -1 || (b.principal ?? -1) - (a.principal ?? -1)], rate: ['Highest interest', (a, b) => (rateOf(b) ?? -1) - (rateOf(a) ?? -1)] };
function sortBox() {
  const s = el('select', { onchange: () => { S.sort = s.value; try { localStorage.setItem('fm-sort', s.value); } catch {} render(); $('.sort select')?.focus(); } }, Object.entries(SORTS).map(([k, [t]]) => el('option', { value: k }, t)));
  s.value = SORTS[S.sort] ? S.sort : 'date';
  return el('label.sort', {}, 'Sort by', s);
}
function byBank(list, banks) {
  return [...new Set(list.map(d => bankKey(d.bank)))].map(k => {
    const mine = list.filter(d => bankKey(d.bank) === k);
    return [el('h3', {}, banks.get(k), el('span.m', {}, `${mine.length} ${mine.length === 1 ? 'deposit' : 'deposits'}, ${totals(mine, d => d.principal).map(([c, n]) => money(n, c)).join(' and ')}`)), fdList(mine)];
  });
}
function whoChips(list) {
  const who = [...new Set(list.map(x => x.owner).filter(Boolean))].sort();
  if (S.who !== 'all' && !who.includes(S.who)) S.who = 'all';
  return who.length > 1 ? chips('who', [['all', 'Everyone'], ...who.map(w => [w, w])]) : null;
}
function syncNote() {
  const m = S.meta.find(x => x.id === 'sync');
  return m?.lastRun ? el('p.m', { style: 'margin-top:32px' }, `Email last checked ${new Date(m.lastRun).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}. Bills are checked every morning, and you are reminded from 3 days before a due date.`) : null;
}
function render() {
  if (!S.bills) return;
  for (const t of ['india', 'other']) $(`nav [data-tab=${t}]`).hidden = S.tab !== t && !S.bills.some(b => tabOf(b) === t); // shown once there is a bill for them
  document.querySelectorAll('[data-tab]').forEach(b => b.dataset.tab === S.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  $('#main').replaceChildren(...views[S.tab]().flat(2).filter(Boolean));
}
function go(tab) { S.who = S.bank = 'all'; S.tab = views[tab] ? tab : 'home'; render(); scrollTo(0, 0); }

// ---------- saving ----------
const vault = Store.vault;
const save = Store.save; // changes only the given fields when the record exists
const notSaved = e => e?.code === '23505' ? 'This is already in the app, so it was not added again.' : 'That did not save. Check your connection and try again.';
const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { console.error(e); toast(notSaved(e)); } };
const pay = guard(async (b, yes) => {
  await save('bills/' + b.id, { status: yes ? 'paid' : 'open', paidOn: yes ? today() : null });
  toast(yes ? `${b.biller} marked paid` : `${b.biller} is open again`, yes && (() => pay(b, false)));
});
// Closed deposits stay on record, hidden, so an old email never brings them back.
const settle = guard(async (d, change, said) => {
  await save('deposits/' + d.id, change);
  toast(`${d.bank} deposit ${d.last4 || ''} ${said}`, () => guard(save)('deposits/' + d.id, { check: d.check || null, closed: false }));
});
let tt;
function toast(msg, undo) {
  const t = $('#toast'); clearTimeout(tt);
  t.replaceChildren(el('span', { style: 'padding:8px 8px 8px 0' }, msg), undo ? el('button', { onclick: () => { t.hidden = true; undo(); } }, 'Undo') : '');
  t.hidden = false; tt = setTimeout(() => t.hidden = true, 6000);
}

// ---------- the same thing is never added twice ----------
const word = s => (s || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
const person = s => word(s).replace(/\bco\b/g, 'company').replace(/ (?:pvt|private|ltd|limited)\b/g, '').replace(/\s+/g, ' ').trim(); // one spelling for a name
const near = (a, b, n) => Math.abs(asDate(a) - asDate(b)) <= n * 864e5;
const plus = (s, n) => { const d = asDate(s); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const sameCur = (a, b) => (a.currency || 'INR') === (b.currency || 'INR');
const sameBank = (a, b) => { const x = word(a).split(' ')[0], y = word(b).split(' ')[0]; return !x || !y || x === y; };
const clash = (a, b) => !!a && !!b && word(a) !== word(b); // both known and different
// A card has one bill a month. Any other bill matches on who it is to, its amount and its due date,
// so two bills from one company on the same day stay apart when their amounts differ.
function findBill(n, skip) {
  const list = S.bills.filter(b => b.id !== skip && sameCur(b, n) && !clash(b.last4, n.last4) && !clash(b.property, n.property));
  if (n.type === 'card' && (n.last4 || word(n.biller))) { // a card kept without its number goes by its name
    const mine = list.filter(b => b.type === 'card' && (n.last4 ? b.last4 === n.last4 : word(b.biller) === word(n.biller)));
    return mine.find(b => b.due && n.due && near(b.due, n.due, 14)) || mine.find(b => b.status !== 'paid' && (!b.due || !n.due));
  }
  const named = b => { const x = word(b.biller), y = word(n.biller); return x && y && (x === y || x.startsWith(y + ' ') || y.startsWith(x + ' ')); };
  return list.find(b => named(b) && (b.due && n.due ? near(b.due, n.due, 5) && (b.amount === n.amount || b.amount == null || n.amount == null) : b.status !== 'paid' && (b.amount === n.amount || b.amount == null)))
    || list.find(b => n.due && b.due === n.due && n.amount != null && b.amount === n.amount && n.amount % 1 !== 0); // the same company under another name
}
// The same number at the same bank is the same deposit, also when it was renewed for a new term.
function findDeposit(n, skip) {
  const list = S.deposits.filter(d => d.id !== skip && sameCur(d, n) && sameBank(d.bank, n.bank));
  return list.find(d => {
    if (!n.last4 || d.last4 !== n.last4) return false;
    const other = d.owner && n.owner && person(d.owner) !== person(n.owner); // two people can have deposits that end in the same four numbers
    if (other && d.principal != null && !(d.principal === n.principal && d.booked && n.booked && near(d.booked, n.booked, 5))) return false;
    if (d.principal == null || !d.booked || !n.booked || near(d.booked, n.booked, 5)) return true;
    const [early, next] = d.booked < n.booked ? [d, n] : [n, d];
    return !early.maturity || next.booked >= plus(early.maturity, -3); // terms that overlap belong to two deposits
  }) || list.find(d => (!n.last4 || !d.last4) && !clash(d.owner, n.owner) && n.principal != null && d.principal === n.principal && n.booked && d.booked === n.booked && (d.maturity || null) === (n.maturity || null));
}
const findAccount = (n, skip) => S.accounts.find(a => a.id !== skip && n.last4 && a.last4 === n.last4 && sameCur(a, n) && sameBank(a.bank, n.bank));
const findFund = n => S.funds.find(m => sameCur(m, n) && sameBank(m.bank, n.bank) && !clash(m.owner, n.owner) && !clash(m.name, n.name) && m.principal === n.principal && (!m.booked || !n.booked || m.booked === n.booked));
// When the papers show no interest rate, it is worked out from the amounts and dates. Banks in India add
// interest every three months, and simple interest under six months. Rates come in steps of 0.05.
const workedRate = d => {
  const p = d.principal, m = d.maturityAmount, days = (Date.parse(d.maturity) - Date.parse(d.booked)) / 864e5, y = days / 365.25;
  if (!(p > 0 && m > p && days >= 7)) return null;
  const inr = (d.currency || 'INR') === 'INR', k = inr ? 4 : 1, simple = inr ? days < 180 : days <= 366;
  const rate = Math.round((simple ? (m / p - 1) / y : k * ((m / p) ** (1 / (k * y)) - 1)) * 2000) / 20;
  return rate > 0 && rate <= 15 ? rate : null;
};
const rateOf = d => d.rate ?? workedRate(d);
const term = d => ({ principal: d.principal, rate: d.rate ?? null, booked: d.booked ?? null, maturity: d.maturity ?? null, maturityAmount: d.maturityAmount ?? null });
// What to change on a known deposit: an older advice changes nothing, and a renewal keeps the earlier term.
function newTerm(d, n) {
  const had = d.principal != null, one = d.booked && n.booked && near(d.booked, n.booked, 5); // a bank may date the advice a day or two apart
  if (had && !one && d.booked && n.booked && n.booked < d.booked) return { lock: null };
  const renewed = had && !one && d.booked && n.booked && n.booked > d.booked, keepOld = renewed ? {} : d, t = { onMaturity: n.onMaturity ?? keepOld.onMaturity ?? null, lock: null };
  for (const k of ['principal', 'rate', 'booked', 'maturity', 'maturityAmount']) t[k] = n[k] ?? keepOld[k] ?? null;
  if (renewed && (d.closed || d.check)) Object.assign(t, { closed: false, check: null });
  if (d.withdrawn && !renewed) { t.principal = d.principal; t.maturityAmount = d.maturityAmount ?? null; } // part was taken out, so the first advice overstates it
  if (renewed) t.past = [...(d.past || []), term(d)];
  return t;
}
const freshId = (kind, base) => S[kind].some(x => x.id === base) ? newId(base) : base;
// Entries another statement of the same account already holds are left out. They are counted, not just compared:
// two payments of the same amount on one day stay two.
function freshEntries(txns, info, skip) {
  if (!info.last4) return txns;
  const seen = {};
  for (const s of S.statements) if (s.id !== skip && s.kind === info.kind && s.last4 === info.last4 && sameCur(s, info)) for (const t of s.txns || []) if (t.d) (seen[t.d + '|' + num(t.a)] ||= []).push(word(t.t));
  const drop = new Set();
  for (const exact of [true, false]) txns.forEach((t, i) => {
    const l = seen[t.d + '|' + num(t.a)]; if (!l?.length || drop.has(i)) return;
    const k = exact ? l.indexOf(word(t.t)) : 0; if (k < 0) return;
    l.splice(k, 1); drop.add(i);
  });
  return txns.filter((_, i) => !drop.has(i));
}
// Typed entries: say what is already there, and let the person decide.
const given = d => Object.fromEntries(Object.entries(d).filter(([, v]) => v != null && v !== '' && v !== false)); // only what was filled in
function askSame(box, name, update, separate) {
  box.replaceChildren(el('div.ask', {}, el('div', {}, el('b', {}, `${name} is already here`), el('p.m', {}, separate ? 'Update it with what you typed, or keep both if they really are different.' : 'So it is not added a second time. You can update it with what you typed.')),
    el('button.go', { type: 'button', onclick: guard(update) }, 'Update it'), separate && el('button', { type: 'button', onclick: guard(separate) }, 'Keep both')));
  box.scrollIntoView({ block: 'nearest' });
}

// ---------- deposit changes found in the email ----------
// The daily email check only writes a proposal. Nothing about a deposit changes until a person answers here.
const target = p => S.deposits.find(d => d.id === p.target) || (p.change === 'update' ? null : findDeposit(p));
function settled(p) { // already so in the app, for example because the advice was uploaded in the meantime
  const d = target(p);
  if (p.change === 'close') return !d || !!d.closed;
  if (p.change === 'update') return !d;
  if (d?.booked && p.booked && p.booked < plus(d.booked, -5)) return true; // an email about an earlier term
  return !!d && !d.closed && p.principal != null && d.principal === p.principal && !!d.booked && !!p.booked && near(d.booked, p.booked, 5);
}
const pending = () => S.proposals.filter(p => !p.answer && !settled(p));
function confirmAsk() {
  const list = pending();
  return list.length ? el('section.confirm', {}, el('h2', {}, 'Please confirm'), el('p.m', {}, 'Found in your email. Nothing changes until you answer.'), el('div.list', {}, list.map(proposalRow))) : null;
}
function proposalRow(p) {
  const d = target(p), ending = p.last4 || d?.last4, name = `${p.bank} deposit${ending ? ' ' + ending : ''}`, kind = p.change === 'add' && d ? 'renew' : p.change;
  const ask = { add: `Add ${name}?`, renew: `Renew ${name}?`, update: `Correct ${name}?`, close: `Remove ${name}?` }[kind], yes = { add: 'Yes, add it', renew: 'Yes, renew it', update: 'Yes, correct it', close: 'Yes, remove it' }[kind];
  const was = (k, f) => kind !== 'close' && d && p[k] != null && d[k] !== p[k] ? el('span.was', {}, d[k] != null && d[k] !== '' ? 'app has ' + f(d[k]) : 'new') : null;
  const fact = (label, k, f) => { const v = p[k] ?? d?.[k]; return v != null && v !== '' ? el('div', {}, el('dt', {}, label), el('dd', {}, f(v)), was(k, f)) : null; }, cash = n => money(n, p.currency || d?.currency);
  const mail = p.emailUrl?.startsWith('https://mail.google.com/') ? el('a', { href: p.emailUrl, target: '_blank', rel: 'noopener' }, 'Open the email') : null, unread = p.lock && p.principal == null;
  return el('div.fd.ask1', {}, bankBadge(p.bank), el('div.n', {}, ask, el('span', {}, [p.owner || d?.owner, p.said].filter(Boolean).join(' · '))),
    el('dl', {}, fact('Number ends in', 'last4', String), fact('Amount', 'principal', cash), fact('Started', 'booked', full), fact('Matures', 'maturity', full), fact('Maturity amount', 'maturityAmount', cash), fact('Interest a year', 'rate', n => n + '%')),
    unread && el('p.m.wide', {}, p.lock.queued ? 'The amount is being read from the bank’s file.' : 'The amount is in a locked file from the bank. Unlock it to see the details.'),
    el('div.act.wide', {}, unread && !p.lock.queued && el('button.go', { onclick: () => unlockForm(p.lock.group) }, 'Unlock'),
      !unread && el('button.go', { onclick: () => p.principal == null && kind !== 'close' && kind !== 'update' ? fdForm(p, p) : answer(p, true) }, p.principal == null && kind !== 'close' && kind !== 'update' ? 'Fill in the amount' : yes),
      el('button', { onclick: () => answer(p, false) }, 'No'), kind === 'add' && !unread && p.principal != null && el('button.t', { onclick: () => fdForm(p, p) }, 'Change details'), mail));
}
const PARTS = ['bank', 'last4', 'owner', 'currency', 'principal', 'rate', 'booked', 'maturity', 'maturityAmount', 'onMaturity', 'emailUrl', 'group'];
const answer = guard(async (p, yes) => {
  const d = target(p), path = 'proposals/' + p.id, reply = v => save(path, { answer: v, answered: v ? today() : null });
  if (!yes) { await reply('no'); toast('Nothing was changed', () => guard(reply)(null)); return; }
  const facts = Object.fromEntries(PARTS.map(k => [k, p[k] ?? null])), known = given({ ...facts, bank: null }); // the bank keeps the name it has here
  const change = p.change === 'close' ? { closed: true, check: null } : !d ? { ...facts, last4: p.last4 || '', currency: p.currency || 'INR', lock: null } : p.change === 'update' ? known : { ...given({ last4: d.last4 ? null : p.last4, emailUrl: p.emailUrl }), ...newTerm(d, facts), closed: false };
  if (p.change === 'close' && !d) { await reply('yes'); return; }
  const id = d?.id || freshId('deposits', slug(`fd ${p.bank} ${p.last4 || p.booked || ''} ${p.principal}`)), before = d && Object.fromEntries(Object.keys(change).map(k => [k, d[k] ?? null]));
  await save('deposits/' + id, change); await reply('yes');
  toast(p.change === 'close' ? 'Deposit removed' : d ? 'Deposit updated' : 'Deposit added', guard(async () => { await (d ? save('deposits/' + id, before) : Store.remove('deposits/' + id)); await reply(null); }));
});

// ---------- dialogs ----------
const dlg = $('#dlg');
function sheet(title, ...kids) { dlg.replaceChildren(el('h2', { id: 'dt' }, title), ...kids.flat().filter(Boolean)); if (!dlg.open) dlg.showModal(); }
const shut = () => { S.edit = null; dlg.close(); };
dlg.addEventListener('close', () => { S.edit = null; });
const field = (label, id, v, a = {}) => el('label', {}, label, el('input', { id, value: v ?? '', autocomplete: 'off', ...a }));
const select = (label, id, v, opts) => { const s = el('select', { id }, opts.map(([k, t]) => el('option', { value: k }, t))); s.value = v ?? opts[0][0]; return el('label', {}, label, s); };
const val = id => $('#' + id, dlg)?.value.trim() || '';
const newId = p => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const curSel = v => select('Currency', 'f-cur', v || 'INR', CUR.map(c => [c, c]));
const amt = { inputmode: 'decimal' };
function actions(onsave, path) {
  const go = el('button.go', { onclick: guard(async () => { go.disabled = true; try { await onsave(); } finally { go.disabled = false; } }) }, 'Save');
  let sure = false;
  const del = path && el('button.t', { onclick: guard(async () => { if (!sure) { sure = true; del.textContent = 'Tap again to delete'; return; } await Store.remove(path); shut(); toast('Deleted'); }) }, 'Delete');
  return el('div.act', {}, go, el('button', { onclick: shut }, 'Cancel'), del);
}
function billForm(b = {}, extra) {
  S.edit = { kind: 'bill', id: b.id };
  const mail = b.emailUrl?.startsWith('https://mail.google.com/') ? el('a', { href: b.emailUrl, target: '_blank', rel: 'noopener' }, 'Open the email') : null;
  const payUrl = b.payUrl?.startsWith('https://') ? el('a', { href: b.payUrl, target: '_blank', rel: 'noopener' }, 'Open the payment page') : null;
  const err = el('p.late', { role: 'alert' }), box = el('div', {});
  sheet(b.id ? b.biller : 'Add a bill', b.note && el('p', {}, b.note), extra,
    b.minDue != null && el('p.m', {}, `Minimum due: ${money(b.minDue, b.currency)}`),
    (mail || payUrl) && el('p', {}, mail, mail && payUrl ? ' · ' : '', payUrl),
    field('Who is it to?', 'f-biller', b.biller),
    el('div.two', {}, field('Amount', 'f-amount', b.amount, amt), curSel(b.currency)),
    el('div.two', {}, field('Due date', 'f-due', b.due, { type: 'date' }), select('Type', 'f-type', b.type, Object.entries(TYPES))),
    el('div.two', {}, field('Family member', 'f-owner', b.owner), field('Property', 'f-prop', b.property)),
    el('label.ck', {}, el('input', { type: 'checkbox', id: 'f-auto', checked: !!b.autopay }), 'Pays automatically'), err, box,
    actions(async () => {
      if (!val('f-biller')) { err.textContent = 'Add who the bill is to.'; return; }
      const amount = num(val('f-amount')), due = val('f-due') || null;
      const d = { biller: val('f-biller'), amount, currency: val('f-cur'), due, type: val('f-type'), owner: val('f-owner'), property: val('f-prop'), autopay: $('#f-auto').checked, status: b.status || 'open' };
      if (due !== (b.due || null)) d.dueEstimated = false;
      if (amount != null && b.lock) d.lock = null;
      const put = async (id, data) => { await save('bills/' + id, data); shut(); toast(`Bill saved in ${TABS[tabOf(data)]}`); }, same = !b.id && findBill(d);
      if (same) return askSame(box, `${same.biller}${same.due ? ', due ' + show(same.due) : ''}`, () => put(same.id, { ...given(d), status: same.status, lock: d.amount != null ? null : same.lock ?? null }), word(same.biller) === word(d.biller) && same.due === d.due && same.amount === d.amount && (same.property || '') === d.property ? null : () => put(newId('bill'), d));
      await put(b.id || newId('bill'), d);
    }, b.id && 'bills/' + b.id));
}
function fdForm(d = {}, asked) { // asked: the proposal this answers, whose details are not saved as a deposit yet
  if (asked) { const { id, lock, ...rest } = d; d = rest; }
  S.edit = { kind: 'fd', id: d.id }; const box = el('div', {});
  const mail = d.emailUrl?.startsWith('https://mail.google.com/') ? el('p', {}, el('a', { href: d.emailUrl, target: '_blank', rel: 'noopener' }, 'Open the email')) : null;
  sheet(d.id ? `${d.bank} deposit ${d.last4 || ''}` : 'Add a fixed deposit', mail,
    el('div.two', {}, field('Bank', 'f-bank', d.bank), field('Last 4 digits', 'f-l4', d.last4, { maxlength: 4, inputmode: 'numeric' })),
    el('div.two', {}, field('Deposit amount', 'f-amount', d.principal, amt), curSel(d.currency)),
    el('div.two', {}, field('Interest rate %', 'f-rate', d.rate, { ...amt, placeholder: d.rate == null && workedRate(d) ? `about ${workedRate(d)}` : 'worked out if empty' }), field('Amount at maturity', 'f-mat', d.maturityAmount, amt)),
    el('div.two', {}, field('Opened', 'f-start', d.booked, { type: 'date' }), field('Matures', 'f-due', d.maturity, { type: 'date' })),
    field('Family member', 'f-owner', d.owner), box,
    d.past?.length > 0 && el('p.m', {}, 'Earlier terms: ' + d.past.map(t => `${money(t.principal, d.currency)} from ${full(t.booked)} to ${full(t.maturity)}`).join('; ')),
    actions(async () => {
      const p = num(val('f-amount')), n = { bank: val('f-bank') || 'Bank', last4: val('f-l4'), principal: p, currency: val('f-cur'), rate: num(val('f-rate')), maturityAmount: num(val('f-mat')), booked: val('f-start') || null, maturity: val('f-due') || null, owner: val('f-owner') };
      const put = async (id, data) => { await save('deposits/' + id, { ...(asked ? given({ emailUrl: asked.emailUrl, group: asked.group, onMaturity: asked.onMaturity }) : {}), ...data }); if (asked) await save('proposals/' + asked.id, { answer: 'yes', answered: today() }); shut(); toast('Deposit saved'); }, same = !d.id && findDeposit(n);
      if (same) return askSame(box, `${same.bank} deposit ${same.last4 || ''}`.trim(), () => put(same.id, { ...given({ bank: n.bank, last4: n.last4, owner: n.owner }), ...newTerm(same, n) }), n.last4 && same.last4 === n.last4 ? null : () => put(newId('fd'), n));
      await put(d.id || newId('fd'), { ...n, check: null, ...(p != null && p !== d.principal && d.lock ? { lock: null } : {}) });
    }, d.id && 'deposits/' + d.id));
}
function acctForm(a = {}) {
  S.edit = { kind: 'acct', id: a.id }; const box = el('div', {});
  sheet(a.id ? `${a.bank} ${a.last4 || ''}` : 'Add a bank account',
    el('div.two', {}, field('Bank', 'f-bank', a.bank), field('Last 4 digits', 'f-l4', a.last4, { maxlength: 4, inputmode: 'numeric' })),
    el('div.two', {}, field('Balance', 'f-amount', a.balance, amt), curSel(a.currency)),
    el('div.two', {}, field('Balance on', 'f-due', a.asOf || today(), { type: 'date' }), field('Family member', 'f-owner', a.owner)),
    box, actions(async () => {
      const n = { bank: val('f-bank') || 'Bank', last4: val('f-l4'), balance: num(val('f-amount')), currency: val('f-cur'), asOf: val('f-due') || null, owner: val('f-owner') };
      const put = async (id, data) => { await save('accounts/' + id, data); shut(); toast('Account saved'); }, same = !a.id && findAccount(n);
      if (same) return askSame(box, `${same.bank} ${same.last4}`, () => put(same.id, given(n)), null);
      await put(a.id || newId('acct'), n);
    }, a.id && 'accounts/' + a.id));
}
function fundForm(m = {}) {
  S.edit = { kind: 'fund', id: m.id }; const box = el('div', {});
  sheet(m.id ? m.name || `${m.bank} mutual funds` : 'Add a mutual fund',
    el('div.two', {}, field('Bank or company', 'f-bank', m.bank), field('Fund name', 'f-name', m.name, { placeholder: 'if you know it' })),
    el('div.two', {}, field('Amount invested', 'f-amount', m.principal, amt), curSel(m.currency)),
    el('div.two', {}, field('Invested on', 'f-start', m.booked, { type: 'date' }), field('Family member', 'f-owner', m.owner)),
    el('div.two', {}, field('Worth now', 'f-value', m.value, amt), field('Worth on', 'f-due', m.asOf, { type: 'date' })),
    box, actions(async () => {
      const value = num(val('f-value')), n = { bank: val('f-bank') || 'Bank', name: val('f-name'), principal: num(val('f-amount')), currency: val('f-cur'), booked: val('f-start') || null, owner: val('f-owner'), value, asOf: value == null ? null : val('f-due') || today() };
      const put = async (id, data) => { await save('funds/' + id, data); shut(); toast('Mutual fund saved'); }, same = !m.id && findFund(n);
      if (same) return askSame(box, same.name || `${same.bank} mutual funds`, () => put(same.id, given(n)), null);
      await put(m.id || newId('fund'), n);
    }, m.id && 'funds/' + m.id));
}
function addMenu() {
  sheet('Add', el('p', {}, 'Upload a statement, deposit advice or bill and the details are filled in for you.'),
    el('div.act', {}, el('button.go', { onclick: () => { shut(); pick(); } }, 'Upload files')),
    el('p.m', { style: 'margin-top:22px' }, 'Or type it in'),
    el('div.act', { style: 'margin-top:6px' }, el('button', { onclick: () => billForm(NEW[S.tab]) }, 'Bill'), el('button', { onclick: () => fdForm() }, 'Fixed deposit'), el('button', { onclick: () => fundForm() }, 'Mutual fund'), el('button', { onclick: () => acctForm() }, 'Bank account')),
    el('div.act', {}, el('button.t', { onclick: shut }, 'Close'), el('button.t', { onclick: async () => { shut(); await Store.signOut(); location.reload(); } }, 'Sign out')));
}
function docView(d) {
  let sure = false;
  const del = el('button.t', { onclick: guard(async () => { if (!sure) { sure = true; del.textContent = 'Tap again to delete'; return; } await Store.remove('statements/' + d.id); shut(); }) }, 'Delete');
  sheet(d.title || d.file, el('p.m', {}, d.file), d.skipped > 0 && el('p.m', {}, `${d.skipped} more ${d.skipped === 1 ? 'entry is' : 'entries are'} in another statement, so not repeated here.`), d.partial && el('p.late', {}, 'Some pages could not be read, so entries may be missing.'),
    (d.txns || []).length ? el('div.scroll', {}, el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, 'Date'), el('th', {}, 'Details'), el('th', {}, 'Amount'))),
      el('tbody', {}, d.txns.slice(0, 300).map(t => el('tr', {}, el('td', { style: 'white-space:nowrap' }, show(t.d) || t.d), el('td', {}, t.t), el('td', {}, money(num(t.a) || 0, d.currency))))))) : el('p', {}, 'No entries in this document.'),
    d.txns?.length > 300 && el('p.m', {}, `Showing the first 300 of ${d.txns.length}.`),
    el('div.act', {}, el('button.go', { onclick: shut }, 'Close'), del));
}

// ---------- reading documents ----------
let pdfLib;
async function pdfjs() {
  if (!pdfLib) { await import('./lib/pdf-worker.js'); pdfLib = await import('./lib/pdf.js'); pdfLib.GlobalWorkerOptions.workerSrc = './lib/pdf-worker.js'; }
  return pdfLib;
}
class Locked extends Error {}
async function readPdf(bytes, password) {
  const lib = await pdfjs(); let doc;
  try { doc = await lib.getDocument({ data: bytes.slice(), password, isEvalSupported: false }).promise; }
  catch (e) { if (e?.name === 'PasswordException') throw new Locked(); throw e; }
  let text = '', tight = '';
  for (let p = 1; p <= doc.numPages; p++) {
    const items = (await (await doc.getPage(p)).getTextContent()).items, lines = [];
    for (const i of items) { if (!i.str?.trim()) continue; const y = Math.round(i.transform[5] / 3); (lines[lines.length - 1]?.y === y ? lines[lines.length - 1] : (lines.push({ y, s: [] }), lines[lines.length - 1])).s.push(i); }
    text += lines.map(l => l.s.map(i => i.str).join('  ')).join('\n') + '\n\n';
    // Some files store every word on its own. Here words that stand close together stay one phrase.
    tight += lines.map(l => l.s.reduce((t, i, k) => { const b = l.s[k - 1], gap = b && i.transform[4] - b.transform[4] - b.width; return t + (!b ? '' : gap >= 0 && gap < Math.abs(i.transform[3] || 10) * .5 ? ' ' : '  ') + i.str.trim(); }, '')).join('\n') + '\n\n';
  }
  if (text.replace(/\s/g, '').length > 80) return { text, tight };
  const images = []; // scanned: hand over pictures of the first pages
  for (let p = 1; p <= Math.min(doc.numPages, 4); p++) {
    const page = await doc.getPage(p), vp = page.getViewport({ scale: 1.8 }), c = el('canvas', { width: vp.width, height: vp.height });
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    images.push(await new Promise(r => c.toBlob(r, 'image/jpeg', .85)));
  }
  return { text: '', images, partial: doc.numPages > 4 };
}
async function jpeg(file) { // photos are resized so they upload quickly
  const b = await createImageBitmap(file), k = Math.min(1, 2000 / Math.max(b.width, b.height)), c = el('canvas', { width: Math.round(b.width * k), height: Math.round(b.height * k) });
  c.getContext('2d').drawImage(b, 0, 0, c.width, c.height);
  return new Promise(ok => c.toBlob(ok, 'image/jpeg', .85));
}
async function readAny(file, password) {
  const n = file.name.toLowerCase();
  if (file.type.startsWith('image/')) return { text: '', images: [await jpeg(file)] };
  if (n.endsWith('.pdf')) return readPdf(new Uint8Array(await file.arrayBuffer()), password);
  if (/\.xlsx?$/.test(n)) {
    if (!window.XLSX) await new Promise((ok, no) => document.head.append(el('script', { src: 'lib/xlsx.js', onload: ok, onerror: no })));
    const wb = XLSX.read(await file.arrayBuffer());
    return { text: wb.SheetNames.map(s => XLSX.utils.sheet_to_csv(wb.Sheets[s])).join('\n') };
  }
  return { text: await file.text() };
}
const mask = t => t.replace(/\b(?:\d{4}[ -]){3}\d{4}\b|\b\d{9,}\b/g, m => 'XXXX' + m.replace(/\D/g, '').slice(-4));
// First the readers in read.js, then Claude if a key was added, then the labels in the text. `sure` means it can be saved without asking.
async function understand(doc) {
  const t = mask(doc.text), close = mask(doc.tight || ''), exact = doc.text && (Reader.known(t) || (close && Reader.known(close)));
  if (exact) return { ...exact, sure: true };
  if (doc.text && Reader.receipt(t)) throw { code: 'receipt' };
  try { return { ...await ask(doc, t), sure: true }; } catch (e) {
    if (e?.code !== 'no_key') throw e;
    if (doc.images) throw { code: 'no_key_photo' };
    const info = Reader.guess(t, doc.file) || (close && Reader.guess(close, doc.file));
    if (!info) throw { code: 'no_layout' };
    if (info.lacks && !info.short) { // what the file leaves out comes from the same deposits when they are already here
      const had = info.deposits.map(f => findDeposit({ ...f, bank: info.name, currency: info.currency }));
      if (had.every((d, i) => d?.owner && d.maturity && d.principal != null && (info.deposits[i].principal == null ? d.maturityAmount === info.deposits[i].maturityAmount : d.principal === info.deposits[i].principal) && (!info.deposits[i].maturity || info.deposits[i].maturity === d.maturity))) return { ...info, deposits: info.deposits.map((f, i) => ({ ...f, principal: had[i].principal, owner: had[i].owner, start: had[i].booked || null, maturity: f.maturity || had[i].maturity })), owner: had[0].owner, sure: true };
    }
    return { ...info, sure: false };
  }
}
async function ask(doc, t) {
  const body = t.length > 60000 ? t.slice(0, 45000) + '\n[...]\n' + t.slice(-15000) : t;
  const r = await Store.read('details', doc.images ? '' : body, doc.images);
  const dt = v => isDate(v) ? v : null, s = (v, n = 80) => typeof v === 'string' ? v.slice(0, n) : '';
  return { kind: ['card', 'bank', 'deposit', 'bill'].includes(r.kind) ? r.kind : 'other', name: s(r.name), owner: s(r.owner), last4: s(r.last4).replace(/\W/g, '').slice(-4), currency: CUR.includes(r.currency) ? r.currency : 'INR',
    from: dt(r.from), to: dt(r.to), total: num(r.total_due), min: num(r.min_due), due: dt(r.due_date), balance: num(r.balance), property: s(r.property),
    deposits: (Array.isArray(r.deposits) ? r.deposits : []).slice(0, 60).map(d => ({ last4: s(d.last4).replace(/\W/g, '').slice(-4), principal: num(d.principal), rate: num(d.rate), start: dt(d.start), maturity: dt(d.maturity), maturityAmount: num(d.maturity_amount) })) };
}
async function entries(doc, info, say) {
  if (info.txns) return { txns: info.txns.slice(-1500), partial: !!info.left || info.txns.length > 1500 };
  if (!info.sure || !['card', 'bank'].includes(info.kind)) return { txns: [], partial: false };
  const t = mask(doc.text), parts = [], out = []; let partial = !!doc.partial;
  if (doc.images) parts.push('');
  else for (let i = 0; i < t.length;) { let j = Math.min(i + 14000, t.length); if (j < t.length) { const k = t.lastIndexOf('\n', j); if (k > i) j = k; } parts.push(t.slice(i, j)); i = j; }
  if (parts.length > 14) { parts.length = 14; partial = true; }
  for (const [i, p] of parts.entries()) {
    say(`Reading entries, part ${i + 1} of ${parts.length}`);
    try {
      const r = await Store.read('entries', p, doc.images);
      for (const x of r.entries || []) if (num(x.amount) != null) out.push({ d: isDate(x.date) ? x.date : '', t: String(x.text ?? '').slice(0, 90), a: num(x.amount) });
    } catch (e) { if (e?.code === 'no_key') break; partial = true; if (e?.code !== 'unreadable') break; }
  }
  if (out.length > 1500) { out.length = 1500; partial = true; }
  return { txns: out, partial };
}
const why = e => ({ rate_limited: 'Too many documents just now. Try again in a few minutes.', no_credit: 'The Claude account that reads documents is out of credit.', bad_key: 'The key for reading documents is not working. Check it in Supabase.',
  no_key_photo: 'This is a photo or a scan, so there is no text in it to read. Nothing was saved. The PDF from the bank or company works.', no_layout: 'The app cannot read this layout. Nothing was saved.', receipt: 'This is a receipt for a payment already made, so there is nothing to pay. Nothing was saved.', offline: 'Could not reach the server. Check your connection and try again.', not_allowed: 'Your sign-in has ended. Reload the page and sign in.' })[e?.code] || 'This file could not be read. You can type the details in with Add instead.';
// Text the app cannot read can be left in the inbox for the next daily check.
async function queue(doc, file, target) {
  if (doc.images) throw { code: 'no_key_photo' };
  const text = mask(doc.text).slice(0, 400000), hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  const id = 'doc-' + [...hash.slice(0, 10)].map(b => b.toString(16).padStart(2, '0')).join(''); // the same document always gets the same place
  await save('inbox/' + id, { file: mask(file), text, target: target || null, added: today(), done: false });
}

// A bill from a company already in the app takes its name, home and owner from there, so both end up under one name.
const digits = s => (s || '').match(/\d{3,}/g) || [];
function settleBill(info) {
  if (info.kind === 'card') { // some cards are kept with only the last two numbers
    const end = b => b.last4 || /(\d{2,4})$/.exec(b.biller)?.[1];
    const c = S.bills.find(b => b.type === 'card' && end(b) && info.last4 && b.last4 !== info.last4 && info.last4.endsWith(end(b)) && sameCur(b, info) && sameBank(b.biller, info.name));
    return c ? { ...info, name: c.biller, last4: c.last4 || '', owner: c.owner || info.owner } : info;
  }
  if (info.kind !== 'bill' || !word(info.name)) return info;
  const first = s => word(s).split(' ').slice(0, /^service charge/i.test(s) ? 2 : 1).join(' ');
  const mine = S.bills.filter(b => b.type !== 'card' && sameCur(b, info) && first(b.biller) === first(info.name)), at = info.property;
  const homes = [...new Set([...mine, ...S.bills.filter(b => b.type === 'property' && sameCur(b, info))].map(b => b.property).filter(Boolean))];
  const home = at ? homes.find(h => word(h) === word(at)) || homes.find(h => digits(h).some(d => digits(at).includes(d))) || at : [...new Set(mine.map(b => b.property).filter(Boolean))].length === 1 ? mine.find(b => b.property).property : '';
  const twin = mine.find(b => !home || !b.property || b.property === home), named = twin && !/^service charge/i.test(info.name) && !twin.biller.includes(',');
  return { ...info, property: home, name: named ? twin.biller : info.name, owner: twin?.owner || S.bills.find(b => home && b.property === home)?.owner || info.owner };
}

const here = info => { const x = settleBill(info); return findBill({ ...x, type: x.kind === 'card' ? 'card' : 'home', biller: x.name, amount: x.total }); };

// ---------- checking what was read ----------
const KINDS = [['card', 'Credit card bill'], ['bill', 'Other bill'], ['deposit', 'Fixed deposit'], ['bank', 'Bank account']];
// The figures found in a file, to correct before they are saved. Several can be open at once, so nothing here has an id.
function checkForm(info, save) {
  info = { ...(info.kind === 'card' ? info : settleBill(info)), kind: KINDS.some(k => k[0] === info.kind) ? info.kind : 'bill' };
  const box = el('div', {}), err = el('p.late', { role: 'alert' }), go = el('button.go', { type: 'submit' }, 'Save');
  const get = {}, one = (label, key, v, a) => { const i = el('input', { value: v ?? '', autocomplete: 'off', ...a }); get[key] = () => i.value.trim(); return el('label', {}, label, i); };
  const pickOne = (label, key, v, opts, change) => { const s = el('select', { onchange: change || null }, opts.map(([k, t]) => el('option', { value: k }, t))); s.value = v; get[key] = () => s.value; return el('label', {}, label, s); };
  const date = { type: 'date' }, l4 = { inputmode: 'numeric', maxlength: 4 };
  const who = [...new Set([...S.bills, ...S.deposits, ...S.funds, ...S.accounts].map(x => x.owner).filter(Boolean))].sort(), listId = 'who-' + Math.random().toString(36).slice(2), family = { list: listId };
  let fds = [];
  const draw = () => {
    const k = info.kind; fds = [];
    const cur = pickOne('Currency', 'currency', info.currency, CUR.map(c => [c, c]));
    if (k === 'deposit') {
      const ds = info.deposits.length ? info.deposits : [{}];
      box.replaceChildren(el('div.two', {}, one('Bank', 'name', info.name, { required: true }), cur), one('Whose deposit is it?', 'owner', info.owner, info.lacks ? { ...family, required: true } : family),
        ...(info.lacks ? [el('p.m', {}, `This file does not show ${info.lacks}. Please add what you know.`)] : []), ...ds.map((d, n) => {
          const g = {}, f = (label, key, v, a) => { const i = el('input', { value: v ?? '', autocomplete: 'off', ...a }); g[key] = () => i.value.trim(); return el('label', {}, label, i); };
          const keep = ds.length > 1 && el('label.ck', {}, el('input', { type: 'checkbox', checked: true, onchange: e => { g.on = () => e.target.checked; } }), `Deposit ${n + 1} of ${ds.length}`); g.on = () => true; fds.push([g, d]);
          return el('div.dep', {}, keep, el('div.two', {}, f('Last 4 numbers', 'last4', d.last4, l4), f('Deposit amount', 'principal', d.principal, { ...amt, required: true }), f('Start date', 'start', d.start, date), f('Maturity date', 'maturity', d.maturity, date), f('Maturity amount', 'maturityAmount', d.maturityAmount, amt), f('Interest % a year', 'rate', d.rate, { ...amt, placeholder: 'worked out if empty' })));
        }));
    } else if (k === 'bank') box.replaceChildren(el('div.two', {}, one('Bank', 'name', info.name, { required: true }), one('Last 4 numbers', 'last4', info.last4, { ...l4, required: true }), one('Balance', 'balance', info.balance, { ...amt, required: true }), cur, one('Balance on', 'to', info.to, date), one('Name on it', 'owner', info.owner)));
    else {
      const old = info.due && days(info.due) < 0, paid = el('input', { type: 'checkbox', checked: !!old && days(info.due) < -30 }); get.paid = () => paid.checked;
      box.replaceChildren(el('div.two', {}, one(k === 'card' ? 'Bank' : 'Who it is to', 'name', info.name, { required: true }), k === 'card' ? one('Last 4 numbers of the card', 'last4', info.last4, { ...l4, required: true }) : one('Home, if it is for one', 'property', info.property),
        one('Amount', 'total', info.total, { ...amt, required: true }), cur, one('Due date', 'due', info.due, { ...date, required: true }), k === 'card' ? one('Least you can pay', 'min', info.min, amt) : null), old ? el('label.ck', {}, paid, 'Already paid') : '');
    }
  };
  const type = pickOne('What is it?', 'kind', info.kind, KINDS, e => { info.kind = e.target.value; draw(); }); draw();
  const gap = info.short, warn = gap && el('p.late', { role: 'alert' }, gap.rows > gap.read ? `The file lists ${gap.rows} deposits, but only ${gap.read} could be read. Add the missing ones by hand after saving.` : gap.total != null ? `The deposits below add up to ${money(gap.sum, info.currency)}, but the file says ${money(gap.total, info.currency)}. Check them against the file.` : 'The file shows no total to check these against. Compare them with the file.');
  const form = el('form.check', { onsubmit: async e => {
    e.preventDefault(); err.textContent = '';
    const v = k => get[k]?.() || '', kind = v('kind'), many = kind === 'deposit' ? fds.filter(([g]) => g.on()).map(([g, d]) => ({ ...d, last4: g.last4(), principal: num(g.principal()), rate: num(g.rate()), start: g.start() || null, maturity: g.maturity() || null, maturityAmount: num(g.maturityAmount()) })) : [];
    const bad = kind === 'deposit' ? !many.length || many.some(d => d.principal == null) : num(v(kind === 'bank' ? 'balance' : 'total')) == null;
    if (bad) { err.textContent = kind === 'deposit' && !many.length ? 'Tick at least one deposit.' : 'Type the amount as a number.'; return; }
    go.disabled = true; go.textContent = 'Saving…';
    try { await save({ ...info, kind, name: v('name'), currency: v('currency'), last4: kind === 'deposit' ? many[0].last4 : kind === 'bill' ? '' : v('last4'), property: v('property'), owner: get.owner && ['bank', 'deposit'].includes(kind) ? v('owner') : info.owner,
      total: ['card', 'bill'].includes(kind) ? num(v('total')) : null, min: kind === 'card' ? num(v('min')) : null, due: ['card', 'bill'].includes(kind) ? v('due') || null : null, paid: ['card', 'bill'].includes(kind) && !!get.paid?.(), balance: kind === 'bank' ? num(v('balance')) : null, to: kind === 'bank' ? v('to') || null : info.to || null, deposits: many }); }
    catch (x) { console.error(x?.code || x?.name); err.textContent = notSaved(x); go.disabled = false; go.textContent = 'Save'; }
  } }, el('datalist', { id: listId }, who.map(w => el('option', { value: w }))), warn, type, box, err, el('div.act', {}, go, el('button', { type: 'button', onclick: () => form.dispatchEvent(new Event('leave')) }, 'Do not save')));
  return form;
}

const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'item';
async function store(info, file, txns, partial) {
  const clean = o => (o || '').replace(/\s+/g, ' ').trim().replace(/\b(mr|mrs|ms)\.?\s+/i, '').toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());
  info = settleBill(info);
  const owner = clean(info.owner), family = ow => [...S.bills, ...S.deposits].map(x => x.owner).find(o => o && ow && person(o) === person(ow)) || ow;
  const earlier = info.kind === 'card' && info.last4 ? S.bills.find(b => b.type === 'card' && b.last4 === info.last4) : null;
  const who = earlier?.owner || family(owner), done = [], again = same => same ? ' (already here, so it was updated)' : '';
  if ((info.kind === 'card' || info.kind === 'bill') && (info.total != null || info.due)) {
    const type = info.kind === 'card' ? 'card' : info.property || info.currency === 'AED' ? 'property' : 'home';
    const same = findBill({ type, biller: info.name, last4: info.last4, property: info.property, currency: info.currency, amount: info.total, due: info.due });
    const paidOff = info.paid || (info.total != null && info.total <= 0);
    const d = { amount: info.total ?? same?.amount ?? null, minDue: info.min ?? same?.minDue ?? null, due: info.due || same?.due || null, dueEstimated: !info.due && !!same?.dueEstimated, currency: info.currency, lock: null };
    await save('bills/' + (same?.id || freshId('bills', slug(`${info.name} ${info.last4} ${info.due || info.to || today()}`))), same ? { ...d, ...(paidOff ? { status: 'paid' } : {}) }
      : { ...d, biller: earlier?.biller || (info.kind === 'card' ? `${info.name} ${info.last4}`.trim() : info.name || 'Bill'), group: earlier?.group, type, owner: who, property: info.property, last4: info.last4, status: paidOff ? 'paid' : 'open', autopay: false });
    done.push(`Bill of ${info.total != null ? money(info.total, info.currency) : 'unknown amount'}${info.due ? ', due ' + show(info.due) : ''}${again(same)}`);
  }
  if (info.kind === 'bank' && info.balance != null) {
    const same = findAccount({ bank: info.name, last4: info.last4, currency: info.currency }), newer = !same?.asOf || !info.to || info.to >= same.asOf;
    if (newer) await save('accounts/' + (same?.id || slug(`${info.name} ${info.last4} ${info.currency}`)), { bank: same?.bank || info.name || 'Bank', last4: info.last4, owner: same?.owner || who, currency: info.currency, balance: info.balance, asOf: info.to });
    done.push(newer ? `Balance of ${money(info.balance, info.currency)}${again(same)}` : 'Older statement, so the balance was left as it is');
  }
  for (const f of info.deposits) if (f.principal != null) {
    const who = family(clean(f.owner)) || family(owner), n = { ...f, booked: f.start, bank: info.name, currency: info.currency, owner: who }, same = findDeposit(n);
    const t = newTerm(same || {}, n), old = same && t.principal === undefined;
    await save('deposits/' + (same?.id || freshId('deposits', slug(`fd ${info.name} ${f.last4 || f.start || ''} ${f.principal}`))), same ? t : { ...t, bank: info.name || 'Bank', last4: f.last4 || '', owner: who, currency: info.currency });
    done.push(old ? `Older advice for deposit ${f.last4}, so nothing was changed` : `Deposit of ${money(f.principal, info.currency)}${f.maturity ? ', matures ' + show(f.maturity) : ''}${t.past ? ' (renewed, so the same entry was updated)' : again(same)}`);
  }
  if (done.length) {
    const point = info.to || info.due || info.deposits[0]?.start || '';
    const same = S.statements.find(s => s.kind === info.kind && sameCur(s, info) && (info.last4 && s.last4 === info.last4 && point ? s.point === point && (s.from || '') === (info.from || '') : s.file === mask(file) && (s.point || '') === point));
    const id = same?.id || freshId('statements', slug(`${info.name} ${info.last4} ${point} ${file}`).slice(0, 90)), fresh = freshEntries(txns, info, id), skipped = txns.length - fresh.length;
    // a second reading that found nothing never wipes entries read before
    await save('statements/' + id, { title: `${info.name} ${info.last4}`.trim() || file, file: mask(file), last4: info.last4, point, owner: who, kind: info.kind, currency: info.currency, from: info.from, to: info.to, added: same?.added || today(), ...(same?.txns?.length && !txns.length ? {} : { txns: fresh, partial, skipped }) });
    done.skipped = skipped; done.entries = fresh.length;
  }
  return done;
}

const pick = () => { $('#file').value = ''; $('#file').click(); };
$('#file').onchange = e => readFiles([...e.target.files]);
async function readFiles(files) {
  if (!files.length) return;
  const list = el('div', {}), close = el('button.go', { disabled: true, onclick: shut }, 'Reading…');
  sheet(files.length > 1 ? `Reading ${files.length} files` : 'Reading your file', list, el('div.act', {}, close));
  let busy = true, open = 0, saving = 0; // forms still waiting for Save, and forms being saved
  const settle = () => { close.disabled = busy || !!saving; close.textContent = busy ? 'Reading…' : saving ? 'Saving…' : open ? 'Close without saving' : 'Done'; close.className = open ? '' : 'go'; };
  const used = vault.all(); // saved passwords first, then any typed for this batch
  for (const file of files) {
    const st = el('p.m', { role: 'status' }, 'Opening'), line = el('div.file', {}, el('b', {}, file.name), st); list.append(line);
    const say = (m, c = 'm') => { st.textContent = m; st.className = c; };
    let doc = null, typed = null;
    const put = async info => {
      const { txns, partial } = await entries(doc || { text: '' }, info, say), done = await store(info, file.name, txns, partial);
      if (typed) await keep(groupOf(info), typed);
      say(done.length ? 'Saved. ' + done.join('. ') + (txns.length ? `. Entries saved: ${done.entries}.` + (done.skipped ? ` Already here from another statement: ${done.skipped}.` : '') : '.') + (info.left ? ' The first entry was left out, because the file does not show if it was money in or out.' : partial ? ' Some pages could not be read.' : '') : 'No bill, balance or deposit was found in this file, so nothing was saved.', done.length ? 'good' : 'm');
    };
    const check = info => {
      const f = checkForm(info, async x => { saving++; settle(); try { await put(x); f.remove(); open--; } finally { saving--; settle(); } });
      f.addEventListener('leave', () => { f.remove(); open--; settle(); say('Not saved'); });
      open++; settle(); line.append(f);
    };
    try {
      let skipped = false;
      for (const pw of [undefined, ...used]) { try { doc = await readAny(file, pw); break; } catch (e) { if (!(e instanceof Locked)) throw e; } }
      while (!doc && !skipped) {
        say('This file has a password.');
        const pw = await askPw(line);
        if (pw == null) { skipped = true; break; }
        try { doc = await readAny(file, pw); used.push(typed = pw); } catch (e) { if (!(e instanceof Locked)) throw e; say('That password did not open it.'); }
      }
      if (skipped) { say('Skipped'); continue; }
      doc.file = file.name; say('Reading the details');
      const info = await understand(doc);
      if (info.kind === 'bill' && info.total != null && info.total <= 0) say(info.total < 0 ? `This bill has ${money(-info.total, info.currency)} in credit, so there is nothing to pay. Nothing was saved.` : 'Nothing is left to pay on this bill. Nothing was saved.');
      else if (!info.sure) { say('Here is what the app read. Check it, then save.', 'look'); check(info); }
      else if (info.due && days(info.due) < 0 && !here(info)) { say('The due date has passed. Check it, then save.', 'look'); check(info); }
      else await put(info);
    } catch (e) {
      console.error(e?.code || e?.name || 'read failed'); say(why(e), 'late');
      if (['no_layout', 'no_key_photo'].includes(e?.code)) {
        const more = el('div.act', { style: 'margin-top:10px' }, el('button', { onclick: () => { more.remove(); say('Type the details in, then save.', 'look'); check({ kind: 'bill', name: '', owner: '', last4: '', currency: 'INR', property: '', deposits: [] }); } }, 'Type it in'),
          e.code === 'no_layout' && el('button', { onclick: guard(async () => { await queue(doc, file.name); if (typed) await keep(mask(file.name), typed); more.remove(); say('Left for the next daily check, which will try to read it.'); }) }, 'Leave it for the daily check'));
        line.append(more);
      }
    }
  }
  busy = false; settle();
}
function askPw(line) {
  return new Promise(ok => {
    const [i, see] = secret({ 'aria-label': 'Password for this file' });
    const f = el('form', { onsubmit: e => { e.preventDefault(); if (!i.value) return; f.remove(); ok(i.value); } }, i, el('div.act', { style: 'margin-top:8px' }, el('button.go', { type: 'submit' }, 'Open'), see, el('button', { type: 'button', onclick: () => { f.remove(); ok(null); } }, 'Skip')));
    line.append(f); i.focus();
    dlg.addEventListener('close', () => ok(null), { once: true });
  });
}

// ---------- saved statement passwords ----------
// Not a password field, so the browser does not offer to replace the member's app password with it.
function secret(a) {
  const i = el('input.dots', { type: 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', ...a });
  const see = el('button', { type: 'button', onclick: () => { see.textContent = i.classList.toggle('dots') ? 'Show' : 'Hide'; } }, 'Show');
  return [i, see];
}
const waiting = {}; // typed before this device could save them
async function keep(group, pw) {
  if (vault.get(group) === pw) return;
  if (vault.ready) await vault.change({ [group]: pw }); else waiting[group] = pw;
}
const groupOf = info => [...S.bills, ...S.deposits].find(x => x.group && x.last4 && x.last4 === info.last4)?.group
  || `${info.name.split(' ')[0] || 'Other'} ${{ card: 'cards', deposit: 'deposits' }[info.kind] || 'statements'}${info.owner ? ', ' + info.owner.toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase()) : ''}`;
const groupsKnown = () => [...new Set([...S.bills, ...S.deposits, ...S.proposals].map(x => x.lock?.group || x.group).filter(Boolean).concat(vault.names()))].sort();
function passwordsAsk() {
  const n = groupsKnown().filter(g => !vault.get(g)).length;
  if (!n || locked().length) return null;
  return el('div.ask', {}, el('div', {}, el('b', {}, 'Save your statement passwords'), el('p.m', {}, 'Type each one once. New statements then open by themselves.')),
    el('button.go', { onclick: passwordsForm }, 'Save passwords'));
}
const appPassword = () => el('label', {}, 'Your app password', el('input', { type: 'password', id: 'f-app', autocomplete: 'current-password', required: true }), el('span.m', { style: 'font-weight:400' }, 'The one you sign in with. It locks the passwords below, and is asked once on this device.'));
// Checks the app password, then opens or starts the saved list. False when it is not the right one.
async function openVault(err) {
  try { const pw = $('#f-app').value; await Store.samePassword(pw); await vault.unlock(pw); }
  catch (e) { err.textContent = e?.code === 'invalid_credentials' ? 'That is not your app password.' : 'That did not work. Check your connection and try again.'; return false; }
  const w = { ...waiting }; if (Object.keys(w).length) await vault.change(w);
  for (const k of Object.keys(w)) delete waiting[k];
  return true;
}
function passwordsForm() {
  const err = el('p.late', { role: 'alert' }), go = el('button.go', { type: 'submit' }, 'Save');
  const rows = groupsKnown().map((g, n) => {
    const [i, see] = secret({ id: 'sp-' + n, placeholder: vault.get(g) || waiting[g] ? 'Saved. Type here to change it' : '' });
    return { g, i, node: [el('label', { for: 'sp-' + n }, g), el('div.pw', {}, i, vault.get(g) ? el('button', { type: 'button', onclick: guard(async () => { await vault.change({ [g]: null }); toast('Password removed'); passwordsForm(); render(); }) }, 'Remove') : null, see)] };
  });
  sheet('Statement passwords', el('p', {}, 'New statements open with these when you open the app.'),
    el('form', { onsubmit: async e => {
      e.preventDefault(); err.textContent = ''; go.disabled = true;
      try {
        if (!vault.ready && !await openVault(err)) return;
        const typed = Object.fromEntries(rows.filter(r => r.i.value).map(r => [r.g, r.i.value]));
        if (Object.keys(typed).length) await vault.change(typed);
        shut(); render(); toast('Passwords saved'); openSaved();
      } catch (x) { console.error(x?.code || x?.name); err.textContent = 'That did not save. Check your connection and try again.'; } finally { go.disabled = false; }
    } }, !vault.ready && appPassword(), rows.length ? rows.flatMap(r => r.node) : el('p.m', {}, 'Passwords appear here after you open your first protected statement.'), err,
      el('div.act', {}, go, el('button', { type: 'button', onclick: shut }, 'Cancel'))),
    el('p.m', { style: 'margin-top:18px' }, 'They are locked on this device before they are stored, so nobody looking at the database can read them. If you forget your app password, you may have to type them again.'));
}

// ---------- unlocking statements that came by email ----------
// Opens one stored statement and fills in its record. Gives 'ok', or 'wait' when the daily check will read it.
async function openLocked(x, pw) {
  const doc = await readPdf(await Store.file(x.lock.path), pw), old = x.lock.path, path = (x.biller ? 'bills/' : x.change ? 'proposals/' : 'deposits/') + x.id, group = x.lock.group;
  let info;
  try {
    info = await understand(doc);
    // Nobody checks these, so a reading by labels counts only when it agrees with what the email said
    const f = info.deposits[0], fits = x.biller ? info.total != null && (info.last4 && x.last4 ? info.last4.endsWith(x.last4) : info.due && info.due === x.due) : f && f.last4 === x.last4 && f.principal != null && f.maturityAmount != null;
    if (!info.sure && !fits) throw { code: 'no_layout' };
  } catch (e) {
    if (!['no_layout', 'receipt'].includes(e?.code)) throw e;
    await queue(doc, x.lock.file, path);
    await save(path, { group, lock: { ...x.lock, queued: true } });
    x.lock = null; Store.dropFile(old); return 'wait';
  }
  let twin; // the same bill or deposit may have been added another way since: fill that one in and drop this empty copy
  if (x.biller) {
    if (info.total == null) throw new Error('no amount');
    const due = info.due || x.due || null;
    twin = x.amount == null && info.due ? findBill({ ...x, amount: info.total, due }, x.id) : null;
    await save(twin ? 'bills/' + twin.id : path, { group, amount: info.total, minDue: info.min, currency: info.currency, due, dueEstimated: !info.due && !!x.dueEstimated, lock: null, ...(info.total <= 0 ? { status: 'paid' } : {}), ...(twin && !twin.emailUrl ? { emailUrl: x.emailUrl || null } : {}) });
  } else {
    const f = info.deposits.find(d => d.last4 === x.last4 && d.principal != null) || (info.deposits.length === 1 ? info.deposits[0] : null);
    if (f?.principal == null) throw new Error('no amount');
    const n = { ...f, last4: x.last4 || f.last4, booked: f.start, bank: x.bank, currency: info.currency, owner: x.owner };
    if (x.change) { // only the question is filled in; the deposit waits for the answer
      await save(path, { group, lock: null, currency: info.currency, last4: n.last4 || '', ...given({ principal: f.principal, rate: f.rate, booked: f.start, maturity: f.maturity, maturityAmount: f.maturityAmount, onMaturity: f.onMaturity }) });
      x.lock = null; Store.dropFile(old); return 'ok';
    }
    twin = x.principal == null ? findDeposit(n, x.id) : null;
    await save(twin ? 'deposits/' + twin.id : path, { group, currency: info.currency, ...newTerm(twin || (x.principal == null ? { ...x, booked: null, maturity: null } : x), n), ...(twin && !twin.emailUrl ? { emailUrl: x.emailUrl || null } : {}) });
  }
  if (twin) await Store.remove(path);
  x.lock = null; Store.dropFile(old); return 'ok';
}
// New statements open by themselves with the saved passwords. Each is tried once until a password is added or changed.
const tried = new Set(); let opening = false;
async function openSaved() {
  if (opening || !vault.names().length) return;
  opening = true; let done = 0;
  try {
    for (const x of locked()) {
      const pws = [...new Set([vault.get(x.lock.group), ...vault.all()].filter(Boolean))], mark = x.id + pws.join('\n');
      if (tried.has(mark) || dlg.open) continue;
      tried.add(mark);
      const group = x.lock.group;
      for (const pw of pws) try { await openLocked(x, pw); done++; await keep(group, pw); break; } catch (e) { if (e instanceof Locked) continue; console.error(e?.code || e?.message); break; }
    }
  } finally { opening = false; }
  if (done) toast(`${done} new ${done === 1 ? 'statement' : 'statements'} opened with your saved passwords`);
}
function unlockForm(group) {
  const groups = {}; for (const x of locked()) (groups[x.lock.group] ||= []).push(x);
  const names = Object.keys(groups).sort((a, b) => (b === group) - (a === group));
  if (!names.length) { shut(); toast('Everything is unlocked'); return; }
  const err = el('p.late', { role: 'alert' }), app = !vault.ready && el('div', {}, appPassword(), err);
  sheet('Unlock documents', el('p.m', {}, 'Type each password once. It is saved, locked, and used again for new statements.'), app,
    names.map((g, n) => {
      const xs = groups[g], st = el('p.m', { role: 'status' }), [i, see] = secret({ id: 'pw-' + n }), btn = el('button.go', { type: 'submit' }, 'Unlock');
      return el('form', { style: 'padding:14px 0;border-top:1px solid var(--line)', onsubmit: async e => {
        e.preventDefault(); const pw = i.value; if (!pw) return; btn.disabled = true; err.textContent = '';
        if (!vault.ready && $('#f-app')?.value) { if (await openVault(err)) app.remove(); else { btn.disabled = false; return; } }
        let ok = 0, bad = 0, wrong = 0, wait = 0, lastErr = '';
        for (const [k, x] of xs.entries()) {
          if (!x.lock) continue;
          st.textContent = `Reading ${k + 1} of ${xs.length}`;
          try { if (await openLocked(x, pw) === 'ok') ok++; else wait++; } catch (err) {
            if (err instanceof Locked) { wrong++; if (!ok && !wait) break; continue; }
            bad++; lastErr = err?.code || ''; console.error(lastErr || err?.message);
            if (['rate_limited', 'no_credit', 'bad_key', 'offline', 'not_allowed'].includes(lastErr)) break;
          }
        }
        if (ok + wait) await keep(g, pw).catch(e => { console.error(e?.code || e?.name); waiting[g] = pw; });
        btn.disabled = false;
        st.textContent = wrong && !ok && !wait ? 'That password did not open it. Check it and try again.' : `${ok + wait} of ${xs.length} unlocked.` + (vault.get(g) === pw ? ' Password saved.' : '') + (wait ? ' The details will be filled in at the next daily check.' : '') + (wrong ? ` ${wrong} use a different password.` : '') + (bad ? ' ' + why({ code: lastErr }) : '');
        if (ok + wait === xs.length) { i.disabled = btn.disabled = true; i.value = ''; }
      } }, el('b', {}, g), xs.length > 1 ? ` (${xs.length} documents)` : '', el('p.m', {}, xs[0].lock.hint || 'The password you normally use for this file.'),
        el('label', { for: 'pw-' + n }, 'Password'), el('div.pw', {}, i, see, btn), st);
    }), el('div.act', {}, el('button', { onclick: shut }, 'Close')));
}

// ---------- start ----------
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { history.replaceState(null, '', '#' + b.dataset.tab); go(b.dataset.tab); });
addEventListener('hashchange', () => go(location.hash.slice(1)));
$('#add').onclick = addMenu;
addEventListener('visibilitychange', () => { if (!document.hidden && S.bills) Store.load().catch(() => {}); });
let recovering = false;
function authForm(title, fields, button, onsubmit, links, msg) {
  document.body.classList.add('out');
  const err = el('p.late', { role: 'alert' }, msg || ''), go = el('button.go', { type: 'submit' }, button);
  $('#main').replaceChildren(el('h1', {}, title), el('form', { style: 'max-width:380px', onsubmit: async e => {
    e.preventDefault(); go.disabled = true; err.textContent = '';
    try { await onsubmit($('#s-mail')?.value.trim(), $('#s-pw')?.value); }
    catch (x) {
      console.error(x?.code || x?.message);
      err.textContent = { invalid_credentials: 'That email and password do not match.', email_not_confirmed: 'Open the email we sent you and tap the link first.', weak_password: 'Choose a longer password.', same_password: 'That is already your password.',
        over_email_send_rate_limit: 'Too many emails were sent. Try again in an hour.', email_address_not_authorized: 'We cannot send email to this address. Ask the person who set up the app to add you.' }[x?.code] || 'That did not work. Check your connection and try again.';
      go.disabled = false;
    }
  } }, fields.includes('mail') && el('label', {}, 'Email', el('input', { id: 's-mail', type: 'email', autocomplete: 'username', required: true })),
    fields.includes('pw') && el('label', {}, 'Password', el('input', { id: 's-pw', type: 'password', autocomplete: 'current-password', required: true })),
    fields.includes('new') && el('label', {}, 'New password, at least 9 characters', el('input', { id: 's-pw', type: 'password', autocomplete: 'new-password', minlength: 9, required: true })),
    err, el('div.act', {}, go, links)));
}
const link = (t, f) => el('button.t', { type: 'button', onclick: f }, t);
const signIn = msg => authForm('Sign in', ['mail', 'pw'], 'Sign in', async (m, p) => { await Store.signIn(m, p); await start(p); }, [link('First time here', signUp), link('Forgot password', forgot)], msg);
const sent = text => $('#main').replaceChildren(el('h1', {}, 'Check your email'), el('p', {}, text), el('div.act', {}, el('button.go', { onclick: () => signIn() }, 'Go to sign in')));
const signUp = () => authForm('Choose your password', ['mail', 'new'], 'Continue', async (m, p) => { await Store.signUp(m, p); sent('Tap the link in the email we just sent you. Then sign in here with the password you chose.'); }, [link('Back', () => signIn())]);
const forgot = () => authForm('Reset your password', ['mail'], 'Email me a link', async m => { await Store.forgot(m); sent('Tap the link in the email to choose a new password.'); }, [link('Back', () => signIn())]);
const newPassword = () => authForm('Choose a new password', ['new'], 'Save password', async (m, p) => { await Store.setPassword(p); recovering = false; await start(p); toast('Password saved'); }, []);
Store.onRecovery(() => { recovering = true; newPassword(); });
async function start(password) {
  const signed = await Store.signedIn();
  if (recovering) return;
  if (!signed) return signIn();
  try {
    if (!await Store.isMember()) { await Store.signOut(); return signIn('This account is not on the family list.'); }
    document.body.classList.remove('out');
    S.tab = views[location.hash.slice(1)] ? location.hash.slice(1) : 'home';
    // Saved statement passwords must never stop the app from opening.
    try { if (password) { if (await vault.unlock(password)) toast('Your app password changed, so please save your statement passwords again.'); } else await vault.resume(); } catch (e) { console.error('saved passwords', e?.code || e?.name); }
    Store.onChange = d => { Object.assign(S, d); render(); openSaved(); };
    await Store.load();
  } catch (e) {
    console.error(e?.code || e?.message);
    $('#main').replaceChildren(el('h1', {}, 'Your data did not load'), el('p', {}, 'Check your connection, then try again.'), el('button.go', { onclick: () => location.reload() }, 'Try again'));
  }
}

// Browsers keep old copies of the page for a while, so ask the site for its version and refresh when it is newer.
// To release a change, raise the number here, in index.html and in version.txt.
const VERSION = '22';
async function checkVersion() {
  try {
    const now = (await (await fetch('version.txt', { cache: 'no-store' })).text()).trim();
    if (!/^\d+$/.test(now) || now === VERSION || sessionStorage.getItem('fm-updated') === now) return;
    if (dlg.open || [...document.querySelectorAll('main input')].some(i => i.value)) return; // never lose what someone is typing
    sessionStorage.setItem('fm-updated', now);
    await fetch(location.pathname, { cache: 'reload' });
    location.reload();
  } catch { /* offline: carry on with this copy */ }
}
checkVersion();
addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
start();
}
