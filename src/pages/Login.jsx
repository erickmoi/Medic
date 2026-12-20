import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { AVISO, PRIVACIDAD_VERSION } from '../lib/privacidad'

// Entrar con correo y contraseña, o solicitar una cuenta nueva (queda pendiente de aprobación).
export default function Login() {
  const [modo, setModo] = useState('entrar') // entrar | crear | olvido
  const [email, setEmail] = useState(() => { try { return localStorage.getItem('medic-ultimo-correo') || '' } catch { return '' } })
  const [pass, setPass] = useState('')
  const [ver, setVer] = useState(false)
  const [msg, setMsg] = useState(null)
  const [cargando, setCargando] = useState(false)
  const [sol, setSol] = useState({ nombre: '', titulo: 'Dr.', jvpm: '', especialidad: '', telefono: '', acepta: false })
  const [verAviso, setVerAviso] = useState(false)

  const cambiarModo = (m) => { setModo(m); setMsg(null) }

  async function enviar(e) {
    e.preventDefault()
    setMsg(null); setCargando(true)
    try { localStorage.setItem('medic-ultimo-correo', email) } catch { /* sin almacenamiento */ }
    try {
      if (modo === 'entrar') {
        const { error } = await supabase.auth.signInWithPassword({ email, password: pass })
        if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Correo o contraseña incorrectos.' : error.message)
      } else if (modo === 'crear') {
        if (!sol.acepta) throw new Error('Para continuar, acepta el aviso de privacidad.')
        const { data, error } = await supabase.auth.signUp({
          email, password: pass,
          options: {
            emailRedirectTo: window.location.origin,
            data: {
              nombre: sol.nombre.trim(), titulo: sol.titulo, jvpm: sol.jvpm.trim(),
              especialidad: sol.especialidad.trim(), telefono: sol.telefono.trim(),
              acepta_privacidad: true, privacidad_version: PRIVACIDAD_VERSION,
            },
          },
        })
        if (error) {
          const m = error.message
          const legible = m.match(/(Escribe tu nombre completo|Elige Dr\. o Dra\.|Escribe tu número de JVPM[^"]*|Ya existe una cuenta con ese número de JVPM|Debes aceptar el aviso de privacidad)/)
          throw new Error(legible ? legible[1] : /already registered/i.test(m) ? 'Ese correo ya tiene una cuenta. Entra o recupera tu contraseña.' : m)
        }
        if (data?.session) return // confirmación de correo desactivada: entra directo a la pantalla de revisión
        setMsg({ ok: true, t: 'Solicitud enviada. Revisa tu correo para confirmarlo y luego entra: verás el estado de tu solicitud.' })
        setModo('entrar')
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/perfil' })
        if (error) throw new Error(error.message)
        setMsg({ ok: true, t: 'Te enviamos un enlace para cambiar la contraseña.' })
      }
    } catch (err) {
      setMsg({ ok: false, t: err.message })
    } finally { setCargando(false) }
  }

  const setS = (k) => (e) => setSol({ ...sol, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })

  return (
    <div className="min-h-dvh flex items-center justify-center p-5">
      <form onSubmit={enviar} className="tarjeta entrar w-full max-w-sm flex flex-col gap-4 !p-6">
        <div className="flex flex-col items-center gap-1 mb-2">
          <span className="serif text-6xl text-[var(--accent)] leading-none">℞</span>
          <h1 className="titulo text-center">Medic</h1>
          <span className="text-sm text-[var(--muted)]">Formatos médicos en minutos</span>
        </div>
        <div className="segmentado" role="tablist">
          <button type="button" role="tab" aria-selected={modo === 'entrar'} className={modo === 'entrar' ? 'activo' : ''} onClick={() => cambiarModo('entrar')}>Entrar</button>
          <button type="button" role="tab" aria-selected={modo === 'crear'} className={modo === 'crear' ? 'activo' : ''} onClick={() => cambiarModo('crear')}>Solicitar cuenta</button>
        </div>

        {modo === 'crear' && (
          <>
            <p className="text-sm text-[var(--muted)] m-0">Completa tus datos. Revisaremos tu solicitud y te daremos acceso.</p>
            <div className="flex gap-2">
              <div className="campo w-28">
                <label htmlFor="titulo">Título</label>
                <select id="titulo" className="input" value={sol.titulo} onChange={setS('titulo')}>
                  <option>Dr.</option><option>Dra.</option>
                </select>
              </div>
              <div className="campo flex-1">
                <label htmlFor="jvpm">N.º JVPM</label>
                <input id="jvpm" className="input mono" inputMode="numeric" required pattern="[0-9]{3,8}" value={sol.jvpm}
                  onChange={(e) => setSol({ ...sol, jvpm: e.target.value.replace(/\D/g, '') })} />
              </div>
            </div>
            <div className="campo">
              <label htmlFor="nombre">Nombre completo</label>
              <input id="nombre" className="input" autoComplete="name" required minLength={5} value={sol.nombre} onChange={setS('nombre')} />
            </div>
            <div className="campo">
              <label htmlFor="esp">Especialidad <span>(opcional)</span></label>
              <input id="esp" className="input" value={sol.especialidad} onChange={setS('especialidad')} placeholder="Medicina general" />
            </div>
            <div className="campo">
              <label htmlFor="tel">Teléfono <span>(opcional)</span></label>
              <input id="tel" className="input mono" inputMode="tel" autoComplete="tel" value={sol.telefono} onChange={setS('telefono')} placeholder="7000 0000" />
            </div>
          </>
        )}

        <div className="campo">
          <label htmlFor="email">Correo</label>
          <input id="email" className="input" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value.trim())} />
        </div>
        {modo !== 'olvido' && (
          <div className="campo">
            <label htmlFor="pass">Contraseña {modo === 'crear' && <span>(mínimo 8 caracteres)</span>}</label>
            <div className="flex gap-2">
              <input id="pass" className="input" type={ver ? 'text' : 'password'} minLength={modo === 'crear' ? 8 : undefined}
                autoComplete={modo === 'crear' ? 'new-password' : 'current-password'} required value={pass} onChange={(e) => setPass(e.target.value)} />
              <button type="button" className="btn !px-3 text-sm" onClick={() => setVer(!ver)}>{ver ? 'Ocultar' : 'Ver'}</button>
            </div>
          </div>
        )}

        {modo === 'crear' && (
          <div className="text-sm">
            <label className="flex items-start gap-2 cursor-pointer">
              <input type="checkbox" className="mt-1 size-5 accent-[var(--accent)]" checked={sol.acepta} onChange={setS('acepta')} />
              <span>Leí y acepto el <button type="button" className="text-[var(--accent)] underline bg-transparent border-0 p-0 cursor-pointer" onClick={() => setVerAviso(!verAviso)}>aviso de privacidad</button>.</span>
            </label>
            {verAviso && (
              <div className="entrar mt-3 max-h-64 overflow-y-auto rounded-xl border border-[var(--line)] p-3 bg-[var(--surface-2)]">
                {AVISO.map(([t, d]) => <p key={t} className="m-0 mb-2"><b>{t}.</b> {d}</p>)}
              </div>
            )}
          </div>
        )}

        {msg && <p className={`text-sm m-0 p-3 rounded-xl ${msg.ok ? 'bg-[var(--accent-soft)]' : 'bg-[var(--danger-soft)] text-[var(--danger)]'}`} role="alert">{msg.t}</p>}
        <button className="btn btn-primario" disabled={cargando}>
          {cargando ? 'Un momento…' : modo === 'entrar' ? 'Entrar' : modo === 'crear' ? 'Enviar solicitud' : 'Enviar enlace'}
        </button>
        {modo !== 'crear' && (
          <button type="button" className="text-sm text-[var(--accent)] bg-transparent border-0 cursor-pointer min-h-11"
            onClick={() => cambiarModo(modo === 'olvido' ? 'entrar' : 'olvido')}>
            {modo === 'olvido' ? 'Volver a entrar' : 'Olvidé mi contraseña'}
          </button>
        )}
      </form>
    </div>
  )
}
