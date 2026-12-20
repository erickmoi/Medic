-- =====================================================================
-- Medic · Aislamiento por médico con "consultorio compartido"
-- Antes: cualquier médico veía y editaba pacientes y documentos de todos.
-- Después: cada médico ve SOLO lo suyo, salvo los médicos de su mismo
-- consultorio (hoy: Erick y Sara), que comparten pacientes.
-- Catálogos (medicamentos, diagnósticos, estudios, esquemas) siguen compartidos.
-- =====================================================================

-- ---------- Consultorios ----------
create table public.consultorios (
  id        uuid primary key default gen_random_uuid(),
  nombre    text not null,
  creado_en timestamptz not null default now()
);
create table public.consultorio_miembros (
  medico_id      uuid primary key references public.medicos(id) on delete cascade, -- un consultorio por médico
  consultorio_id uuid not null references public.consultorios(id) on delete cascade,
  unido_en       timestamptz not null default now()
);
create index on public.consultorio_miembros (consultorio_id);
alter table public.consultorios enable row level security;
alter table public.consultorio_miembros enable row level security;

-- ¿El dueño de un registro es el usuario actual o alguien de su consultorio?
create or replace function public.mismo_equipo(p_dueno uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_dueno = (select auth.uid())
      or exists (
        select 1 from public.consultorio_miembros a
        join public.consultorio_miembros b on b.consultorio_id = a.consultorio_id
        where a.medico_id = (select auth.uid()) and b.medico_id = p_dueno);
$$;
revoke execute on function public.mismo_equipo(uuid) from public, anon;
grant execute on function public.mismo_equipo(uuid) to authenticated;

create policy "ve su consultorio" on public.consultorios for select to authenticated
  using (exists (select 1 from public.consultorio_miembros m where m.consultorio_id = id and m.medico_id = (select auth.uid())));
create policy "ve miembros de su consultorio" on public.consultorio_miembros for select to authenticated
  using ((select public.mismo_equipo(medico_id)));
-- Sin políticas de escritura: los consultorios solo se administran desde el panel/SQL.

-- ---------- Lectura ----------
drop policy if exists "medicos leen pacientes" on public.pacientes;
create policy "lee pacientes propios o de su consultorio" on public.pacientes
  for select to authenticated using ((select public.mismo_equipo(creado_por)));

drop policy if exists "medicos leen documentos" on public.documentos;
create policy "lee documentos propios o de su consultorio" on public.documentos
  for select to authenticated using ((select public.mismo_equipo(medico_id)));

drop policy if exists "medicos leen medicos" on public.medicos;
create policy "lee su perfil y el de su consultorio" on public.medicos
  for select to authenticated using ((select public.mismo_equipo(id)));

-- ---------- Escritura ----------
create or replace function public.guardar_paciente(p jsonb)
returns public.pacientes language plpgsql security definer set search_path = '' as $function$
declare v uuid := public._exigir_medico(); r public.pacientes; pid uuid := nullif(p->>'id','')::uuid;
begin
  if coalesce(length(trim(p->>'nombre')),0) < 3 then
    raise exception 'El nombre del paciente es obligatorio';
  end if;
  if pid is null then
    insert into public.pacientes (nombre, fecha_nacimiento, sexo, dui, telefono, direccion, alergias, peso_kg, notas, creado_por)
    values (trim(p->>'nombre'), nullif(p->>'fecha_nacimiento','')::date, nullif(p->>'sexo',''),
            nullif(p->>'dui',''), nullif(p->>'telefono',''), nullif(p->>'direccion',''),
            nullif(p->>'alergias',''), nullif(p->>'peso_kg','')::numeric, nullif(p->>'notas',''), v)
    returning * into r;
    perform public._log('crear_paciente', 'pacientes', r.id::text, null);
  else
    update public.pacientes set
      nombre = trim(p->>'nombre'), fecha_nacimiento = nullif(p->>'fecha_nacimiento','')::date,
      sexo = nullif(p->>'sexo',''), dui = nullif(p->>'dui',''),
      telefono = nullif(p->>'telefono',''), direccion = nullif(p->>'direccion',''),
      alergias = nullif(p->>'alergias',''), peso_kg = nullif(p->>'peso_kg','')::numeric,
      notas = nullif(p->>'notas',''), actualizado_en = now()
    where id = pid and public.mismo_equipo(creado_por)      -- solo propios o del consultorio
    returning * into r;
    if r.id is null then raise exception 'Paciente no encontrado'; end if;
    perform public._log('editar_paciente', 'pacientes', r.id::text, null);
  end if;
  return r;
end $function$;

create or replace function public.emitir_documento(p_tipo text, p_paciente uuid, p_tamano text, p_con_firma boolean, p_contenido jsonb)
returns public.documentos language plpgsql security definer set search_path = '' as $function$
declare v uuid := public._exigir_medico(); n integer; pref text; r public.documentos;
begin
  pref := case p_tipo
    when 'receta' then 'R' when 'estudios' then 'EST' when 'incapacidad' then 'INC'
    when 'constancia' then 'CON' when 'salud' then 'SAL' when 'defuncion' then 'DEF' else null end;
  if pref is null then raise exception 'Tipo de documento no válido'; end if;
  if p_paciente is not null and not exists (
       select 1 from public.pacientes where id = p_paciente and public.mismo_equipo(creado_por)) then
    raise exception 'Paciente no encontrado';
  end if;
  insert into public.correlativos (medico_id, tipo, ultimo) values (v, p_tipo, 1)
  on conflict (medico_id, tipo) do update set ultimo = public.correlativos.ultimo + 1
  returning ultimo into n;
  insert into public.documentos (medico_id, paciente_id, tipo, correlativo, codigo, tamano, con_firma, contenido)
  values (v, p_paciente, p_tipo, n, pref || '-' || lpad(n::text, 4, '0'),
          coalesce(p_tamano, 'carta'), coalesce(p_con_firma, true), coalesce(p_contenido, '{}'::jsonb))
  returning * into r;
  perform public._log('emitir_documento', 'documentos', r.id::text, jsonb_build_object('codigo', r.codigo));
  return r;
end $function$;

-- Homologar: propios o del consultorio. (Anular sigue siendo solo de los propios.)
create or replace function public.marcar_homologado(p_id uuid, p_homologado boolean, p_fecha date)
returns public.documentos language plpgsql security definer set search_path = '' as $function$
declare v uuid := public._exigir_medico(); r public.documentos;
begin
  update public.documentos set homologado = p_homologado,
    homologado_fecha = case when p_homologado then coalesce(p_fecha, current_date) else null end
  where id = p_id and public.mismo_equipo(medico_id) and tipo in ('incapacidad','defuncion')
  returning * into r;
  if r.id is null then raise exception 'Documento no encontrado'; end if;
  perform public._log('homologar_documento', 'documentos', r.id::text, jsonb_build_object('homologado', p_homologado));
  return r;
end $function$;

-- ---------- Consultorio inicial: los 2 médicos actuales (Erick y Sara) ----------
do $$
declare c uuid; n int;
begin
  select count(*) into n from public.medicos;
  if n <> 2 then raise exception 'Se esperaban 2 médicos y hay %; revisar antes de agrupar', n; end if;
  insert into public.consultorios (nombre) values ('Consultorio Erick y Sara') returning id into c;
  insert into public.consultorio_miembros (medico_id, consultorio_id) select id, c from public.medicos;
end $$;
