/* Acción 0.16 (segunda tanda): lee una web de recetas y devuelve su texto, para ordenarlo luego con la IA.
   Solo para usuarios con sesión. No guarda nada. */
const http = require('node:http');
const https = require('node:https');
const dns = require('node:dns');
const net = require('node:net');
const zlib = require('node:zlib');

const SB_URL = 'https://brfimhrabwvfiyekuias.supabase.co';
const SB_KEY = 'sb_publishable_oRp7penCwAMdX0aPCiNRaw_HPY61Zrj';
const MAX_BYTES = 4_000_000;
const PLAZO_MS = 15_000;
const MAX_TEXTO = 12_000;

class ErrorEnlace extends Error {
  constructor(code, estado = 422, datos = {}) { super(code); this.code = code; this.estado = estado; this.datos = datos; }
}

/* ---------- red: nunca a direcciones internas ---------- */
const PRIVADAS = new net.BlockList();
[['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]
  .forEach(([ip, n]) => PRIVADAS.addSubnet(ip, n));
const IPV6_PUBLICA = new net.BlockList();
IPV6_PUBLICA.addSubnet('2000::', 3, 'ipv6');
const IPV6_TUNEL = new net.BlockList();
[['2001::', 32], ['2001:db8::', 32], ['2002::', 16]].forEach(([ip, n]) => IPV6_TUNEL.addSubnet(ip, n, 'ipv6'));

function ipPublica(ip) {
  if (net.isIPv4(ip)) return !PRIVADAS.check(ip);
  return net.isIPv6(ip) && IPV6_PUBLICA.check(ip, 'ipv6') && !IPV6_TUNEL.check(ip, 'ipv6');
}
// Se comprueba la misma dirección a la que se conecta, así no puede cambiar entre medias.
function lookupSeguro(host, opts, cb) {
  dns.lookup(host, { ...opts, all: true }, (err, dirs) => {
    if (err) return cb(err);
    if (!dirs.length || dirs.some((d) => !ipPublica(d.address))) return cb(new ErrorEnlace('direccion'));
    if (opts.all) return cb(null, dirs);
    cb(null, dirs[0].address, dirs[0].family);
  });
}
function validaUrl(txt, base) {
  let u;
  try { u = new URL(txt, base); } catch { throw new ErrorEnlace('direccion', 400); }
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password || net.isIP(host) || !host.includes('.')) throw new ErrorEnlace('direccion', 400);
  return u;
}
function pide(u, signal) {
  return new Promise((ok, mal) => {
    const req = (u.protocol === 'https:' ? https : http).get(u, {
      lookup: lookupSeguro, signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RecipeImporter/1.0)', Accept: 'text/html,application/xhtml+xml,application/json;q=0.9', 'Accept-Language': 'es-ES,es;q=0.9', 'Accept-Encoding': 'gzip, br' },
    }, ok);
    req.on('error', mal);
  });
}
async function descarga(txt, signal) {
  let u = validaUrl(txt);
  for (let salto = 0; salto < 6; salto++) {
    const r = await pide(u, signal);
    if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) { r.destroy(); u = validaUrl(r.headers.location, u); continue; }
    if (r.statusCode !== 200) { r.destroy(); throw new ErrorEnlace(r.statusCode === 404 || r.statusCode === 410 ? 'no_existe' : 'bloqueada'); }
    const tipo = String(r.headers['content-type'] || '');
    if (tipo && !/html|json|text\/plain/i.test(tipo)) { r.destroy(); throw new ErrorEnlace('no_web'); }
    const enc = r.headers['content-encoding'];
    const salida = enc === 'gzip' ? zlib.createGunzip() : enc === 'br' ? zlib.createBrotliDecompress() : null;
    if (salida) { r.on('error', (e) => salida.destroy(e)); r.pipe(salida); }
    const trozos = [];
    let total = 0;
    for await (const t of salida || r) {
      trozos.push(t); total += t.length;
      if (total > MAX_BYTES) break;
    }
    r.destroy();
    const buf = Buffer.concat(trozos);
    const juego = (tipo.match(/charset=["']?([\w-]+)/i) || buf.subarray(0, 4096).toString('latin1').match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1] || 'utf-8';
    let dec;
    try { dec = new TextDecoder(juego); } catch { dec = new TextDecoder('utf-8'); }
    return { url: u, texto: dec.decode(buf) };
  }
  throw new ErrorEnlace('bloqueada');
}

/* ---------- sacar la receta de la página ---------- */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ntilde: 'ñ', Ntilde: 'Ñ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', uuml: 'ü', iexcl: '¡', iquest: '¿', ordm: 'º', ordf: 'ª', deg: '°', frac12: '½', frac14: '¼', frac34: '¾', hellip: '…', ndash: '–', mdash: '—', laquo: '«', raquo: '»', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };
function entidades(s) {
  return s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, h, n) => {
    const c = d ? +d : h ? parseInt(h, 16) : null;
    if (c != null) return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : '';
    return ENT[n] ?? m;
  });
}
const sinEtiquetas = (h) => entidades(String(h ?? '')
  .replace(/<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1\s*>/gi, ' ')
  .replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/<(?:br|\/?(?:p|li|div|h[1-6]|tr|ul|ol|section|article))\b[^>]*>/gi, '\n')
  .replace(/<[^>]+>/g, ' '))
  .replace(/[^\S\n]+/g, ' ').replace(/ ?\n[\s]*/g, '\n').trim();

