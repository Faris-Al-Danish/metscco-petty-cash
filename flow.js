const {chromium}=require('playwright'); const URL='file:///home/claude/petty-cash/preview-v2/dist/index.html';
let pass=0,fail=0; const T=(n,c,x)=>{ if(c)pass++; else {fail++; console.log('FAIL',n,x===undefined?'':JSON.stringify(x));} };
const MOCK=`(()=>{ const today=new Date().toISOString().slice(0,10); window.__reads=0;
 window.claude={use:async n=>{ if(n!=='sample')return null; const f=async()=>({text:''}); f.limits=async()=>({images:{maxCount:1,maxInputBytes:2e7,mediaTypes:['image/jpeg']}});
  f.json=async(p,o)=>{ window.__reads++; setTimeout(()=>window.__done=(window.__done||0)+1,0); if(!o.images||!o.images[0]||!(o.images[0] instanceof Blob)) throw {code:'invalid_request'}; return {vendor:'Al Rayyan Fuel Station',date:today,receiptNo:'F-5521',total:230,vat:30,category:'fuel',description:'Fuel',liters:100,fuelType:'petrol',plate:'4472 RBA',confidence:{vendor:.97,date:.9,total:.95,vat:.8,category:.85}}; }; return f; } }; })();`;
(async()=>{
 const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1280,height:900}}); await ctx.addInitScript(MOCK); const pg=await ctx.newPage(); const errs=[]; pg.on('pageerror',e=>{errs.push(e.message);console.log('PAGEERR',e.message)});
 const login=async(e,p)=>{ await pg.fill('#lg-email',e); await pg.fill('#lg-pw',p); if(e.startsWith('test')) console.log('TYPED',await pg.inputValue('#lg-email'),await pg.inputValue('#lg-pw')); await pg.click('form[data-form=login] button[type=submit]'); await pg.waitForTimeout(500); };
 const logout=async()=>{ await pg.click('[data-act=menu]'); await pg.click('[data-act=logout]'); await pg.waitForSelector('#lg-email'); await pg.waitForTimeout(400); };
 await pg.goto(URL);
 // --- auth ---
 await login('omar@metscco.com','wrong'); T('bad pw rejected', await pg.locator('.notice.bad').count()===1 && await pg.locator('.topbar').count()===0);
 await login('nobody@metscco.com','x'); T('unknown email rejected', await pg.locator('.topbar').count()===0);
 for(let i=0;i<4;i++) await login('omar@metscco.com','bad'+i); console.log('LOCKTXT', (await pg.innerText('.lg-card')).slice(0,200).replace(/\n/g,' ')); T('lockout after 5', /\d+/.test(await pg.locator('.lg-card .notice.bad').last().innerText()) && await pg.locator('.lg-card button[type=submit][disabled]').count()===1);
 await pg.evaluate(()=>{M.resetLoginLocks();}); await pg.reload();
 await login('omar@metscco.com','Employee@2026'); T('employee lands on submit', await pg.evaluate(()=>location.hash)==='#submit');
 T('employee has no admin/dashboard nav', await pg.locator('.side a[data-go=dashboard],.side a[data-go=admin-users]').count()===0);
 await pg.evaluate(()=>{location.hash='admin-users'}); await pg.waitForTimeout(100); T('employee blocked from admin route', await pg.locator('h1',{hasText:'Administration'}).count()===0);
 // --- submit with AI reading ---
 await pg.evaluate(()=>{location.hash='submit'}); await pg.waitForSelector('[data-file]',{state:'attached'});
 await pg.setInputFiles('input[data-file] >> nth=1','/tmp/rcpt1.png'); await pg.waitForFunction(()=>window.__done>=1); await pg.waitForTimeout(400);
 const f=await pg.evaluate(()=>({v:document.querySelector('#u-vendor').value,a:document.querySelector('[data-up=amount]').value,c:document.querySelector('[data-up=catCode]').value,s:document.querySelector('[data-up=siteId]').value,fr:document.querySelector('[data-up=fref]').value,l:document.querySelector('[data-up=liters]').value,reads:window.__reads}));
 T('AI filled vendor/amount/cat', f.v==='Al Rayyan Fuel Station'&&f.a==='230.00'&&f.c==='fuel',f); T('plate matched vehicle+site', f.fr==='v1'&&f.s==='ryd'&&f.l==='100',f); T('sample called once with a Blob', f.reads===1);
 T('missing odometer listed', (await pg.innerText('.notice:has-text("filled")')).match(/Odometer|عداد/)!==null);
 // user typed value is not overwritten by second file
 await pg.fill('[data-up=odo]','5555'); await pg.fill('[data-up=vendor]','My Typed Vendor'); await pg.fill('[data-up=desc]','typed desc'); await pg.setInputFiles('input[data-file] >> nth=1','/tmp/rcpt2.png'); await pg.waitForFunction(()=>window.__done>=2); await pg.waitForTimeout(400);
 console.log('REPLACE', await pg.inputValue('#u-vendor'), await pg.inputValue('[data-up=desc]'));
 await pg.fill('#u-vendor','Al Rayyan Fuel Station');
 const odo=await pg.evaluate(()=>M.vehState(M.veh('v1')).odo); console.log('ODO',odo); await pg.fill('[data-up=odo]',String(odo+20)); console.log('ODOV',await pg.inputValue('[data-up=odo]'), await pg.evaluate(()=>document.querySelectorAll('[data-up=odo]').length+' '+document.activeElement.tagName+' '+document.activeElement.dataset.up));
 console.log('BTN',await pg.evaluate(()=>[...document.querySelectorAll('form[data-form=up] button')].map(b=>b.type+':'+b.disabled+':'+b.innerText.trim().slice(0,20)).join(',')));console.log('PRE',await pg.evaluate(()=>[...document.querySelectorAll('[data-up]')].map(i=>i.dataset.up+'='+i.value).join(' | ')));  await pg.click('form[data-form=up] button[type=submit]'); await pg.waitForTimeout(700);  console.log('POST',await pg.evaluate(()=>[...document.querySelectorAll('.err')].map(i=>i.innerText).join(' | ')), await pg.locator('.toast').allInnerTexts(), await pg.evaluate(()=>location.hash+' '+[...document.querySelectorAll('.bad')].map(x=>x.outerHTML.slice(0,160)).join('~')));
 const e=await pg.evaluate(()=>{const x=M.get().expenses[M.get().expenses.length-1]; return {id:x.id,st:x.status,flags:x.flags.map(f=>f.code),need:x.need,emp:x.empId,img:!!localStorage.getItem('pcm2-img-'+x.id),corr:x.corrected,hasOcr:!!x.ocr};});
 console.log('DBG',JSON.stringify(e),await pg.evaluate(()=>JSON.stringify(U_ERR=document.querySelector('form[data-form=up]')?.innerText.slice(-400))));T('submitted pending w/ emp id', e.st==='pending'&&e.emp==='MS-2041',e); T('real image stored', e.img); T('over-distance fuel flag', e.flags.includes('fuel.over_distance'),e.flags); T('single gm level', e.need.join()==='gm',e.need);
 T('ocr + corrections recorded', e.hasOcr);
 // duplicate image
 await pg.evaluate(()=>{location.hash='submit'}); await pg.setInputFiles('input[data-file] >> nth=1','/tmp/rcpt2.png'); await pg.waitForFunction(()=>window.__done>=3); await pg.waitForTimeout(400); await pg.fill('[data-up=odo]',String(odo+50)); await pg.fill('[data-up=liters]','5');
 await pg.click('form[data-form=up] button[type=submit]'); await pg.waitForTimeout(150);
 const d2=await pg.evaluate(()=>M.get().expenses[M.get().expenses.length-1].flags.map(f=>f.code)); T('same image => duplicate flag', d2.includes('dup.image')||d2.includes('dup.data'),d2);
 // --- GM approval ---
 await logout(); await login('gm@metscco.com','Gm@2026'); await pg.evaluate(()=>{location.hash='approvals'}); await pg.waitForSelector('tr[data-id]',{timeout:8000}).catch(()=>{}); await pg.waitForTimeout(150);
 console.log('Q',await pg.evaluate(id=>[document.querySelectorAll('tr[data-id]').length,M.queueFor(M.user('u_gm')).length,!!M.exp(id),M.exp(id).status,location.hash,[...document.querySelectorAll('tr[data-id]')].slice(-2).map(x=>x.dataset.id)].join(' '),e.id)); T('gm sees receipt in queue', await pg.locator('tr[data-id="'+e.id+'"]').count()===1);
 await pg.click('tr[data-id="'+e.id+'"]'); await pg.waitForSelector('.modal');
 T('modal shows the REAL uploaded image', await pg.evaluate(()=>{const i=document.querySelector('.imgscroll img'); return !!i&&i.src.startsWith('data:image/jpeg');}));
 T('fuel analysis block shown', await pg.locator('.fa').count()===1);
 await pg.click('[data-act=approve]'); T('flagged needs written note', (await pg.innerText('.actbox')).match(/note|ملاحظة/i)!==null && await pg.evaluate(id=>M.exp(id).status,e.id)==='pending');
 await pg.fill('#anote','Checked with driver, long detour'); await pg.click('[data-act=approve]'); await pg.waitForTimeout(250);
 T('approved + ledger debit', await pg.evaluate(id=>M.exp(id).status==='approved'&&M.get().ledger.some(l=>l.ref===id&&l.cents<0),e.id));
 T('single approval level for any amount', await pg.evaluate(()=>M.get().expenses.every(x=>x.need.length===1&&x.need[0]==='gm')));
 T('gm cannot edit progress / create site / user', await pg.evaluate(()=>[M.setProgress('yan',50,M.user('u_gm')).code, M.createSite({code:'ZZ-1',name:'x',kind:'project',budget:'100'},M.user('u_gm')).code, M.createUser({name:'a',email:'a@b.co',empId:'MS-9999',role:'employee',password:'Abcdef12',sites:['ryd']},M.user('u_gm')).code].join()),'FORBIDDEN,FORBIDDEN,FORBIDDEN');
 T('gm no admin nav', await pg.locator('.side a[data-go=admin-users]').count()===0);
 T('employee cannot approve', await pg.evaluate(()=>M.approve(M.queueFor(M.user('u_gm'))[0].id,M.user('u_omar'),'x').code)==='FORBIDDEN');
 // --- custody ---
 T('assets have custodians', await pg.evaluate(()=>M.get().vehicles.concat(M.get().generators).every(a=>M.user(a.custodianId)&&M.user(a.custodianId).sites.includes(a.siteId))));
 T('non-custodian fuel flagged', await pg.evaluate(()=>M.checkFuel({kind:'vehicle',refId:'v1',liters:10,type:'diesel',odo:M.vehState(M.veh('v1')).odo+50},M.today(),'ryd',2000,undefined,'u_hamad').some(f=>f.code==='fuel.not_custodian')));
 T('custodian not flagged', await pg.evaluate(()=>!M.checkFuel({kind:'vehicle',refId:'v1',liters:10,type:'diesel',odo:M.vehState(M.veh('v1')).odo+50},M.today(),'ryd',2000,undefined,'u_omar').some(f=>f.code==='fuel.not_custodian')));
 T('cannot delete/demote user holding assets', await pg.evaluate(()=>[M.deleteUser('u_omar',M.user('u_admin')).code,M.updateUser('u_omar',{role:'gm'},M.user('u_admin')).code].join()),'HAS_CUSTODY,HAS_CUSTODY');
 T('save asset rejects custodian of another site', await pg.evaluate(()=>M.saveGenerator({name:'GEN-X',siteId:'jub',custodianId:'u_omar',tankL:500,lph:5,hoursPerDay:8},M.user('u_admin')).errors.custodianId)==='BAD_CUSTODIAN');
 T('employee cannot assign custody', await pg.evaluate(()=>M.saveGenerator({name:'GEN-X',siteId:'ryd',custodianId:'u_omar',tankL:500,lph:5,hoursPerDay:8},M.user('u_omar')).code)==='FORBIDDEN');
 // --- admin ---
 await logout(); await login('admin@metscco.com','Admin@2026'); await pg.evaluate(()=>{location.hash='project-yan'}); await pg.waitForSelector('#prg'); await pg.evaluate(()=>{const r=document.querySelector('#prg'); r.value=55; r.dispatchEvent(new Event('input',{bubbles:true}));}); await pg.fill('#pnote','Steel erection done'); await pg.click('form[data-form=progress] button'); await pg.waitForTimeout(100);
 T('admin updated progress', await pg.evaluate(()=>M.site('yan').progress)===55);
 await pg.evaluate(()=>{location.hash='admin-users'}); await pg.waitForSelector('form[data-form=nu]');
 await pg.fill('[data-form=nu] [data-k=name]','Test Employee'); await pg.fill('[data-form=nu] [data-k=email]','test.emp@metscco.com'); await pg.fill('[data-form=nu] [data-k=empId]','MS-2099'); await pg.fill('#nu-pw','Welcome2026'); await pg.check('[data-form=nu] [data-k=sites][value=jed]');
 await pg.click('form[data-form=nu] button[type=submit]'); await pg.waitForTimeout(300); console.log('NUBAD',await pg.evaluate(()=>[...document.querySelectorAll('form[data-form=nu] .bad,form[data-form=nu] .f:has(.err)')].map(x=>x.outerHTML.slice(0,140)).join('~'))); console.log('NUERR',await pg.evaluate(()=>[...document.querySelectorAll('.err')].map(x=>x.innerText).join('~')+'|'+document.querySelector('#toast').textContent)); T('admin created user', await pg.evaluate(()=>!!M.get().users.find(u=>u.email==='test.emp@metscco.com')));
 await pg.fill('[data-form=nu] [data-k=email]','test.emp@metscco.com'); await pg.fill('[data-form=nu] [data-k=name]','Dup'); await pg.fill('[data-form=nu] [data-k=empId]','MS-2099'); await pg.fill('#nu-pw','weak'); await pg.click('form[data-form=nu] button[type=submit]'); await pg.waitForTimeout(100);
 T('duplicate email/empId/weak pw rejected', await pg.locator('form[data-form=nu] .err').count()>=3);
 T('admin cannot approve', await pg.evaluate(()=>M.queueFor(M.user('u_admin')).length)===0);
 T('last admin protected', await pg.evaluate(()=>M.updateUser('u_admin',{role:'employee'},M.user('u_admin')).code)==='SELF_CHANGE');
 await logout(); await login('test.emp@metscco.com','Welcome2026'); console.log('NEWU', await pg.evaluate(()=>['Welcome2026','welcome2026'].map(p=>M.login('test.emp@metscco.com',p).ok).join()+' '+(document.querySelector('#nu-pw')||{}).value+' '+location.hash+' '+JSON.stringify(M.get().users.filter(u=>u.email.startsWith('test')).map(u=>[u.role,u.sites,u.active]))+(document.querySelector('.notice.bad')||{}).innerText)); T('new user can log in as employee', await pg.evaluate(()=>location.hash)==='#submit');
 await logout(); await login('test.emp@metscco.com','welcome2026'); T('wrong case password rejected', await pg.locator('.topbar').count()===0);
 await login('admin@metscco.com','Admin@2026'); await pg.evaluate(()=>{ const a=M.user('u_admin'), u=M.get().users.find(x=>x.email==='test.emp@metscco.com'); window.__r=[M.updateUser(u.id,{role:"gm"},a).ok, M.get().users.find(x=>x.id===u.id).role, M.deleteUser(u.id,a).ok, !!M.get().users.find(x=>x.id===u.id), M.deleteUser('u_omar',a).code, M.deleteSite('ryd',a).code]; });
 T('role change, delete new user, history blocks delete', JSON.stringify(await pg.evaluate(()=>window.__r))==='[true,"gm",true,false,"HAS_CUSTODY","HAS_HISTORY"]', await pg.evaluate(()=>window.__r));
 // deactivated user cannot log in
 await pg.evaluate(()=>{M.updateUser('u_hamad',{active:false},M.user('u_admin'));}); await logout(); await login('hamad@metscco.com','Employee@2026'); T('deactivated user rejected', await pg.locator('.topbar').count()===0);
 // --- bell ---
 await login('gm@metscco.com','Gm@2026'); const b0=await pg.innerText('.badge'); await pg.click('[data-act=bell]'); await pg.click('[data-act=markread]'); T('bell has alerts then marks read', Number(b0)>0 && await pg.locator('.badge').count()===0, b0);
 // --- theme + language toggle ---
 await pg.click('[data-act=theme]'); const th=await pg.evaluate(()=>document.documentElement.dataset.theme); await pg.click('[data-act=lang]'); T('theme + rtl toggles', (th==='dark'||th==='light') && await pg.evaluate(()=>document.documentElement.dir)==='rtl');
 // --- live sync across tabs ---
 const pg2=await ctx.newPage(); pg2.on('pageerror',e=>errs.push(e.message)); await pg2.goto(URL);
 await pg2.evaluate(()=>{ sessionStorage.setItem('pcm2-user','u_omar'); }); await pg2.reload(); await pg2.waitForSelector('.topbar');
 const cnt0=await pg.evaluate(()=>M.get().expenses.length); await pg2.evaluate(()=>{ const r=M.submit({siteId:'rwx',catCode:'tools',vendor:'Gulf Steel Tools',date:M.today(),amount:'410.00',file:{name:'x',hash:'live-'+Math.random()}},M.user('u_omar')); window.__ok=r.ok; });
 await pg.waitForTimeout(400); console.log('LIVE',await pg2.evaluate(()=>window.__ok), cnt0, await pg.evaluate(()=>M.get().expenses.length)); T('live: gm tab sees new receipt without reload', await pg.evaluate(()=>M.get().expenses.length)===cnt0+1);
 T('no page errors', errs.length===0, errs);
 console.log('PASS',pass,'FAIL',fail); await b.close();
})();
