const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();
const go=async(w,h,role,pw,route,out,lang)=>{const c=await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:1});const pg=await c.newPage();await pg.addInitScript(`localStorage.setItem('pcm2-lang','${lang}')`);await pg.goto('file:///home/claude/petty-cash/preview-v2/dist/index.html');await pg.fill('#lg-email',role);await pg.fill('#lg-pw',pw);await pg.click('form[data-form=login] button[type=submit]');await pg.waitForTimeout(500);await pg.evaluate(r=>location.hash=r,route);await pg.waitForTimeout(400);await pg.screenshot({path:out});await c.close();};
await go(390,844,'gm@metscco.com','Gm@2026','project-ryd','/tmp/s1.png','ar');
await go(390,844,'omar@metscco.com','Employee@2026','submit','/tmp/s2.png','ar');
await go(820,1100,'gm@metscco.com','Gm@2026','dashboard','/tmp/s3.png','en');
await go(1440,900,'admin@metscco.com','Admin@2026','admin-users','/tmp/s4.png','en');
await b.close();})();
