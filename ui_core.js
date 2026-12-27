/* ===== core: helpers, state, i18n, theme, persistence, charts ===== */
const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mem = {};
const store = (kind) => ({ get(k) { try { return window[kind].getItem(k); } catch (e) { return mem[kind + k] == null ? null : mem[kind + k]; } }, set(k, v) { try { window[kind].setItem(k, v); return true; } catch (e) { mem[kind + k] = v; return false; } }, del(k) { try { window[kind].removeItem(k); } catch (e) { delete mem[kind + k]; } } });
const LS = store('localStorage'), SS = store('sessionStorage');
const U = { lang: 'en', user: null, route: '', modal: null, toast: null, f: { period: '90', q: '', site: '', status: '', cat: '', limit: 30, pkind: '', vcat: '', vsite: '' }, up: null, form: null, errs: {}, bell: false, menu: false, demo: false, lockUntil: 0, loginErr: '', seen: {}, zoom: 1, ai: null };
const T = (en, ar) => U.lang === 'ar' ? ar : en;
const nm = o => !o ? '' : (U.lang === 'ar' && o.nameAr ? o.nameAr : o.name);
const siteName = id => { const s = M.site(id); return s ? nm(s) : id; };
const cityName = s => U.lang === 'ar' && s.cityAr ? s.cityAr : s.city;
const userName = id => { const u = M.user(id); return u ? nm(u) : id; };
const catName = c => { const x = M.catBy(c); return x ? (U.lang === 'ar' ? x.ar : x.en) : c; };
const vendorLabel = raw => { const r = M.vendorRef(raw); return r ? (U.lang === 'ar' ? r.ar : r.en) : raw; };
const vehName = v => (U.lang === 'ar' && v.ar ? v.ar : v.en) + ' · ' + v.plate;
const cur = () => T('SAR', 'ر.س');
const num = h => '<span class="num">' + h + '</span>';
const money = (c, d) => num((d ? M.fmt(c) : M.fmt0(c)) + ' <i class="cu">' + cur() + '</i>');
const moneyTxt = c => M.fmt0(c) + ' ' + cur();
const pct1 = v => (Math.round(v * 10) / 10).toFixed(1) + '%';
const ROLE = r => ({ employee: T('Site user', 'مستخدم موقع'), gm: T('General Manager', 'المدير العام'), admin: T('Administrator', 'مدير النظام') }[r] || r);
const KIND = k => ({ factory: T('Factory', 'مصنع'), branch: T('Branch', 'فرع'), project: T('Project', 'مشروع') }[k] || k);
const STATUS = s => ({ pending: T('In approval', 'قيد الاعتماد'), approved: T('Approved', 'معتمد'), rejected: T('Rejected', 'مرفوض') }[s] || s);
const LEVEL = l => ({ ok: T('On track', 'ضمن الحد'), high: T('High', 'مرتفع'), crit: T('Critical', 'حرج') }[l]);
const fuelType = f => f === 'petrol' ? T('Petrol', 'بنزين') : T('Diesel', 'ديزل');
const dstr = d => d ? d.slice(0, 10) : '';
const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
const pctOf = (a, b) => b ? a / b * 100 : 0;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const IC = { dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>', approve: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>', store: '<path d="M3 9l1.5-5h15L21 9"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 12v8h14v-8"/>',
  drop: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>', wallet: '<path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h12"/><circle cx="16" cy="13.5" r="1.2"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z"/>', users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14a5 5 0 0 1 4.5 5"/>',
  admin: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>', bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"/>', moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>', camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v4h16v-4"/>', plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>', check: '<path d="M5 12.5l4.5 4.5L19 7"/>', chev: '<path d="M9 6l6 6-6 6"/>', lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  logout: '<path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H9"/>', building: '<path d="M4 21V5l8-2 8 2v16"/><path d="M9 9h2M13 9h2M9 13h2M13 13h2M10 21v-4h4v4"/>', car: '<path d="M4 15l1.8-6h12.4L20 15v4h-3v-2H7v2H4z"/><circle cx="7.5" cy="14" r="1"/><circle cx="16.5" cy="14" r="1"/>',
  zap: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>', refresh: '<path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>', eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', trend: '<path d="M3 17l6-6 4 4 8-9"/><path d="M15 6h6v6"/>',
  zin: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4M8.5 11h5M11 8.5v5"/>', zout: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4M8.5 11h5"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>', ai: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>', key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>', flag: '<path d="M5 21V4M5 4h12l-2 4 2 4H5"/>' };
const ic = (n, s) => '<svg class="ic" width="' + (s || 16) + '" height="' + (s || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (IC[n] || '') + '</svg>';

const LOGO = (px) => '<svg class="logo" width="' + px + '" height="' + px + '" viewBox="0 0 100 100" role="img" aria-label="Metscco"><g fill="none" stroke-linejoin="round">' +
  '<rect x="5.5" y="22.5" width="32.5" height="55" rx="6" stroke="#C79020" stroke-width="11"/><rect x="62" y="22.5" width="32.5" height="55" rx="6" stroke="#C79020" stroke-width="11"/>' +
  '<rect x="22" y="5" width="56" height="34" rx="6" stroke="#1F3A7D" stroke-width="10"/><rect x="22" y="61" width="56" height="34" rx="6" stroke="#1F3A7D" stroke-width="10"/></g>' +
  '<g fill="#C79020"><rect x="32.2" y="34" width="11" height="10"/><rect x="17" y="72" width="10" height="11"/><rect x="56.8" y="56" width="11" height="10"/><rect x="73" y="17" width="10" height="11"/></g></svg>';

/* ---- theme + language ---- */
const mqDark = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : { matches: false, addEventListener() { } };
const effTheme = () => document.documentElement.dataset.theme || (mqDark.matches ? 'dark' : 'light');
function applyTheme(t) { document.documentElement.dataset.theme = t; LS.set('pcm2-theme', t); }
function applyLang(l) { U.lang = l; document.documentElement.lang = l; document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr'; LS.set('pcm2-lang', l); document.title = 'Metscco Petty Cash'; }
(function initPrefs() { const t = LS.get('pcm2-theme'); if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t; const l = LS.get('pcm2-lang'); applyLang(l === 'ar' || l === 'en' ? l : (/^ar/i.test(navigator.language || '') ? 'ar' : 'en')); })();

/* ---- persistence + images ---- */
const KEY = 'pcm2-state', IMG = id => 'pcm2-img-' + id;
let canStore = true;
M.persist = st => { canStore = LS.set(KEY, JSON.stringify(st)); };
function loadState() { const raw = LS.get(KEY); if (raw) { try { const o = JSON.parse(raw); if (o && o.v === 3) { M.load(o); return; } } catch (e) { } } M.seed(new Date()); M.persist(M.get()); }
function resetDemo() { Object.keys(localStorage).filter(k => k.indexOf('pcm2-img-') === 0).forEach(k => LS.del(k)); LS.del(KEY); M.resetLoginLocks(); M.seed(new Date()); M.persist(M.get()); }
const getImg = id => LS.get(IMG(id)) || mem['img' + id] || null;
function putImg(id, data) { if (!LS.set(IMG(id), data)) { mem['img' + id] = data; return false; } return true; }
function curUser() { return U.user ? M.user(U.user) : null; }

/* ---- toasts + tooltip ---- */
let toastT = 0;
function toast(msg, bad) { U.toast = { msg, bad }; paintToast(); clearTimeout(toastT); toastT = setTimeout(() => { U.toast = null; paintToast(); }, 4200); }
function paintToast() { let el = $('#toast'); if (!el) return; if (!U.toast) { el.hidden = true; return; } el.hidden = false; el.className = 'toast' + (U.toast.bad ? ' bad' : ''); el.textContent = U.toast.msg; }
const tipEl = document.createElement('div'); tipEl.className = 'tip'; tipEl.hidden = true; document.body.appendChild(tipEl);
document.addEventListener('pointermove', e => { const t = e.target.closest && e.target.closest('[data-tip]'); if (!t) { tipEl.hidden = true; return; } tipEl.textContent = t.dataset.tip; tipEl.hidden = false; const w = tipEl.offsetWidth, h = tipEl.offsetHeight; let x = e.clientX + 14, y = e.clientY + 16; if (x + w > innerWidth - 8) x = e.clientX - w - 14; if (y + h > innerHeight - 8) y = e.clientY - h - 12; tipEl.style.left = Math.max(6, x) + 'px'; tipEl.style.top = Math.max(6, y) + 'px'; });
document.addEventListener('pointerleave', () => { tipEl.hidden = true; }, true);

/* ---- error text ---- */
const ERR = c => ({ REQUIRED: T('Required', 'مطلوب'), BAD_EMAIL: T('Enter a valid email', 'أدخل بريداً صحيحاً'), DUPLICATE: T('Already in use', 'مستخدم مسبقاً'), BAD_EMPID: T('Format MS-0000', 'الصيغة MS-0000'),
  WEAK_PASSWORD: T('At least 8 characters with a letter and a number', '8 خانات على الأقل مع حرف ورقم'), BAD_VENDOR: T('Enter the name printed on the receipt', 'أدخل الاسم المطبوع على الفاتورة'), FUTURE: T('Date is in the future', 'التاريخ في المستقبل'),
  TOO_OLD: T('Older than 90 days', 'أقدم من 90 يوماً'), BAD_AMOUNT: T('Enter a valid number', 'أدخل رقماً صحيحاً'), TOO_BIG: T('Amount is too large', 'المبلغ كبير جداً'), VAT_TOO_BIG: T('VAT cannot exceed the total', 'الضريبة أكبر من الإجمالي'),
  NO_FILE: T('Attach the receipt image', 'أرفق صورة الفاتورة'), SITE_CLOSED: T('This site is closed', 'الموقع مغلق'), BAD_CODE: T('2-12 letters, digits or dashes', '2-12 حرفاً أو رقماً أو شرطة'), OVER_BUDGET: T('Exceeds the budget', 'يتجاوز الميزانية'),
  BAD_DATE: T('End is before start', 'النهاية قبل البداية'), BAD_L3: T('Must be higher than level 2', 'يجب أن يكون أعلى من المستوى 2'), BAD_THRESH: T('High < Critical ≤ 100', 'مرتفع < حرج ≤ 100') }[c] || c);
const fieldErr = k => U.errs[k] ? '<span class="err">' + ic('alert', 13) + '<span>' + esc(ERR(U.errs[k])) + '</span></span>' : '';
const MSG = r => ({ FORBIDDEN: T('You do not have permission for this action.', 'ليست لديك صلاحية لهذا الإجراء.'), NEEDS_NOTE: T('A written note is required (at least 5 characters).', 'الملاحظة مطلوبة (5 أحرف على الأقل).'),
  NEEDS_OVERDRAFT_NOTE: T('The site cash balance is lower than this amount. Write the reason to approve.', 'رصيد الموقع أقل من المبلغ. اكتب السبب لإتمام الاعتماد.'), HAS_CUSTODY: T('This user holds vehicles or generators. Reassign them first.', 'المستخدم مسؤول عن مركبات أو مولدات. انقل عهدتها أولاً.'), BAD_CUSTODIAN: T('This person is not assigned to the chosen site', 'هذا الشخص غير مخصص للموقع المختار'), HAS_HISTORY: T('This record has history, so it cannot be deleted. Deactivate or close it instead.', 'السجل له تاريخ ولا يمكن حذفه. عطّله أو أغلقه بدلاً من ذلك.'),
  LAST_ADMIN: T('At least one active administrator is required.', 'يجب أن يبقى مدير نظام نشط واحد على الأقل.'), SELF_CHANGE: T('You cannot do this to your own account.', 'لا يمكنك تنفيذ هذا على حسابك.'), OPEN_EXPENSES: T('Resolve the pending receipts first.', 'أنهِ الفواتير المعلقة أولاً.'),
  OVER_BUDGET: T('Total funding would exceed the site budget.', 'إجمالي التمويل سيتجاوز ميزانية الموقع.'), VALIDATION: T('Fix the highlighted fields.', 'صحّح الحقول المظللة.'), NOT_FOUND: T('Not found.', 'غير موجود.') }[r.code] || r.message);

/* ---- charts ---- */
const CH = {}; let chSeq = 0;
const chartHost = spec => { const id = 'c' + (++chSeq); CH[id] = spec; return '<div class="chart" data-ch="' + id + '" style="height:' + (spec.h || 220) + 'px"></div>'; };
function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
const kfmt = v => v >= 1e6 ? (v / 1e6).toFixed(v % 1e6 ? 1 : 0) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(v % 1e3 ? 1 : 0) + 'k' : String(Math.round(v));
function drawCols(el, spec) {
  const W = el.clientWidth || 400, H = el.clientHeight || 220, m = { l: 44, r: 8, t: 10, b: 24 }, iw = W - m.l - m.r, ih = H - m.t - m.b, n = spec.labels.length;
  const totals = spec.labels.map((_, i) => sum(spec.series, s => s.data[i])), max = niceMax(Math.max.apply(null, totals.concat([1]))), bw = Math.min(46, iw / n * 0.62), step = iw / n;
  let g = '', ticks = 4;
  for (let i = 0; i <= ticks; i++) { const v = max * i / ticks, y = m.t + ih - v / max * ih; g += '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + y + '" y2="' + y + '" class="gl"/><text x="' + (m.l - 6) + '" y="' + (y + 3) + '" text-anchor="end" class="ax">' + kfmt(v) + '</text>'; }
  spec.labels.forEach((lb, i) => {
    const x = m.l + step * i + (step - bw) / 2; let y = m.t + ih; const tipRows = [];
    spec.series.forEach((s, k) => { const v = s.data[i]; if (v <= 0) return; const h = v / max * ih, hh = Math.max(1, h - (k < spec.series.length - 1 ? 1 : 0)); y -= h; tipRows.push(s.name + ': ' + spec.fmt(v));
      g += '<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + hh + '" rx="2" fill="var(' + s.color + ')" data-tip="' + esc(lb + ' · ' + s.name + ': ' + spec.fmt(v) + (spec.series.length > 1 ? '  |  ' + T('Total', 'الإجمالي') + ': ' + spec.fmt(totals[i]) : '')) + '"/>'; });
    g += '<rect x="' + (m.l + step * i) + '" y="' + m.t + '" width="' + step + '" height="' + ih + '" fill="transparent" data-tip="' + esc(lb + ' · ' + T('Total', 'الإجمالي') + ': ' + spec.fmt(totals[i])) + '"/>';
    g += '<text x="' + (x + bw / 2) + '" y="' + (H - 7) + '" text-anchor="middle" class="ax">' + esc(lb) + '</text>';
    if (totals[i] > 0) g += '<text x="' + (x + bw / 2) + '" y="' + (m.t + ih - totals[i] / max * ih - 5) + '" text-anchor="middle" class="vl">' + kfmt(totals[i]) + '</text>';
  });
  el.innerHTML = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(spec.title || '') + '">' + g + '</svg>';
}
function drawAll() { $$('[data-ch]').forEach(el => { const s = CH[el.dataset.ch]; if (s) drawCols(el, s); }); }
const legend = series => '<div class="legend">' + series.map(s => '<span><i style="background:var(' + s.color + ')"></i>' + esc(s.name) + '</span>').join('') + '</div>';
const SER = ['--s1', '--s2', '--s3', '--s4', '--s5', '--s6', '--s7', '--s8'];
function ring(pctv, size, label, cls) {
  const r = size / 2 - 7, c = 2 * Math.PI * r, v = clamp(pctv, 0, 100);
  return '<div class="ring ' + (cls || '') + '" style="width:' + size + 'px;height:' + size + 'px"><svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '"><circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" class="rg-bg"/><circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" class="rg-fg" stroke-dasharray="' + (c * v / 100) + ' ' + c + '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')"/></svg><b>' + esc(label) + '</b></div>';
}
function budgetBar(st, big) {
  const used = clamp(st.used, 0, 100), pend = clamp(st.withPend, 0, 100) - used, S = M.get().settings;
  const tip = T('Spent ', 'المصروف ') + pct1(st.used) + ' · ' + T('pending ', 'معلق ') + pct1(st.withPend - st.used) + ' · ' + T('thresholds ', 'الحدود ') + S.highAt + '% / ' + S.critAt + '%';
  return '<div class="bud' + (big ? ' big' : '') + '" data-tip="' + esc(tip) + '"><div class="bud-track"><i class="bud-fill lv-' + st.level + '" style="inline-size:' + used + '%"></i>' + (pend > 0 ? '<i class="bud-pend" style="inset-inline-start:' + used + '%;inline-size:' + pend + '%"></i>' : '') +
    '<b class="bud-tick" style="inset-inline-start:' + S.highAt + '%"></b><b class="bud-tick" style="inset-inline-start:' + S.critAt + '%"></b></div></div>';
}
const pill = (cls, text, icon) => '<span class="pill ' + cls + '">' + (icon ? ic(icon, 12) : '') + esc(text) + '</span>';
const lvPill = l => pill(l === 'crit' ? 'crit' : l === 'high' ? 'warn' : 'good', LEVEL(l), l === 'ok' ? 'check' : 'alert');
const stPill = s => pill(s === 'approved' ? 'good' : s === 'rejected' ? 'crit' : 'info', STATUS(s), s === 'approved' ? 'check' : s === 'rejected' ? 'x' : 'clock');
const opts = (list, sel, blank) => (blank != null ? '<option value="">' + esc(blank) + '</option>' : '') + list.map(o => '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(sel) ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('');
const rowHead = (title, sub, right) => '<div class="ph"><div><h2>' + title + '</h2>' + (sub ? '<div class="sub">' + sub + '</div>' : '') + '</div>' + (right ? '<div class="ph-r">' + right + '</div>' : '') + '</div>';
const panel = (head, body, cls) => '<section class="panel ' + (cls || '') + '">' + head + '<div class="pb">' + body + '</div></section>';
const empty = (icn, msg) => '<div class="empty">' + ic(icn, 28) + '<div>' + msg + '</div></div>';
const kpi = (label, value, sub, tone, icn) => '<div class="tile ' + (tone || '') + '"><div class="tl">' + (icn ? ic(icn, 15) : '') + '<span>' + label + '</span></div><div class="tv">' + value + '</div><div class="ts">' + (sub || '&nbsp;') + '</div></div>';
const delta = (v, upIsBad) => v == null ? '' : '<span class="dl ' + ((v > 0) === !!upIsBad ? 'bad' : 'good') + '">' + (v > 0 ? '▲' : '▼') + ' ' + Math.abs(Math.round(v * 10) / 10) + '%</span>';
