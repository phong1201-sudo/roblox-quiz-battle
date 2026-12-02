const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');
const V='/tmp/claude-0/-home-claude/cba3ab36-dbdc-5781-a074-e017dd25dfed/scratchpad/three128/';
const [,,n,rot,posesFile]=process.argv;
(async()=>{const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']});const p=await b.newPage();p.on('pageerror',e=>console.log('PAGEERR',e.message));p.on('console',m=>console.log(m.text()));
await p.route('**/*',r=>{const u=new URL(r.request().url());const f=u.pathname.startsWith('/v/')?V+u.pathname.slice(3):__dirname+u.pathname;
 if(!fs.existsSync(f))return r.fulfill({status:404,body:''});const ct=f.endsWith('.html')?'text/html':f.endsWith('.js')?'text/javascript':f.endsWith('.json')?'application/json':'application/octet-stream';r.fulfill({status:200,body:fs.readFileSync(f),contentType:ct})});
if(process.env.DBG)await p.addInitScript(()=>{window.__dbg=1});await p.goto('http://t.local/pc.html');await p.waitForFunction(()=>window.__ready);
const o=await p.evaluate(([n,ps,rot])=>window.__run(n,ps,rot),[n,fs.readFileSync(posesFile,'utf8'),+rot]);
const files=[];for(const [k,d] of Object.entries(o)){const f=`${__dirname}/pc_${n}_${k}.png`;fs.writeFileSync(f,Buffer.from(d.split(',')[1],'base64'));files.push(f);}
fs.writeFileSync(__dirname+'/pc_list.txt',files.join('\n'));
await b.close();})();