function meta(html, nombre) {
  for (const [et] of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (!new RegExp(`(?:property|name)\\s*=\\s*["']?${nombre}["'\\s>]`, 'i').test(et)) continue;
    const m = et.match(/content\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    if (m) return entidades(m[1] ?? m[2]).trim();
  }
  return '';
}
const lista = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
function buscaReceta(n, prof = 0) {
  if (!n || typeof n !== 'object' || prof > 8) return null;
  if (!Array.isArray(n) && lista(n['@type']).some((t) => /(^|\/)Recipe$/.test(String(t))) && (n.recipeIngredient || n.ingredients || n.recipeInstructions)) return n;
  for (const v of Object.values(n)) { const r = buscaReceta(v, prof + 1); if (r) return r; }
  return null;
}
function pasos(v) {
  return lista(v).flatMap((p) => {
    if (typeof p === 'string') return sinEtiquetas(p).split('\n');
    if (!p || typeof p !== 'object') return [];
    if (p.itemListElement) return [...(p.name ? [`${sinEtiquetas(p.name)}:`] : []), ...pasos(p.itemListElement)];
    return [sinEtiquetas(p.text || p.name || p.description)];
  }).map((s) => s.trim()).filter(Boolean);
}
function deDatos(html) {
  for (const [, crudo] of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    let datos;
    try { datos = JSON.parse(crudo.replace(/^\s*(?:<!--|\/\/<!\[CDATA\[)|(?:-->|\/\/\]\]>)\s*$/g, '').replace(/[\u0000-\u001f]+/g, ' ')); } catch { continue; }
    const r = buscaReceta(datos);
    if (!r) continue;
    const ing = lista(r.recipeIngredient || r.ingredients).map(sinEtiquetas).filter(Boolean), pas = pasos(r.recipeInstructions);
    if (!ing.length) continue;
    const dur = (t, v) => (v ? `${t}: ${String(v).slice(0, 30)}\n` : '');
    // Si la ficha de la web no trae la elaboración, se completa con el texto de la página.
    const resto = pas.length ? '' : `\nTEXTO DE LA PÁGINA:\n${textoPagina(html)}`;
    return `NOMBRE: ${sinEtiquetas(r.name)}\n${dur('RACIONES', lista(r.recipeYield).join(', '))}${dur('PREPARACIÓN', r.prepTime)}${dur('COCCIÓN', r.cookTime)}${dur('TOTAL', r.totalTime)}INGREDIENTES:\n${ing.join('\n')}\nELABORACIÓN:\n${pas.join('\n')}${resto}`;
  }
  return '';
}
function textoPagina(html) {
  const limpio = html.replace(/<(nav|header|footer|aside)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  const zona = [/<article\b[\s\S]*<\/article\s*>/i, /<main\b[\s\S]*<\/main\s*>/i, /<body\b[\s\S]*/i].map((re) => sinEtiquetas((limpio.match(re) || [''])[0])).find((t) => t.length > 400) || sinEtiquetas(limpio);
  const i = zona.search(/ingredientes/i);
  return i > 5000 ? zona.slice(i - 1500) : zona;
}
/* ---------- YouTube ---------- */
function idYoutube(u) {
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  const id = host === 'youtu.be' ? u.pathname.slice(1).split('/')[0]
    : host === 'youtube.com' ? u.searchParams.get('v') || (u.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/) || [])[1] : '';
  return /^[\w-]{11}$/.test(id || '') ? id : '';
}
// Con clave (YOUTUBE_API_KEY en Vercel) se usa la API oficial. Sin ella, lo que se pueda leer de la página.
async function datosYoutube(id, url, signal) {
  const clave = process.env.YOUTUBE_API_KEY;
  if (clave) {
    const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${id}`, { headers: { 'X-Goog-Api-Key': clave }, signal });
    if (r.ok) {
      const v = ((await r.json()).items || [])[0];
      if (!v) throw new ErrorEnlace('no_existe');
      return { titulo: v.snippet.title || '', canal: v.snippet.channelTitle || '', descripcion: v.snippet.description || '' };
    }
    console.error('youtube api', r.status);
  }
  const [ficha, pagina] = await Promise.allSettled([
    descarga(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, signal),
    descarga(url, signal),
  ]);
  let o = {};
  try { o = JSON.parse(ficha.value.texto); } catch { /* sin ficha */ }
  return { titulo: o.title || '', canal: o.author_name || '', descripcion: pagina.value ? deVideo(pagina.value.texto) : null };
}
// Muchos canales ponen en la descripción el enlace a la receta de su web.
function enlacesReceta(descripcion) {
  const out = [];
  for (const linea of descripcion.split('\n')) {
    for (const [u] of linea.matchAll(/https?:\/\/[^\s<>"]+/g)) {
      if (/youtu|instagram|tiktok|facebook|twitter|x\.com|pinterest|amazon|amzn|t\.me|whatsapp|patreon|spotify|linktr/i.test(u)) continue;
      out.push({ u: u.replace(/[).,;]+$/, ''), n: /receta|ingredient|recipe/i.test(linea) ? 0 : 1 });
    }
  }
  return out.sort((a, b) => a.n - b.n).slice(0, 2).map((x) => x.u);
}
const traeReceta = (t) => /ingredient/i.test(t) || (t.match(/\d\s*(?:g|gr|gramos|kg|ml|cl|l|cucharad\w*|cdas?|cditas?|tazas?|vasos?|dientes?|huevos?)\b/gi) || []).length >= 3;
async function leerYoutube(id, signal) {
  const url = `https://www.youtube.com/watch?v=${id}`;
  const { titulo, canal, descripcion } = await datosYoutube(id, url, signal);
  const datos = { titulo: titulo.slice(0, 120), sitio: canal ? `${canal} (YouTube)`.slice(0, 60) : 'YouTube', url, video: true };
  if (descripcion === null) throw new ErrorEnlace('video', 422, { ...datos, bloqueado: true });
  if (!traeReceta(descripcion)) {
    const webs = await Promise.allSettled(enlacesReceta(descripcion).map((u) => descarga(u, signal)));
    for (const w of webs) {
      const texto = w.value && deDatos(w.value.texto);
      if (texto) return { ...datos, texto: texto.slice(0, MAX_TEXTO) };
    }
    throw new ErrorEnlace('video', 422, datos);
  }
  return { ...datos, texto: descripcion.slice(0, MAX_TEXTO) };
}
function deVideo(html) {
  const m = html.match(/"shortDescription":"((?:[^"\\]|\\.)*)"/);
  try { return m ? JSON.parse(`"${m[1]}"`) : null; } catch { return null; } // null: no se ha podido leer
}

