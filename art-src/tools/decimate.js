// Run the decimation in Chromium, then write a GLB that reuses the original webp textures.
const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');
const V='/tmp/claude-0/-home-claude/cba3ab36-dbdc-5781-a074-e017dd25dfed/scratchpad/three128/';
const [,,names='fire,frost,thunder',target='40000',err='0.01']=process.argv;
function writeGlb(src,out,r){
  const b=fs.readFileSync(src);const jl=b.readUInt32LE(12);const j=JSON.parse(b.slice(20,20+jl).toString());
  const binStart=20+jl+8;const bin=b.slice(binStart,binStart+b.readUInt32LE(20+jl));
  const imgs=j.images.map(im=>{const bv=j.bufferViews[im.bufferView];return bin.slice(bv.byteOffset||0,(bv.byteOffset||0)+bv.byteLength);});
  const P=Buffer.from(r.P,'base64'),N=Buffer.from(r.N,'base64'),U=Buffer.from(r.U,'base64'),I=Buffer.from(r.I,'base64');
  const parts=[];const views=[];let off=0;
  const add=(buf,target)=>{const pad=(4-(off%4))%4;if(pad){parts.push(Buffer.alloc(pad));off+=pad;}views.push({buffer:0,byteOffset:off,byteLength:buf.length,...(target?{target}:{})});parts.push(buf);off+=buf.length;return views.length-1;};
  const vI=add(I,34963),vP=add(P,34962),vN=add(N,34962),vU=add(U,34962);
  const imgViews=imgs.map(x=>add(x));
  const pf=new Float32Array(P.buffer,P.byteOffset,P.length/4);const mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];
  for(let i=0;i<pf.length;i+=3)for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],pf[i+k]);mx[k]=Math.max(mx[k],pf[i+k]);}
  const nI=r.tris*3;
  const gj={asset:{version:'2.0',generator:'roblox-quiz-battle decimate (meshoptimizer)'},
    extensionsUsed:['EXT_texture_webp'],extensionsRequired:['EXT_texture_webp'],scene:0,scenes:[{nodes:[0]}],
    nodes:[{name:j.nodes[0].name,rotation:j.nodes[0].rotation,mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:1,NORMAL:2,TEXCOORD_0:3},indices:0,material:0,mode:4}]}],
    accessors:[{bufferView:vI,componentType:r.i16?5123:5125,count:nI,type:'SCALAR'},
      {bufferView:vP,componentType:5126,count:r.verts,type:'VEC3',min:mn,max:mx},
      {bufferView:vN,componentType:5126,count:r.verts,type:'VEC3'},
      {bufferView:vU,componentType:5126,count:r.verts,type:'VEC2'}],
    bufferViews:views,buffers:[{byteLength:off}],
    materials:j.materials.map(m=>{const c=JSON.parse(JSON.stringify(m));delete c.extensions;return c;}),
    textures:j.textures,samplers:j.samplers,
    images:j.images.map((im,i)=>({name:im.name,mimeType:im.mimeType,bufferView:imgViews[i]}))};
  let js=Buffer.from(JSON.stringify(gj));js=Buffer.concat([js,Buffer.alloc((4-js.length%4)%4,0x20)]);
  let bb=Buffer.concat(parts);bb=Buffer.concat([bb,Buffer.alloc((4-bb.length%4)%4)]);
  const h=Buffer.alloc(12);h.writeUInt32LE(0x46546C67,0);h.writeUInt32LE(2,4);h.writeUInt32LE(12+8+js.length+8+bb.length,8);
  const c=(len,type)=>{const x=Buffer.alloc(8);x.writeUInt32LE(len,0);x.writeUInt32LE(type,4);return x;};
  fs.writeFileSync(out,Buffer.concat([h,c(js.length,0x4E4F534A),js,c(bb.length,0x004E4942),bb]));
}
(async()=>{const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']});const p=await b.newPage();
p.on('pageerror',e=>console.log('PAGEERR',e.message));
await p.route('**/*',r=>{const u=new URL(r.request().url());const f=u.pathname.startsWith('/v/')?V+u.pathname.slice(3):__dirname+u.pathname;
 if(!fs.existsSync(f))return r.fulfill({status:404,body:''});const ct=f.endsWith('.html')?'text/html':f.endsWith('.wasm')?'application/wasm':f.endsWith('.js')?'text/javascript':'application/octet-stream';
 r.fulfill({status:200,body:fs.readFileSync(f),contentType:ct})});
await p.goto('http://t.local/decimate.html');await p.waitForFunction(()=>window.__ready);
fs.mkdirSync(__dirname+'/lite',{recursive:true});
for(const n of names.split(',')){const r=await p.evaluate(([n,t,e])=>window.__decimate(n,t,e),[n,+target,+err]);
  const out=`${__dirname}/lite/${n}.glb`;writeGlb(`${__dirname}/${n}.glb`,out,r);
  console.log(n,`${r.origTris} -> ${r.tris} tris, ${r.verts} verts, err ${r.err.toFixed(4)}, ${Math.round(r.ms)} ms, file ${(fs.statSync(out).size/1024).toFixed(0)} KB`);}
await b.close();})();
