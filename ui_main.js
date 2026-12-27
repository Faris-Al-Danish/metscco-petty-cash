/* ===== login, shell, bell, router, events ===== */
const DEMO = [['admin@metscco.com', 'Admin@2026', 'admin'], ['gm@metscco.com', 'Gm@2026', 'gm'], ['omar@metscco.com', 'Employee@2026', 'employee']];
function vLogin() {
  const lock = U.lockUntil > Date.now() ? Math.ceil((U.lockUntil - Date.now()) / 1000) : 0;
  return '<div class="login"><div class="lg-brand"><div class="lg-in">' + LOGO(76) + '<div class="lg-name">METSCCO</div><div class="lg-sub">' + T('Heavy Steel Industries', 'للصناعات الحديدية الثقيلة') + '</div><h2>' + T('Petty cash, under control.', 'العهدة النقدية تحت السيطرة.') + '</h2><ul><li>' + ic('check', 16) + T('Every receipt is the real image, reviewed by the right approver', 'كل فاتورة بصورتها الأصلية ويراجعها المعتمد المناسب') + '</li><li>' + ic('check', 16) + T('Project budgets with live warnings before they run out', 'ميزانيات المشاريع مع تحذيرات فورية قبل نفادها') + '</li><li>' + ic('check', 16) + T('Fuel checked against distance and generator tank levels', 'مطابقة الوقود مع المسافة ومستوى خزان المولدات') + '</li></ul></div></div>' +
    '<div class="lg-form"><div class="lg-tools"><button class="btn sm" data-act="lang">' + ic('globe', 14) + ' ' + (U.lang === 'ar' ? 'English' : 'العربية') + '</button><button class="btn sm icon" data-act="theme" aria-label="theme">' + ic(effTheme() === 'dark' ? 'sun' : 'moon', 15) + '</button></div>' +
    '<form class="lg-card" data-form="login" novalidate><div class="lg-h">' + LOGO(34) + '<div><b>Metscco Petty Cash</b><div class="sub">' + T('Sign in with your work email', 'سجّل الدخول ببريد العمل') + '</div></div></div>' +
    '<div class="f"><label for="lg-email">' + T('Email', 'البريد الإلكتروني') + '</label><input class="in" id="lg-email" type="email" dir="ltr" autocomplete="username" value="' + esc(U.loginEmail || '') + '" placeholder="name@metscco.com"></div>' +
    '<div class="f"><label for="lg-pw">' + T('Password', 'كلمة المرور') + '</label><input class="in" id="lg-pw" type="password" dir="ltr" autocomplete="current-password"></div>' +
    (U.loginErr ? '<div class="notice bad">' + ic('alert') + '<div>' + esc(U.loginErr) + '</div></div>' : '') + (lock ? '<div class="notice bad">' + ic('lock') + '<div>' + T('Too many attempts. Try again in ' + lock + ' seconds.', 'محاولات كثيرة. أعد المحاولة بعد ' + lock + ' ثانية.') + '</div></div>' : '') +
    '<button class="btn primary lg" type="submit"' + (lock ? ' disabled' : '') + '>' + ic('lock') + ' ' + T('Sign in', 'تسجيل الدخول') + '</button>' +
    '<p class="sub">' + T('Your role (administrator, employee, CEO…) comes from your account. You cannot choose it.', 'صلاحيتك (مدير نظام، موظف، رئيس تنفيذي…) تأتي من حسابك ولا يمكن اختيارها.') + '</p></form>' +
    '<div class="demo"><button class="lnk" data-act="demo">' + T('Demo accounts for testing', 'حسابات تجريبية للاختبار') + ' ' + (U.demo ? '▾' : '▸') + '</button>' + (U.demo ? '<table class="tbl sm"><tbody>' + DEMO.map(d => '<tr><td>' + esc(ROLE(d[2])) + '</td><td class="mono" dir="ltr">' + d[0] + '<br>' + d[1] + '</td><td><button class="btn sm" data-act="fill" data-e="' + d[0] + '" data-p="' + d[1] + '">' + T('Use', 'استخدم') + '</button></td></tr>').join('') + '</tbody></table><p class="sub">' + T('Other demo accounts: hamad@, yousef@, ahmed@, sultan@ (employees, password Employee@2026), manager.jubail@ and manager.madinah@ (Manager@2026), all @metscco.com. These are test accounts for this preview only.', 'حسابات أخرى: hamad@ و yousef@ و ahmed@ و sultan@ (موظفون، كلمة المرور Employee@2026) و manager.jubail@ و manager.madinah@ (Manager@2026) كلها @metscco.com. هذه حسابات اختبار لهذه المعاينة فقط.') + '</p><button class="btn sm" data-act="reset">' + ic('refresh', 13) + ' ' + T('Reset demo data', 'إعادة ضبط البيانات التجريبية') + '</button>' : '') + '</div></div></div>';
}
function navItems(u) {
  const r = u.role, q = M.queueFor(u).length, it = [];
  if (r !== 'employee') it.push(['dashboard', 'dashboard', T('Dashboard', 'لوحة المتابعة')], ['projects', 'folder', T('Projects & sites', 'المشاريع والمواقع')]);
  if (r === 'gm') it.push(['approvals', 'approve', T('Approvals', 'الاعتمادات'), q]);
  if (r !== 'employee') it.push(['expenses', 'receipt', T('All receipts', 'كل الفواتير')], ['vendors', 'store', T('Top vendors', 'أعلى الموردين')], ['fuel', 'drop', T('Fuel control', 'مراقبة الوقود')], ['cash', 'wallet', T('Cash & ledger', 'النقد والسجل')]);
  if (['admin', 'gm'].includes(r)) it.push(['audit', 'shield', T('Audit trail', 'سجل التدقيق')]);
  if (r === 'admin') it.push(['admin-users', 'admin', T('Administration', 'الإدارة')]);
  if (M.can(u, 'submit')) it.push(['submit', 'camera', T('Submit receipt', 'رفع فاتورة')], ['my', 'receipt', T('My receipts', 'فواتيري')]);
  return it;
}
const baseOf = r => /^project-/.test(r) ? 'projects' : /^vendor-/.test(r) ? 'vendors' : /^admin-/.test(r) ? 'admin-users' : r;
const defaultRoute = u => u.role === 'employee' ? 'submit' : 'dashboard';
function allowed(u, r) { const b = baseOf(r); if (b === 'projects' && /^project-/.test(r)) return u.role !== 'employee'; return navItems(u).some(n => n[0] === b) || (b === 'admin-users' && u.role === 'admin'); }
function seenIds(u) { try { return JSON.parse(LS.get('pcm2-seen-' + u.id) || '[]'); } catch (e) { return []; } }
function topbar(u) {
  const al = M.alertsFor(u), seen = seenIds(u), uns = al.filter(a => !seen.includes(a.id)), dark = effTheme() === 'dark';
  const bell = '<div class="bellw"><button class="btn icon bellb" data-act="bell" aria-label="' + T('Notifications', 'التنبيهات') + '">' + ic('bell', 18) + (uns.length ? '<b class="badge">' + (uns.length > 99 ? '99+' : uns.length) + '</b>' : '') + '</button>' +
    (U.bell ? '<div class="bellp" data-stop><div class="bp-h"><b>' + T('Notifications', 'التنبيهات') + '</b><button class="lnk" data-act="markread">' + T('Mark all read', 'تعليم الكل كمقروء') + '</button></div><div class="bp-l">' + (al.length ? al.slice(0, 25).map(a => '<button class="al ' + a.sev + (seen.includes(a.id) ? ' read' : '') + '" data-act="go" data-to="' + esc(a.link) + '" data-alert="' + esc(a.id) + '"><span class="dot"></span><span class="at">' + esc(alertText(a)) + '</span></button>').join('') : empty('check', T('You are all caught up.', 'لا توجد تنبيهات.'))) + '</div></div>' : '') + '</div>';
  const menu = '<div class="userw"><button class="chipu" data-act="menu"><span class="av">' + esc((nm(u) || '?').trim().charAt(0)) + '</span><span class="un"><b>' + esc(nm(u)) + '</b><small>' + esc(ROLE(u.role)) + ' · ' + esc(u.empId) + '</small></span></button>' + (U.menu ? '<div class="menup" data-stop><div class="mu-i"><b>' + esc(nm(u)) + '</b><div class="sub">' + esc(u.email) + '</div><div class="sub">' + esc(ROLE(u.role)) + ' · <span class="mono">' + esc(u.empId) + '</span></div></div>' + (u.role === 'admin' ? '<button class="mi" data-act="reset">' + ic('refresh', 14) + ' ' + T('Reset demo data', 'إعادة ضبط البيانات التجريبية') + '</button>' : '') + '<button class="mi" data-act="logout">' + ic('logout', 14) + ' ' + T('Sign out', 'تسجيل الخروج') + '</button></div>' : '') + '</div>';
  return '<header class="topbar"><div class="tb-in"><a class="brand" href="#' + defaultRoute(u) + '" data-go="' + defaultRoute(u) + '">' + LOGO(30) + '<span class="bn"><b>Metscco</b> <span>Petty Cash</span></span></a><span class="grow"></span><span class="livepill" data-tip="' + esc(T('Changes from other tabs appear instantly', 'التغييرات من التبويبات الأخرى تظهر فوراً')) + '"><i></i>' + T('Live', 'مباشر') + '</span>' +
    bell + '<button class="btn sm" data-act="lang" aria-label="language">' + ic('globe', 14) + ' ' + (U.lang === 'ar' ? 'EN' : 'ع') + '</button><button class="btn sm icon" data-act="theme" aria-label="theme" data-tip="' + esc(dark ? T('Light mode', 'الوضع الفاتح') : T('Dark mode', 'الوضع الداكن')) + '">' + ic(dark ? 'sun' : 'moon', 15) + '</button>' + menu + '</div></header>';
}
function render() {
  const app = $('#app'); if (!app) return;
  $$('form[data-form]', app).forEach(f => { const k = f.dataset.form; if (!/^(login|up|cash|progress)$/.test(k)) U.draft[k] = collect(f); });
  const ae = document.activeElement, fk = ae && ae.matches && ae.matches('input,textarea,select') ? { sel: ae.id ? '#' + ae.id : ae.dataset.f ? '[data-f="' + ae.dataset.f + '"]' : ae.dataset.up ? '[data-up="' + ae.dataset.up + '"]' : ae.dataset.k ? '[data-k="' + ae.dataset.k + '"]' : null, s: ae.selectionStart, e: ae.selectionEnd } : null;
  const u = curUser();
  if (!u) { app.innerHTML = vLogin(); drawAll(); return; }
  if (!allowed(u, U.route)) U.route = defaultRoute(u);
  const r = U.route; let body;
  try { body = /^project-/.test(r) ? vProject(r.slice(8)) : /^vendor-/.test(r) ? vVendor(r.slice(7)) : /^admin-/.test(r) ? vAdmin(r) : ({ dashboard: vDashboard, projects: vProjects, approvals: vApprovals, expenses: vExpenses, vendors: vVendors, fuel: vFuel, cash: vCash, audit: vAudit, submit: vSubmit, my: vMine }[r] || vDashboard)(); }
  catch (e) { console.error(e); body = '<div class="notice bad">' + ic('alert') + '<div>' + esc(String(e && e.message || e)) + '</div></div>'; }
  const nav = navItems(u), base = baseOf(r);
  app.innerHTML = topbar(u) + '<div class="shell"><nav class="side" aria-label="Main">' + nav.map(n => '<a class="nv' + (n[0] === base ? ' on' : '') + '" href="#' + n[0] + '" data-go="' + n[0] + '">' + ic(n[1], 17) + '<span>' + n[2] + '</span>' + (n[3] ? '<b class="nb">' + n[3] + '</b>' : '') + '</a>').join('') + '</nav><main class="main" id="main">' + body + '</main></div>' +
    (U.modal && M.exp(U.modal) ? expModal(M.exp(U.modal)) : '') + dlgHtml();
  drawAll(); paintToast();
  if (fk && fk.sel) { const el = $(fk.sel); if (el) { el.focus(); try { if (fk.s != null) el.setSelectionRange(fk.s, fk.e); } catch (e) { } } }
}
function go(to) { if (!to) return; if (/^expense-/.test(to)) { U.modal = to.slice(8); U.zoom = 1; U.modalErr = ''; U.bell = false; return render(); } U.bell = false; U.menu = false; U.modal = null; if (location.hash.slice(1) === to) { U.route = to; render(); } else location.hash = to; }
function readRoute() { U.route = decodeURIComponent((location.hash || '').slice(1)); }
window.addEventListener('hashchange', () => { readRoute(); U.bell = false; U.menu = false; U.dlg = null; U.errs = {}; render(); window.scrollTo(0, 0); });

