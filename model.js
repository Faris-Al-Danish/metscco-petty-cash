/* Metscco Petty Cash - demo domain model (browser + node). Money is integer halalas (1 SAR = 100).
   All rules live here, not in the UI: every mutation re-checks the actor's permission.
   In production the same rules are enforced by FastAPI + PostgreSQL; this file is the executable spec. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.M = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const M = {};
  let S = null;
  let clock = () => new Date();
  M.setClock = f => { clock = f; };
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const hm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
  const addDays = (d, n) => { const x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; };
  const dayDiff = (a, b) => Math.round((Date.parse(a.slice(0, 10) + 'T00:00:00Z') - Date.parse(b.slice(0, 10) + 'T00:00:00Z')) / 86400000);
  const shiftStamp = (s, hours) => { const d = new Date(s.replace(' ', 'T') + ':00'); d.setMinutes(d.getMinutes() + Math.round(hours * 60)); return ymd(d) + ' ' + hm(d); };
  M.today = () => ymd(clock());
  M.nowStamp = () => { const d = clock(); return ymd(d) + ' ' + hm(d); };
  M.dayDiff = dayDiff; M.addDays = (s, n) => ymd(addDays(new Date(s + 'T12:00:00'), n));
  const err = (code, message, extra) => Object.assign({ ok: false, code, message }, extra || {});
  const ok = o => Object.assign({ ok: true }, o || {});

  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  // ---- SHA-256 (sync) for the demo login. Production uses Argon2id on the server. ----
  const K256 = [], H0 = [];
  (function () { for (let c = 2, n = 0; n < 64; c++) { let p = true; for (let d = 2; d * d <= c; d++) if (c % d === 0) { p = false; break; } if (p) { if (n < 8) H0[n] = (Math.pow(c, 1 / 2) % 1) * 4294967296 | 0; K256[n] = (Math.pow(c, 1 / 3) % 1) * 4294967296 | 0; n++; } } })();
  function sha256(str) {
    const bytes = new TextEncoder().encode(str), l = bytes.length, total = (((l + 8) >> 6) + 1) * 16, w = new Array(total).fill(0);
    for (let i = 0; i < l; i++) w[i >> 2] |= bytes[i] << (24 - (i % 4) * 8);
    w[l >> 2] |= 0x80 << (24 - (l % 4) * 8); w[total - 1] = l * 8;
    const H = H0.slice(), rr = (v, a) => (v >>> a) | (v << (32 - a));
    for (let j = 0; j < total; j += 16) {
      const x = w.slice(j, j + 16); for (let i = 16; i < 64; i++) { const s0 = rr(x[i - 15], 7) ^ rr(x[i - 15], 18) ^ (x[i - 15] >>> 3), s1 = rr(x[i - 2], 17) ^ rr(x[i - 2], 19) ^ (x[i - 2] >>> 10); x[i] = (x[i - 16] + s0 + x[i - 7] + s1) | 0; }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) { const S1 = rr(e, 6) ^ rr(e, 11) ^ rr(e, 25), ch = (e & f) ^ (~e & g), t1 = (h + S1 + ch + K256[i] + x[i]) | 0, S0 = rr(a, 2) ^ rr(a, 13) ^ rr(a, 22), mj = (a & b) ^ (a & c) ^ (b & c), t2 = (S0 + mj) | 0; h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0; }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0; H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map(v => (v >>> 0).toString(16).padStart(8, '0')).join('');
  }
  M.sha256 = sha256;
  function hashPw(salt, pw) { let h = salt + ':' + pw; for (let i = 0; i < 1200; i++) h = sha256(h + salt); return h; }
  M.fastHash = s => { let h = 2166136261; for (let i = 0; i < s.length; i += 7) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(16) + ':' + s.length; };

  // ---- constants ----
  const ROLES = ['employee', 'gm', 'admin'];
  const CATS = [
    { code: 'fuel', en: 'Fuel', ar: 'وقود' }, { code: 'maintenance', en: 'Maintenance', ar: 'صيانة' },
    { code: 'spare_parts', en: 'Spare parts', ar: 'قطع غيار' }, { code: 'welding', en: 'Welding & consumables', ar: 'لحام ومستهلكات' },
    { code: 'safety', en: 'Safety equipment', ar: 'معدات سلامة' }, { code: 'tools', en: 'Tools', ar: 'أدوات' },
    { code: 'transport', en: 'Transport & freight', ar: 'نقل وشحن' }, { code: 'food', en: 'Meals & catering', ar: 'إعاشة' },
    { code: 'office', en: 'Office supplies', ar: 'مستلزمات مكتبية' }, { code: 'other', en: 'Other', ar: 'أخرى' }];
  const VENDORS = [
    { id: 'rayyan', en: 'Al Rayyan Fuel Station', ar: 'محطة الريان للوقود' }, { id: 'najd', en: 'Najd Petrol Co.', ar: 'شركة نجد للبترول' },
    { id: 'gulfdiesel', en: 'Gulf Diesel Supply', ar: 'الخليج لإمداد الديزل' }, { id: 'salam', en: 'Al-Salam Auto Parts', ar: 'السلام لقطع الغيار' },
    { id: 'bearings', en: 'Eastern Bearings Trading', ar: 'الشرقية للمحامل' }, { id: 'welding', en: 'Saudi Welding Supplies', ar: 'السعودية لمستلزمات اللحام' },
    { id: 'gulfsteel', en: 'Gulf Steel Tools', ar: 'أدوات الخليج للصلب' }, { id: 'safeguard', en: 'SafeGuard PPE Trading', ar: 'سيف جارد للسلامة' },
    { id: 'waha', en: 'Al Waha Catering', ar: 'الواحة للإعاشة' }, { id: 'stationery', en: 'Riyadh Stationery House', ar: 'بيت القرطاسية' },
    { id: 'hijazi', en: 'Hijazi Freight', ar: 'الحجازي للشحن' }, { id: 'najdlog', en: 'Najd Logistics', ar: 'نجد للخدمات اللوجستية' },
    { id: 'najm', en: 'Najm Tires Center', ar: 'مركز نجم للإطارات' }];
  const CAT_VENDORS = {
    fuel: [['rayyan', 50], ['najd', 30], ['gulfdiesel', 20]], maintenance: [['salam', 30], ['najm', 25], ['bearings', 20], ['gulfsteel', 15], ['welding', 10]],
    spare_parts: [['bearings', 40], ['salam', 35], ['gulfsteel', 25]], welding: [['welding', 70], ['gulfsteel', 30]], safety: [['safeguard', 80], ['gulfsteel', 20]],
    tools: [['gulfsteel', 60], ['bearings', 20], ['salam', 20]], transport: [['hijazi', 70], ['najdlog', 30]], food: [['waha', 100]], office: [['stationery', 100]],
    other: [['stationery', 30], ['hijazi', 30], ['gulfsteel', 40]] };
  const AMT = { maintenance: [700, 12000], spare_parts: [600, 9500], welding: [1200, 16000], safety: [400, 6000], tools: [300, 5500], transport: [500, 7000], food: [150, 1800], office: [80, 900], other: [200, 3000] };
  const FUEL_PRICE = { diesel: 1.66, petrol: 2.18 };
  const vkey = s => String(s || '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const VMAP = {}; VENDORS.forEach(v => { VMAP[vkey(v.en)] = v; VMAP[vkey(v.ar)] = v; });
  M.ROLES = ROLES; M.CATS = CATS; M.VENDORS = VENDORS; M.FUEL_PRICE = FUEL_PRICE;
  M.catBy = c => CATS.find(x => x.code === c);
  M.vendorRef = raw => VMAP[vkey(raw)] || null;
  M.vendorKey = raw => { const v = VMAP[vkey(raw)]; return v ? v.id : vkey(raw).replace(/\s+/g, '-'); };
  const PLACEHOLDER = /^(n\/?a|na|none|unknown|test|vendor|name|-+|\.+|\?+|غير معروف|لا يوجد|بدون|تجربة)$/i;
  M.validVendor = n => { const s = String(n || '').trim(); return s.length >= 2 && !PLACEHOLDER.test(s) && /[\p{L}\p{N}]/u.test(s); };
  M.parseAmount = str => { const s = String(str == null ? '' : str).replace(/[\u0660-\u0669]/g, d => d.charCodeAt(0) - 0x660).replace(/[,\s٬]/g, '').replace('٫', '.'); if (!/^\d+(\.\d{1,2})?$/.test(s)) return null; return Math.round(parseFloat(s) * 100); };
  M.fmt = c => (c < 0 ? '-' : '') + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  M.fmt0 = c => (c < 0 ? '-' : '') + Math.round(Math.abs(c) / 100).toLocaleString('en-US');

  // ---- accessors ----
  M.get = () => S; M.load = st => { S = st; return S; };
  M.commit = () => { S.rev = (S.rev || 0) + 1; if (M.persist) M.persist(S); };
  const user = id => S.users.find(u => u.id === id), site = id => S.sites.find(s => s.id === id);
  M.user = user; M.site = site; M.veh = id => S.vehicles.find(v => v.id === id); M.gen = id => S.generators.find(g => g.id === id); M.exp = id => S.expenses.find(e => e.id === id);
  const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
  const nextSeq = k => ++S.seq[k];
  function audit(actor, act, entity, p) { S.audit.push({ at: M.nowStamp(), by: actor ? actor.id : null, act, entity: entity || '', p: p || null }); if (S.audit.length > 800) S.audit.splice(0, S.audit.length - 800); }
  M.audit = audit;

  // ---- permissions (enforced inside every mutation) ----
  const ADMIN_ONLY = ['user.manage', 'site.manage', 'fleet.manage', 'rules.manage'];
  M.can = function (u, action, ctx) {
    if (!u || !u.active) return false;
    const r = u.role;
    if (ADMIN_ONLY.includes(action)) return r === 'admin';
    switch (action) {
      case 'site.progress': return r === 'admin';
      case 'cash.post': return r === 'admin' || r === 'gm';
      case 'submit': return r === 'employee';
      case 'view.all': return r === 'admin' || r === 'gm';
      case 'view.audit': return r === 'admin' || r === 'gm';
      case 'view.vendors': return r !== 'employee';
      case 'view.fuel': return r !== 'employee';
      case 'view.cash': return r !== 'employee';
      default: return false;
    }
  };
  const deny = () => err('FORBIDDEN', 'You do not have permission for this action.');
  M.visibleSites = u => !u ? [] : (M.can(u, 'view.all') ? S.sites : S.sites.filter(s => u.sites.includes(s.id)));
  M.visibleExpenses = u => !u ? [] : M.can(u, 'view.all') ? S.expenses : S.expenses.filter(e => e.userId === u.id);
  M.canSeeSite = (u, id) => M.visibleSites(u).some(s => s.id === id);

  // ---- auth ----
  const fails = {};
  M.login = function (email, password) {
    const key = String(email || '').trim().toLowerCase(), f = fails[key] || (fails[key] = { n: 0, until: 0 }), now = clock().getTime();
    if (f.until > now) return err('LOCKED', 'Too many attempts.', { seconds: Math.ceil((f.until - now) / 1000) });
    const u = S.users.find(x => x.email.toLowerCase() === key);
    const good = !!(u && u.active && password != null && u.hash === hashPw(u.salt, String(password)));
    if (!good) { f.n++; if (f.n >= 5) { f.until = now + 30000; f.n = 0; return err('LOCKED', 'Too many attempts.', { seconds: 30 }); } return err('BAD_CREDENTIALS', 'Email or password is incorrect.'); }
    f.n = 0; audit(u, 'auth.login', u.id); return ok({ user: u });
  };
  M.resetLoginLocks = () => { Object.keys(fails).forEach(k => delete fails[k]); };
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const pwOk = p => typeof p === 'string' && p.length >= 8 && /[A-Za-z]/.test(p) && /\d/.test(p);
  function activeAdmins() { return S.users.filter(u => u.role === 'admin' && u.active); }
  M.createUser = function (p, actor) {
    if (!M.can(actor, 'user.manage')) return deny();
    const errors = {}; const email = String(p.email || '').trim().toLowerCase(), empId = String(p.empId || '').trim().toUpperCase();
    if (!String(p.name || '').trim()) errors.name = 'REQUIRED';
    if (!EMAIL.test(email)) errors.email = 'BAD_EMAIL'; else if (S.users.some(u => u.email.toLowerCase() === email)) errors.email = 'DUPLICATE';
    if (!/^MS-\d{4}$/.test(empId)) errors.empId = 'BAD_EMPID'; else if (S.users.some(u => u.empId === empId)) errors.empId = 'DUPLICATE';
    if (!ROLES.includes(p.role)) errors.role = 'REQUIRED';
    if (!pwOk(p.password)) errors.password = 'WEAK_PASSWORD';
    const sites = (p.sites || []).filter(id => site(id));
    if (p.role === 'employee' && !sites.length) errors.sites = 'REQUIRED';
    if (Object.keys(errors).length) return err('VALIDATION', 'Fix the highlighted fields.', { errors });
    const salt = Math.random().toString(36).slice(2, 10);
    const u = { id: 'u' + nextSeq('user'), empId, name: p.name.trim(), nameAr: (p.nameAr || '').trim(), email, role: p.role, sites: ['admin', 'gm'].includes(p.role) ? [] : sites, active: true, salt, hash: hashPw(salt, p.password), createdAt: M.today() };
    S.users.push(u); audit(actor, 'user.create', u.id, { role: u.role }); M.commit(); return ok({ user: u });
  };
  M.updateUser = function (id, p, actor) {
    if (!M.can(actor, 'user.manage')) return deny();
    const u = user(id); if (!u) return err('NOT_FOUND', 'User not found.');
    if (p.role && p.role !== u.role) {
      if (u.id === actor.id) return err('SELF_CHANGE', 'You cannot change your own role.');
      if (u.role === 'admin' && activeAdmins().length <= 1) return err('LAST_ADMIN', 'At least one administrator is required.');
      if (!ROLES.includes(p.role)) return err('VALIDATION', 'Bad role.');
      if (M.custodyOf(u.id).length) return err('HAS_CUSTODY', 'This user holds vehicles or generators. Reassign them first.');
      audit(actor, 'user.role', u.id, { from: u.role, to: p.role }); u.role = p.role;
      if (['admin', 'gm'].includes(u.role)) u.sites = [];
    }
    if (p.sites && !['admin', 'gm'].includes(u.role)) { u.sites = p.sites.filter(s => site(s)); audit(actor, 'user.sites', u.id); }
    if (p.name != null) u.name = String(p.name).trim() || u.name;
    if (p.nameAr != null) u.nameAr = String(p.nameAr).trim();
    if (p.active != null && !!p.active !== u.active) {
      if (u.id === actor.id) return err('SELF_CHANGE', 'You cannot deactivate yourself.');
      if (u.role === 'admin' && u.active && activeAdmins().length <= 1) return err('LAST_ADMIN', 'At least one administrator is required.');
      u.active = !!p.active; audit(actor, u.active ? 'user.activate' : 'user.deactivate', u.id);
    }
    M.commit(); return ok({ user: u });
  };
  M.resetPassword = function (id, password, actor) {
    if (!M.can(actor, 'user.manage')) return deny(); const u = user(id); if (!u) return err('NOT_FOUND', 'User not found.');
    if (!pwOk(password)) return err('VALIDATION', 'Weak password.', { errors: { password: 'WEAK_PASSWORD' } });
    u.salt = Math.random().toString(36).slice(2, 10); u.hash = hashPw(u.salt, password); audit(actor, 'user.password', u.id); M.commit(); return ok();
  };
  M.custodyOf = uid => S.vehicles.filter(v => v.custodianId === uid).concat(S.generators.filter(g => g.custodianId === uid));
  M.deleteUser = function (id, actor) {
    if (!M.can(actor, 'user.manage')) return deny(); const u = user(id); if (!u) return err('NOT_FOUND', 'User not found.');
    if (u.id === actor.id) return err('SELF_CHANGE', 'You cannot delete yourself.');
    if (u.role === 'admin' && activeAdmins().length <= 1) return err('LAST_ADMIN', 'At least one administrator is required.');
    if (M.custodyOf(u.id).length) return err('HAS_CUSTODY', 'This user holds vehicles or generators. Reassign them first.');
    if (S.expenses.some(e => e.userId === u.id || e.steps.some(s => s.userId === u.id))) return err('HAS_HISTORY', 'This user has receipts or approvals on record. Deactivate instead.');
    S.users.splice(S.users.indexOf(u), 1); audit(actor, 'user.delete', u.id, { name: u.name }); M.commit(); return ok();
  };

  // ---- ledger / budget ----
  const balance = id => sum(S.ledger.filter(l => l.siteId === id), l => l.cents);
  M.balance = balance;
  M.funded = id => sum(S.ledger.filter(l => l.siteId === id && (l.type === 'opening' || l.type === 'replenishment')), l => l.cents);
  const inPeriod = (date, period) => { if (!period || period === 'all') return true; const t = M.today(); if (period === 'ytd') return date >= t.slice(0, 4) + '-01-01'; return dayDiff(t, date) < Number(period); };
  M.periodOk = inPeriod;
  const approvedOf = (id, period) => S.expenses.filter(e => e.status === 'approved' && (id == null || e.siteId === id) && inPeriod(e.date, period));
  M.spent = (id, period) => sum(approvedOf(id, period), e => e.cents);
  M.pending = id => sum(S.expenses.filter(e => e.status === 'pending' && (id == null || e.siteId === id)), e => e.cents);
  M.siteStats = function (id) {
    const s = site(id), spent = M.spent(id), pend = M.pending(id), bal = balance(id), budget = s.budget;
    const used = budget ? spent / budget * 100 : 0, withPend = budget ? (spent + pend) / budget * 100 : 0;
    const t = M.today(), last30 = sum(S.expenses.filter(e => e.siteId === id && e.status === 'approved' && dayDiff(t, e.date) < 30), e => e.cents), daily = last30 / 30;
    const runway = daily > 0 ? bal / daily : null;
    return { id, budget, spent, pending: pend, funded: M.funded(id), balance: bal, remaining: budget - spent, used, withPend, level: M.levelOf(used), runway, daily, count: S.expenses.filter(e => e.siteId === id).length, progress: s.progress };
  };
  M.levelOf = used => used >= S.settings.critAt ? 'crit' : used >= S.settings.highAt ? 'high' : 'ok';

  // ---- workflow ----
  M.needRoles = function (cents, submitterRole) {
    return ['gm'];
  };
  M.nextRole = e => e.status === 'pending' ? e.need[e.steps.length] || null : null;
  M.canActOn = function (u, e) {
    if (!u || !u.active || e.status !== 'pending') return false;
    const r = M.nextRole(e); if (!r || u.role !== r) return false;
    if (e.userId === u.id) return false;
    return true;
  };
  M.queueFor = u => S.expenses.filter(e => M.canActOn(u, e)).sort((a, b) => a.createdAt < b.createdAt ? -1 : 1);
  const hasHigh = e => e.flags.some(f => f.sev === 'high');
  M.approve = function (id, actor, note) {
    const e = M.exp(id); if (!e) return err('NOT_FOUND', 'Receipt not found.');
    if (!M.canActOn(actor, e)) return err('FORBIDDEN', 'This receipt is not waiting for your approval.');
    note = String(note || '').trim();
    if (hasHigh(e) && note.length < 5) return err('NEEDS_NOTE', 'Write a short note confirming you reviewed the warnings.');
    const last = e.steps.length + 1 === e.need.length;
    if (last && balance(e.siteId) < e.cents && note.length < 5) return err('NEEDS_OVERDRAFT_NOTE', 'The site cash balance is lower than this amount. A written reason is required.');
    e.steps.push({ role: actor.role, userId: actor.id, action: 'approve', at: M.nowStamp(), note });
    if (last) {
      e.status = 'approved';
      S.ledger.push({ id: 'L' + nextSeq('led'), siteId: e.siteId, type: 'expense', cents: -e.cents, ref: e.id, at: M.nowStamp(), by: actor.id, note: '' });
    }
    audit(actor, 'expense.approve', e.id, { level: e.steps.length, of: e.need.length }); M.commit(); return ok({ expense: e, final: last });
  };
  M.reject = function (id, actor, reason) {
    const e = M.exp(id); if (!e) return err('NOT_FOUND', 'Receipt not found.');
    if (!M.canActOn(actor, e)) return err('FORBIDDEN', 'This receipt is not waiting for your approval.');
    reason = String(reason || '').trim(); if (reason.length < 5) return err('NEEDS_NOTE', 'A reason is required to reject.');
    e.steps.push({ role: actor.role, userId: actor.id, action: 'reject', at: M.nowStamp(), note: reason }); e.status = 'rejected'; e.rejectNote = reason;
    audit(actor, 'expense.reject', e.id, { note: reason }); M.commit(); return ok({ expense: e });
  };

  // ---- fuel ----
  const fuelFills = (kind, refId, excludeId) => S.expenses.filter(e => e.fuel && e.fuel.kind === kind && e.fuel.refId === refId && e.status !== 'rejected' && e.id !== excludeId)
    .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1);
  M.genDaily = g => g.lph * g.hoursPerDay;
  M.genState = function (g, atDate, excludeId) {
    let level = g.initLevel, at = g.initAt, last = null; const use = M.genDaily(g);
    fuelFills('generator', g.id, excludeId).forEach(e => { if (e.date > atDate) return; level = Math.max(0, level - use * dayDiff(e.date, at)); level = Math.min(g.tankL, level + e.fuel.liters); at = e.date; last = { date: e.date, liters: e.fuel.liters, after: level, id: e.id }; });
    const est = Math.max(0, level - use * dayDiff(atDate, at));
    return { est, pct: est / g.tankL * 100, daysLeft: use > 0 ? est / use : 99, use, last, fullDays: g.tankL / use, nextRefill: use > 0 ? M.addDays(atDate, Math.max(0, Math.floor(est / use))) : null };
  };
  M.vehState = function (v, excludeId, atDate) {
    const fills = fuelFills('vehicle', v.id, excludeId).filter(e => !atDate || e.date <= atDate), prev = fills[fills.length - 1] || null;
    let km = 0, lit = 0, base = v.initOdo; fills.forEach((e, i) => { km += e.fuel.odo - base; base = e.fuel.odo; if (i > 0) lit += e.fuel.liters; });
    // actual km/L from consecutive fills (litres bought refill the distance driven since the previous fill)
    let kmL = 0, litL = 0, prevOdo = v.initOdo; fills.forEach(e => { kmL += Math.max(0, e.fuel.odo - prevOdo); litL += e.fuel.liters; prevOdo = e.fuel.odo; });
    return { prev, odo: prev ? prev.fuel.odo : v.initOdo, date: prev ? prev.date : v.initAt, fills: fills.length, actualKmpl: litL > 0 && kmL > 0 ? kmL / litL : null, liters: sum(fills, e => e.fuel.liters), cost: sum(fills, e => e.cents) };
  };
  M.checkFuel = function (fuel, date, siteId, cents, excludeId, userId) {
    const flags = [], st = S.settings, tol = st.tolPct / 100;
    if (!fuel) return flags;
    const L = fuel.liters, ppl = L > 0 ? cents / 100 / L : 0, ref = FUEL_PRICE[fuel.type] || 0;
    if (ref && ppl > ref * 1.25) flags.push({ code: 'fuel.price_high', sev: 'med', p: { ppl: +ppl.toFixed(2), ref } });
    if (fuel.kind === 'vehicle') {
      const v = M.veh(fuel.refId); if (!v) return flags;
      if (v.siteId !== siteId) flags.push({ code: 'fuel.other_site', sev: 'med', p: { plate: v.plate } });
      if (userId && v.custodianId && v.custodianId !== userId) flags.push({ code: 'fuel.not_custodian', sev: 'high', p: { plate: v.plate, who: v.custodianId } });
      if (fuel.type && fuel.type !== v.fuel) flags.push({ code: 'fuel.wrong_type', sev: 'high', p: { plate: v.plate, type: fuel.type, expected: v.fuel } });
      if (L > v.tankL * 1.05) flags.push({ code: 'fuel.tank_exceeded', sev: 'high', p: { liters: L, cap: v.tankL, plate: v.plate } });
      const vs = M.vehState(v, excludeId, date), km = fuel.odo - vs.odo, days = dayDiff(date, vs.date);
      if (km < 0) flags.push({ code: 'fuel.odo_back', sev: 'high', p: { odo: fuel.odo, prev: vs.odo } });
      else {
        const expected = km / v.kmpl, allowed = expected * (1 + tol) + 8;
        if (L > allowed) flags.push({ code: 'fuel.over_distance', sev: 'high', p: { liters: L, km, expected: +expected.toFixed(1), days, plate: v.plate } });
        else if (days <= 2 && km < 100 && L > 25) flags.push({ code: 'fuel.too_soon', sev: 'med', p: { days, km, liters: L } });
      }
    } else if (fuel.kind === 'generator') {
      const g = M.gen(fuel.refId); if (!g) return flags;
      if (g.siteId !== siteId) flags.push({ code: 'fuel.other_site', sev: 'med', p: { plate: g.name } });
      if (userId && g.custodianId && g.custodianId !== userId) flags.push({ code: 'fuel.not_custodian', sev: 'high', p: { plate: g.name, who: g.custodianId } });
      const gs = M.genState(g, date, excludeId), room = g.tankL - gs.est;
      if (L > room * 1.1 + 25) flags.push({ code: 'fuel.gen_tank_exceeded', sev: 'high', p: { liters: L, room: Math.round(room), pct: Math.round(gs.pct), name: g.name } });
      if (gs.pct > st.minRefillPct && L > 100) flags.push({ code: 'fuel.gen_early', sev: 'high', p: { pct: Math.round(gs.pct), days: +gs.daysLeft.toFixed(1), name: g.name } });
      if (gs.last && gs.last.after < g.tankL * 0.85 && dayDiff(date, gs.last.date) <= 3) flags.push({ code: 'fuel.gen_partial', sev: 'low', p: { pct: Math.round(gs.last.after / g.tankL * 100), name: g.name } });
    }
    return flags;
  };
  M.fuelStats = function (period, siteIds) {
    const rows = {}; let totalL = 0, totalC = 0;
    S.expenses.filter(e => e.fuel && e.status === 'approved' && inPeriod(e.date, period) && (!siteIds || siteIds.includes(e.siteId))).forEach(e => {
      const r = rows[e.siteId] || (rows[e.siteId] = { siteId: e.siteId, dieselL: 0, petrolL: 0, dieselC: 0, petrolC: 0, fills: 0 });
      const t = e.fuel.type === 'petrol' ? 'petrol' : 'diesel'; r[t + 'L'] += e.fuel.liters; r[t + 'C'] += e.cents; r.fills++; totalL += e.fuel.liters; totalC += e.cents;
    });
    return { rows: Object.values(rows).sort((a, b) => (b.dieselC + b.petrolC) - (a.dieselC + a.petrolC)), totalL, totalC };
  };

  // ---- submit ----
  M.submit = function (p, u) {
    if (!M.can(u, 'submit')) return deny();
    const errors = {}, s = site(p.siteId), t = M.today();
    if (!s || !u.sites.includes(s.id)) errors.siteId = 'REQUIRED'; else if (!s.active) errors.siteId = 'SITE_CLOSED';
    if (!M.catBy(p.catCode)) errors.catCode = 'REQUIRED';
    if (!M.validVendor(p.vendor)) errors.vendor = 'BAD_VENDOR';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date || '') || isNaN(Date.parse(p.date))) errors.date = 'REQUIRED'; else if (p.date > t) errors.date = 'FUTURE'; else if (dayDiff(t, p.date) > 90) errors.date = 'TOO_OLD';
    const cents = M.parseAmount(p.amount); if (cents == null || cents <= 0) errors.amount = 'BAD_AMOUNT'; else if (cents > 100000000) errors.amount = 'TOO_BIG';
    let vat = 0; if (String(p.vat || '').trim()) { vat = M.parseAmount(p.vat); if (vat == null) errors.vat = 'BAD_AMOUNT'; else if (cents != null && vat > cents) errors.vat = 'VAT_TOO_BIG'; }
    if (p.catCode === 'other' && !String(p.desc || '').trim()) errors.desc = 'REQUIRED';
    if (!p.file || !p.file.hash) errors.file = 'NO_FILE';
    let fuel = null;
    if (p.catCode === 'fuel') {
      const f = p.fuel || {}, L = parseFloat(f.liters);
      if (f.kind !== 'vehicle' && f.kind !== 'generator') errors.fuelKind = 'REQUIRED';
      else if (!(f.kind === 'vehicle' ? M.veh(f.refId) : M.gen(f.refId))) errors.fuelRef = 'REQUIRED';
      if (!(L > 0 && L < 20000)) errors.liters = 'BAD_AMOUNT';
      if (f.kind === 'vehicle' && !(parseInt(f.odo, 10) >= 0)) errors.odo = 'BAD_AMOUNT';
      if (!errors.fuelKind && !errors.fuelRef && !errors.liters && !errors.odo) {
        const ref = f.kind === 'vehicle' ? M.veh(f.refId) : M.gen(f.refId);
        fuel = { kind: f.kind, refId: f.refId, liters: +L.toFixed(1), type: ref.fuel }; if (f.kind === 'vehicle') fuel.odo = parseInt(f.odo, 10);
      }
    }
    if (Object.keys(errors).length) return err('VALIDATION', 'Fix the highlighted fields.', { errors });
    const flags = M.checkFuel(fuel, p.date, p.siteId, cents, undefined, u.id), vk = M.vendorKey(p.vendor);
    let dupOf = null;
    const dupImg = S.expenses.find(e => e.status !== 'rejected' && e.file && e.file.hash === p.file.hash);
    const dupData = S.expenses.find(e => e.status !== 'rejected' && M.vendorKey(e.vendor) === vk && e.cents === cents && e.date === p.date);
    const dupNo = String(p.receiptNo || '').trim() && S.expenses.find(e => e.status !== 'rejected' && M.vendorKey(e.vendor) === vk && e.receiptNo && e.receiptNo.toLowerCase() === String(p.receiptNo).trim().toLowerCase());
    if (dupImg) { dupOf = dupImg.id; flags.push({ code: 'dup.image', sev: 'high', p: { id: dupImg.id } }); }
    else if (dupData || dupNo) { dupOf = (dupData || dupNo).id; flags.push({ code: 'dup.data', sev: 'high', p: { id: dupOf } }); }
    const corrected = []; if (p.ocr) { const o = p.ocr; const cmp = (k, v) => { if (o[k] != null && String(o[k]) !== String(v)) corrected.push(k); };
      cmp('vendor', p.vendor); cmp('date', p.date); cmp('total', (cents / 100).toFixed(2)); if (o.vat != null) cmp('vat', (vat / 100).toFixed(2)); cmp('category', p.catCode); }
    const e = { id: 'EXP-' + nextSeq('exp'), siteId: p.siteId, userId: u.id, empId: u.empId, catCode: p.catCode, vendor: String(p.vendor).trim(), desc: String(p.desc || '').trim(), date: p.date, cents, vatCents: vat,
      receiptNo: String(p.receiptNo || '').trim(), status: 'pending', createdAt: M.nowStamp(), need: M.needRoles(cents, u.role), steps: [], fuel, flags, dupOf, hasImg: true, file: { name: p.file.name || 'receipt', type: p.file.type || '', size: p.file.size || 0, hash: p.file.hash }, ocr: p.ocr || null, corrected, rejectNote: null };
    S.expenses.push(e); audit(u, 'expense.submit', e.id, { cents, flags: flags.length }); M.commit(); return ok({ expense: e });
  };

  // ---- sites / projects ----
  const SITE_KINDS = ['factory', 'branch', 'project']; M.SITE_KINDS = SITE_KINDS;
  M.createSite = function (p, actor) {
    if (!M.can(actor, 'site.manage')) return deny(); const errors = {}, code = String(p.code || '').trim().toUpperCase();
    if (!/^[A-Z0-9-]{2,12}$/.test(code)) errors.code = 'BAD_CODE'; else if (S.sites.some(s => s.code === code)) errors.code = 'DUPLICATE';
    if (!String(p.name || '').trim()) errors.name = 'REQUIRED'; if (!SITE_KINDS.includes(p.kind)) errors.kind = 'REQUIRED';
    const budget = M.parseAmount(p.budget); if (budget == null || budget <= 0) errors.budget = 'BAD_AMOUNT';
    const open = String(p.opening || '').trim() ? M.parseAmount(p.opening) : 0; if (open == null) errors.opening = 'BAD_AMOUNT'; else if (open > budget) errors.opening = 'OVER_BUDGET';
    if (p.endDate && p.startDate && p.endDate < p.startDate) errors.endDate = 'BAD_DATE';
    if (Object.keys(errors).length) return err('VALIDATION', 'Fix the highlighted fields.', { errors });
    const s = { id: 's' + Math.random().toString(36).slice(2, 7), code, name: p.name.trim(), nameAr: (p.nameAr || '').trim(), city: (p.city || '').trim(), cityAr: (p.cityAr || '').trim(), kind: p.kind, budget, active: true, closedAt: null,
      startDate: p.startDate || M.today(), endDate: p.endDate || '', progress: p.kind === 'project' ? 0 : null, note: '' };
    S.sites.push(s); if (open > 0) S.ledger.push({ id: 'L' + nextSeq('led'), siteId: s.id, type: 'opening', cents: open, ref: '', at: M.nowStamp(), by: actor.id, note: '' });
    audit(actor, 'site.create', s.id, { name: s.name }); M.commit(); return ok({ site: s });
  };
  M.editSite = function (id, p, actor) {
    if (!M.can(actor, 'site.manage')) return deny(); const s = site(id); if (!s) return err('NOT_FOUND', 'Site not found.'); const errors = {};
    if (p.name != null && !String(p.name).trim()) errors.name = 'REQUIRED';
    let budget = s.budget; if (p.budget != null) { budget = M.parseAmount(p.budget); if (budget == null || budget <= 0) errors.budget = 'BAD_AMOUNT'; }
    if (Object.keys(errors).length) return err('VALIDATION', 'Fix the highlighted fields.', { errors });
    ['name', 'nameAr', 'city', 'cityAr', 'startDate', 'endDate'].forEach(k => { if (p[k] != null) s[k] = String(p[k]).trim(); });
    if (p.kind && SITE_KINDS.includes(p.kind) && p.kind !== s.kind) { s.kind = p.kind; if (p.kind === 'project' && s.progress == null) s.progress = 0; if (p.kind !== 'project') s.progress = null; }
    if (budget !== s.budget) audit(actor, 'site.budget', s.id, { from: s.budget, to: budget }); s.budget = budget;
    audit(actor, 'site.edit', s.id); M.commit(); return ok({ site: s });
  };
  M.setProgress = function (id, p, actor) {
    const s = site(id); if (!s) return err('NOT_FOUND', 'Site not found.'); if (!M.can(actor, 'site.progress', { siteId: id })) return deny();
    if (s.kind !== 'project') return err('NOT_PROJECT', 'Progress applies to projects only.');
    const pct = Number(p.progress); if (!(pct >= 0 && pct <= 100) || !Number.isFinite(pct)) return err('VALIDATION', 'Progress must be 0-100.', { errors: { progress: 'BAD_AMOUNT' } });
    if (p.endDate && s.startDate && p.endDate < s.startDate) return err('VALIDATION', 'End date before start.', { errors: { endDate: 'BAD_DATE' } });
    if (pct !== s.progress) audit(actor, 'site.progress', s.id, { from: s.progress, to: Math.round(pct) });
    s.progress = Math.round(pct); s.note = String(p.note == null ? s.note : p.note).trim().slice(0, 400); if (p.endDate != null) s.endDate = p.endDate; s.progressAt = M.today(); M.commit(); return ok({ site: s });
  };
  M.closeSite = function (id, actor, reason) {
    if (!M.can(actor, 'site.manage')) return deny(); const s = site(id); if (!s) return err('NOT_FOUND', 'Site not found.'); if (!s.active) return err('ALREADY', 'Already closed.');
    if (S.expenses.some(e => e.siteId === id && e.status === 'pending')) return err('OPEN_EXPENSES', 'Resolve pending receipts before closing.');
    if (String(reason || '').trim().length < 3) return err('NEEDS_NOTE', 'A reason is required.');
    const bal = balance(id); if (bal !== 0) S.ledger.push({ id: 'L' + nextSeq('led'), siteId: id, type: 'adjustment', cents: -bal, ref: '', at: M.nowStamp(), by: actor.id, note: 'closure settlement' });
    s.active = false; s.closedAt = M.today(); s.closeReason = String(reason).trim(); if (s.kind === 'project' && s.progress < 100) { /* keep real progress */ }
    audit(actor, 'site.close', id, { settled: bal }); M.commit(); return ok({ settled: bal });
  };
  M.reopenSite = function (id, actor) { if (!M.can(actor, 'site.manage')) return deny(); const s = site(id); if (!s) return err('NOT_FOUND', 'Site not found.'); s.active = true; s.closedAt = null; audit(actor, 'site.reopen', id); M.commit(); return ok(); };
  M.deleteSite = function (id, actor) {
    if (!M.can(actor, 'site.manage')) return deny(); const s = site(id); if (!s) return err('NOT_FOUND', 'Site not found.');
    const led = S.ledger.filter(l => l.siteId === id);
    if (S.expenses.some(e => e.siteId === id) || led.some(l => l.type !== 'opening')) return err('HAS_HISTORY', 'This site has receipts or cash history. Close it instead.');
    S.ledger = S.ledger.filter(l => l.siteId !== id); S.sites.splice(S.sites.indexOf(s), 1); S.users.forEach(u => { u.sites = u.sites.filter(x => x !== id); });
    S.vehicles = S.vehicles.filter(v => v.siteId !== id); S.generators = S.generators.filter(g => g.siteId !== id);
    audit(actor, 'site.delete', id, { name: s.name }); M.commit(); return ok();
  };
  M.postCash = function (id, kind, amount, ref, actor) {
    if (!M.can(actor, 'cash.post')) return deny(); const s = site(id); if (!s) return err('NOT_FOUND', 'Site not found.'); if (!s.active) return err('SITE_CLOSED', 'Site is closed.');
    const cents = M.parseAmount(amount); if (cents == null || cents <= 0) return err('VALIDATION', 'Enter a valid amount.', { errors: { amount: 'BAD_AMOUNT' } });
    if (kind === 'replenishment' && M.funded(id) + cents > s.budget) return err('OVER_BUDGET', 'Total funding would exceed the site budget.');
    S.ledger.push({ id: 'L' + nextSeq('led'), siteId: id, type: kind === 'adjustment' ? 'adjustment' : 'replenishment', cents, ref: String(ref || ''), at: M.nowStamp(), by: actor.id, note: '' });
    audit(actor, 'cash.post', id, { cents }); M.commit(); return ok();
  };

  // ---- fleet (admin) ----
  M.saveVehicle = function (p, actor, id) {
    if (!M.can(actor, 'fleet.manage')) return deny(); const errors = {};
    if (!String(p.plate || '').trim()) errors.plate = 'REQUIRED'; else if (S.vehicles.some(v => v.plate.toLowerCase() === String(p.plate).trim().toLowerCase() && v.id !== id)) errors.plate = 'DUPLICATE';
    if (!site(p.siteId)) errors.siteId = 'REQUIRED'; if (!(+p.tankL > 0)) errors.tankL = 'BAD_AMOUNT'; if (!(+p.kmpl > 0)) errors.kmpl = 'BAD_AMOUNT'; if (!(parseInt(p.odo, 10) >= 0)) errors.odo = 'BAD_AMOUNT';
    if (!['diesel', 'petrol'].includes(p.fuel)) errors.fuel = 'REQUIRED';
    { const cu = M.user(p.custodianId); if (!cu || cu.role !== 'employee' || !cu.active) errors.custodianId = 'REQUIRED'; else if (site(p.siteId) && !cu.sites.includes(p.siteId)) errors.custodianId = 'BAD_CUSTODIAN'; }
    if (Object.keys(errors).length) return err('VALIDATION', 'Fix the highlighted fields.', { errors });
    let v = id && M.veh(id);
    if (v) { Object.assign(v, { plate: p.plate.trim(), siteId: p.siteId, custodianId: p.custodianId, en: p.en || v.en, ar: p.ar || v.ar, fuel: p.fuel, tankL: +p.tankL, kmpl: +p.kmpl }); }
    else { v = { id: 'v' + nextSeq('veh'), plate: p.plate.trim(), siteId: p.siteId, custodianId: p.custodianId, en: (p.en || 'Vehicle').trim(), ar: (p.ar || '').trim(), fuel: p.fuel, tankL: +p.tankL, kmpl: +p.kmpl, initOdo: parseInt(p.odo, 10), initAt: M.today(), active: true }; S.vehicles.push(v); }
    audit(actor, id ? 'fleet.vehicle.edit' : 'fleet.vehicle.add', v.id); M.commit(); return ok({ vehicle: v });
  };
  M.saveGenerator = function (p, actor, id) {
    if (!M.can(actor, 'fleet.manage')) return deny(); const errors = {};
    if (!String(p.name || '').trim()) errors.name = 'REQUIRED'; if (!site(p.siteId)) errors.siteId = 'REQUIRED';
    if (!(+p.tankL > 0)) errors.tankL = 'BAD_AMOUNT'; if (!(+p.lph > 0)) errors.lph = 'BAD_AMOUNT'; if (!(+p.hoursPerDay > 0 && +p.hoursPerDay <= 24)) errors.hoursPerDay = 'BAD_AMOUNT';
    { const cu = M.user(p.custodianId); if (!cu || cu.role !== 'employee' || !cu.active) errors.custodianId = 'REQUIRED'; else if (site(p.siteId) && !cu.sites.includes(p.siteId)) errors.custodianId = 'BAD_CUSTODIAN'; }
    if (Object.keys(errors).length) return err('VALIDATION', 'Fix the highlighted fields.', { errors });
    let g = id && M.gen(id);
    if (g) Object.assign(g, { name: p.name.trim(), siteId: p.siteId, custodianId: p.custodianId, tankL: +p.tankL, lph: +p.lph, hoursPerDay: +p.hoursPerDay });
    else { g = { id: 'g' + nextSeq('gen'), name: p.name.trim(), siteId: p.siteId, custodianId: p.custodianId, fuel: 'diesel', tankL: +p.tankL, lph: +p.lph, hoursPerDay: +p.hoursPerDay, initAt: M.today(), initLevel: Math.min(+p.tankL, +(p.level || p.tankL)), active: true }; S.generators.push(g); }
    audit(actor, id ? 'fleet.gen.edit' : 'fleet.gen.add', g.id); M.commit(); return ok({ generator: g });
  };
  M.deleteFleet = function (kind, id, actor) {
    if (!M.can(actor, 'fleet.manage')) return deny();
    if (fuelFills(kind, id).length) return err('HAS_HISTORY', 'Has fuel records. Deactivate instead.');
    if (kind === 'vehicle') S.vehicles = S.vehicles.filter(v => v.id !== id); else S.generators = S.generators.filter(g => g.id !== id);
    audit(actor, 'fleet.delete', id); M.commit(); return ok();
  };
  M.updateSettings = function (p, actor) {
    if (!M.can(actor, 'rules.manage')) return deny(); const st = S.settings, n = k => Number(p[k]), errors = {};
    if (!(n('highAt') > 0 && n('highAt') < n('critAt') && n('critAt') <= 100)) errors.critAt = 'BAD_THRESH';
    if (!(n('tolPct') >= 0 && n('tolPct') <= 100)) errors.tolPct = 'BAD_AMOUNT'; if (!(n('minRefillPct') > 0 && n('minRefillPct') < 100)) errors.minRefillPct = 'BAD_AMOUNT'; if (!(n('lowCashDays') > 0)) errors.lowCashDays = 'BAD_AMOUNT';
    if (Object.keys(errors).length) return err('VALIDATION', 'Fix the highlighted fields.', { errors });
    ['highAt', 'critAt', 'tolPct', 'minRefillPct', 'lowCashDays'].forEach(k => { st[k] = n(k); }); audit(actor, 'rules.update', ''); M.commit(); return ok();
  };

  // ---- analytics ----
  M.vendorStats = function (o) {
    o = o || {}; const per = o.period || 'all', ids = o.siteIds;
    const rows = {}, filt = (e, prev) => e.status === 'approved' && (!ids || ids.includes(e.siteId)) && (!o.cat || e.catCode === o.cat) && (prev ? prevPeriod(e.date, per) : inPeriod(e.date, per));
    S.expenses.forEach(e => {
      const cur = filt(e, false), pv = per !== 'all' && per !== 'ytd' && filt(e, true); if (!cur && !pv) return;
      const k = M.vendorKey(e.vendor), r = rows[k] || (rows[k] = { key: k, name: e.vendor, total: 0, count: 0, prevTotal: 0, sites: {}, cats: {}, last: '', flagged: 0, monthly: {} });
      if (cur) { r.total += e.cents; r.count++; r.sites[e.siteId] = (r.sites[e.siteId] || 0) + e.cents; r.cats[e.catCode] = (r.cats[e.catCode] || 0) + e.cents; if (e.date > r.last) r.last = e.date; if (e.flags.length) r.flagged++; const m = e.date.slice(0, 7); r.monthly[m] = (r.monthly[m] || 0) + e.cents; }
      if (pv) r.prevTotal += e.cents;
    });
    const list = Object.values(rows).filter(r => r.count > 0).sort((a, b) => b.total - a.total), total = sum(list, r => r.total);
    list.forEach((r, i) => { r.rank = i + 1; r.share = total ? r.total / total * 100 : 0; r.avg = r.count ? r.total / r.count : 0; r.growth = r.prevTotal > 0 ? (r.total - r.prevTotal) / r.prevTotal * 100 : null; const ref = M.vendorRef(r.name); r.ref = ref; });
    return { rows: list, total, count: sum(list, r => r.count), top5: total ? sum(list.slice(0, 5), r => r.total) / total * 100 : 0, top1: total && list[0] ? list[0].total / total * 100 : 0, prevTotal: sum(list, r => r.prevTotal) };
  };
  function prevPeriod(date, per) { const n = Number(per), t = M.today(); const d = dayDiff(t, date); return d >= n && d < 2 * n; }
  M.monthly = function (ids, n) {
    n = n || 6; const t = new Date(M.today() + 'T12:00:00'), months = [];
    for (let i = n - 1; i >= 0; i--) { const d = new Date(t.getFullYear(), t.getMonth() - i, 1); months.push(d.getFullYear() + '-' + pad(d.getMonth() + 1)); }
    const byCat = {}; CATS.forEach(c => { byCat[c.code] = months.map(() => 0); });
    S.expenses.forEach(e => { if (e.status !== 'approved' || (ids && !ids.includes(e.siteId))) return; const i = months.indexOf(e.date.slice(0, 7)); if (i >= 0) byCat[e.catCode][i] += e.cents; });
    return { months, byCat, totals: months.map((m, i) => sum(CATS, c => byCat[c.code][i])) };
  };
  M.categoryTotals = (ids, period) => { const r = {}; S.expenses.forEach(e => { if (e.status === 'approved' && (!ids || ids.includes(e.siteId)) && inPeriod(e.date, period)) r[e.catCode] = (r[e.catCode] || 0) + e.cents; }); return Object.entries(r).sort((a, b) => b[1] - a[1]); };
  M.kpis = function (ids) {
    const sites = S.sites.filter(s => !ids || ids.includes(s.id)), act = sites.filter(s => s.active);
    const st = sites.map(s => M.siteStats(s.id)), t = M.today(), m0 = t.slice(0, 7), prev = ymd(new Date(new Date(t + 'T12:00:00').getFullYear(), new Date(t + 'T12:00:00').getMonth() - 1, 1)).slice(0, 7);
    const spentNow = sum(S.expenses.filter(e => e.status === 'approved' && e.date.slice(0, 7) === m0 && (!ids || ids.includes(e.siteId))), e => e.cents);
    const spentPrev = sum(S.expenses.filter(e => e.status === 'approved' && e.date.slice(0, 7) === prev && (!ids || ids.includes(e.siteId))), e => e.cents);
    const fs = M.fuelStats('all', ids);
    return { budget: sum(st, x => x.budget), spent: sum(st, x => x.spent), pending: sum(st, x => x.pending), balance: sum(st, x => x.balance), funded: sum(st, x => x.funded), sites: act.length, allSites: sites.length,
      pendingCount: S.expenses.filter(e => e.status === 'pending' && (!ids || ids.includes(e.siteId))).length, flagged: S.expenses.filter(e => e.status === 'pending' && hasHigh(e) && (!ids || ids.includes(e.siteId))).length,
      fuelC: fs.totalC, fuelL: fs.totalL, monthSpent: spentNow, monthPrev: spentPrev, monthDelta: spentPrev ? (spentNow - spentPrev) / spentPrev * 100 : null };
  };

  // ---- alerts (derived; ids are stable so "read" state sticks until the situation changes) ----
  const SEV = { crit: 0, high: 1, warn: 2, info: 3 }; M.SEV = SEV;
  M.alertsFor = function (u) {
    const out = [], t = M.today(), st = S.settings; if (!u) return out;
    const add = (id, sev, k, p, link, ts) => out.push({ id, sev, k, p: p || {}, link: link || '', ts: ts || t });
    const vis = M.visibleSites(u).filter(s => s.active), mgr = u.role !== 'employee';
    if (mgr) vis.forEach(s => {
      const x = M.siteStats(s.id);
      if (x.used >= 100) add('bud:' + s.id + ':100', 'crit', 'budget.over', { site: s.id, pct: Math.round(x.used) }, 'project-' + s.id);
      else if (x.used >= st.critAt) add('bud:' + s.id + ':c', 'crit', 'budget.crit', { site: s.id, pct: Math.round(x.used) }, 'project-' + s.id);
      else if (x.used >= st.highAt) add('bud:' + s.id + ':h', 'high', 'budget.high', { site: s.id, pct: Math.round(x.used) }, 'project-' + s.id);
      if (x.balance <= 0) add('cash:' + s.id + ':0', 'crit', 'cash.empty', { site: s.id }, 'cash');
      else if (x.runway != null && x.runway < st.lowCashDays) add('cash:' + s.id + ':' + (x.runway < 3 ? 'a' : 'b'), x.runway < 3 ? 'crit' : 'high', 'cash.low', { site: s.id, days: Math.max(1, Math.round(x.runway)) }, 'cash');
      if (s.kind === 'project' && s.progress != null && x.used - s.progress > 15) add('ovr:' + s.id + ':' + Math.floor((x.used - s.progress) / 5), 'warn', 'proj.overrun', { site: s.id, used: Math.round(x.used), progress: s.progress }, 'project-' + s.id);
    });
    if (u.role !== 'employee') {
      S.generators.filter(g => g.active !== false && vis.some(s => s.id === g.siteId)).forEach(g => { const gs = M.genState(g, t); if (gs.daysLeft <= 1.5) add('gen:' + g.id + ':' + (gs.daysLeft <= 0.2 ? 'e' : 'l'), gs.daysLeft <= 0.2 ? 'crit' : 'high', 'gen.low', { name: g.name, days: Math.max(0, +gs.daysLeft.toFixed(1)), site: g.siteId }, 'fuel'); });
      S.vehicles.filter(v => v.active !== false && vis.some(s => s.id === v.siteId)).forEach(v => { const vs = M.vehState(v); if (vs.fills >= 3 && vs.actualKmpl && vs.actualKmpl < v.kmpl * 0.7) add('veh:' + v.id, 'warn', 'veh.eff', { plate: v.plate, actual: +vs.actualKmpl.toFixed(1), rated: v.kmpl }, 'fuel'); });
      M.visibleExpenses(u).filter(e => e.status === 'pending' && hasHigh(e)).forEach(e => add('flag:' + e.id, 'high', 'exp.flag', { id: e.id, site: e.siteId, code: e.flags.find(f => f.sev === 'high').code }, 'expense-' + e.id, e.date));
      const aging = M.visibleExpenses(u).filter(e => e.status === 'pending' && dayDiff(t, e.createdAt.slice(0, 10)) > 3); if (aging.length) add('age:' + aging.length, 'warn', 'exp.aging', { n: aging.length }, 'approvals');
      { const vs = M.vendorStats({ period: '90' }); if (vs.top1 > 30 && vs.rows[0]) add('vend:' + vs.rows[0].key, 'info', 'vendor.conc', { name: vs.rows[0].name, pct: Math.round(vs.top1) }, 'vendors'); }
    } else {
      S.expenses.filter(e => e.userId === u.id && e.status !== 'pending' && dayDiff(t, (e.steps[e.steps.length - 1] || { at: e.createdAt }).at.slice(0, 10)) <= 7)
        .forEach(e => add('mine:' + e.id + ':' + e.status, e.status === 'rejected' ? 'high' : 'info', 'mine.' + e.status, { id: e.id }, 'my', (e.steps[e.steps.length - 1] || { at: e.createdAt }).at));
    }
    return out.sort((a, b) => SEV[a.sev] - SEV[b.sev] || (a.ts < b.ts ? 1 : -1));
  };

  // ---- seed ----
  M.seed = function (now) {
    const rng = mulberry32(20261223), R = (a, b) => a + (b - a) * rng(), RI = (a, b) => Math.floor(R(a, b + 1)), pick = a => a[Math.floor(rng() * a.length)];
    const wpick = list => { let t = sum(list, x => x[1]), r = rng() * t; for (const x of list) { r -= x[1]; if (r <= 0) return x[0]; } return list[0][0]; };
    const today = ymd(now), dayStr = off => ymd(addDays(now, -off)), vname = id => VENDORS.find(v => v.id === id).en;
    S = { v: 3, rev: 1, seedAt: now.toISOString(), seq: { exp: 3000, led: 0, user: 100, veh: 10, gen: 10 }, settings: { highAt: 75, critAt: 90, tolPct: 30, minRefillPct: 40, lowCashDays: 7 },
      users: [], sites: [], vehicles: [], generators: [], expenses: [], ledger: [], audit: [] };
    const mkU = (id, role, empId, name, nameAr, email, pw, sites) => { const salt = 's' + id; S.users.push({ id, empId, name, nameAr, email, role, sites, active: true, salt, hash: hashPw(salt, pw), createdAt: dayStr(200) }); };
    mkU('u_admin', 'admin', 'MS-0001', 'Khalid Al-Mutairi', 'خالد المطيري', 'admin@metscco.com', 'Admin@2026', []);
    mkU('u_gm', 'gm', 'MS-0002', 'Faisal Al-Dosari', 'فيصل الدوسري', 'gm@metscco.com', 'Gm@2026', []);
    mkU('u_omar', 'employee', 'MS-2041', 'Omar Al-Ghamdi', 'عمر الغامدي', 'omar@metscco.com', 'Employee@2026', ['ryd', 'rwx']);
    mkU('u_hamad', 'employee', 'MS-2042', 'Hamad Al-Zahrani', 'حمد الزهراني', 'hamad@metscco.com', 'Employee@2026', ['jub', 'dmm']);
    mkU('u_yousef', 'employee', 'MS-2043', 'Yousef Al-Anazi', 'يوسف العنزي', 'yousef@metscco.com', 'Employee@2026', ['med', 'yan', 'jed']);
    S.seq.user = 111;
    const SS = [
      ['ryd', 'RYD-F1', 'Riyadh Factory', 'مصنع الرياض', 'Riyadh', 'الرياض', 'factory', 520000, .91, 6000, null], ['jub', 'JUB-F1', 'Jubail Plant', 'مصنع الجبيل', 'Jubail', 'الجبيل', 'factory', 450000, .79, 15000, null],
      ['med', 'MED-F1', 'Madinah Factory', 'مصنع المدينة', 'Madinah', 'المدينة المنورة', 'factory', 380000, .56, 15000, null], ['jed', 'JED-B1', 'Jeddah Branch', 'فرع جدة', 'Jeddah', 'جدة', 'branch', 300000, .41, 15000, null],
      ['dmm', 'DMM-B1', 'Dammam Branch', 'فرع الدمام', 'Dammam', 'الدمام', 'branch', 280000, .86, 3000, null], ['yan', 'YAN-P1', 'Yanbu Steel Structures Project', 'مشروع هياكل الصلب - ينبع', 'Yanbu', 'ينبع', 'project', 650000, .58, 15000, 40],
      ['rwx', 'RYD-P2', 'Riyadh Warehouse Expansion', 'مشروع توسعة مستودعات الرياض', 'Riyadh', 'الرياض', 'project', 240000, .24, 12000, 31]];
    SS.forEach(r => S.sites.push({ id: r[0], code: r[1], name: r[2], nameAr: r[3], city: r[4], cityAr: r[5], kind: r[6], budget: r[7] * 100, active: true, closedAt: null, startDate: dayStr(r[6] === 'project' ? 150 : 185), endDate: r[6] === 'project' ? M.addDays(today, 100) : '', progress: r[10], note: r[6] === 'project' ? '' : '', fundBuf: r[9] * 100, target: r[8] }));
    const V = [['v1', '4472 RBA', 'ryd', 'Toyota Hilux', 'تويوتا هايلكس', 'petrol', 80, 9, 84200, 55, 140], ['v2', '7731 DKS', 'ryd', 'Isuzu Cargo Truck', 'شاحنة إيسوزو', 'diesel', 150, 5, 212400, 80, 220], ['v3', '2915 JBX', 'jub', 'Toyota Land Cruiser', 'تويوتا لاند كروزر', 'petrol', 93, 7, 61800, 50, 130],
      ['v4', '6108 MDN', 'med', 'Toyota Hilux', 'تويوتا هايلكس', 'diesel', 80, 10, 47300, 45, 110], ['v5', '3390 JDA', 'jed', 'Hyundai Staria', 'هيونداي ستاريا', 'petrol', 75, 8, 22900, 40, 90], ['v6', '5527 YNB', 'yan', 'Mitsubishi L200', 'ميتسوبيشي L200', 'diesel', 75, 11, 39100, 60, 150], ['v7', '1846 DMM', 'dmm', 'Nissan Patrol', 'نيسان باترول', 'petrol', 100, 6, 73400, 40, 100]];
    const spanOf = id => site(id).kind === 'project' ? 150 : 185;
    const custOf = sid => (S.users.find(u => u.role === 'employee' && u.sites.includes(sid)) || {}).id;
    V.forEach(v => S.vehicles.push({ id: v[0], plate: v[1], siteId: v[2], en: v[3], ar: v[4], fuel: v[5], tankL: v[6], kmpl: v[7], initOdo: v[8], custodianId: custOf(v[2]), initAt: dayStr(spanOf(v[2])), active: true, kmLo: v[9], kmHi: v[10] }));
    const G = [['g1', 'GEN-RYD-01', 'ryd', 1000, 7.5, 18], ['g2', 'GEN-JUB-01', 'jub', 1000, 8, 20], ['g3', 'GEN-YAN-01', 'yan', 1500, 9, 16], ['g4', 'GEN-MED-01', 'med', 800, 6, 14], ['g5', 'GEN-RWX-01', 'rwx', 500, 5, 10]];
    G.forEach(g => S.generators.push({ id: g[0], name: g[1], siteId: g[2], fuel: 'diesel', tankL: g[3], lph: g[4], hoursPerDay: g[5], custodianId: custOf(g[2]), initAt: dayStr(spanOf(g[2])), initLevel: g[3], active: true }));

    const raw = [], siteUsers = id => S.users.filter(u => u.role === 'employee' && u.sites.includes(id));
    const dateOk = off => off >= 4;
    // fuel sequences
    S.vehicles.forEach(v => {
      const i0 = 185 - spanOf(v.siteId); let i = i0 + RI(1, 4), odo = v.initOdo, lastI = i0; const us = siteUsers(v.siteId), ppl = FUEL_PRICE[v.fuel], skip = v.id === 'v1' ? 8 : 0;
      while (i <= 185 - 1) {
        const off = 185 - i; if (off < skip) break; const km = (i - lastI) * R(v.kmLo, v.kmHi); odo += Math.round(km); const L = Math.max(15, Math.min(v.tankL, km / v.kmpl * R(.96, 1.06)));
        raw.push({ siteId: v.siteId, userId: pick(us).id, cat: 'fuel', vendor: vname(wpick(CAT_VENDORS.fuel)), date: dayStr(off), cents: Math.round(L * ppl * 100), status: off >= 3 ? 'approved' : 'pending', fuel: { kind: 'vehicle', refId: v.id, liters: +L.toFixed(1), type: v.fuel, odo } });
        lastI = i; i += RI(3, 7);
      }
      v._odo = odo; v._lastOff = 185 - lastI;
    });
    S.generators.forEach(g => {
      let level = g.tankL; const use = g.lph * g.hoursPerDay, us = siteUsers(g.siteId); const lim = g.id === 'g2' ? 6 : 1;
      for (let i = 185 - spanOf(g.siteId) + 1; i <= 185; i++) { level = Math.max(0, level - use); const off = 185 - i; if (off < lim) break;
        const forced = g.id === 'g2' && off === 6, noNat = g.id === 'g2' && off <= 12 && !forced;
        if (forced || (!noNat && level <= g.tankL * R(.10, .18))) { const L = forced ? Math.round(g.tankL - level) : Math.round((g.tankL - level) * R(.94, 1)); raw.push({ siteId: g.siteId, userId: pick(us).id, cat: 'fuel', vendor: vname(wpick([['gulfdiesel', 60], ['rayyan', 25], ['najd', 15]])), date: dayStr(off), cents: Math.round(L * 1.66 * 100), status: off >= 3 ? 'approved' : 'pending', fuel: { kind: 'generator', refId: g.id, liters: L, type: 'diesel' } }); level = Math.min(g.tankL, level + L); } }
    });
    // anomalies for the demo
    const v1 = M.veh('v1'); raw.push({ siteId: 'ryd', userId: 'u_omar', cat: 'fuel', vendor: vname('rayyan'), date: dayStr(5), cents: Math.round(60 * 2.18 * 100), status: 'approved', fuel: { kind: 'vehicle', refId: 'v1', liters: 60, type: 'petrol', odo: v1._odo + 540 } });
    raw.push({ siteId: 'ryd', userId: 'u_omar', cat: 'fuel', vendor: vname('rayyan'), date: dayStr(1), cents: Math.round(74 * 2.18 * 100), status: 'pending', stage: 0, fuel: { kind: 'vehicle', refId: 'v1', liters: 74, type: 'petrol', odo: v1._odo + 540 + 135 } });
    raw.push({ siteId: 'jub', userId: 'u_hamad', cat: 'fuel', vendor: vname('gulfdiesel'), date: dayStr(3), cents: Math.round(700 * 1.66 * 100), status: 'pending', stage: 0, fuel: { kind: 'generator', refId: 'g2', liters: 700, type: 'diesel' } });
    raw.push({ siteId: 'jub', userId: 'u_hamad', cat: 'fuel', vendor: vname('najd'), date: dayStr(19), cents: Math.round(70 * 2.18 * 100), status: 'rejected', rejectAt: 0, rejectNote: 'Odometer lower than last fill · قراءة العداد أقل من آخر تعبئة', fuel: { kind: 'vehicle', refId: 'v3', liters: 70, type: 'petrol', odo: 61000 }, forced: [{ code: 'fuel.odo_back', sev: 'high', p: { odo: 61000, prev: 61800 } }] });
    // regular spending until each site reaches its target
    const fuelSum = id => sum(raw.filter(r => r.siteId === id && r.status === 'approved'), r => r.cents);
    S.sites.forEach(s => {
      const users = siteUsers(s.id), cats = Object.keys(AMT), w = { maintenance: 14, spare_parts: 16, welding: 14, safety: 9, tools: 8, transport: 7, food: 7, office: 3, other: 3 }, span = s.kind === 'project' ? 150 : 185;
      let tot = fuelSum(s.id); const goal = s.budget * s.target;
      while (tot < goal) { const cat = wpick(cats.map(c => [c, w[c]])), [lo, hi] = AMT[cat], big = (cat === 'welding' || cat === 'maintenance' || cat === 'spare_parts') && rng() < .04;
        const sar = big ? R(18000, 34000) : lo + (hi - lo) * Math.pow(rng(), 2.3), cents = Math.round(sar * 100), off = RI(4, span - 1);
        raw.push({ siteId: s.id, userId: pick(users).id, cat, vendor: vname(wpick(CAT_VENDORS[cat])), date: dayStr(off), cents, status: 'approved' }); tot += cents; }
    });
    const pend = [['ryd', 'u_omar', 'spare_parts', 6200, 0], ['ryd', 'u_omar', 'maintenance', 2300, 0], ['jub', 'u_hamad', 'welding', 8800, 1], ['med', 'u_yousef', 'safety', 1450, 0], ['yan', 'u_yousef', 'welding', 31500, 2], ['dmm', 'u_hamad', 'tools', 3900, 0], ['jed', 'u_yousef', 'transport', 7400, 1], ['rwx', 'u_yousef', 'tools', 1280, 0], ['ryd', 'u_omar', 'food', 640, 0], ['yan', 'u_yousef', 'spare_parts', 12600, 1]];
    pend.forEach((p, i) => raw.push({ siteId: p[0], userId: p[1], cat: p[2], vendor: vname(wpick(CAT_VENDORS[p[2]])), date: dayStr(RI(0, 5)), cents: p[3] * 100, status: 'pending', stage: Math.min(p[4], M.needRoles(p[3] * 100, 'employee').length - 1) }));
    // an exact duplicate of an existing approved receipt, submitted again
    const base = raw.find(r => r.status === 'approved' && r.cat === 'spare_parts' && r.siteId === 'ryd' && dayDiff(today, r.date) > 8 && dayDiff(today, r.date) < 40);
    if (base) raw.push(Object.assign({}, base, { date: base.date, status: 'pending', stage: 0, userId: 'u_omar', fuel: null }));
    for (let i = 0; i < 8; i++) { const s = pick(S.sites.filter(x => x.kind !== 'branch')), cat = pick(['maintenance', 'tools', 'office', 'food', 'spare_parts']); raw.push({ siteId: s.id, userId: pick(siteUsers(s.id)).id, cat, vendor: vname(wpick(CAT_VENDORS[cat])), date: dayStr(RI(10, 120)), cents: RI(300, 4000) * 100, status: 'rejected', rejectAt: 0, rejectNote: pick(['Unreadable receipt · الإيصال غير مقروء', 'Not a company expense · ليس مصروفاً للشركة', 'Wrong site charged · موقع خاطئ']) }); }
    raw.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    const gm = 'u_gm';
    raw.forEach(r => {
      const sub = user(r.userId), need = M.needRoles(r.cents, sub.role), at0 = r.date + ' ' + pad(RI(8, 16)) + ':' + pad(RI(0, 59)), who = () => gm;
      const n = r.status === 'approved' ? need.length : r.status === 'pending' ? (r.stage || 0) : (r.rejectAt || 0);
      const e = { id: 'EXP-' + nextSeq('exp'), siteId: r.siteId, userId: r.userId, empId: sub.empId, catCode: r.cat, vendor: r.vendor, desc: '', date: r.date, cents: r.cents, vatCents: Math.round(r.cents * 15 / 115), receiptNo: 'R-' + RI(10000, 99999), status: r.status, createdAt: at0, need, steps: [], fuel: r.fuel || null, flags: [], dupOf: null, hasImg: false, file: null, ocr: null, corrected: [], rejectNote: r.rejectNote || null };
      let at = at0; for (let i = 0; i < n; i++) { at = shiftStamp(at, R(2, 20)); e.steps.push({ role: need[i], userId: who(need[i]), action: 'approve', at, note: '' }); }
      if (r.status === 'rejected') { at = shiftStamp(at, R(2, 20)); e.steps.push({ role: need[n], userId: who(need[n]), action: 'reject', at, note: r.rejectNote }); }
      if (e.date > today) e.date = today; r._e = e; S.expenses.push(e);
    });
    // base duplicate receipt number so the duplicate flag has something to match
    // flags: recompute fuel checks in date order for every fuel receipt (uses history before it)
    S.expenses.filter(e => e.fuel).forEach(e => { const r = raw.find(x => x._e === e); e.flags = r && r.forced ? r.forced : M.checkFuel(e.fuel, e.date, e.siteId, e.cents, e.id, e.userId); });
    const seen = {};
    S.expenses.forEach(e => { const k = M.vendorKey(e.vendor) + '|' + e.cents + '|' + e.date; if (seen[k] && e.status === 'pending') { e.flags.push({ code: 'dup.data', sev: 'high', p: { id: seen[k] } }); e.dupOf = seen[k]; e.receiptNo = S.expenses.find(x => x.id === seen[k]).receiptNo; } else if (!seen[k]) seen[k] = e.id; });
    // ledger: monthly funding that covers the month's approved spend, plus a site specific buffer
    S.sites.forEach(s => {
      const list = S.expenses.filter(e => e.siteId === s.id && e.status === 'approved'), byM = {}; list.forEach(e => { const m = e.date.slice(0, 7); byM[m] = (byM[m] || 0) + e.cents; });
      const months = Object.keys(byM).sort(), curM = today.slice(0, 7); let first = true;
      months.forEach(m => { const day = first ? s.startDate : m + '-01'; const need = byM[m], buf = m === curM ? s.fundBuf : 0, amt = Math.ceil((need + buf) / 100000) * 100000;
        S.ledger.push({ id: '', siteId: s.id, type: first ? 'opening' : 'replenishment', cents: amt, ref: '', at: day + ' 08:00', by: 'u_gm', note: '' }); first = false; });
      list.forEach(e => { const last = e.steps[e.steps.length - 1]; S.ledger.push({ id: '', siteId: s.id, type: 'expense', cents: -e.cents, ref: e.id, at: last.at, by: last.userId, note: '' }); });
      delete s.fundBuf; delete s.target;
    });
    S.ledger.sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : a.cents > b.cents ? -1 : 1); S.ledger.forEach(l => { l.id = 'L' + nextSeq('led'); });
    S.vehicles.forEach(v => { delete v._odo; delete v._lastOff; delete v.kmLo; delete v.kmHi; });
    // audit trail sample
    S.expenses.filter(e => e.status !== 'pending').slice(-60).forEach(e => { const last = e.steps[e.steps.length - 1]; S.audit.push({ at: last.at, by: last.userId, act: e.status === 'approved' ? 'expense.approve' : 'expense.reject', entity: e.id, p: { level: e.steps.length, of: e.need.length } }); });
    S.users.forEach(u => S.audit.push({ at: u.createdAt + ' 09:00', by: 'u_admin', act: 'user.create', entity: u.id, p: { role: u.role } }));
    S.audit.sort((a, b) => a.at < b.at ? -1 : 1);
    return S;
  };
  return M;
});
