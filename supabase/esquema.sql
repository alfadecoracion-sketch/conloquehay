-- «Con lo que hay» · Esquema de la base de datos (Supabase, proyecto brfimhrabwvfiyekuias)
-- Reconstruido el 14/12/2026 a partir de la base de datos en producción.
-- Las tablas, políticas y funciones de la PARTE 1 ya existen.
-- La PARTE 2 (registro de uso, acción 0.07) se aplicó el 15/12/2026 con la aprobación de Ángel.

-- ===================== PARTE 1 · YA APLICADO =====================

-- Datos de cada usuario: un documento JSON por clave
create table public.user_data (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null check (key in ('cocina','despensa','compra','recetario')),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);
alter table public.user_data enable row level security;
create policy "leer lo propio"    on public.user_data for select to authenticated using (user_id = (select auth.uid()));
create policy "crear lo propio"   on public.user_data for insert to authenticated with check (user_id = (select auth.uid()));
create policy "cambiar lo propio" on public.user_data for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "borrar lo propio"  on public.user_data for delete to authenticated using (user_id = (select auth.uid()));

-- Códigos de invitación (sin políticas: solo se usan desde funciones con security definer)
create table public.invite_codes (
  code text primary key,
  max_uses integer not null default 30,
  uses integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.invite_codes enable row level security;

-- Consultas a la IA por usuario y día (límite diario)
create table public.ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null default current_date,
  count integer not null default 0,
  primary key (user_id, day)
);
alter table public.ai_usage enable row level security;
create policy "ver mi uso" on public.ai_usage for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.bump_usage(p_user uuid, p_limit integer)
returns integer language plpgsql security definer set search_path to '' as $$
declare c int;
begin
  insert into public.ai_usage(user_id, day, count) values (p_user, current_date, 1)
  on conflict (user_id, day) do update set count = public.ai_usage.count + 1
  returning count into c;
  if c > p_limit then return -1; end if;
  return c;
end $$;

create or replace function public.consume_invite(p_code text)
returns boolean language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  update public.invite_codes set uses = uses + 1
   where upper(code) = upper(trim(p_code)) and uses < max_uses;
  get diagnostics n = row_count;
  return n > 0;
end $$;

create or replace function public.refund_invite(p_code text)
returns void language sql security definer set search_path to '' as $$
  update public.invite_codes set uses = greatest(uses - 1, 0) where upper(code) = upper(trim(p_code));
$$;

-- Devuelve el código de invitación vigente solo a usuarios con sesión (botón «Invitar»)
create or replace function public.get_invite_code()
returns text language sql stable security definer set search_path to '' as $$
  select code from public.invite_codes
   where uses < max_uses and (select auth.uid()) is not null
   order by created_at desc limit 1;
$$;

revoke all on function public.bump_usage(uuid, integer), public.consume_invite(text), public.refund_invite(text) from public, anon, authenticated;
grant execute on function public.get_invite_code() to authenticated;

-- ===================== PARTE 2 · APLICADO 15/12/2026 (acción 0.07) =====================

create table if not exists public.events (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ts timestamptz not null default now(),
  tipo text not null check (char_length(tipo) between 1 and 40),
  datos jsonb not null default '{}'::jsonb check (pg_column_size(datos) < 2000)
);
create index if not exists events_tipo_ts on public.events (tipo, ts);
create index if not exists events_user_ts on public.events (user_id, ts);
alter table public.events enable row level security;
create policy "insertar mis eventos" on public.events for insert to authenticated with check (user_id = (select auth.uid()));
revoke all on public.events from anon;
grant insert on public.events to authenticated;
grant usage, select on sequence public.events_id_seq to authenticated;

-- Métricas del piloto para las revisiones (solo service_role)
create or replace function public.metricas_piloto(dias int default 7)
returns table (usuarios_registrados bigint, activos_periodo bigint, activos_periodo_anterior bigint, repiten bigint,
               dias_activos_medios numeric, recetas_pedidas bigint, recetas_vistas bigint, recetas_terminadas bigint, fotos bigint)
language sql security definer set search_path = '' as $$
  with p as (select now() - make_interval(days => dias) as ini, now() - make_interval(days => 2*dias) as ini_ant),
  act as (select distinct user_id from public.events, p where ts >= p.ini),
  ant as (select distinct user_id from public.events, p where ts >= p.ini_ant and ts < p.ini),
  dias_u as (select user_id, count(distinct (ts at time zone 'Europe/Madrid')::date) d from public.events, p where ts >= p.ini group by user_id)
  select (select count(*) from auth.users), (select count(*) from act), (select count(*) from ant),
         (select count(*) from act where user_id in (select user_id from ant)), (select round(avg(d),1) from dias_u),
         (select count(*) from public.events, p where ts >= p.ini and tipo in ('recetas_pedidas','recetas_cuidarte','sugerencias_temporada','que_como_hoy')),
         (select count(*) from public.events, p where ts >= p.ini and tipo = 'receta_vista'),
         (select count(*) from public.events, p where ts >= p.ini and tipo = 'receta_terminada'),
         (select count(*) from public.events, p where ts >= p.ini and tipo in ('fotos_alimentos','fotos_utensilios','foto_caducidad'));
$$;
revoke all on function public.metricas_piloto(int) from public, anon, authenticated;