/* ---- events ---- */
const saveSeen = (u, ids) => LS.set('pcm2-seen-' + u.id, JSON.stringify(Array.from(new Set(seenIds(u).concat(ids))).slice(-300)));
function afterAdmin(res, form, okMsg) { if (res.ok) { delete U.draft[form]; U.errs = {}; U.dlg = null; toast(okMsg); render(); return true; } setErrs(form, res.errors); toast(MSG(res), true); render(); return false; }
document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-act],[data-go]'); const u = curUser();
  if (U.bell && !ev.target.closest('.bellw')) { U.bell = false; if (!t) render(); }
  if (U.menu && !ev.target.closest('.userw')) { U.menu = false; if (!t) render(); }
  if (!t) return;
  if (t.classList.contains('modal-bg') && ev.target.closest('.modal')) return;
  if (t.dataset.go && !t.dataset.act) { if (t.tagName === 'A') ev.preventDefault(); if (t.dataset.site) U.f.site = t.dataset.site; return go(t.dataset.go); }
  const a = t.dataset.act, id = t.dataset.id;
  switch (a) {
    case 'go': if (t.dataset.alert && u) saveSeen(u, [t.dataset.alert]); return go(t.dataset.to);
    case 'open': U.modal = id; U.zoom = 1; U.modalErr = ''; return render();
    case 'close': U.modal = null; U.modalErr = ''; return render();
    case 'zoom': U.zoom = t.dataset.v === '0' ? 1 : clamp(U.zoom + (t.dataset.v === '1' ? 0.5 : -0.5), 1, 4); return render();
    case 'approve': case 'reject': { const note = ($('#anote') || {}).value || '', r = a === 'approve' ? M.approve(id, u, note) : M.reject(id, u, note); if (!r.ok) { U.modalErr = MSG(r); return render(); } U.modalErr = ''; toast(a === 'reject' ? T('Receipt rejected.', 'تم رفض الفاتورة.') : r.final ? T('Final approval done. The expense was posted to the site ledger.', 'تم الاعتماد النهائي وترحيل المصروف لسجل الموقع.') : T('Approved. It moved to the next level.', 'تم الاعتماد وتحويلها للمستوى التالي.')); U.modal = null; return render(); }
    case 'more': U.f.limit += 30; return render();
    case 'pkind': U.f.pkind = t.dataset.v; return render();
    case 'theme': applyTheme(effTheme() === 'dark' ? 'light' : 'dark'); return render();
    case 'lang': applyLang(U.lang === 'ar' ? 'en' : 'ar'); return render();
    case 'bell': ev.stopPropagation(); U.bell = !U.bell; U.menu = false; return render();
    case 'markread': if (u) saveSeen(u, M.alertsFor(u).map(x => x.id)); return render();
    case 'menu': ev.stopPropagation(); U.menu = !U.menu; U.bell = false; return render();
    case 'logout': SS.del('pcm2-user'); U.user = null; U.menu = false; U.up = null; U.modal = null; location.hash = ''; return render();
    case 'demo': U.demo = !U.demo; return render();
    case 'fill': U.loginEmail = t.dataset.e; render(); $('#lg-pw').value = t.dataset.p; return;
    case 'reset': resetDemo(); SS.del('pcm2-user'); U.user = null; U.modal = null; U.menu = false; U.up = null; U.draft = {}; toast(T('Demo data was reset.', 'تمت إعادة ضبط البيانات التجريبية.')); return render();
    case 'genpw': { const c = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ', d = '23456789', r = n => Array.from({ length: n }, () => (c)[Math.floor(Math.random() * c.length)]).join(''); $('#nu-pw').value = r(6) + Array.from({ length: 3 }, () => d[Math.floor(Math.random() * d.length)]).join('') + '@'; return; }
    case 'dlg': U.dlg = { d: t.dataset.d, id }; U.errs = {}; delete U.draft.dlg; return render();
    case 'dlg-close': U.dlg = null; U.errs = {}; return render();
    case 'utoggle': { const x = M.user(id), r = M.updateUser(id, { active: !x.active }, u); if (!r.ok) toast(MSG(r), true); return render(); }
    case 'site-reopen': { const r = M.reopenSite(id, u); toast(r.ok ? T('Site reopened.', 'تمت إعادة فتح الموقع.') : MSG(r), !r.ok); return render(); }
    case 'dlg-ok': {
      const d = U.dlg, f = $('.modal [data-form="dlg"]'), v = f ? collect(f) : {}; let r;
      if (d.d === 'pw') r = M.resetPassword(d.id, v.password, u);
      else if (d.d === 'user-edit') r = M.updateUser(d.id, { name: v.name, nameAr: v.nameAr, role: v.role, sites: v.sites || [] }, u);
      else if (d.d === 'del-user') r = M.deleteUser(d.id, u); else if (d.d === 'del-site') r = M.deleteSite(d.id, u); else if (d.d === 'del-veh') r = M.deleteFleet('vehicle', d.id, u); else if (d.d === 'del-gen') r = M.deleteFleet('generator', d.id, u);
      else if (d.d === 'site-close') r = M.closeSite(d.id, u, v.reason); else if (d.d === 'site-edit') r = M.editSite(d.id, v, u);
      else if (d.d === 'veh-edit') r = M.saveVehicle(Object.assign({}, v, { odo: '0' }), u, d.id); else if (d.d === 'gen-edit') r = M.saveGenerator(v, u, d.id);
      return afterAdmin(r, 'dlg', T('Saved.', 'تم الحفظ.'));
    }
  }
});
document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.id === 'lg-email') U.loginEmail = t.value;
  if (t.dataset.up) { const k = t.dataset.up; U.up[k] = t.value; delete U.up.auto[k]; }
  else if (t.dataset.f === 'q') { U.f.q = t.value; U.f.limit = 30; clearTimeout(render.q); render.q = setTimeout(render, 160); }
  else if (t.dataset.pr !== undefined) { const p = $('#pv'); if (p) p.textContent = t.value + '%'; }
});
document.addEventListener('change', ev => {
  const t = ev.target, u = curUser();
  if (t.matches('[data-file]') && t.files && t.files[0]) return onFile(t.files[0]);
  if (t.dataset.up) { const k = t.dataset.up; U.up[k] = t.value; delete U.up.auto[k]; if (k === 'siteId' || k === 'fk') U.up.fref = ''; if (t.tagName === 'SELECT') return render(); return; }
  if (t.dataset.f && t.dataset.f !== 'q') { U.f[t.dataset.f] = t.value; U.f.limit = 30; return render(); }
  if (t.dataset.urole) { const r = M.updateUser(t.dataset.urole, { role: t.value }, u); toast(r.ok ? T('Role updated.', 'تم تحديث الصلاحية.') : MSG(r), !r.ok); return render(); }
});
document.addEventListener('submit', ev => {
  ev.preventDefault(); const f = ev.target, form = f.dataset.form, u = curUser(), v = collect(f);
  if (form === 'login') {
    const r = M.login($('#lg-email').value, $('#lg-pw').value); U.loginEmail = $('#lg-email').value;
    if (!r.ok) { U.loginErr = r.code === 'LOCKED' ? '' : T('Email or password is incorrect.', 'البريد أو كلمة المرور غير صحيحة.'); if (r.code === 'LOCKED') U.lockUntil = Date.now() + r.seconds * 1000; return render(); }
    U.loginErr = ''; U.lockUntil = 0; U.user = r.user.id; SS.set('pcm2-user', r.user.id); U.loginEmail = ''; U.up = null; location.hash = defaultRoute(r.user); readRoute(); return render();
  }
  if (form === 'up') return doSubmit();
  if (form === 'nu') return afterAdmin(M.createUser(v, u), 'nu', T('User created.', 'تم إنشاء المستخدم.'));
  if (form === 'ns') return afterAdmin(M.createSite(v, u), 'ns', T('Site created.', 'تم إنشاء الموقع.'));
  if (form === 'nv') return afterAdmin(M.saveVehicle(v, u), 'nv', T('Vehicle added.', 'تمت إضافة المركبة.'));
  if (form === 'ng') return afterAdmin(M.saveGenerator(v, u), 'ng', T('Generator added.', 'تمت إضافة المولد.'));
  if (form === 'rs') return afterAdmin(M.updateSettings(v, u), 'rs', T('Rules saved.', 'تم حفظ القواعد.'));
  if (form === 'cash') { const r = M.postCash(U.f.cashSite || M.visibleSites(u)[0].id, 'replenishment', $('#camt').value, $('#cref').value, u); if (!r.ok) { setErrs('', r.errors || {}); U.errs = r.errors || {}; toast(MSG(r), true); return render(); } toast(T('Cash posted to the ledger.', 'تم ترحيل النقد للسجل.')); return render(); }
  if (form === 'progress') { const r = M.setProgress(U.route.slice(8), { progress: $('#prg').value, endDate: $('#pend').value, note: $('#pnote').value }, u); if (!r.ok) { U.errs = r.errors || {}; toast(MSG(r), true); return render(); } U.errs = {}; toast(T('Progress saved.', 'تم حفظ التقدم.')); return render(); }
});
document.addEventListener('keydown', ev => { if (ev.key === 'Escape') { if (U.dlg) { U.dlg = null; render(); } else if (U.modal) { U.modal = null; render(); } else if (U.bell || U.menu) { U.bell = U.menu = false; render(); } } });
window.addEventListener('resize', () => { clearTimeout(window.__rz); window.__rz = setTimeout(drawAll, 120); });
mqDark.addEventListener && mqDark.addEventListener('change', () => { if (!document.documentElement.dataset.theme) render(); });

