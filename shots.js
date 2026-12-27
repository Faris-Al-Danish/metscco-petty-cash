const {chromium}=require('playwright'); const URL='file:///home/claude/petty-cash/preview-v2/dist/index.html';
(async()=>{ const b=await chromium.launch();
 const shot=async(name,lang,theme,acc,route,w,h,full)=>{ const ctx=await b.newContext({viewport:{width:w||1360,height:h||900}}); const pg=await ctx.newPage();
  await pg.addInitScript(([l,t])=>{localStorage.setItem('pcm2-lang',l); if(t)localStorage.setItem('pcm2-theme',t);},[lang,theme]); await pg.goto(URL);
  if(acc){ await pg.fill('#lg-email',acc[0]); await pg.fill('#lg-pw',acc[1]); await pg.click('form[data-form=login] button[type=submit]'); await pg.waitForSelector('.topbar'); if(route){ await pg.evaluate(h=>{location.hash=h},route); } }
  await pg.waitForTimeout(300); await pg.screenshot({path:'/tmp/'+name+'.png',fullPage:!!full}); await ctx.close(); };
 await shot('login_light','en','light',null,null,1360,800);
 await shot('dash_light','en','light',['gm@metscco.com','Gm@2026'],'dashboard',1360,900,true);
 await shot('dash_dark_ar','ar','dark',['gm@metscco.com','Gm@2026'],'dashboard',1360,900,true);
 await b.close(); })();
