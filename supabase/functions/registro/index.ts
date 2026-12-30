import { createClient } from 'npm:@supabase/supabase-js@2';
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@5';

// Entrar con Google: el pase (id_token) se comprueba con las claves públicas de Google y tiene que ser para esta app.
const GOOGLE_ID = Deno.env.get('GOOGLE_CLIENT_ID') || '';
const clavesGoogle = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'metodo' }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Datos no válidos' }, 400); }
  let email = String(body.email || '').trim().toLowerCase();
  let password: string | undefined = String(body.password || '');
  let nombre = String(body.nombre || '').trim().slice(0, 60);
  const codigo = String(body.codigo || '').trim();
  if (body.google) {
    if (!GOOGLE_ID) return json({ error: 'El acceso con Google aún no está activado.' }, 503);
    try {
      const { payload } = await jwtVerify(String(body.google), clavesGoogle, { audience: GOOGLE_ID, issuer: ['https://accounts.google.com', 'accounts.google.com'] });
      if (payload.email_verified !== true || !payload.email) throw new Error('correo sin verificar');
      email = String(payload.email).toLowerCase();
      nombre = String(payload.given_name || payload.name || '').trim().slice(0, 60);
      password = undefined;
    } catch { return json({ error: 'Google no ha confirmado tu cuenta. Prueba otra vez.' }, 401); }
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'El correo no parece válido.' }, 400);
  if (password !== undefined && password.length < 8) return json({ error: 'La contraseña debe tener al menos 8 caracteres.' }, 400);
  if (!codigo) return json({ error: 'Falta el código de invitación.' }, 400);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  // Acción 2.09: código de una organización cliente (empresa, ETT, residencia…)
  const { data: org } = await admin.rpc('org_por_codigo', { p_code: codigo });
  if (org) {
    const { data: u, error: eo } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nombre } });
    if (eo || !u?.user) {
      const ya = /already|registered|exists/i.test(eo?.message || '');
      return json({ error: ya ? 'Ya existe una cuenta con ese correo. Entra y escribe el código en Perfil.' : 'No se pudo crear la cuenta.' }, ya ? 409 : 500);
    }
    const { error: em } = await admin.from('org_miembros').insert({ org_id: org, user_id: u.user.id });
    if (em) console.error('org_miembros', em.message);
    return json({ ok: true, org: true });
  }

  const { data: ok, error: e1 } = await admin.rpc('consume_invite', { p_code: codigo });
  if (e1) return json({ error: 'No se pudo comprobar el código.' }, 500);
  if (!ok) return json({ error: 'El código de invitación no es válido o ya se ha agotado.' }, 403);

  const { error: e2 } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nombre } });
  if (e2) {
    await admin.rpc('refund_invite', { p_code: codigo });
    const ya = /already|registered|exists/i.test(e2.message);
    return json({ error: ya ? 'Ya existe una cuenta con ese correo. Entra con tu contraseña.' : 'No se pudo crear la cuenta.' }, ya ? 409 : 500);
  }
  return json({ ok: true });
});
