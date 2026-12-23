-- Acción 2.09 · Versión para empresas, ETT, residencias y universidades (primera parte).
-- APLICADA el 18/12/2026 con la aprobación de Ángel (y función registro v3 desplegada). Solo añade cosas: no cambia ni borra datos existentes.
-- - Cada cliente (organización) tiene su nombre, su color, un logo o emoji, un mensaje de bienvenida
--   y un código de acceso con un máximo de personas.
-- - Con ese código, una persona crea su cuenta (función registro) o se une desde Perfil si ya la tiene.
-- - Los responsables del cliente ven un panel con datos ANÓNIMOS y agregados (nunca qué hace cada persona),
--   y solo si hay al menos 5 personas, para que no se pueda adivinar a nadie.
-- - Las organizaciones se dan de alta a mano (ver supabase/b2b_alta_cliente.sql).

create table if not exists public.organizaciones (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (char_length(nombre) between 2 and 80),
  tipo text not null default 'empresa' check (tipo in ('empresa','ett','residencia','centro_mayores','universidad','otro')),
  color text not null default '#1d3f8f' check (color ~ '^#[0-9a-fA-F]{6}$'),
  logo text check (logo is null or char_length(logo) <= 300),
  mensaje text check (mensaje is null or char_length(mensaje) <= 300),
  codigo text not null unique check (codigo ~ '^[A-Z0-9-]{6,20}$'),
  max_usuarios int not null default 50 check (max_usuarios > 0),
  activa boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.organizaciones enable row level security;  -- sin políticas: se lee solo con las funciones de abajo

create table if not exists public.org_miembros (
  org_id uuid not null references public.organizaciones(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade,  -- cada persona, en una sola organización
  rol text not null default 'miembro' check (rol in ('miembro','responsable')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
alter table public.org_miembros enable row level security;
create policy "ver mi pertenencia" on public.org_miembros for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.organizaciones, public.org_miembros from anon;
grant select on public.org_miembros to authenticated;

-- Uso interno (registro): busca una organización activa con hueco por su código
create or replace function public.org_por_codigo(p_code text)
returns uuid language sql stable security definer set search_path to '' as $$
  select o.id from public.organizaciones o
   where o.codigo = upper(trim(p_code)) and o.activa
     and (select count(*) from public.org_miembros m where m.org_id = o.id) < o.max_usuarios;
$$;
revoke all on function public.org_por_codigo(text) from public, anon, authenticated;
grant execute on function public.org_por_codigo(text) to service_role;

-- La marca de mi organización (o nada)
create or replace function public.mi_org()
returns table (nombre text, tipo text, color text, logo text, mensaje text, rol text)
language sql stable security definer set search_path to '' as $$
  select o.nombre, o.tipo, o.color, o.logo, o.mensaje, m.rol
    from public.org_miembros m join public.organizaciones o on o.id = m.org_id
   where m.user_id = (select auth.uid()) and o.activa;
$$;

-- Unirse con el código (si ya tienes cuenta)
create or replace function public.unirse_org(p_code text)
returns text language plpgsql volatile security definer set search_path to '' as $$
declare u uuid := (select auth.uid()); o uuid; n text;
begin
  if u is null then raise exception 'sin sesión'; end if;
  if exists (select 1 from public.org_miembros where user_id = u) then raise exception 'ya perteneces a una organización'; end if;
  o := public.org_por_codigo(p_code);
  if o is null then raise exception 'código no válido'; end if;
  insert into public.org_miembros(org_id, user_id) values (o, u);
  select nombre into n from public.organizaciones where id = o;
  return n;
end $$;

-- Salir de la organización
create or replace function public.salir_org()
returns void language sql volatile security definer set search_path to '' as $$
  delete from public.org_miembros where user_id = (select auth.uid());
$$;

-- Panel anónimo para responsables: solo totales, y solo con 5 personas o más
create or replace function public.panel_org(dias int default 30)
returns table (personas bigint, activas bigint, recetas_pedidas bigint, recetas_terminadas bigint, kg_aprovechados numeric, euros_aprovechados numeric, kg_salvados numeric, minimo int)
language plpgsql stable security definer set search_path to '' as $$
declare o uuid; d int := least(greatest(coalesce(dias,30),7),365);
begin
  select m.org_id into o from public.org_miembros m where m.user_id = (select auth.uid()) and m.rol = 'responsable';
  if o is null then raise exception 'no eres responsable'; end if;
  return query
  with mi as (select user_id from public.org_miembros where org_id = o),
       ev as (select e.* from public.events e join mi using (user_id) where e.ts >= now() - make_interval(days => d))
  select (select count(*) from mi),
         case when (select count(*) from mi) >= 5 then (select count(distinct user_id) from ev) end,
         case when (select count(*) from mi) >= 5 then (select count(*) from ev where tipo in ('recetas_pedidas','recetas_cuidarte','sugerencias_temporada','que_como_hoy')) end,
         case when (select count(*) from mi) >= 5 then (select count(*) from ev where tipo = 'receta_terminada') end,
         case when (select count(*) from mi) >= 5 then (select round(coalesce(sum((datos->>'kg')::numeric),0),1) from ev where tipo = 'ahorro') end,
         case when (select count(*) from mi) >= 5 then (select round(coalesce(sum((datos->>'eur')::numeric),0),0) from ev where tipo = 'ahorro') end,
         case when (select count(*) from mi) >= 5 then (select round(coalesce(sum((datos->>'skg')::numeric),0),1) from ev where tipo = 'ahorro') end,
         5;
end $$;

revoke all on function public.mi_org(), public.unirse_org(text), public.salir_org(), public.panel_org(int) from public, anon;
grant execute on function public.mi_org(), public.unirse_org(text), public.salir_org(), public.panel_org(int) to authenticated;
