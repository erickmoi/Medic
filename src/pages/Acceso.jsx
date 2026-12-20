import { useState } from 'react'
import { Hourglass, ShieldCheck, Ban, FileSignature, Users, Printer, ArrowRight, Check } from 'lucide-react'
import { rpc } from '../lib/supabase'
import { useAuth } from '../lib/auth.jsx'
import { AVISO, PRIVACIDAD_VERSION } from '../lib/privacidad'

function Marco({ children }) {
  return (
    <div className="min-h-dvh flex items-center justify-center p-5">
      <div className="tarjeta entrar w-full max-w-md flex flex-col gap-4 !p-6">{children}</div>
    </div>
  )
}

// Solicitud en revisión, rechazada o cuenta suspendida
export function EstadoCuenta() {
  const { cuenta, recargarCuenta, salir } = useAuth()
  const [revisando, setRevisando] = useState(false)
  const pendiente = cuenta.estado === 'pendiente'
  const Icono = pendiente ? Hourglass : Ban
  const revisar = async () => { setRevisando(true); await recargarCuenta(); setRevisando(false) }
  return (
    <Marco>
      <Icono size={40} className="text-[var(--accent)] mx-auto" aria-hidden="true" />
      <h1 className="titulo text-center m-0">
        {pendiente ? 'Tu solicitud está en revisión' : cuenta.estado === 'rechazado' ? 'Solicitud no aprobada' : 'Cuenta suspendida'}
      </h1>
      <p className="text-center text-[var(--muted)] m-0">
        {pendiente
          ? `Gracias, ${cuenta.titulo} ${cuenta.nombre.split(' ')[0]}. Revisaremos tus datos y te daremos acceso pronto.`
          : 'Si crees que es un error, escríbenos a starfieldstudio.app@gmail.com.'}
      </p>
      {!pendiente && cuenta.motivo && <p className="text-sm m-0 p-3 rounded-xl bg-[var(--surface-2)]"><b>Motivo:</b> {cuenta.motivo}</p>}
      {pendiente && (
        <dl className="text-sm m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 p-3 rounded-xl bg-[var(--surface-2)]">
          <dt className="text-[var(--muted)]">Nombre</dt><dd className="m-0">{cuenta.titulo} {cuenta.nombre}</dd>
          <dt className="text-[var(--muted)]">JVPM</dt><dd className="m-0 mono">{cuenta.jvpm}</dd>
          <dt className="text-[var(--muted)]">Correo</dt><dd className="m-0">{cuenta.email}</dd>
        </dl>
      )}
      {pendiente && <button className="btn btn-primario" onClick={revisar} disabled={revisando}>{revisando ? 'Revisando…' : 'Volver a revisar'}</button>}
      <button className="btn" onClick={salir}>Salir</button>
    </Marco>
  )
}

// Aceptar el aviso de privacidad (la primera vez o cuando cambia la versión)
export function AceptarPrivacidad() {
  const { recargarCuenta, salir } = useAuth()
  const [ok, setOk] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')
  const aceptar = async () => {
    setEnviando(true); setError('')
    try { await rpc('aceptar_privacidad', { p_version: PRIVACIDAD_VERSION }); await recargarCuenta() }
    catch (e) { setError(e.message); setEnviando(false) }
  }
  return (
    <Marco>
      <ShieldCheck size={36} className="text-[var(--accent)]" aria-hidden="true" />
      <h1 className="titulo m-0">Aviso de privacidad</h1>
      <div className="max-h-[50dvh] overflow-y-auto text-sm rounded-xl border border-[var(--line)] p-3 bg-[var(--surface-2)]">
        {AVISO.map(([t, d]) => <p key={t} className="m-0 mb-3"><b>{t}.</b> {d}</p>)}
      </div>
      <label className="flex items-start gap-2 text-sm cursor-pointer">
        <input type="checkbox" className="mt-1 size-5 accent-[var(--accent)]" checked={ok} onChange={(e) => setOk(e.target.checked)} />
        <span>Leí el aviso y me comprometo a contar con el consentimiento de mis pacientes.</span>
      </label>
      {error && <p className="text-sm m-0 text-[var(--danger)]">{error}</p>}
      <button className="btn btn-primario" disabled={!ok || enviando} onClick={aceptar}>{enviando ? 'Guardando…' : 'Aceptar y continuar'}</button>
      <button className="btn btn-fantasma" onClick={salir}>Salir</button>
    </Marco>
  )
}

// Bienvenida de 3 pasos, una sola vez
const PASOS = [
  { icono: FileSignature, titulo: 'Configura tu perfil', texto: 'En "Mi perfil" sube tu firma, tu sello y tu logo. Aparecerán en cada documento que emitas.' },
  { icono: Users, titulo: 'Registra a tus pacientes', texto: 'Solo tú ves a tus pacientes. Si compartes consultorio con un colega, pídenos enlazarlos.' },
  { icono: Printer, titulo: 'Emite en segundos', texto: 'Elige el formato en Inicio, completa los datos y descarga o imprime en carta o media carta.' },
]
export function Bienvenida() {
  const { cuenta, recargarCuenta } = useAuth()
  const [i, setI] = useState(0)
  const [terminando, setTerminando] = useState(false)
  const terminar = async () => { setTerminando(true); try { await rpc('marcar_bienvenida') } catch { /* no bloquea */ } await recargarCuenta() }
  const p = PASOS[i]
  const Icono = p.icono
  return (
    <Marco>
      <p className="text-sm text-[var(--muted)] m-0">Bienvenida, paso {i + 1} de {PASOS.length}</p>
      <div key={i} className="entrar flex flex-col gap-3">
        <Icono size={40} className="text-[var(--accent)]" aria-hidden="true" />
        <h1 className="titulo m-0">{i === 0 ? `¡Hola, ${cuenta.titulo} ${cuenta.nombre.split(' ')[0]}! ` : ''}{p.titulo}</h1>
        <p className="m-0 text-[var(--muted)]">{p.texto}</p>
      </div>
      <div className="flex gap-1.5" aria-hidden="true">
        {PASOS.map((_, k) => <span key={k} className="h-1.5 flex-1 rounded-full transition-colors" style={{ background: k <= i ? 'var(--accent)' : 'var(--line)' }} />)}
      </div>
      <div className="flex gap-2">
        <button className="btn btn-fantasma flex-1" onClick={terminar} disabled={terminando}>Saltar</button>
        {i < PASOS.length - 1
          ? <button className="btn btn-primario flex-1" onClick={() => setI(i + 1)}>Siguiente <ArrowRight size={18} aria-hidden="true" /></button>
          : <button className="btn btn-primario flex-1" onClick={terminar} disabled={terminando}><Check size={18} aria-hidden="true" /> Empezar</button>}
      </div>
    </Marco>
  )
}
