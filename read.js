// Reads documents right here in the browser, at no cost and without sending them anywhere.
// known(): layouts seen before, where the figures are checked against each other. These are saved at once.
// guess(): anything else, read by its labels. The person checks these before they are saved.
const Reader = (() => {
const pad = n => String(n).padStart(2, '0');
const n = s => { const m = /[\d,]*\.?\d+/.exec(s || ''); if (!m) return null; const v = parseFloat(m[0].replace(/,/g, '')); return /^\s*[^\d]*[-(]|\bcr\b/i.test(s) ? -v : v; };
const same = (a, b) => a != null && b != null && Math.abs(a - b) < 0.011;
const MON = 'janfebmaraprmayjunjulaugsepoctnovdec';
const real = (y, m, d) => { const t = new Date(y, m - 1, d); return m >= 1 && t.getMonth() === m - 1 && t.getDate() === d && y > 1999 && y < 2100 ? `${y}-${pad(m)}-${pad(d)}` : null; };
const DATE = /\b(?:(\d{4})-(\d\d)-(\d\d)|(\d{1,2})(?:st|nd|rd|th)?[ \/.-]{1,2}([A-Za-z]{3})[a-z]*[ ,\/.'-]{1,3}(\d{4}|\d\d)|([A-Za-z]{3})[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})|(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d\d))\b/g;
// Day first, except where only month first makes sense. In Canada both are used, so an unclear one is left out.
function dates(s, unclear) {
  const out = [];
  for (const m of (s || '').matchAll(DATE)) {
    const y = v => +v < 100 ? 2000 + +v : +v, mon = v => { const i = MON.indexOf(v.toLowerCase()); return i >= 0 && i % 3 === 0 ? i / 3 + 1 : 0; };
    const v = m[1] ? real(+m[1], +m[2], +m[3]) : m[4] ? real(y(m[6]), mon(m[5]), +m[4]) : m[7] ? real(+m[9], mon(m[7]), +m[8])
      : unclear && +m[10] <= 12 && +m[11] <= 12 && m[10] !== m[11] ? null : real(y(m[12]), +m[11], +m[10]) || real(y(m[12]), +m[10], +m[11]);
    if (v) out.push(v);
  }
  return out;
}
const day = s => dates(s)[0] || null;
const tidy = t => t.replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u00a0\u2000-\u200b]/g, ' ');
const none = { kind: 'other', name: '', owner: '', last4: '', currency: 'INR', from: null, to: null, total: null, min: null, due: null, balance: null, property: '', deposits: [] };
const titled = t => /(?:^|\n)\s*(?:MRS?|MS|Mrs?|Ms)\.? +([A-Za-z][A-Za-z .]+?) *(?:\n|  )/.exec(t)?.[1] || '';

// HDFC NetBanking list of all deposits. Each row is read on its own, because a page break can cut one in half,
// with the page footer in the middle and the two years after it. `whole` means the rows add up to the printed total.
function fdList(t) {
  if (!/Maturity\s+Amount[\s\S]{0,200}Deposit\s+Start Date/.test(t)) return null;
  const flat = t.replace(/\n(?:Name|Customer Name): [\s\S]*?Fixed Deposit Summary/g, '\n').replace(/\s*\n\s*/g, '  ');
  const sum = /Total\s+INR\s+([\d,.]+)\s+([\d,.]+)/.exec(flat), rows = flat.slice(0, sum?.index).split(/(?=\b\d{1,3}  X{4,}\d{4}\b)/).slice(1), deposits = [];
  for (const r of rows) {
    const m = /X{4,}(\d{4})\s+([\s\S]*?)\bINR\s+([\d,.]+)\s+([\d,.]+)([\s\S]*)/.exec(r); if (!m) continue;
    const end = m[5], dm = [...end.matchAll(/\b(\d{1,2} [A-Z][a-z]{2})\b/g)], years = end.match(/\b20\d\d\b/g) || [], rate = /(?<![\d.])(\d{1,2}\.\d{1,2})(?![\d.])/.exec(end);
    if (dm.length < 2 || years.length < 2 || !rate) continue;
    const who = /([A-Za-z&. ]+?)\s*\(/.exec(m[2].split('  ').slice(1).join('  ') || m[2])?.[1]?.trim() || '';
    deposits.push({ last4: m[1], owner: who, principal: n(m[3]), maturityAmount: n(m[4]), maturity: day(`${dm[0][1]} ${years[0]}`), rate: n(rate[1]), start: day(`${dm[1][1]} ${years[1]}`) });
  }
  if (!deposits.length) return null;
  const add = k => Math.round(deposits.reduce((x, d) => x + d[k], 0) * 100) / 100, whole = !!sum && deposits.length === rows.length && same(add('principal'), n(sum[1])) && same(add('maturityAmount'), n(sum[2])) && deposits.every(d => d.start && d.maturity);
  return { whole, info: { ...none, kind: 'deposit', name: 'HDFC', owner: deposits[0].owner, deposits, ...(whole ? {} : { short: { read: deposits.length, rows: rows.length, sum: add('principal'), total: sum ? n(sum[1]) : null } }) } };
}

// ICICI Bank "Deposit accounts" for companies: it has the holder, but no dates and no interest rate.
function iciciCompany(t) {
  const flat = t.replace(/\s+/g, ' ');
  if (!/DEPOSIT ACCOUNTS/.test(flat) || !/Account Number\/Name Status Currency Deposit Amount Maturity Amount Ledger Balance/i.test(flat)) return null;
  const all = (flat.match(/X{4,}\d{4}/g) || []).length;
  const rows = [...flat.matchAll(/X{4,}(\d{4}) ((?:(?!X{4,}\d{4}).)+?) [A-Z] ([A-Z]{3}) \3 ([\d,.]+) \3 ([\d,.]+) \3 [\d,.]+/g)];
  if (!rows.length) return null;
  const deposits = rows.map(m => ({ last4: m[1], owner: m[2].trim(), principal: n(m[4]), maturityAmount: n(m[5]), maturity: null, rate: null, start: null }));
  return { info: { ...none, kind: 'deposit', name: 'ICICI', owner: deposits[0].owner, currency: rows[0][3], last4: deposits[0].last4, deposits, lacks: 'the dates or the interest rate', ...(all > rows.length ? { short: { read: rows.length, rows: all, sum: 0, total: null } } : {}) } };
}

// ICICI Bank "FD account summary". It names the bank only in a picture, and shows neither the holder nor the start date.
// Its "Balance" already has some interest in it, so it is not the amount that was deposited.
function iciciList(t) {
  const flat = t.replace(/\s+/g, ' ');
  if (!/FD ACCOUNT SUMMARY/i.test(flat) || !/Accrued Interest/i.test(flat) || !/Auto Renewal/i.test(flat)) return null;
  const rows = [...flat.matchAll(/X{4,}(\d{4}) ([\d,.]+) ([\d,.]+) [\d,.]+ ([A-Z]{3}) ([A-Z][a-z]{2} \d{1,2}, \d{4}) (\d{1,2}(?:\.\d+)?) ?% .*?\b([YN])\b/g)], all = (flat.match(/X{4,}\d{4}/g) || []).length;
  if (!rows.length) return null;
  const deposits = rows.map(m => ({ last4: m[1], principal: null, maturityAmount: n(m[3]), maturity: day(m[5]), rate: n(m[6]), start: null, onMaturity: m[7] === 'Y' ? 'Renews by itself' : null }));
  return { info: { ...none, kind: 'deposit', name: 'ICICI', currency: rows[0][4], last4: deposits[0].last4, deposits, lacks: 'the name, the start date or the amount first deposited. Its balance already includes some interest', ...(all > rows.length ? { short: { read: rows.length, rows: all, sum: 0, total: null } } : {}) } };
}

function known(t) {
  let m;
  if (/DEPOSIT CONFIRMATION\/ ?RENEWAL ADVICE/.test(t) && /hdfc/i.test(t)) {
    const rows = [...t.matchAll(/([\d,]+\.\d\d)\s+(\d\d \w{3} \d{4})\s+[^\n]+?\s+([\d.]+)\s+(\d\d \w{3} \d{4})\s+([\d,]+\.\d\d)/g)];
    const last4 = /XXXX(\d{4})/.exec(t)?.[1];
    if (rows.length !== 1 || !last4) return null;
    m = rows[0];
    return { ...none, kind: 'deposit', name: 'HDFC', last4, owner: /\b(?:MRS?|MS)\.? ([A-Z ]+?)(?: [SDWC]\/O [^\n]*)?\n/.exec(t)?.[1] || '',
      deposits: [{ last4, principal: n(m[1]), rate: n(m[3]), start: day(m[2]), maturity: day(m[4]), maturityAmount: n(m[5]), onMaturity: /RENEW PRINCIPAL AND INTEREST/.test(t) ? 'Renews with interest' : /RENEW PRINCIPAL/.test(t) ? 'Renews without interest' : null }] };
  }
  if ((m = /TOTAL AMOUNT DUE\s+[^\d\n-]*(-?)\s*([\d,]+\.\d\d)\s+MINIMUM DUE\s+[^\d\n]*([\d,]+\.\d\d)\s+DUE DATE\s+(\d\d \w{3},? \d{4})/.exec(t)) && /HDFC Bank Credit Cards/.test(t)) {
    const last4 = /\b\d{6,8}X{4,6}(\d{4})\b/.exec(t)?.[1], span = /(\d\d \w{3}, \d{4}) - (\d\d \w{3}, \d{4})/.exec(t);
    if (!last4) return null;
    return { ...none, kind: 'card', name: 'HDFC ' + (/^(.{2,30}) Credit Card Statement$/m.exec(t)?.[1] || 'card'), owner: /GSTIN: \w+\n([A-Z ]+)\n/.exec(t)?.[1] || '', last4, total: n(m[2]) * (m[1] ? -1 : 1), min: n(m[3]), due: day(m[4]), from: day(span?.[1]), to: day(span?.[2]) };
  }
  if (/www\.hsbc\.co\.in/.test(t) && (m = /(\d\d [A-Z]{3} \d{4})\s+([\d,]+\.\d\d)\s+(\d\d [A-Z]{3} \d{4}) To (\d\d [A-Z]{3} \d{4})\s+([\d,]+\.\d\d)/.exec(t))) {
    const last4 = /\d\dxx xxxx xxxx (\d{4})/.exec(t)?.[1], net = /NET OUTSTANDING BALANCE\s+([\d,]+\.\d\d)(?!-)/.exec(t)?.[1];
    if (!last4 || n(net) !== n(m[5])) return null; // the two totals must agree
    return { ...none, kind: 'card', name: 'HSBC card', owner: /\b(?:MRS?|MS)\.? ([A-Z ]+)\n/.exec(t)?.[1] || '', last4, total: n(m[5]), min: n(m[2]), due: day(m[1]), from: day(m[3]), to: day(m[4]) };
  }
  const list = fdList(t);
  if (list?.whole) return list.info;
  if (/Emirates Central Cooling/.test(t)) {
    const total = n(/Total Due \(AED\)\s+(-?[\d,.]+)/.exec(t)?.[1]), now = n(/Current Due \(AED\)\*?\s+(-?[\d,.]+)/.exec(t)?.[1]), over = n(/Over Due \(AED\)\*?\s+(-?[\d,.]+)/.exec(t)?.[1]);
    const due = day(/Due\s+Date\s+(\S+)/.exec(t)?.[1]);
    if (!due || !same(total, now + over)) return null;
    return { ...none, kind: 'bill', name: 'Empower cooling', currency: 'AED', total, due, property: /\n([^\n]+)\nPremise RT/.exec(t)?.[1] || '' };
  }
  if (/Dubai Electricity & Water Authority/.test(t)) {
    const at = l => n(new RegExp(l + '\\s+(-?[\\d,.]+)').exec(t)?.[1]), total = at('Total Due \\(incl\\. VAT\\)'), due = day(/(\S+)\s+Due before/.exec(t)?.[1]);
    if (!due || !same(total, at('Current month total:') + at('Previous bill balance:') + at('Adjustments:') - Math.abs(at('Payments received')))) return null;
    return { ...none, kind: 'bill', name: 'DEWA electricity and water', currency: 'AED', total, due, property: /\n([A-Z]?-?\d{2,5})\n/.exec(t)?.[1] || '' };
  }
  if (/SERVICE CHARGE/.test(t) && /Management Company/.test(t) && /TOTAL DUE/.test(t)) {
    const total = n(/TOTAL DUE[\s\S]{0,120}?AED\s+(\(?-?[\d,.]+)/.exec(t)?.[1]), bill = n(/Total\s+\(Incl\.VAT\)[^\n]*?:\s+(\(?-?[\d,.]+)/.exec(t)?.[1]), before = n(/Previous Balance[^\n]*?:\s+(\(?-?[\d,.]+)/.exec(t)?.[1]);
    const due = day(/DUE DATE\s*:\s*(\S+)/.exec(t)?.[1]), span = dates(/PERIOD\s*:\s*([^\n]+)/.exec(t)?.[1]), mon = d => MON.slice(d.slice(5, 7) * 3 - 3, d.slice(5, 7) * 3).replace(/^./, c => c.toUpperCase());
    if (!due || !same(total, bill + before)) return null;
    return { ...none, kind: 'bill', name: 'Service charge' + (span.length > 1 ? `, ${mon(span[0])} to ${mon(span[1])}` : ''), currency: 'AED', total, due,
      property: [/Building Name\s+([^\/\n]+?)\s*(?:\/|\n)/.exec(t)?.[1], /Property Number\s+(\w+)/.exec(t)?.[1]].filter(Boolean).join(' ') };
  }
  if (/airtel/i.test(t) && (m = /Total Amount Payable:\s+Due Date:\s+`?\s*(-?[\d,.]+)\s+(\d{1,2} \w{3} \d{4})/.exec(t))) {
    if (!same(n(m[1]), n(/TOTAL Payable Amount\s+`?\s*(-?[\d,.]+)/.exec(t)?.[1]))) return null;
    return { ...none, kind: 'bill', name: /Wi-?Fi/i.test(t) ? 'Airtel Wi-Fi' : 'Airtel mobile', total: n(m[1]), due: day(m[2]), owner: titled(t), last4: /Account No\s+X*(\d{4})\b/.exec(t)?.[1] || '' };
  }
  // A bank statement where every balance follows from the one before it
  const b = bank(t);
  return b?.sure ? b : null;
}

const NAMES = [[/emirates integrated telecom|\bdu\.ae\b/i, 'du internet', 'AED'], [/etisalat|\be& uae/i, 'Etisalat', 'AED'], [/enmax/i, 'Easymax (ENMAX) energy', 'CAD'], [/\bfido\b/i, 'Fido mobile', 'CAD'], [/\bshaw\b/i, 'Shaw internet', 'CAD'], [/\brogers\b/i, 'Rogers', 'CAD'],
  [/\btelus\b/i, 'Telus', 'CAD'], [/\batco\b/i, 'ATCO', 'CAD'], [/city of calgary|property tax/i, 'Calgary property tax', 'CAD'], [/allstate/i, 'Allstate', 'CAD'], [/calgary board of education/i, 'CBE school fees', 'CAD'], [/punjab state power|pspcl/i, 'PSPCL electricity', 'INR'], [/\bjio\b/i, 'Jio', 'INR']];
const BANKS = [[/hdfc/i, 'HDFC'], [/icici/i, 'ICICI'], [/indusind/i, 'IndusInd'], [/\baxis\b/i, 'Axis'], [/hsbc/i, 'HSBC'], [/state bank of india|\bsbi\b/i, 'SBI'], [/kotak/i, 'Kotak'], [/punjab national/i, 'PNB'], [/idfc/i, 'IDFC'], [/yes bank/i, 'Yes'], [/emirates nbd/i, 'Emirates NBD', 'AED'],
  [/mashreq/i, 'Mashreq', 'AED'], [/\badcb\b/i, 'ADCB', 'AED'], [/pc financial|president's choice/i, 'PC Mastercard', 'CAD'], [/toronto-dominion|td canada|\btd\b (?:visa|bank)/i, 'TD', 'CAD'], [/\bcibc\b/i, 'CIBC', 'CAD'], [/royal bank of canada|\brbc\b/i, 'RBC', 'CAD'], [/scotiabank/i, 'Scotiabank', 'CAD']];
// The bank is the one named first, since payments further down name others
const bankOf = (t, file) => BANKS.map(b => ({ b, at: b[0].test(file || '') ? -1 : t.search(b[0]) })).filter(x => x.at >= -1 && (x.at >= 0 || x.b[0].test(file || ''))).sort((a, b) => a.at - b.at)[0]?.b;
function money(t, known) {
  if (known) return known;
  const c = r => (t.match(r) || []).length;
  return [['INR', c(/₹|\bINR\b|\bRs\.?\b|\bIndia\b|\bIFSC\b/g)], ['AED', c(/\bAED\b|dirham|\bDubai\b/gi)], ['CAD', c(/\bCAD\b|\bCanada\b|\bGST #|\b(?:AB|BC|ON) [A-Z]\d[A-Z]|- AB\b/g)], ['USD', c(/\bUSD\b/g)]].sort((a, b) => b[1] - a[1])[0][0];
}
const AMT = /(?:₹|`|\$|\b(?:AED|INR|CAD|USD|Rs\.?))?\s*[-(]?\s*(?:₹|`|\$)?\s*(?:\d[\d,]*\.\d{1,2}|\.\d\d|\d{1,3}(?:,\d{2,3})+|\d+)(?![\d%])\)?(?:\s*(?:Cr|Dr)\b)?/gi;
const amounts = (s, loose) => (s.replace(DATE, ' ').match(AMT) || []).filter(x => loose || /[.,`₹$]|AED|INR|CAD|USD|Rs/i.test(x)).map(n);
// Finds the figure that belongs to a label: beside it, or in the same place in the row below a row of headings
const HEADS = /minimum[^\n]{0,20}?due|total[^\n]{0,20}?due|amount payable|amount due|new balance|credit limit|available[^\n]{0,20}?limit/gi;
function beside(t, labels, pick) {
  const lines = t.split('\n');
  for (const l of labels) for (let i = 0; i < lines.length; i++) {
    const m = l.exec(lines[i]); if (!m) continue;
    const right = lines[i].slice(m.index + m[0].length), left = lines[i].slice(0, m.index);
    const near = pick(right.split(/  +(?=[A-Za-z][a-z]{2,})/).slice(0, 2).join('  '), true); if (near.length) return near[0];
    const before = (left.match(HEADS) || []).length;
    for (let k = 1; k <= 3 && i + k < lines.length; k++) { const v = pick(lines[i + k], true); if (v.length) return v[Math.min(before, v.length - 1)]; if (/[a-z]{4,}/i.test(lines[i + k]) && k > 1) break; }
    const back = pick(left, false); if (back.length) return back[back.length - 1];
  }
  return null;
}
// A deposit advice is recognised by its sums: amount, rate and dates have to give the maturity amount
function solve(flat) {
  const A = [...new Set(amounts(flat))].filter(v => v >= 1000).slice(0, 40), D = [...new Set(dates(flat))].sort().slice(0, 14);
  const R = [...new Set([...flat.matchAll(/(?<![\d.,])(\d{1,2}(?:\.\d{1,4})?)(?![\d,]|\.\d)/g)].map(m => +m[1]))].filter(r => r >= 2 && r <= 12).slice(0, 40);
  let best = null;
  for (const s of D) for (const e of D) { const y = (new Date(e) - new Date(s)) / 31557600000; if (y < 0.018 || y > 11) continue;
    for (const p of A) for (const q of A) { if (q <= p || q > p * 3) continue;
      for (const r of R) for (const v of [p * (1 + r / 400) ** (4 * y), p * (1 + r * y / 100)]) { const off = Math.abs(v - q) / (q - p); if (off < 0.015 && (!best || off < best.off)) best = { off, principal: p, maturityAmount: q, rate: r, start: s, maturity: e }; } } }
  if (best) delete best.off;
  return best;
}
function deposits(t) {
  if (!/deposit/i.test(t) || !/matur/i.test(t)) return null;
  const flat = t.replace(/\s*\n\s*/g, '  '), marks = [...flat.matchAll(/X{4,}(\d{4})\b/g)];
  // A list of deposits: work out each one from its own part of the list
  const list = new Map(); if (marks.length > 1) marks.forEach((m, i) => { const x = solve(flat.slice(m.index + m[0].length, Math.min(marks[i + 1]?.index ?? 1e9, m.index + 400))); if (x && !list.has(m[1])) list.set(m[1], { last4: m[1], ...x }); });
  if (list.size > 1) return [...list.values()];
  const last4 = /(?:deposit|account|a\/c|fd)[^\n]{0,40}?X{2,}(\d{4})\b/i.exec(t)?.[1] || marks[0]?.[1] || '', best = solve(flat);
  if (best) return [{ last4, ...best }];
  const principal = beside(t, [/deposit amount/i, /principal(?: amount)?/i, /amount of deposit/i], amounts), maturity = beside(t, [/maturity date/i, /date of maturity/i], dates);
  return principal == null || !maturity ? null : [{ last4, principal, rate: null, start: beside(t, [/(?:deposit|value|start|opening|effective) date/i, /date of (?:deposit|opening|issue)/i], dates), maturity, maturityAmount: beside(t, [/maturity (?:amount|value)/i], amounts) }];
}
function cells(line) { const out = []; let c = '', q = false; for (const x of line) { if (x === '"') q = !q; else if (x === ',' && !q) { out.push(c.trim()); c = ''; } else c += x; } out.push(c.trim()); return out; }
// Entries of a bank statement, each checked against the running balance
function entries(t) {
  const lines = t.split('\n'), at = lines.findIndex(l => /,/.test(l) && /date/i.test(l) && /balance/i.test(l) && !/  /.test(l)), rows = [];
  if (at >= 0) {
    const H = cells(lines[at]), col = r => H.findIndex(h => r.test(h)), iD = col(/date/i), iB = col(/balance/i), iT = col(/narration|description|particular|detail|remark|transaction(?! date)/i);
    for (const l of lines.slice(at + 1)) { const c = cells(l), d = day(c[iD]), b = n(c[iB]); if (d && b != null && c[iB]) rows.push({ d, t: (c[iT] || '').slice(0, 90), b, nums: c.map((x, i) => i === iB || i === iD || i === iT ? 0 : /withdraw|debit|\bdr\b/i.test(H[i] || '') ? -Math.abs(n(x)) : /deposit|credit|\bcr\b|amount/i.test(H[i] || '') ? n(x) : 0).filter(v => v), sign: /withdraw|debit|\bdr\b/i.test(H.join()) }); }
  } else for (const l of lines) {
    const m = /^\s*(?:\d{1,4}\s+)?(\d{1,2}[\/. -](?:\d{1,2}|[A-Za-z]{3})[\/. ,-]+\d{2,4})\b(.*)$/.exec(l), d = m && day(m[1]);
    const nums = m ? [...m[2].matchAll(/(?<![\d.])-?\d[\d,]*\.\d\d(?!\d)(?:\s*(?:Cr|Dr)\b)?/gi)] : [];
    if (d && nums.length >= 2) { const last = nums[nums.length - 1], v = Math.abs(n(last[0])); rows.push({ d, t: m[2].slice(0, nums[0].index).replace(DATE, ' ').replace(/\s+/g, ' ').trim().slice(0, 90), b: /dr\b|^-/i.test(last[0]) ? -v : v, nums: nums.slice(0, -1).map(x => Math.abs(n(x[0]))) }); }
    else if (rows.length && !d && l.trim() && !/\d\.\d\d/.test(l) && l.length < 60 && !/page|statement|balance|total/i.test(l) && rows[rows.length - 1].t.length < 60) rows[rows.length - 1].t += ' ' + l.trim();
  }
  if (rows.length < 2) return null;
  const down = rows[0].d > rows[rows.length - 1].d; if (down) rows.reverse(); // newest first
  let good = 0; const txns = rows.map((r, i) => {
    const step = i ? Math.round((r.b - rows[i - 1].b) * 100) / 100 : null, hit = r.nums.find(v => same(Math.abs(v), Math.abs(step)));
    if (i && hit != null) good++;
    return { d: r.d, t: r.t.replace(/\s+/g, ' ').slice(0, 90), a: i ? step : r.sign && r.nums.length === 1 ? r.nums[0] : null, nums: r.nums };
  });
  return { txns, closing: rows[rows.length - 1].b, opening: rows[0].b, from: rows[0].d, to: rows[rows.length - 1].d, checked: good === rows.length - 1, table: at >= 0 };
}
function bank(t, file) {
  if (/credit card|minimum (?:amount|payment)/i.test(t.slice(0, 4000))) return null;
  const e = entries(t), closing = beside(t, [/closing balance/i, /balance as (?:on|of|at)/i, /available balance/i], amounts), b = bankOf(t.slice(0, 2500), file), start = beside(t, [/opening balance/i], amounts);
  if (!e && (closing == null || !/statement|account/i.test(t))) return null;
  if (e) { // The first entry has no balance before it. Without an opening balance nobody can tell if it was in or out, so it is left out.
    const f = e.txns[0], step = start != null ? Math.round((e.opening - start) * 100) / 100 : null;
    if (f.a == null && step != null && f.nums.some(x => same(Math.abs(x), Math.abs(step)))) f.a = step;
    if (f.a == null) { e.txns.shift(); e.left = true; }
    for (const x of e.txns) delete x.nums;
  }
  const span = dates(/(?:period|from|statement)[^\n]{0,40}?(\d[^\n]{5,60})/i.exec(t)?.[1]);
  const last4 = /(?:account|a\/c)[^\n]{0,40}?X{2,}(\d{4})\b/i.exec(t)?.[1] || /X{4,}(\d{4})\b/.exec(t)?.[1] || '';
  const info = { ...none, kind: 'bank', name: b ? b[1] + ' Bank' : '', currency: money(t.slice(0, 6000), b?.[2]), last4, owner: titled(t.slice(0, 3000)), balance: e ? e.closing : closing, from: span.length > 1 ? span[0] : e?.from || null, to: span.length > 1 ? span[1] : e?.to || dates(t)[0] || null, txns: e ? e.txns : [], left: !!e?.left };
  // Sure when every balance follows from the last, and the closing balance is printed a second time (or the file is a table)
  const seen = e ? amounts(t).filter(v => same(Math.abs(v), Math.abs(e.closing))).length : 0;
  info.sure = !!(e?.checked && !e.left && e.txns.length > 2 && b && last4 && (seen > 1 || e.table));
  return info;
}
// Reads by labels when the layout is new. Null when nothing useful was found.
function guess(text, file = '') {
  const t = tidy(text), all = fdList(t) || iciciList(t) || iciciCompany(t); if (all) return all.info;
  const top = t.slice(0, 12000), fd = deposits(top), b = bankOf(top, file);
  if (fd) return { ...none, kind: 'deposit', name: b?.[1] || '', currency: money(top, b?.[2]), owner: titled(top), last4: fd[0].last4, deposits: fd };
  const who = NAMES.find(x => x[0].test(file) || x[0].test(top)), cur = money(top, who?.[2] || b?.[2]), D = s => dates(s, cur === 'CAD');
  const min = beside(top, [/minimum (?:amount |payment )?due/i, /minimum payment/i, /min(?:\.|imum)? (?:amt|amount)/i], amounts);
  const total = beside(top, [/total (?:amount|payment) due/i, /total (?:amount )?payable/i, /total due/i, /(?:new|statement|outstanding) balance/i, /amount (?:due|payable)/i, /(?:balance due|please pay|net payable)/i], amounts);
  const due = beside(top, [/(?:payment )?due (?:date|by|on|before)/i, /(?:pay(?:able)?|payment) (?:by|before|on or before)/i, /last date/i], D), card = min != null || /credit card|mastercard|\bvisa\b/i.test(top.slice(0, 3000));
  if (!card || (total == null && !due)) { const a = bank(t, file); if (a) return a; }
  if (total == null && !due) return null;
  const last4 = card ? /(?:card|number|ending)[^\n]{0,40}?(?:X|\*|•){2,}[ -]?(\d{4})\b/i.exec(top)?.[1] || /(?:X|\*){2,}[ -]?(\d{4})\b/.exec(top)?.[1] || '' : '';
  return { ...none, kind: card ? 'card' : 'bill', name: card ? b?.[1] || '' : who?.[1] || '', currency: cur, total, min: card ? min : null, due, last4, owner: titled(top) };
}
// A receipt says something was paid, so it is not a bill to pay
const receipt = t => /\breceipt\b/i.test(t.slice(0, 1500)) && !/(?:amount|total|balance) (?:due|payable)/i.test(t);
return { known: t => known(tidy(t)), guess, receipt };
})();
if (typeof module !== 'undefined') module.exports = Reader;