function cierraMeta(u) {
  const ig = /(^|\.)(instagram\.com|instagr\.am)$/.test(u.hostname);
  if (!ig && !/(^|\.)(facebook\.com|fb\.watch)$/.test(u.hostname)) return;
  const limpia = new URL(u);
  if (ig) limpia.search = '';
  throw new ErrorEnlace('video', 422, { titulo: '', sitio: ig ? 'Instagram' : 'Facebook', url: limpia.href, video: true });
}

async function leer(txt) {
  const signal = AbortSignal.timeout(PLAZO_MS);
  const pedida = validaUrl(txt), host = pedida.hostname.replace(/^www\./, '');
  const yt = idYoutube(pedida);
  if (yt) return leerYoutube(yt, signal);
  // Instagram y Facebook no permiten la lectura automática: ni se intenta, la app ofrece otra salida.
  cierraMeta(pedida);
  const red = /(^|\.)(youtube|pinterest)\.com$|^pin\.it$/.test(host);
  if (/(^|\.)tiktok\.com$/.test(host)) {
    const { texto } = await descarga(`https://www.tiktok.com/oembed?url=${encodeURIComponent(pedida.href)}`, signal);
    let o = {};
    try { o = JSON.parse(texto); } catch { /* sin datos */ }
    const autor = o.author_name ? `${o.author_name} (TikTok)`.slice(0, 60) : 'TikTok';
    pedida.search = '';
    const datos = { titulo: String(o.title || '').replace(/#\S+/g, '').trim().slice(0, 90), sitio: autor, url: pedida.href, video: true };
    if (!traeReceta(String(o.title || ''))) throw new ErrorEnlace('video', 422, datos);
    return { ...datos, texto: String(o.title).slice(0, MAX_TEXTO) };
  }
  const { url, texto: html } = await descarga(pedida.href, signal);
  cierraMeta(url); // enlaces cortos que acaban en Instagram o Facebook
  const titulo = meta(html, 'og:title') || sinEtiquetas((html.match(/<title\b[^>]*>([\s\S]*?)<\/title/i) || [])[1]);
  const sitio = (meta(html, 'og:site_name') || url.hostname.replace(/^www\./, '')).slice(0, 60);
  let texto = deDatos(html);
  if (!texto && red) {
    texto = meta(html, 'og:description');
    if (texto.length < 60) throw new ErrorEnlace('video', 422, { titulo: titulo.slice(0, 90), sitio, url: url.href, video: true });
  }
  if (!texto) texto = textoPagina(html);
  if (texto.length < 80) throw new ErrorEnlace('vacia');
  return { texto: texto.slice(0, MAX_TEXTO), sitio, titulo: titulo.slice(0, 120), url: url.href };
}

const MENSAJES = {
  direccion: 'Ese enlace no parece válido. Cópialo entero desde la barra de direcciones.',
  no_existe: 'Esa página ya no existe. Comprueba el enlace.',
  no_web: 'Ese enlace no es una página web. Si es una foto, usa la pestaña «Foto».',
  video: 'No encuentro la receta escrita en ese vídeo.',
  vacia: 'No he podido leer nada en esa página. Copia la receta y pégala en «Pegar texto».',
  bloqueada: 'Esa web no me deja leerla. Copia la receta y pégala en «Pegar texto».',
};

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'metodo' });
  const auth = String(req.headers.authorization || '');
  const quien = /^Bearer \S+$/.test(auth) && await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: auth } }).catch(() => null);
  if (!quien || !quien.ok) return res.status(401).json({ error: 'Tu sesión ha caducado. Vuelve a entrar.', code: 'sesion' });
  try {
    let cuerpo;
    try { cuerpo = req.body; } catch { cuerpo = null; }
    return res.status(200).json(await leer(String((cuerpo && cuerpo.url) || '').slice(0, 2000)));
  } catch (e) {
    const code = e instanceof ErrorEnlace ? e.code : 'bloqueada';
    if (!(e instanceof ErrorEnlace)) console.error('leer-enlace', e && (e.code || e.name));
    return res.status(e instanceof ErrorEnlace ? e.estado : 422).json({ error: MENSAJES[code], code, ...(e.datos || {}) });
  }
};
module.exports.config = { maxDuration: 30 };
Object.assign(module.exports, { leer, ipPublica, validaUrl, deDatos, textoPagina, idYoutube, enlacesReceta, traeReceta });