/* ---- live sync between tabs ---- */
window.addEventListener('storage', ev => {
  if (ev.key !== KEY || !ev.newValue) return; let o; try { o = JSON.parse(ev.newValue); } catch (e) { return; } if (!o || o.v !== 3) return;
  const old = M.get(), prev = {}; old.expenses.forEach(e => { prev[e.id] = e.status + ':' + e.steps.length; }); M.load(o); const u = curUser();
  if (u && !M.user(u.id)) { U.user = null; SS.del('pcm2-user'); return render(); }
  if (u) { const vis = M.visibleExpenses(u), news = vis.filter(e => !(e.id in prev)), chg = vis.filter(e => e.id in prev && prev[e.id] !== e.status + ':' + e.steps.length), mineQ = M.queueFor(u).filter(e => news.includes(e) || chg.includes(e));
    if (mineQ.length) toast(T('New receipt waiting for you: ' + mineQ[0].id, 'فاتورة جديدة بانتظارك: ' + mineQ[0].id)); else if (news.length) toast(T('New receipt ' + news[0].id + ' from ' + userName(news[0].userId), 'فاتورة جديدة ' + news[0].id + ' من ' + userName(news[0].userId))); else if (chg.length) toast(T('Receipt ' + chg[0].id + ' was updated: ' + STATUS(chg[0].status), 'تم تحديث الفاتورة ' + chg[0].id + ': ' + STATUS(chg[0].status))); }
  render();
});
(function init() {
  loadState(); readRoute(); const sid = SS.get('pcm2-user'); if (sid && M.user(sid) && M.user(sid).active) U.user = sid;
  if (U.user && !U.route) U.route = defaultRoute(curUser());
  render();
})();
