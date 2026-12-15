import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const LIMITE_DIARIO = Number(Deno.env.get('LIMITE_DIARIO') || 40);
const MODELO = Deno.env.get('MODELO') || 'claude-haiku-5-5';
const TIPOS = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'metodo' }, 405);
  const key = Deno.env.get('ANTHROPIC_API_KEY');
  if (!key) return json({ error: 'La app aún no tiene configurada la clave de IA.', code: 'sin_clave' }, 503);

  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: u, error: ue } = await admin.auth.getUser(token);
  if (ue || !u?.user) return json({ error: 'Sesión no válida. Vuelve a entrar.', code: 'sesion' }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Datos no válidos' }, 400); }
  const prompt = String(body.prompt || '').slice(0, 20000);
  if (!prompt) return json({ error: 'Falta la petición' }, 400);
  const imgs = Array.isArray(body.images) ? body.images.slice(0, 6) : [];
  for (const i of imgs) {
    if (!TIPOS.includes(i?.media_type) || typeof i?.data !== 'string' || i.data.length > 4_000_000) return json({ error: 'Alguna foto no es válida o es demasiado grande.' }, 400);
  }
  const maxTokens = Math.min(Number(body.max_tokens) || 4000, 16000);

  const { data: n, error: be } = await admin.rpc('bump_usage', { p_user: u.user.id, p_limit: LIMITE_DIARIO });
  if (be) return json({ error: 'No se pudo registrar el uso.' }, 500);
  if (n === -1) return json({ error: `Has llegado al límite de ${LIMITE_DIARIO} consultas por hoy. Mañana se renueva.`, code: 'limite' }, 429);

  const content = [
    ...imgs.map((i: any) => ({ type: 'image', source: { type: 'base64', media_type: i.media_type, data: i.data } })),
    { type: 'text', text: prompt },
  ];
  // Haiku 5.5 piensa por defecto y ese razonamiento gasta max_tokens: para respuestas JSON largas
  // (menú semanal, sugerencias) se apaga. Si el modelo no lo acepta, se repite sin ese parámetro.
  const llamar = (extra: Record<string, unknown>) => fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODELO, max_tokens: maxTokens, messages: [{ role: 'user', content }], ...extra }),
  });
  let r = await llamar({ thinking: { type: 'disabled' } });
  if (r.status === 400) {
    console.error('anthropic 400 con thinking disabled', await r.text().catch(() => ''));
    r = await llamar({});
  }
  const out = await r.json().catch(() => null);
  if (!r.ok) {
    console.error('anthropic', r.status, JSON.stringify(out));
    const msg = r.status === 429 || r.status === 529 ? 'El servicio de IA está saturado. Prueba en un momento.' : r.status === 401 ? 'La clave de IA no es válida.' : r.status === 400 && /credit/i.test(JSON.stringify(out)) ? 'Se ha acabado el saldo de IA.' : 'La IA no ha podido responder.';
    return json({ error: msg, code: 'ia' }, 502);
  }
  const text = (out?.content || []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('');
  return json({ text, truncado: out?.stop_reason === 'max_tokens', usados: n, limite: LIMITE_DIARIO });
});
