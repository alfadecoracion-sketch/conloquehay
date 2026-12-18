-- Acción 2.07 · Modo familiar: un familiar (p. ej. un hijo) ayuda con la cocina de otra persona.
-- APLICADA el 18/12/2026 con la aprobación de Ángel. Solo añade cosas: no cambia ni borra datos existentes.
-- Cómo funciona:
--   1) La persona dueña de la cocina crea un código de familia (válido 48 horas, de un solo uso).
--   2) El familiar lo escribe en su app y queda unido: puede ver y cambiar su cocina, despensa, compra y recetario.
--   3) Cualquiera de los dos puede deshacer la unión cuando quiera. Al borrar una cuenta se borra la unión.

create table if not exists public.familia (
  owner_id  uuid not null references auth.users(id) on delete cascade,  -- dueño de la cocina
  helper_id uuid not null references auth.users(id) on delete cascade,  -- familiar que ayuda
  created_at timestamptz not null default now(),
  primary key (owner_id, helper_id),
  check (owner_id <> helper_id)
);
create index if not exists familia_helper on public.familia (helper_id);
alter table public.familia enable row level security;
create policy "ver mis uniones" on public.familia for select to authenticated
  using (owner_id = (select auth.uid()) or helper_id = (select auth.uid()));
create policy "deshacer mis uniones" on public.familia for delete to authenticated
  using (owner_id = (select auth.uid()) or helper_id = (select auth.uid()));
revoke all on public.familia from anon;
grant select, delete on public.familia to authenticated;

create table if not exists public.familia_codigos (
  code text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '48 hours'
);
create index if not exists familia_codigos_owner on public.familia_codigos (owner_id);
alter table public.familia_codigos enable row level security;  -- sin políticas: solo desde las funciones de abajo

-- Quien ayuda puede leer y cambiar los datos de la cocina que ayuda (no borrarlos)
create or replace function public.ayudo_a(p_owner uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.familia where owner_id = p_owner and helper_id = (select auth.uid()));
$$;
revoke all on function public.ayudo_a(uuid) from public, anon;
grant execute on function public.ayudo_a(uuid) to authenticated;

create policy "familia lee"    on public.user_data for select to authenticated using (public.ayudo_a(user_id));
create policy "familia crea"   on public.user_data for insert to authenticated with check (public.ayudo_a(user_id));
create policy "familia cambia" on public.user_data for update to authenticated using (public.ayudo_a(user_id)) with check (public.ayudo_a(user_id));

-- Crear un código de familia (borra los anteriores de esa persona)
create or replace function public.crear_codigo_familia()
returns text language plpgsql volatile security definer set search_path to '' as $$
declare u uuid := (select auth.uid()); c text; letras text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  if u is null then raise exception 'sin sesión'; end if;
  delete from public.familia_codigos where owner_id = u or expires_at < now();
  loop
    c := '';
    for i in 1..6 loop c := c || substr(letras, 1 + floor(random() * length(letras))::int, 1); end loop;
    begin
      insert into public.familia_codigos(code, owner_id) values (c, u);
      exit;
    exception when unique_violation then null;
    end;
  end loop;
  return c;
end $$;

-- Unirse con un código: devuelve el id de la cocina a la que te unes
create or replace function public.unirse_familia(p_code text)
returns uuid language plpgsql volatile security definer set search_path to '' as $$
declare u uuid := (select auth.uid()); o uuid;
begin
  if u is null then raise exception 'sin sesión'; end if;
  delete from public.familia_codigos where code = upper(trim(p_code)) and expires_at >= now() returning owner_id into o;
  if o is null then raise exception 'código no válido'; end if;
  if o = u then raise exception 'es tu propio código'; end if;
  if (select count(*) from public.familia where owner_id = o) >= 5 then raise exception 'demasiados familiares'; end if;
  insert into public.familia(owner_id, helper_id) values (o, u) on conflict do nothing;
  return o;
end $$;

-- Lista de uniones con el nombre de cada persona (el que puso al registrarse)
create or replace function public.mi_familia()
returns table (owner_id uuid, helper_id uuid, nombre text, soy text, created_at timestamptz)
language sql stable security definer set search_path to '' as $$
  select f.owner_id, f.helper_id,
         coalesce(nullif(x.raw_user_meta_data->>'nombre',''), 'Familiar'),
         case when f.owner_id = (select auth.uid()) then 'dueño' else 'ayudante' end,
         f.created_at
    from public.familia f
    join auth.users x on x.id = case when f.owner_id = (select auth.uid()) then f.helper_id else f.owner_id end
   where f.owner_id = (select auth.uid()) or f.helper_id = (select auth.uid());
$$;

revoke all on function public.crear_codigo_familia(), public.unirse_familia(text), public.mi_familia() from public, anon;
grant execute on function public.crear_codigo_familia(), public.unirse_familia(text), public.mi_familia() to authenticated;
