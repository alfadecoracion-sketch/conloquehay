-- Acción 0.07 · Registro de uso. Aplicada el 15/12/2026 con la aprobación de Ángel.
-- Los eventos se borran solos al borrar la cuenta (on delete cascade).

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
