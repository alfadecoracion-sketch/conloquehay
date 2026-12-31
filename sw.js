/* Con lo que hay · Acción 1.05: modo sin conexión.
   - La página (index.html) se pide primero a internet, para que las novedades lleguen enseguida;
     si no hay conexión, se usa la última copia guardada.
   - Iconos, fuentes y la librería de Supabase se guardan la primera vez y se reutilizan.
   - Las llamadas a Supabase (datos, cuentas, IA) nunca se guardan aquí. */
const VERSION='clqh-3-a';
const COMPARTIDO='clqh-compartido';
const BASE=['./','./index.html','./manifest.json','./icon.svg','./icon-192.png','./icon-512.png'];
const EXTERNOS=['cdn.jsdelivr.net','fonts.googleapis.com','fonts.gstatic.com'];

self.addEventListener('install',e=>{
  e.waitUntil(caches.open(VERSION).then(c=>c.addAll(BASE)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==VERSION&&k!==COMPARTIDO).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});

async function primeroRed(req){
  const c=await caches.open(VERSION);
  try{
    const r=await fetch(req);
    if(r&&r.ok)c.put(req.mode==='navigate'?'./index.html':req,r.clone());
    return r;
  }catch(err){
    return (await c.match(req.mode==='navigate'?'./index.html':req,{ignoreSearch:true}))||(await c.match('./'))||Response.error();
  }
}
async function primeroCopia(req){
  const c=await caches.open(VERSION);
  const g=await c.match(req);
  if(g)return g;
  const r=await fetch(req);
  if(r&&(r.ok||r.type==='opaque'))c.put(req,r.clone());
  return r;
}

/* La página nos pasa lo que ya ha cargado (librería, fuentes…) para tenerlo guardado desde la primera visita. */
self.addEventListener('message',e=>{
  const d=e.data||{};if(!Array.isArray(d.guardar))return;
  e.waitUntil(caches.open(VERSION).then(c=>Promise.all(d.guardar.map(async url=>{
    try{const u=new URL(url);if(u.origin!==location.origin&&!EXTERNOS.includes(u.hostname))return;
      if(await c.match(url))return;const r=await fetch(url,{mode:u.origin===location.origin?'same-origin':'cors',credentials:'omit'});if(r.ok)await c.put(url,r)}catch(err){}
  }))));
});

/* Lo que llega desde el botón «Compartir» de Android (enlace, texto o capturas) se deja aquí un momento
   y la página lo recoge al abrirse. */
async function recibeCompartido(req){
  try{
    const f=await req.formData(),fotos=f.getAll('fotos').filter(x=>x&&x.size&&/^image\//.test(x.type)).slice(0,6);
    await caches.delete(COMPARTIDO);const c=await caches.open(COMPARTIDO);
    await Promise.all(fotos.map((x,i)=>c.put('./compartido/foto-'+i,new Response(x,{headers:{'Content-Type':x.type}}))));
    await c.put('./compartido/datos',new Response(JSON.stringify({t:Date.now(),n:fotos.length,texto:['title','text','url'].map(k=>String(f.get(k)||'').slice(0,12000)).filter(Boolean)})));
  }catch(err){}
  return Response.redirect('./?compartido=1',303);
}

self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method==='POST'&&new URL(req.url).pathname==='/compartir'&&new URL(req.url).origin===location.origin){e.respondWith(recibeCompartido(req));return}
  if(req.method!=='GET')return;
  const u=new URL(req.url);
  if(u.origin===location.origin){
    if(u.pathname.endsWith('/sw.js'))return;
    e.respondWith(primeroRed(req));return;
  }
  if(EXTERNOS.includes(u.hostname)){e.respondWith(primeroCopia(req));return}
  /* Supabase y todo lo demás: directo a internet, sin guardar. */
});
