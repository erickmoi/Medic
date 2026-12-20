-- =====================================================================
-- Medic · 009 · Registro de médicos con aprobación, aviso de privacidad y bienvenida
-- - Cualquier médico puede SOLICITAR cuenta (nombre, título, JVPM...).
-- - Nadie usa la app hasta que el administrador (Erick) la aprueba.
-- - Los correos de medicos_permitidos quedan aprobados automáticamente.
-- - El administrador ve solo datos de perfil de los médicos, nunca pacientes.
-- Compatible con la app actual: los 2 médicos existentes quedan aprobados.
-- =====================================================================

alter table public.medicos
  add column if not exists estado text not null default 'pendiente'
    check (estado in ('pendiente','aprobado','rechazado','suspendido')),
  add column if not exists es_admin boolean not null default false,
  add column if not exists solicitado_en timestamptz not null default now(),
  add column if not exists revisado_en timestamptz,
  add column if not exists revisado_por uuid references public.medicos(id) on delete set null,
  add column if not exists motivo text,
  add column if not exists privacidad_version text,
  add column if not exists privacidad_aceptada_en timestamptz,
  add column if not exists bienvenida_vista boolean not null default false;

-- Los médicos actuales ya están aprobados; Erick es el administrador
-- Los médicos actuales quedan aprobados y sin la bienvenida (ya conocen la app); el aviso de privacidad sí lo aceptan una vez
update public.medicos set estado = 'aprobado', revisado_en = now(), bienvenida_vista = true where estado = 'pendiente';
update public.medicos set es_admin = true where lower(email) = 'moises.diazzch@gmail.com';
create index if not exists medicos_estado_idx on public.medicos (estado);

-- Solo un médico APROBADO cuenta como médico (catálogos, pacientes, documentos)
create or replace function public.es_medico()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.medicos m where m.id = (select auth.uid()) and m.estado = 'aprobado');
$$;

create or replace function public._exigir_medico()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v uuid := (select auth.uid());
begin
  if v is null or not exists (select 1 from public.medicos where id = v and estado = 'aprobado') then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  return v;
end $$;

create or replace function public._es_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.medicos m where m.id = (select auth.uid()) and m.es_admin and m.estado = 'aprobado');
$$;

-- Antes de crear la cuenta: validar los datos de la solicitud (ya no se exige estar en la lista)
create or replace function public._antes_de_crear_usuario()
returns trigger language plpgsql security definer set search_path = '' as $function$
declare d jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  -- Correos pre-autorizados: pasan siempre (sus datos vienen de medicos_permitidos)
  if exists (select 1 from public.medicos_permitidos p where lower(p.email) = lower(new.email)) then
    return new;
  end if;
  if length(trim(coalesce(d->>'nombre',''))) < 5 then
    raise exception 'Escribe tu nombre completo';
  end if;
  if coalesce(d->>'titulo','') not in ('Dr.','Dra.') then
    raise exception 'Elige Dr. o Dra.';
  end if;
  if coalesce(d->>'jvpm','') !~ '^[0-9]{3,8}$' then
    raise exception 'Escribe tu número de JVPM (solo números)';
  end if;
  if exists (select 1 from public.medicos m where m.jvpm = d->>'jvpm' and m.estado in ('aprobado','pendiente')) then
    raise exception 'Ya existe una cuenta con ese número de JVPM';
  end if;
  if coalesce((d->>'acepta_privacidad')::boolean, false) is not true then
    raise exception 'Debes aceptar el aviso de privacidad';
  end if;
  return new;
end $function$;

-- Después de crear la cuenta: perfil pendiente (o aprobado si estaba pre-autorizado)
create or replace function public._despues_de_crear_usuario()
returns trigger language plpgsql security definer set search_path = '' as $function$
declare p public.medicos_permitidos; d jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
        v_titulo text; v_nombre text; v_ini text;
begin
  select * into p from public.medicos_permitidos where lower(email) = lower(new.email);
  v_titulo := coalesce(p.titulo, d->>'titulo');
  v_nombre := coalesce(p.nombre, trim(d->>'nombre'));
  v_ini := coalesce(p.iniciales, (select string_agg(left(w, 1), '') from (
             select w from regexp_split_to_table(upper(v_nombre), '\s+') w limit 2) x));
  insert into public.medicos (id, email, nombre, titulo, profesion, especialidad, jvpm, iniciales, telefono, correo_contacto,
                              estado, revisado_en, privacidad_version, privacidad_aceptada_en)
  values (new.id, lower(new.email), v_nombre, v_titulo,
          case when v_titulo = 'Dra.' then 'Doctora en Medicina' else 'Doctor en Medicina' end,
          nullif(trim(d->>'especialidad'), ''), coalesce(p.jvpm, d->>'jvpm'), v_ini,
          nullif(regexp_replace(coalesce(d->>'telefono',''), '\D', '', 'g'), ''), lower(new.email),
          case when p.email is not null then 'aprobado' else 'pendiente' end,
          case when p.email is not null then now() end,
          case when (d->>'acepta_privacidad')::boolean then d->>'privacidad_version' end,
          case when (d->>'acepta_privacidad')::boolean then now() end)
  on conflict (id) do nothing;
  return new;
end $function$;

-- ---------- Funciones del médico ----------

-- Aceptar el aviso de privacidad (versión vigente)
create or replace function public.aceptar_privacidad(p_version text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'No autorizado'; end if;
  update public.medicos set privacidad_version = p_version, privacidad_aceptada_en = now() where id = auth.uid();
end $$;

-- Marcar la bienvenida como vista
create or replace function public.marcar_bienvenida()
returns void language sql security definer set search_path = '' as $$
  update public.medicos set bienvenida_vista = true where id = (select auth.uid());
$$;

-- ---------- Funciones del administrador (solo datos de perfil, nunca pacientes) ----------

create or replace function public.admin_medicos()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public._es_admin() then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id, 'nombre', m.nombre, 'titulo', m.titulo, 'jvpm', m.jvpm, 'especialidad', m.especialidad,
      'email', m.email, 'telefono', m.telefono, 'estado', m.estado, 'es_admin', m.es_admin,
      'solicitado_en', m.solicitado_en, 'revisado_en', m.revisado_en, 'motivo', m.motivo)
      order by (m.estado = 'pendiente') desc, m.solicitado_en desc)
    from public.medicos m), '[]'::jsonb);
end $$;

create or replace function public.admin_revisar_medico(p_id uuid, p_estado text, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if not public._es_admin() then raise exception 'Solo el administrador' using errcode = '42501'; end if;
  if p_estado not in ('aprobado','rechazado','suspendido') then raise exception 'Estado no válido'; end if;
  if p_id = v then raise exception 'No puedes cambiar tu propia cuenta'; end if;
  update public.medicos set estado = p_estado, revisado_en = now(), revisado_por = v,
         motivo = case when p_estado = 'aprobado' then null else nullif(trim(p_motivo), '') end
   where id = p_id;
  if not found then raise exception 'Médico no encontrado'; end if;
  perform public._log('revisar_medico', 'medicos', p_id::text, jsonb_build_object('estado', p_estado));
end $$;

-- Permisos
revoke execute on function public._es_admin(), public.aceptar_privacidad(text), public.marcar_bienvenida(),
  public.admin_medicos(), public.admin_revisar_medico(uuid, text, text) from public, anon;
grant execute on function public._es_admin(), public.aceptar_privacidad(text), public.marcar_bienvenida(),
  public.admin_medicos(), public.admin_revisar_medico(uuid, text, text) to authenticated;
