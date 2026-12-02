import { http, HttpResponse, delay } from 'msw'
import { validarTipoYResponsableAC } from './shared/candidatosUsuarios'
import { jsPDF } from 'jspdf'
import { buildMinimalPngBytes } from '../utils/minimalPng'
import { incidentFixtures } from '../fixtures/incidents.fixtures'
import { localFixtures, zonaFixtures } from '../fixtures/locales.fixtures'
import { resolveUserDisplayName } from '../fixtures/userIdentity.fixtures'
import { getSessionUser as getUserFromRequest } from './shared/session'
import { getRolEfectivo } from '../fixtures/empresas.fixtures'
import { useAuthStore } from '../../stores/authStore'
import { createCambioEstadoNotification, createIncidenteCreacionNotifications } from '../fixtures/notificationGeneration'
import { getAutoSeveridad } from '../../features/incidents/utils/incidentSeveridad'
import { esIncidenteActivoSinQE } from '../../features/incidents/utils/incidentPermissions'
import { getIncidentQEAlertLevel } from '../../features/incidents/utils/incidentQEAlert'
import { parseIncidentSinQeFiltro } from '../../features/incidents/utils/incidentSinQeFiltro'
import type {
  Incidente,
  IncidentStatus,
  IncidentType,
  IncidentSeveridad,
  IncidentTurno,
  IncidenteUbicacion,
  AuditTrailEntry,
  AccionCorrectivaIncidente,
} from '../../features/incidents/types/incident.types'

const LATENCY = 400

let incidents: Incidente[] = [...incidentFixtures]

// Expone el store mutable en vivo para que otros handlers (p.ej. locales.handlers.ts)
// validen contra el estado real de incidentes, no contra el fixture estático.
export function getIncidentsStore(): Incidente[] {
  return incidents
}

function resetStore() {
  incidents = [...incidentFixtures]
}

// Paridad con el backend real (fix-incidentes-detalle-nombres-ubicacion): GET detalle/listado
// devuelven los nombres resueltos (LEFT JOIN en ObtenerIncidenteHandler/ListarIncidentesHandler).
// Se resuelven al responder, no se guardan en el store, para cubrir también los incidentes creados
// en la sesión. Usuario desconocido → sin nombre (el backend devuelve null), nunca el id.
function withNombres(inc: Incidente): Incidente {
  const reportadoPorNombre = resolveUserDisplayName(inc.reportadoPorId)
  return {
    ...inc,
    reportadoPorNombre: reportadoPorNombre !== inc.reportadoPorId ? reportadoPorNombre : undefined,
    localNombre: inc.localId
      ? (localFixtures.find((l) => l.id === inc.localId)?.nombre ?? inc.localNombre)
      : undefined,
    zonaNombre: inc.zonaId
      ? (zonaFixtures.find((z) => z.id === inc.zonaId)?.nombre ?? inc.zonaNombre)
      : undefined,
  }
}

// El backend real recibe la ubicación como campos planos (UbicacionX/UbicacionY) y la devuelve
// anidada como `ubicacion: { x, y }` — nunca lee `body.ubicacion`.
function ubicacionFromBody(body: Record<string, unknown>): IncidenteUbicacion | undefined {
  return typeof body.ubicacionX === 'number' && typeof body.ubicacionY === 'number'
    ? { x: body.ubicacionX, y: body.ubicacionY }
    : undefined
}

const VALID_TRANSITIONS: Record<IncidentStatus, IncidentStatus[]> = {
  ABIERTO: ['EN_INVESTIGACION', 'ANULADO'],
  EN_INVESTIGACION: ['ANALISIS_COMPLETADO'],
  ANALISIS_COMPLETADO: ['EN_EJECUCION'],
  EN_EJECUCION: ['PENDIENTE_CIERRE'],
  PENDIENTE_CIERRE: ['CERRADO'],
  CERRADO: [],
  ANULADO: [],
}

