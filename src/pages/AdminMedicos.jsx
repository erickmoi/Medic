import { useEffect, useMemo, useState } from 'react'
import { Check, X, Search, RefreshCw, PauseCircle, PlayCircle, MessageCircle } from 'lucide-react'
import { rpc } from '../lib/supabase'

const ESTADOS = { pendiente: 'Pendiente', aprobado: 'Aprobado', rechazado: 'Rechazado', suspendido: 'Suspendido' }
const fecha = (d) => d ? new Date(d).toLocaleDateString('es-SV', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/El_Salvador' }) : ''

// Solo el administrador: solicitudes de médicos. Muestra datos de perfil, nunca pacientes.
export default function AdminMedicos() {
  const [lista, setLista] = useState(null)
  const [error, setError] = useState('')
  const [filtro, setFiltro] = useState('pendiente')
  const [q, setQ] = useState('')
  const cargar = () => { setError(''); rpc('admin_medicos').then(setLista).catch((e) => setError(e.message)) }
  useEffect(cargar, [])

  const vista = useMemo(() => (lista ?? [])
    .filter((m) => filtro === 'todos' || m.estado === filtro)
    .filter((m) => `${m.nombre} ${m.jvpm} ${m.email}`.toLowerCase().includes(q.toLowerCase())), [lista, filtro, q])
  const pendientes = (lista ?? []).filter((m) => m.estado === 'pendiente').length

  return (
    <div className="flex flex-col gap-4 entrar">
      <div className="flex items-center justify-between gap-2">
        <h1 className="titulo m-0">Médicos</h1>
        <button className="btn !px-3" onClick={cargar} aria-label="Actualizar"><RefreshCw size={18} aria-hidden="true" /></button>
      </div>
      <p className="text-sm text-[var(--muted)] m-0">Revisa el número de JVPM antes de aprobar. Desde aquí no se ven pacientes.</p>
      <label className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" aria-hidden="true" />
        <input className="input !pl-9" placeholder="Buscar nombre, JVPM o correo" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="segmentado" role="tablist">
        {[['pendiente', `Pendientes${pendientes ? ` (${pendientes})` : ''}`], ['aprobado', 'Aprobados'], ['todos', 'Todos']].map(([id, n]) => (
          <button key={id} role="tab" aria-selected={filtro === id} className={filtro === id ? 'activo' : ''} onClick={() => setFiltro(id)}>{n}</button>
        ))}
      </div>
      {error && <p className="text-sm text-[var(--danger)] m-0">{error}</p>}
      {!lista && !error && [1, 2].map((k) => <div key={k} className="esqueleto h-28" />)}
      {lista && vista.length === 0 && <p className="text-center text-[var(--muted)] py-8 m-0">{filtro === 'pendiente' ? 'No hay solicitudes pendientes.' : 'Nada por aquí.'}</p>}
      {vista.map((m) => <Medico key={m.id} m={m} alCambiar={cargar} />)}
    </div>
  )
}

function Medico({ m, alCambiar }) {
  const [motivo, setMotivo] = useState(null)
  const [enviando, setEnviando] = useState('')
  const [error, setError] = useState('')
  const cambiar = async (estado) => {
    setEnviando(estado); setError('')
    try { await rpc('admin_revisar_medico', { p_id: m.id, p_estado: estado, p_motivo: motivo }); alCambiar() }
    catch (e) { setError(e.message); setEnviando('') }
  }
  const tel = (m.telefono || '').replace(/\D/g, '').slice(-8)
  return (
    <article className="tarjeta flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="m-0 font-semibold">{m.titulo} {m.nombre}{m.es_admin && <span className="insignia ml-2">Admin</span>}</p>
          <p className="m-0 text-sm text-[var(--muted)]">JVPM <span className="mono">{m.jvpm || '—'}</span>{m.especialidad ? ` · ${m.especialidad}` : ''}</p>
          <p className="m-0 text-sm text-[var(--muted)] truncate">{m.email}{m.telefono ? ` · ${m.telefono}` : ''}</p>
          <p className="m-0 text-xs text-[var(--muted)]">Solicitó el {fecha(m.solicitado_en)}</p>
        </div>
        <span className="chip shrink-0">{ESTADOS[m.estado]}</span>
      </div>
      {m.motivo && m.estado !== 'aprobado' && <p className="text-sm m-0 text-[var(--muted)]"><b>Motivo:</b> {m.motivo}</p>}

      {!m.es_admin && motivo !== null && (
        <input className="input entrar" placeholder="Motivo (opcional, lo verá el médico)" value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus />
      )}
      {error && <p className="text-sm m-0 text-[var(--danger)]">{error}</p>}

      {!m.es_admin && (
        <div className="flex flex-wrap gap-2">
          {m.estado === 'pendiente' && motivo === null && <>
            <button className="btn flex-1" onClick={() => setMotivo('')}><X size={18} aria-hidden="true" /> Rechazar</button>
            <button className="btn btn-primario flex-1" disabled={!!enviando} onClick={() => cambiar('aprobado')}><Check size={18} aria-hidden="true" /> {enviando === 'aprobado' ? 'Aprobando…' : 'Aprobar'}</button>
          </>}
          {m.estado === 'pendiente' && motivo !== null && <>
            <button className="btn flex-1" onClick={() => setMotivo(null)}>Cancelar</button>
            <button className="btn btn-peligro flex-1" disabled={!!enviando} onClick={() => cambiar('rechazado')}>Confirmar rechazo</button>
          </>}
          {m.estado === 'aprobado' && (motivo === null
            ? <button className="btn flex-1" onClick={() => setMotivo('')}><PauseCircle size={18} aria-hidden="true" /> Suspender</button>
            : <>
                <button className="btn flex-1" onClick={() => setMotivo(null)}>Cancelar</button>
                <button className="btn btn-peligro flex-1" disabled={!!enviando} onClick={() => cambiar('suspendido')}>Confirmar suspensión</button>
              </>)}
          {(m.estado === 'rechazado' || m.estado === 'suspendido') && (
            <button className="btn flex-1" disabled={!!enviando} onClick={() => cambiar('aprobado')}><PlayCircle size={18} aria-hidden="true" /> Aprobar</button>
          )}
          {tel.length === 8 && (
            <a className="btn !px-3" href={`https://wa.me/503${tel}?text=${encodeURIComponent(m.estado === 'aprobado' ? `Hola ${m.titulo} ${m.nombre.split(' ')[0]}, tu cuenta de Medic ya está activa. ¡Bienvenido!` : `Hola ${m.titulo} ${m.nombre.split(' ')[0]}, te escribimos de Medic por tu solicitud.`)}`}
              target="_blank" rel="noreferrer" aria-label="Escribir por WhatsApp"><MessageCircle size={18} aria-hidden="true" /></a>
          )}
        </div>
      )}
    </article>
  )
}
