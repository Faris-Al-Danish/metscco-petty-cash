const M=require('../src/model.js'); const crypto=require('crypto');
let pass=0,fail=0; const T=(n,c,x)=>{ if(c){pass++;} else {fail++; console.log('FAIL',n,x===undefined?'':x);} };
T('sha256 abc', M.sha256('abc')===crypto.createHash('sha256').update('abc').digest('hex'));
T('sha256 long', M.sha256('x'.repeat(200)+'é')===crypto.createHash('sha256').update('x'.repeat(200)+'é').digest('hex'));
const now=new Date('2026-12-23T10:00:00'); M.setClock(()=>now); const S=M.seed(now);
console.log('expenses',S.expenses.length,'ledger',S.ledger.length,'audit',S.audit.length,'json KB',Math.round(JSON.stringify(S).length/1024));
S.sites.forEach(s=>{ const x=M.siteStats(s.id); console.log(s.id.padEnd(4), 'budget',M.fmt0(x.budget).padStart(9),'spent',M.fmt0(x.spent).padStart(9), x.used.toFixed(1)+'%', x.level, 'bal',M.fmt0(x.balance).padStart(7),'runway',x.runway&&x.runway.toFixed(1),'pend',M.fmt0(x.pending)); });
S.sites.forEach(s=>T('balance>=0 '+s.id, M.balance(s.id)>=0, M.balance(s.id)));
// ledger never negative at any time
S.sites.forEach(s=>{ let b=0, min=0; S.ledger.filter(l=>l.siteId===s.id).forEach(l=>{b+=l.cents; if(b<min)min=b;}); T('ledger running>=0 '+s.id,min>=0,min); });
const flagged=S.expenses.filter(e=>e.flags.length); console.log('flagged',flagged.map(e=>e.id+':'+e.status+':'+e.flags.map(f=>f.code).join('+')).join(' | '));
const al=M.alertsFor(S.users.find(u=>u.id==='u_gm')); console.log('ceo alerts',al.length, al.map(a=>a.sev+':'+a.k).join(', '));
const g2=M.gen('g2'); console.log('g2 state now',M.genState(g2,M.today()));
console.log('pending by role', ['gm'].map(r=>r+':'+S.expenses.filter(e=>M.nextRole(e)===r).length).join(' '));
console.log('top vendors',M.vendorStats({period:'90'}).rows.slice(0,5).map(r=>r.name+' '+r.share.toFixed(1)+'%').join(' | '));
T('statuses', S.expenses.some(e=>e.status==='approved')&&S.expenses.some(e=>e.status==='pending')&&S.expenses.some(e=>e.status==='rejected'));
console.log('PASS',pass,'FAIL',fail);
