const {chromium}=require('playwright'); const fs=require('fs');
const URL='file:///home/claude/petty-cash/preview-v2/dist/index.html';
const ROUTES={admin:['dashboard','projects','project-yan','expenses','vendors','vendor-gulfsteel','fuel','cash','audit','admin-users','admin-sites','admin-fleet','admin-rules'],
 gm:['dashboard','projects','project-ryd','approvals','expenses','vendors','vendor-gulfsteel','fuel','cash','audit'], employee:['submit','my']};
const ACC={admin:['admin@metscco.com','Admin@2026'],gm:['gm@metscco.com','Gm@2026'],employee:['omar@metscco.com','Employee@2026']};
(async()=>{
 const b=await chromium.launch(); let bad=0;
 for(const lang of ['en','ar']) for(const role of Object.keys(ROUTES)){
  const ctx=await b.newContext({viewport:{width:1280,height:900}}); const pg=await ctx.newPage(); const errs=[];
  pg.on('pageerror',e=>errs.push('pageerror '+e.message)); pg.on('console',m=>{ if(m.type()==='error'&&!/fonts|net::|Failed to load/.test(m.text())) errs.push('console '+m.text()); });
  await pg.addInitScript(l=>{localStorage.setItem('pcm2-lang',l);},lang);
  await pg.goto(URL); await pg.fill('#lg-email',ACC[role][0]); await pg.fill('#lg-pw',ACC[role][1]); await pg.click('form[data-form=login] button[type=submit]');
  await pg.waitForSelector('.topbar');
  for(const r of ROUTES[role]){ await pg.evaluate(h=>{location.hash=h},r); await pg.waitForTimeout(60); const txt=await pg.evaluate(()=>document.querySelector('#main').innerText.length); if(txt<40) errs.push('empty route '+r); const ne=await pg.$('#main .notice.bad'); if(ne) errs.push('notice.bad on '+r+': '+(await ne.innerText())); }
  console.log(lang,role,errs.length?errs.slice(0,4):'ok'); bad+=errs.length; await ctx.close();
 }
 await b.close(); console.log('TOTAL problems',bad);
})();
