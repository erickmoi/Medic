-- =====================================================================
-- Medic · 010 · Solo las cuentas APROBADAS ven pacientes y documentos
-- Una cuenta pendiente, rechazada o suspendida no lee nada, ni lo suyo.
-- =====================================================================
create or replace function public.mismo_equipo(p_dueno uuid)
returns boolean language sql stable security definer set search_path = '' as $function$
  select public.es_medico() and (
         p_dueno = (select auth.uid())
      or exists (
        select 1 from public.consultorio_miembros a
        join public.consultorio_miembros b on b.consultorio_id = a.consultorio_id
        where a.medico_id = (select auth.uid()) and b.medico_id = p_dueno));
$function$;