function generateId(): string {
  return `inc-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function generateNumero(empresaId: string): string {
  const year = new Date().getFullYear()
  const count = incidents.filter((i) => i.empresaId === empresaId).length + 1
  return `INC-${year}-${String(count).padStart(3, '0')}`
}

// RN-EMP-001/003: empresa activa de la sesión — nunca un valor fijo. Mismo mecanismo
// que getSessionUser/getSessionUserUnchecked (shared/session.ts): authStore ya tiene
// el dato en memoria, sin necesidad de un helper compartido nuevo (ver me-f3-scoping-modulos design.md, D1).
function getActiveEmpresaId(): string | null {
  return useAuthStore.getState().empresaActivaId
}

function makeAuditEntry(
  entidadId: string,
  accion: string,
  fields: Partial<AuditTrailEntry> = {},
): AuditTrailEntry {
  return {
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    entidadTipo: 'Incidente',
    entidadId,
    accion,
    realizadoPorId: 'user-mock-001',
    realizadoPorNombre: 'Usuario Mock',
    timestamp: new Date().toISOString(),
    generadoPorIA: false,
    ...fields,
  }
}

function ok<T>(data: T, status = 200) {
  return HttpResponse.json({ success: true, data }, { status })
}

// La sincronización de estado Incidente <- QE vive en ./qeOriginSync.ts (syncOrigenFromQEEstado),
// compartida con la sincronización análoga de No Conformidad. Se invoca desde commitQE() en
// quality-events.handlers.ts cada vez que el estado del QE cambia.

function err(message: string, status: number, errors?: string[]) {
  return HttpResponse.json({ success: false, data: null, message, errors }, { status })
}

// 422 con errorCode, espejo de BusinessRuleException(..., ruleCode) del backend.
function errCode(message: string, errorCode: string) {
  return HttpResponse.json({ success: false, data: null, message, errorCode }, { status: 422 })
}

export const incidentHandlers = [
  // GET /api/incidents — list with filters + pagination
  http.get('/api/incidents', async ({ request }) => {
    await delay(LATENCY)

    const url = new URL(request.url)
    const tipo = url.searchParams.get('tipo') as IncidentType | null
    const estado = url.searchParams.get('estado') as IncidentStatus | null
    const severidad = url.searchParams.get('severidad') as IncidentSeveridad | null
    const areaId = url.searchParams.get('areaId')
    const turno = url.searchParams.get('turno') as IncidentTurno | null
    const fechaDesde = url.searchParams.get('fechaDesde')
    const fechaHasta = url.searchParams.get('fechaHasta')
    const showDeleted = url.searchParams.get('showDeleted') === 'true'
    const search = url.searchParams.get('search')
    const page = parseInt(url.searchParams.get('page') ?? '1', 10)
    const pageSize = parseInt(url.searchParams.get('pageSize') ?? '20', 10)
    // incidentes-sin-qe-supervisor-area D10: mismo contrato que el backend (400 ante un valor inválido).
    const sinQeRaw = url.searchParams.get('sinQe')
    const sinQe = parseIncidentSinQeFiltro(sinQeRaw)
    if (sinQeRaw && !sinQe) {
      return HttpResponse.json(
        { data: null, success: false, message: 'sinQe debe ser TODOS o VENCIDOS' },
        { status: 400 },
      )
    }

    const activeEmpresaId = getActiveEmpresaId()
    let filtered = (showDeleted
      ? [...incidents]
      : incidents.filter((inc) => !inc.deletedAt)
    ).filter((inc) => inc.empresaId === activeEmpresaId)

    if (tipo) filtered = filtered.filter((inc) => inc.tipo === tipo)
    if (estado) filtered = filtered.filter((inc) => inc.estado === estado)
    if (severidad) filtered = filtered.filter((inc) => inc.severidad === severidad)
    if (areaId) filtered = filtered.filter((inc) => inc.areaId === areaId)
    if (turno && turno !== 'TODOS') filtered = filtered.filter((inc) => inc.turno === turno)
    if (sinQe === 'TODOS') filtered = filtered.filter((inc) => esIncidenteActivoSinQE(inc))
    if (sinQe === 'VENCIDOS') {
      const ahora = new Date()
      filtered = filtered.filter((inc) => getIncidentQEAlertLevel(inc, ahora) === 'ROJO')
    }
    if (search) {
      const q = search.toLowerCase()
      filtered = filtered.filter(
        (inc) =>
          inc.numero.toLowerCase().includes(q) || inc.descripcion.toLowerCase().includes(q),
      )
    }
    if (fechaDesde) {
      const since = new Date(fechaDesde).getTime()
      filtered = filtered.filter((inc) => new Date(inc.fechaEvento).getTime() >= since)
    }
    if (fechaHasta) {
      const until = new Date(fechaHasta).getTime()
      filtered = filtered.filter((inc) => new Date(inc.fechaEvento).getTime() <= until)
    }

    const totalItems = filtered.length
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
    const start = (page - 1) * pageSize
    const items = filtered.slice(start, start + pageSize)

    return ok({ items: items.map(withNombres), pagination: { page, pageSize, totalItems, totalPages } })
  }),

  // GET /api/incidents/:id — detail (incluyendo eliminados)
  http.get('/api/incidents/:id', async ({ params }) => {
    await delay(LATENCY)

    const inc = incidents.find((i) => i.id === params.id)
    if (!inc || inc.empresaId !== getActiveEmpresaId()) return err('incidents:errors.notFound', 404)

    return ok(withNombres(inc))
  }),

  // GET /api/incidents/:incidenteId/evidencias/:evidenciaId/archivo — proteccion-documental
  // (design.md D8): una evidencia ya no es una URL estática (incluidas las URLs externas de
  // placeholder en los fixtures); se consume vía blob autenticado. Mismo gate de tenant que el
  // resto de Incidentes. Bytes reales (PNG/PDF mínimos), no un placeholder de texto con extensión
  // falsa — mismo criterio que buildMinimalPngBytes/buildMinimalDistribucionPdfBytes.
  http.get('/api/incidents/:incidenteId/evidencias/:evidenciaId/archivo', async ({ params }) => {
    await delay(LATENCY)

    const inc = incidents.find((i) => i.id === params.incidenteId)
    if (!inc || inc.empresaId !== getActiveEmpresaId()) return err('incidents:errors.notFound', 404)

    const evidencia = inc.evidencias?.find((e) => e.id === params.evidenciaId)
    if (!evidencia) return err('incidents:errors.notFound', 404)

    if (evidencia.tipo === 'imagen') {
      const bytes = buildMinimalPngBytes()
      return new HttpResponse(bytes.buffer, { status: 200, headers: { 'Content-Type': 'image/png' } })
    }

    const pdf = new jsPDF()
    pdf.setFontSize(14)
    pdf.text(`Evidencia: ${evidencia.nombre}`, 20, 30)
    pdf.text('Documento mock — sin backend real', 20, 40)
    const bytes = new Uint8Array(pdf.output('arraybuffer') as ArrayBuffer)
    return new HttpResponse(bytes.buffer, { status: 200, headers: { 'Content-Type': 'application/pdf' } })
  }),

  // POST /api/incidents — create
  http.post('/api/incidents', async ({ request }) => {
    await delay(LATENCY)

    const activeEmpresaId = getActiveEmpresaId()
    if (!activeEmpresaId) return err('Sesión sin empresa activa', 401)

    const body = await request.json() as Record<string, unknown>

    // RN-EMP-001/003 excepción documentada (m7-f2-offline-sync design.md D8):
    // un `empresaId` explícito en el body SOLO se acepta para el flujo de
    // sincronización offline (useOfflineIncidentSync), para que un reporte
    // encolado se registre bajo la empresa que estaba activa al momento de
    // *crear* el reporte, no la que esté activa al momento de *sincronizar*
    // (el usuario pudo haber cambiado de empresa activa entretanto). Se
    // valida que el usuario autenticado siga teniendo una asignación ACTIVA
    // en esa empresa antes de confiarlo — ningún otro caller de este handler
    // debe enviar este campo.
    let empresaId = activeEmpresaId
    if (typeof body.empresaId === 'string' && body.empresaId !== activeEmpresaId) {
      const actor = getUserFromRequest(request)
      if (!actor || !getRolEfectivo(actor.id, body.empresaId)) {
        return err('El usuario no tiene acceso a la empresa indicada', 403)
      }
      empresaId = body.empresaId
    }

    const required = ['tipo', 'descripcion', 'areaId', 'turno', 'fechaEvento', 'huboLesionados']
    const missing = required.filter((f) => body[f] === undefined || body[f] === null || body[f] === '')
    if (missing.length > 0) {
      return err('Validation error', 400, missing.map((f) => `${f} is required`))
    }

    const descripcion = body.descripcion as string
    if (descripcion.length < 20) {
      return err('Validation error', 400, ['descripcion must be at least 20 characters'])
    }

    const tipo = body.tipo as IncidentType
    const numAfectadas = body.numPersonasAfectadas as number | undefined
    const severidad: IncidentSeveridad =
      (body.severidad as IncidentSeveridad | undefined) ?? getAutoSeveridad(tipo, numAfectadas)

    const now = new Date().toISOString()
    const id = generateId()
    const numero = generateNumero(empresaId)
    const fechaEvento = body.fechaEvento as string

    const auditTrail: AuditTrailEntry[] = [
      makeAuditEntry(id, 'CREADO', { estadoNuevo: 'ABIERTO' }),
    ]

    const eventoMs = new Date(fechaEvento).getTime()
    const nowMs = Date.now()
    const twentyFourHours = 24 * 60 * 60 * 1000
    if (nowMs - eventoMs > twentyFourHours) {
      auditTrail.push(
        makeAuditEntry(id, 'REPORTE_TARDIO', {
          realizadoPorId: 'system',
          realizadoPorNombre: 'Sistema',
          generadoPorIA: true,
        }),
      )
    }

    const newIncident: Incidente = {
      id,
      numero,
      tipo,
      estado: 'ABIERTO',
      severidad,
      descripcion,
      areaId: body.areaId as string,
      empresaId,
      turno: body.turno as IncidentTurno,
      fechaEvento,
      fechaReporte: now,
      reportadoPorId: getUserFromRequest(request)?.id ?? 'user-mock-001',
      huboLesionados: body.huboLesionados as boolean,
      auditTrail,
      accionesCorrectivas: [],
      creadoEn: now,
      actualizadoEn: now,
      ...(numAfectadas !== undefined ? { numPersonasAfectadas: numAfectadas } : {}),
      ...(body.personalInvolucrado ? { personalInvolucrado: body.personalInvolucrado as string[] } : {}),
      ...(body.testigos ? { testigos: body.testigos as string[] } : {}),
      ...(body.equiposInvolucrados ? { equiposInvolucrados: body.equiposInvolucrados as string[] } : {}),
      ...(body.condicionesEntorno ? { condicionesEntorno: body.condicionesEntorno as Incidente['condicionesEntorno'] } : {}),
      ...(body.atencionMedicaRequerida !== undefined ? { atencionMedicaRequerida: body.atencionMedicaRequerida as boolean } : {}),
      ...(body.atencionMedicaDescripcion ? { atencionMedicaDescripcion: body.atencionMedicaDescripcion as string } : {}),
      ...(body.notificacionAmbientalRequerida !== undefined ? { notificacionAmbientalRequerida: body.notificacionAmbientalRequerida as boolean } : {}),
      ...(body.evidencias ? { evidencias: body.evidencias as Incidente['evidencias'] } : {}),
      ...(body.localId ? {
        localId: body.localId as string,
        localNombre: localFixtures.find((l) => l.id === body.localId)?.nombre,
      } : {}),
      ...(body.zonaId ? {
        zonaId: body.zonaId as string,
        zonaNombre: zonaFixtures.find((z) => z.id === body.zonaId)?.nombre,
      } : {}),
      ...(ubicacionFromBody(body) ? { ubicacion: ubicacionFromBody(body) } : {}),
      ...(body.geoUbicacion ? { geoUbicacion: body.geoUbicacion as Incidente['geoUbicacion'] } : {}),
    }

    incidents = [...incidents, newIncident]

    createIncidenteCreacionNotifications({ incidente: newIncident, actorId: newIncident.reportadoPorId })

    return ok(newIncident, 201)
  }),

  // PATCH /api/incidents/:id — update investigation fields
  http.patch('/api/incidents/:id', async ({ params, request }) => {
    await delay(LATENCY)

    const inc = incidents.find((i) => i.id === params.id)
    if (!inc || inc.empresaId !== getActiveEmpresaId()) return err('incidents:errors.notFound', 404)

    const body = await request.json() as Record<string, unknown>

    // El vínculo con el QE lo gestiona el propio QE (incidentes-qe-estado-alertas D4): un qeId
    // distinto del actual se rechaza; uno igual se ignora.
    if (body.qeId !== undefined && body.qeId !== null && body.qeId !== inc.qeId) {
      return errCode(
        'La vinculación con el Quality Event la gestiona el propio Quality Event.',
        'QE_VINCULO_GESTIONADO_POR_QE',
      )
    }

    const now = new Date().toISOString()
    // Mismo criterio que ActualizarInvestigacionHandler: ubicacionX/Y nulos o ausentes no tocan la
    // ubicación guardada.
    const ubicacion = ubicacionFromBody(body)
    const cambios = Object.fromEntries(
      Object.entries(body).filter(([key]) => key !== 'ubicacionX' && key !== 'ubicacionY' && key !== 'qeId'),
    )

    const updated: Incidente = {
      ...inc,
      ...(cambios as Partial<Incidente>),
      ...(ubicacion ? { ubicacion } : {}),
      actualizadoEn: now,
      auditTrail: [
        ...inc.auditTrail,
        makeAuditEntry(inc.id, 'CAMPO_EDITADO'),
      ],
    }

    incidents = incidents.map((i) => (i.id === params.id ? updated : i))

    return ok(updated)
  }),

  // PATCH /api/incidents/:id/status — transition validation
  http.patch('/api/incidents/:id/status', async ({ params, request }) => {
    await delay(LATENCY)

    const inc = incidents.find((i) => i.id === params.id)
    if (!inc || inc.empresaId !== getActiveEmpresaId()) return err('incidents:errors.notFound', 404)

    const body = await request.json() as Record<string, unknown>
    const nuevoEstado = body.estado as IncidentStatus
    const comentario = body.comentario as string | undefined

    // El ciclo EN_INVESTIGACION … CERRADO lo gobierna el QE vinculado; este endpoint solo anula
    // un incidente sin QE (incidentes-qe-estado-alertas D4, espejo del backend).
    if (nuevoEstado !== 'ANULADO' || inc.qeId) {
      return errCode('El estado del incidente lo determina su Quality Event.', 'ESTADO_GOBERNADO_POR_QE')
    }

    const valid = VALID_TRANSITIONS[inc.estado] ?? []
    if (!valid.includes(nuevoEstado)) {
      return err(
        `Transición inválida: ${inc.estado} → ${nuevoEstado}`,
        422,
      )
    }

    const now = new Date().toISOString()
    const updated: Incidente = {
      ...inc,
      estado: nuevoEstado,
      actualizadoEn: now,
      auditTrail: [
        ...inc.auditTrail,
        makeAuditEntry(inc.id, 'ESTADO_CAMBIADO', {
          estadoAnterior: inc.estado,
          estadoNuevo: nuevoEstado,
          ...(comentario ? { valorNuevo: comentario } : {}),
        }),
      ],
    }

    incidents = incidents.map((i) => (i.id === params.id ? updated : i))

    const actorId = getUserFromRequest(request)?.id ?? 'user-mock-001'
    const responsablesACActivas = (inc.accionesCorrectivas ?? [])
      .filter((ac) => ac.estado !== 'CERRADA')
      .map((ac) => ac.responsableId)

    createCambioEstadoNotification({
      entidadTipo: 'INCIDENTE',
      entidadId: inc.id,
      entidadCodigo: inc.numero,
      empresaId: inc.empresaId,
      estadoNuevo: nuevoEstado,
      reportadoPorId: inc.reportadoPorId,
      responsablesACActivas,
      actorId,
      link: `/incidents/${inc.id}`,
    })

    return ok(updated)
  }),

  // DELETE /api/incidents/:id — soft delete (solo ABIERTO)
  http.delete('/api/incidents/:id', async ({ params }) => {
    await delay(LATENCY)

    const inc = incidents.find((i) => i.id === params.id)
    if (!inc || inc.empresaId !== getActiveEmpresaId()) return err('incidents:errors.notFound', 404)

    if (inc.estado !== 'ABIERTO') {
      return err('Solo se pueden eliminar incidentes en estado ABIERTO', 422)
    }

    if (inc.deletedAt) {
      return err('El incidente ya está eliminado', 422)
    }

    const now = new Date().toISOString()
    const updated: Incidente = {
      ...inc,
      deletedAt: now,
      actualizadoEn: now,
      auditTrail: [
        ...inc.auditTrail,
        makeAuditEntry(inc.id, 'ELIMINADO', { valorNuevo: now }),
      ],
    }

    incidents = incidents.map((i) => (i.id === params.id ? updated : i))

    return ok(updated)
  }),

  // PATCH /api/incidents/:id/restore — restaurar eliminado
  http.patch('/api/incidents/:id/restore', async ({ params }) => {
    await delay(LATENCY)

    const inc = incidents.find((i) => i.id === params.id)
    if (!inc || inc.empresaId !== getActiveEmpresaId()) return err('incidents:errors.notFound', 404)

    if (!inc.deletedAt) {
      return err('El incidente no está eliminado', 422)
    }

    const now = new Date().toISOString()
    const updated: Incidente = {
      ...inc,
      deletedAt: undefined,
      actualizadoEn: now,
      auditTrail: [
        ...inc.auditTrail,
        makeAuditEntry(inc.id, 'RESTAURADO'),
      ],
    }

    incidents = incidents.map((i) => (i.id === params.id ? updated : i))

    return ok(updated)
  }),

  // POST /api/incidents/:id/acciones — crear AC
  http.post('/api/incidents/:id/acciones', async ({ params, request }) => {
    await delay(LATENCY)

    const inc = incidents.find((i) => i.id === params.id)
    if (!inc || inc.empresaId !== getActiveEmpresaId()) return err('incidents:errors.notFound', 404)

    const body = await request.json() as Record<string, unknown>
    const required = ['titulo', 'descripcion', 'responsableId', 'plazoFecha', 'prioridad']
    const missing = required.filter((f) => !body[f])
    if (missing.length > 0) {
      return err('Validation error', 400, missing.map((f) => `${f} is required`))
    }
    // ac-tipo-responsables: tipo obligatorio + responsable validado por tipo y empresa.
    const validacion = validarTipoYResponsableAC(inc.empresaId, body)
    if ('error' in validacion) return validacion.error

    const now = new Date().toISOString()
    const acId = `ac-inc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    const responsableId = body.responsableId as string
    const responsableNombre = resolveUserDisplayName(responsableId)

    const newAC: AccionCorrectivaIncidente = {
      id: acId,
      incidenteId: inc.id,
      titulo: body.titulo as string,
      descripcion: body.descripcion as string,
      responsableId,
      responsableNombre,
      plazoFecha: body.plazoFecha as string,
      prioridad: body.prioridad as AccionCorrectivaIncidente['prioridad'],
      tipo: validacion.tipo,
      estado: 'PENDIENTE',
      creadoEn: now,
      actualizadoEn: now,
    }

    const updated: Incidente = {
      ...inc,
      accionesCorrectivas: [...(inc.accionesCorrectivas ?? []), newAC],
      actualizadoEn: now,
      auditTrail: [
        ...inc.auditTrail,
        makeAuditEntry(inc.id, 'AC_CREADA', { valorNuevo: acId }),
      ],
    }

    incidents = incidents.map((i) => (i.id === params.id ? updated : i))

    return ok(newAC, 201)
  }),

  // PATCH /api/incidents/:incidenteId/acciones/:acId/cerrar — cerrar AC con evidencia
  http.patch('/api/incidents/:incidenteId/acciones/:acId/cerrar', async ({ params, request }) => {
    await delay(LATENCY)

    const inc = incidents.find((i) => i.id === params.incidenteId)
    if (!inc || inc.empresaId !== getActiveEmpresaId()) return err('incidents:errors.notFound', 404)

    const ac = (inc.accionesCorrectivas ?? []).find((a) => a.id === params.acId)
    if (!ac) return err('incidents:errors.acNotFound', 404)

    if (ac.estado !== 'EN_EJECUCION') {
      return err('Solo se pueden cerrar acciones en estado EN_EJECUCION', 422)
    }

    const body = await request.json() as Record<string, unknown>
    if (!body.descripcionEvidencia) {
      return err('Validation error', 400, ['descripcionEvidencia is required'])
    }

    const now = new Date().toISOString()

    const updatedAC: AccionCorrectivaIncidente = {
      ...ac,
      estado: 'CERRADA',
      descripcionEvidencia: body.descripcionEvidencia as string,
      ...(body.evidenciaUrl ? { evidenciaUrl: body.evidenciaUrl as string } : {}),
      fechaCierre: now,
      actualizadoEn: now,
    }

    const updatedInc: Incidente = {
      ...inc,
      accionesCorrectivas: (inc.accionesCorrectivas ?? []).map((a) =>
        a.id === params.acId ? updatedAC : a,
      ),
      actualizadoEn: now,
      auditTrail: [
        ...inc.auditTrail,
        makeAuditEntry(inc.id, 'AC_CERRADA', { valorNuevo: params.acId as string }),
      ],
    }

    incidents = incidents.map((i) => (i.id === params.incidenteId ? updatedInc : i))

    return ok(updatedAC)
  }),

  // PATCH /api/incidents/:incidenteId/acciones/:acId — actualizar AC
  http.patch('/api/incidents/:incidenteId/acciones/:acId', async ({ params, request }) => {
    await delay(LATENCY)

    const inc = incidents.find((i) => i.id === params.incidenteId)
    if (!inc || inc.empresaId !== getActiveEmpresaId()) return err('incidents:errors.notFound', 404)

    const ac = (inc.accionesCorrectivas ?? []).find((a) => a.id === params.acId)
    if (!ac) return err('incidents:errors.acNotFound', 404)

    const body = await request.json() as Record<string, unknown>
    const now = new Date().toISOString()

    const updatedAC: AccionCorrectivaIncidente = {
      ...ac,
      ...(body as Partial<AccionCorrectivaIncidente>),
      actualizadoEn: now,
    }

    const updatedInc: Incidente = {
      ...inc,
      accionesCorrectivas: (inc.accionesCorrectivas ?? []).map((a) =>
        a.id === params.acId ? updatedAC : a,
      ),
      actualizadoEn: now,
      auditTrail: [
        ...inc.auditTrail,
        makeAuditEntry(inc.id, 'AC_ACTUALIZADA', { valorNuevo: params.acId as string }),
      ],
    }

    incidents = incidents.map((i) => (i.id === params.incidenteId ? updatedInc : i))

    return ok(updatedAC)
  }),
]

export { resetStore }

