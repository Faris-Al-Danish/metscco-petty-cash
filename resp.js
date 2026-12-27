const {chromium}=require('playwright');
const R={admin:['dashboard','projects','project-yan','expenses','vendors','vendor-gulfsteel','fuel','cash','audit','admin-users','admin-sites','admin-fleet','admin-rules'],gm:['dashboard','projects','project-ryd','approvals','expenses','vendors','fuel','cash','audit'],employee:['submit','my']};
const A={admin:['admin@metscco.com','Admin@2026'],gm:['gm@metscco.com','Gm@2026'],employee:['omar@metscco.com','Employee@2026']};
const W=[[360,740],[400,850],[768,1024],[1024,768],[1440,900]];
(async()=>{const b=await chromium.launch();let bad=0;
for(const [w,h] of W)for(const lang of ['en','ar'])for(const role of Object.keys(R)){
 const c=await b.newContext({viewport:{width:w,height:h},hasTouch:w<800});const pg=await c.newPage();
 await pg.addInitScript(`localStorage.setItem('pcm2-lang','${lang}')`);
 await pg.goto('file:///home/claude/petty-cash/preview-v2/dist/index.html');
 await pg.fill('#lg-email',A[role][0]);await pg.fill('#lg-pw',A[role][1]);await pg.click('form[data-form=login] button[type=submit]');await pg.waitForTimeout(500);
 for(const r of R[role]){await pg.evaluate(r=>location.hash=r,r);await pg.waitForTimeout(150);
  const o=await pg.evaluate(()=>{const de=document.documentElement;const over=de.scrollWidth-innerWidth;const els=[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.right>innerWidth+1||r.left<-1)&&!e.closest('.tablewrap,.tw,[class*=scroll],table,.chart,svg')}).slice(0,3).map(e=>e.tagName+'.'+e.className);return {over,els}});
  if(o.over>1){bad++;console.log(w,lang,role,r,'OVERFLOW',o.over,o.els.join(' '));}}
 await c.close();}
console.log('bad',bad);await b.close();})();
