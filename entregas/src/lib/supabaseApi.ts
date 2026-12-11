import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { ApiError, SinAcceso, type Api } from './api'
import { sha256Hex } from './hash'
import { comprimirFoto } from './comprimirFoto'
import { cuitDigitos, filtroMemoria, memoriaDesdeFilas, memoriaDesdePedidos, type FichaExpreso, type FilaMemoria, type PedidoPrevio } from './memoria'
import { avisarSinSesionAlCrm, isEmbeddedInCrm } from './embed'
import { headerDeposito, headerOperador } from './operador'
import { CONFIG_DEFAULT, type Archivo, type Config, type Evento, type Expreso, type Pedido, type PedidoMostrador, type PedidoShopify, type Rol, type RolAsignado, type Usuario } from './types'
import type { FrenoCobranza } from './frenoCobranza'

const BUCKET = 'entregas'

function nombreSeguro(nombre: string): string {
  const limpio = nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '_')
  return limpio.slice(-80) || 'archivo'
}

function lanzar(error: unknown): never {
  throw error
}

/**
 * `externo`: dentro de Poliplast App (módulo nativo, 28/11) se usa el MISMO cliente de Supabase de la app, con su sesión:
 * no hay segundo login ni segunda sesión guardada.
 */
export function crearSupabaseApi(externo?: SupabaseClient): Api & { client: SupabaseClient } {
  const url = import.meta.env.VITE_SUPABASE_URL
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
  if (!externo && (!url || !anonKey)) throw new Error('Faltan VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY en el entorno.')
  // Las llamadas a la API de datos llevan el nombre de quién usa la cuenta compartida de expedición y el depósito.
  const fetchConOperador: typeof fetch = (input, init) => {
    const op = headerOperador()
    const dep = headerDeposito()
    const destino = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if ((!op && !dep) || !destino.includes('/rest/v1/')) return fetch(input, init)
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    if (op) headers.set('x-operador', op)
    if (dep) headers.set('x-deposito', dep)
    return fetch(input, { ...init, headers })
  }
  // Dentro del CRM la sesión la maneja el CRM (ver embed.ts): acá ni se guarda ni se renueva.
  const embebido = typeof window !== 'undefined' && isEmbeddedInCrm()
  const sb = externo ?? createClient(url, anonKey, {
    global: { fetch: fetchConOperador },
    ...(embebido ? { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } : {}),
  })

  async function subir(pedidoId: string, tipo: string, archivo: File, hash?: string | null) {
    const path = `${pedidoId}/${tipo}-${Date.now()}-${nombreSeguro(archivo.name)}`
    const { error: errSubida } = await sb.storage.from(BUCKET).upload(path, archivo, { contentType: archivo.type || undefined, upsert: false })
    if (errSubida) lanzar(errSubida)
    const { data: auth } = await sb.auth.getUser()
    const { error } = await sb.from('entregas_archivos').insert({
      pedido_id: pedidoId, tipo, nombre: archivo.name, storage_path: path, mime: archivo.type || null, tamano: archivo.size,
      hash: hash ?? null, subido_por: auth.user?.id,
    })
    if (error) {
      await sb.storage.from(BUCKET).remove([path])
      lanzar(error)
    }
  }

/** Respaldo si no había sesión local pero el servidor sí la reconoce (no debería pasar). */
async function usuarioActualLento(): Promise<Usuario | null> {
    const { data } = await sb.auth.getUser()
    if (!data.user) return null
    const email = (data.user.email ?? '').toLowerCase()
    const [{ data: rol, error }, { data: lista }, { data: fila }] = await Promise.all([
      sb.rpc('entregas_mi_rol'),
      sb.rpc('entregas_usuarios'),
      sb.from('entregas_roles').select('compartida').eq('email', email).maybeSingle(),
    ])
    if (error) lanzar(error)
    if (!rol) throw new SinAcceso(email)
    const yo = (lista as Usuario[] | null)?.find((u) => u.id === data.user!.id)
    return { id: data.user.id, email, nombre: yo?.nombre ?? email.split('@')[0], rol: rol as Rol, compartida: Boolean(fila?.compartida) }
  }

  return {
    client: sb,

    async usuarioActual() {
      // 25/11 (Felipe: «Entregas demora muchísimo»): la sesión local da el mail al instante, así la validación con el servidor (getUser)
      // y las tres consultas van todas a la vez en vez de una detrás de otra.
      const { data: local } = await sb.auth.getSession()
      const emailLocal = (local.session?.user?.email ?? '').toLowerCase()
      const [{ data }, { data: rol, error }, { data: lista }, { data: fila }] = await Promise.all([
        sb.auth.getUser(),
        emailLocal ? sb.rpc('entregas_mi_rol') : Promise.resolve({ data: null, error: null }),
        emailLocal ? sb.rpc('entregas_usuarios') : Promise.resolve({ data: null }),
        emailLocal ? sb.from('entregas_roles').select('compartida').eq('email', emailLocal).maybeSingle() : Promise.resolve({ data: null }),
      ])
      if (!data.user) {
        if (embebido) avisarSinSesionAlCrm()
        return null
      }
      const email = (data.user.email ?? '').toLowerCase()
      if (!emailLocal) return usuarioActualLento()
      if (error) lanzar(error)
      if (!rol) throw new SinAcceso(email)
      const yo = (lista as Usuario[] | null)?.find((u) => u.id === data.user!.id)
      return { id: data.user.id, email, nombre: yo?.nombre ?? email.split('@')[0], rol: rol as Rol, compartida: Boolean(fila?.compartida) }
    },

    async iniciarSesion(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password })
      if (error) throw new Error(/invalid login/i.test(error.message) ? 'Email o contraseña incorrectos.' : error.message)
    },

    async recibirSesion(accessToken, refreshToken) {
      const { error } = await sb.auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
      if (error) lanzar(error)
    },

    async cerrarSesion() {
      await sb.auth.signOut({ scope: 'local' })
    },

    alCambiarSesion(cb) {
      const { data } = sb.auth.onAuthStateChange((evento) => {
        if (evento === 'SIGNED_IN' || evento === 'SIGNED_OUT') cb()
      })
      return () => data.subscription.unsubscribe()
    },

    async listarUsuarios() {
      const { data, error } = await sb.rpc('entregas_usuarios')
      if (error) lanzar(error)
      return (data ?? []) as Usuario[]
    },

    async listarExpresos() {
      const { data, error } = await sb.from('entregas_expresos').select('*').order('orden').order('nombre')
      if (error) lanzar(error)
      return (data ?? []) as Expreso[]
    },

    async guardarExpreso(expreso) {
      const fila = {
        nombre: expreso.nombre.trim(),
        tracking_url: expreso.tracking_url?.trim() || null,
        dias_esperados: expreso.dias_esperados ?? 5,
        requiere_guia: expreso.requiere_guia ?? true,
        activo: expreso.activo ?? true,
        orden: expreso.orden ?? 0,
      }
      const q = expreso.id
        ? sb.from('entregas_expresos').update(fila).eq('id', expreso.id).select().single()
        : sb.from('entregas_expresos').insert(fila).select().single()
      const { data, error } = await q
      if (error) lanzar(error)
      return data as Expreso
    },

    async obtenerConfig() {
      const { data, error } = await sb.from('entregas_config').select('*').eq('id', 1).maybeSingle()
      if (error) lanzar(error)
      return { ...CONFIG_DEFAULT, ...(data ?? {}) } as Config
    },

    async guardarConfig(config) {
      const { horas_sin_imprimir, dias_sin_despachar, dias_bloqueado, operadores, depositos } = config
      const { error } = await sb.from('entregas_config')
        .update({ horas_sin_imprimir, dias_sin_despachar, dias_bloqueado, operadores, depositos, updated_at: new Date().toISOString() }).eq('id', 1)
      if (error) lanzar(error)
    },

    async listarRoles() {
      const { data, error } = await sb.from('entregas_roles').select('email, rol, nombre, compartida').order('email')
      if (error) lanzar(error)
      return (data ?? []) as RolAsignado[]
    },

    async asignarRol(email, rol, nombre) {
      const e = email.trim().toLowerCase()
      if (!rol) {
        const { error } = await sb.from('entregas_roles').delete().eq('email', e)
        if (error) lanzar(error)
        return
      }
      const { error } = await sb.from('entregas_roles').upsert({ email: e, rol, nombre: nombre?.trim() || null, updated_at: new Date().toISOString() })
      if (error) lanzar(error)
    },

    async listarPedidos() {
      // Todo lo abierto + lo cerrado de los últimos 400 días (alcanza para comparar meses y años).
      const corte = new Date(Date.now() - 400 * 86_400_000).toISOString()
      const { data, error } = await sb
        .from('entregas_pedidos_vista')
        .select('*')
        .or(`estado.not.in.(entregado,cancelado),created_at.gte.${corte}`)
        .order('created_at', { ascending: false })
        .limit(5000)
      if (error) lanzar(error)
      return (data ?? []) as Pedido[]
    },

    async obtenerPedido(idOCodigo) {
      const porCodigo = /^\d+$/.test(idOCodigo)
      const { data: pedido, error } = await sb
        .from('entregas_pedidos_vista')
        .select('*')
        .eq(porCodigo ? 'codigo' : 'id', porCodigo ? Number(idOCodigo) : idOCodigo)
        .maybeSingle()
      if (error) lanzar(error)
      if (!pedido) return null
      const [ev, ar] = await Promise.all([
        sb.from('entregas_eventos').select('*').eq('pedido_id', pedido.id).order('created_at', { ascending: true }),
        sb.from('entregas_archivos').select('*').eq('pedido_id', pedido.id).order('created_at', { ascending: true }),
      ])
      if (ev.error) lanzar(ev.error)
      if (ar.error) lanzar(ar.error)
      return { pedido: pedido as Pedido, eventos: (ev.data ?? []) as Evento[], archivos: (ar.data ?? []) as Archivo[] }
    },

    async buscarDuplicado(nRemito, hash) {
      const filtros = [`n_remito.eq.${nRemito.toUpperCase()}`]
      if (hash) filtros.push(`remito_hash.eq.${hash}`)
      const { data, error } = await sb
        .from('entregas_pedidos_vista')
        .select('*')
        .neq('estado', 'cancelado')
        .or(filtros.join(','))
        .limit(1)
      if (error) lanzar(error)
      return ((data ?? [])[0] as Pedido) ?? null
    },

    async crearPedido(datos, remito, vendedorId) {
      const { data: auth } = await sb.auth.getUser()
      const { data, error } = await sb
        .from('entregas_pedidos')
        .insert({ ...datos, vendedor_id: vendedorId ?? auth.user?.id })
        .select('id')
        .single()
      if (error) lanzar(error)
      if (remito) await subir(data.id, 'remito', remito, datos.remito_hash ?? (await sha256Hex(remito)))
      const creado = await this.obtenerPedido(data.id)
      return creado!.pedido
    },

    async cambiarEstado(id, estado, datos = {}, nota = null) {
      const { error } = await sb.rpc('entregas_cambiar_estado', { p_pedido: id, p_estado: estado, p_datos: datos, p_nota: nota })
      if (error) lanzar(error)
    },

    async editarPedido(id, campos) {
      const { error } = await sb.rpc('entregas_editar', { p_pedido: id, p_campos: campos })
      if (error) lanzar(error)
    },

    async comentar(id, texto) {
      const { data: auth } = await sb.auth.getUser()
      const { error } = await sb.from('entregas_eventos').insert({ pedido_id: id, tipo: 'comentario', nota: texto.trim(), user_id: auth.user?.id })
      if (error) lanzar(error)
    },

    async subirArchivo(pedidoId, tipo, archivo) {
      await subir(pedidoId, tipo, await comprimirFoto(archivo))
    },

    async urlArchivo(archivo) {
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(archivo.storage_path, 60 * 30)
      if (error) lanzar(error)
      return data.signedUrl
    },

    async linkSeguimientoCliente(pedidoId) {
      const { data } = await sb.auth.getSession()
      const token = data.session?.access_token
      if (!token) throw new ApiError('Iniciá sesión de nuevo para armar el link.')
      // Dentro del CRM se llama a la misma dirección; en la Entregas suelta, al CRM oficial.
      const base = /poli-entregas\.vercel\.app$/.test(location.hostname) ? 'https://app.grupopoliplast.com.ar' : ''
      const res = await fetch(`${base}/api/seguimiento/link?pedido=${encodeURIComponent(pedidoId)}`, { headers: { Authorization: `Bearer ${token}` } })
      const body = await res.json().catch(() => null) as { ok?: boolean; url?: string; error?: string } | null
      if (!res.ok || !body?.url) throw new ApiError(body?.error || 'No se pudo armar el link de seguimiento.')
      return body.url
    },

    async borrarArchivo(archivo) {
      const { error } = await sb.from('entregas_archivos').delete().eq('id', archivo.id)
      if (error) lanzar(error)
      await sb.storage.from(BUCKET).remove([archivo.storage_path])
    },

    async telefonoCliente(cuit, razonSocial) {
      try {
        let q = sb.from('contabilium_clientes').select('telefono').not('telefono', 'is', null).limit(1)
        q = cuit ? q.eq('cuit', cuit) : q.ilike('razon_social', razonSocial.trim())
        const { data } = await q
        const tel = (data?.[0] as { telefono?: string } | undefined)?.telefono?.trim()
        return tel || null
      } catch {
        return null
      }
    },

    async frenosCobranza() {
      try {
        // 05/12: la vista nueva suma motivo ('reclamo' | 'vencida') y días; sin la migración nueva, las columnas viejas.
        const full = await sb.from('cobranza_frenos').select('cliente,cuit,frenado_at,frenado_por,motivo,dias').limit(1000)
        if (!full.error) return (full.data ?? []) as FrenoCobranza[]
        const { data, error } = await sb.from('cobranza_frenos').select('cliente,cuit,frenado_at,frenado_por').limit(1000)
        return error ? [] : ((data ?? []) as FrenoCobranza[])
      } catch {
        return []
      }
    },

    async memoriaCliente(cuit, cliente) {
      const filtro = filtroMemoria(cuit, cliente)
      if (!filtro) return null
      try {
        const { data, error } = await sb.from('contact_memory').select('kind,value_key,value,uses,last_used,last_source,source,removed_at')
          .eq('entity_kind', 'cliente').or(filtro).order('last_used', { ascending: false }).limit(200)
        if (!error && data?.length) return memoriaDesdeFilas(data as FilaMemoria[])
        // Sin la tabla (o sin nada guardado todavía): los últimos pedidos del mismo cliente.
        const c = cuitDigitos(cuit)
        let q = sb.from('entregas_pedidos').select('codigo,created_at,direccion,localidad,provincia,cp,telefono,contacto,expreso_id,estado').order('created_at', { ascending: false }).limit(10)
        q = c ? q.eq('cuit', c) : q.ilike('cliente', cliente.trim())
        const [{ data: pedidos }, { data: exp }] = await Promise.all([q, sb.from('entregas_expresos').select('id,nombre')])
        const nombres = new Map(((exp ?? []) as { id: string; nombre: string }[]).map((e) => [e.id, e.nombre]))
        return memoriaDesdePedidos((pedidos ?? []) as PedidoPrevio[], (id) => nombres.get(id))
      } catch {
        return null
      }
    },

    async fichasExpresos() {
      const { data, error } = await sb.from('expreso_fichas').select('*')
      if (error) {
        if (error.code === 'PGRST205' || error.code === '42P01' || /expreso_fichas/.test(error.message ?? '')) return { fichas: [], faltaActivar: true }
        lanzar(error)
      }
      return { fichas: (data ?? []) as FichaExpreso[], faltaActivar: false }
    },

    async guardarFichaExpreso(ficha) {
      const { error } = await sb.from('expreso_fichas').upsert({ ...ficha, updated_at: new Date().toISOString() }, { onConflict: 'expreso_id' })
      if (error) lanzar(error)
    },

    async eventosRecientes(desde) {
      const { data, error } = await sb.from('entregas_eventos').select('*').gte('created_at', desde).order('created_at', { ascending: false }).limit(300)
      if (error) lanzar(error)
      return (data ?? []) as Evento[]
    },

    async pesosPorCodigo(codigos) {
      // Peso de Shopify (gramos por variante, cruzado por SKU). Si un SKU tiene varios pesos, el mayor (más seguro para el envío).
      const lista = [...new Set(codigos.map((c) => c.trim()).filter(Boolean))]
      if (!lista.length) return {}
      const variantes = [...new Set(lista.flatMap((c) => [c, c.toUpperCase(), c.toLowerCase()]))]
      const { data, error } = await sb.from('shopify_variants').select('sku,weight_grams').in('sku', variantes).gt('weight_grams', 0).limit(1000)
      if (error) lanzar(error)
      const out: Record<string, number> = {}
      for (const r of (data ?? []) as { sku: string; weight_grams: number }[]) {
        const k = r.sku.trim().toUpperCase()
        out[k] = Math.max(out[k] ?? 0, Number(r.weight_grams) || 0)
      }
      return out
    },

    async pedidosShopify() {
      const desde = new Date(Date.now() - 60 * 86_400_000).toISOString()
      const { data, error } = await sb.from('shopify_pedidos').select('id,name,created_at,total,currency,delivery,shipping_title,items,cliente,cancelado,factura_at,remito_at,produccion_at,pasos_por')
        .is('remito_at', null).eq('cancelado', false).gte('created_at', desde).order('created_at', { ascending: true }).limit(50)
      if (error) lanzar(error)
      return (data ?? []) as PedidoShopify[]
    },

    async marcarPasoShopify(id, paso, hecho) {
      const { data: sesion } = await sb.auth.getUser()
      const quien = sesion?.user?.email ?? null
      const { error } = await sb.from('shopify_pedidos').update({ [`${paso}_at`]: hecho ? new Date().toISOString() : null, pasos_por: quien }).eq('id', id)
      if (error) lanzar(error)
    },

    // Mostrador (3/12): en el CRM lo ven los administradores (la RLS de mostrador_pedidos deja solo a admins y a quien
    // tenga tildado Ventas → Mostrador). Sin la tabla (migración sin aplicar) no se muestra nada.
    async pedidosMostrador() {
      const desde = new Date(Date.now() - 3 * 86_400_000).toISOString()
      const { data, error } = await sb.from('mostrador_pedidos').select('id,numero,created_at,updated_at,vendedor_nombre,cliente,deposito,estado,linea,lineas,respuesta,nota')
        .neq('estado', 'cancelado').or(`estado.eq.pendiente,updated_at.gte.${desde}`).order('created_at', { ascending: true }).limit(100)
      if (error) {
        if (error.code === 'PGRST205' || error.code === '42P01' || /mostrador_pedidos/.test(error.message ?? '')) return { pedidos: [], faltaActivar: true }
        lanzar(error)
      }
      const pedidos = (data ?? []).map((r) => ({
        id: r.id, numero: r.numero, created_at: r.created_at, updated_at: r.updated_at, vendedor: r.vendedor_nombre ?? '', cliente: r.cliente ?? '', deposito: r.deposito ?? '',
        estado: r.estado, linea: r.linea ?? '', nota: r.nota ?? '', respuesta: r.respuesta ?? null,
        lineas: (Array.isArray(r.lineas) ? r.lineas : []).map((l: Record<string, unknown>) => ({ key: String(l.key ?? ''), sku: String(l.sku ?? ''), name: String(l.name ?? ''), unit: String(l.unit ?? ''), quantity: Number(l.quantity) || 0 })),
      })) as PedidoMostrador[]
      return { pedidos, faltaActivar: false }
    },

    async responderMostrador(id, kind, lines, nota) {
      const { data: sesion } = await sb.auth.getUser()
      const quien = sesion?.user?.email?.split('@')[0] ?? 'CRM'
      const { data: fila, error: errLeer } = await sb.from('mostrador_pedidos').select('estado,deposito,historial').eq('id', id).single()
      if (errLeer) lanzar(errLeer)
      if (fila.estado !== 'pendiente') throw new Error('Ese pedido ya fue respondido.')
      const ahora = new Date().toISOString()
      const respuesta = { kind, lines, nota, by: quien, deposito: fila.deposito, at: ahora }
      const historial = [...(Array.isArray(fila.historial) ? fila.historial : []), { what: kind === 'ok' ? `Depósito: todo ok (${quien})` : `Depósito: faltantes en ${lines.length} (${quien})`, by: quien, at: ahora }]
      const { data, error } = await sb.from('mostrador_pedidos').update({ estado: 'respondido', respuesta, historial, updated_at: ahora }).eq('id', id).eq('estado', 'pendiente').select('id')
      if (error) lanzar(error)
      if (!data?.length) throw new Error('Ese pedido ya fue respondido.')
    },

    escuchar(cb) {
      let timer: ReturnType<typeof setTimeout> | undefined
      const avisar = () => {
        clearTimeout(timer)
        timer = setTimeout(cb, 400)
      }
      const canal = sb
        .channel(`entregas-${Math.random().toString(36).slice(2)}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'entregas_pedidos' }, avisar)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'entregas_eventos' }, avisar)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'shopify_pedidos' }, avisar)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'mostrador_pedidos' }, avisar)
        .subscribe()
      return () => {
        clearTimeout(timer)
        void sb.removeChannel(canal)
      }
    },
  }
}
