import type { Incidente, IncidentStatus } from '../types/incident.types'
import type { IncidentPermissions } from '../types/incidentPermissions.types'
import type { UserRole } from '../../../types/auth.types'

const DENY_ALL: IncidentPermissions = {
  canView: false,
  canCreate: false,
  canEdit: false,
  canChangeStatus: false,
  canAddAC: false,
  canCerrarAC: false,
  canDelete: false,
  canRestore: false,
  canAnular: false,
  canCrearQE: false,
}

const ANULABLE_STATES: IncidentStatus[] = ['ABIERTO', 'EN_INVESTIGACION']
export const ACTIVE_STATES: IncidentStatus[] = [
  'ABIERTO',
  'EN_INVESTIGACION',
  'ANALISIS_COMPLETADO',
  'EN_EJECUCION',
  'PENDIENTE_CIERRE',
]

// Incidente activo sin QE: no eliminado, en un estado activo y sin qeId. Criterio único de
// canCrearQE, getIncidentQEAlertLevel (RN-INC-006) y del ítem INC_CREAR_QE de Acciones
// requeridas (incidentes-sin-qe-supervisor-area D4). `!= null`: el backend real serializa
// deletedAt/qeId como null explícito.
export function esIncidenteActivoSinQE(
  incidente: Pick<Incidente, 'estado' | 'deletedAt' | 'qeId'>,
): boolean {
  return incidente.deletedAt == null && ACTIVE_STATES.includes(incidente.estado) && !incidente.qeId
}

export function getIncidentPermissions(
  incidente: Incidente | null,
  userRole: UserRole,
): IncidentPermissions {
  const canCreate =
    userRole === 'OPERARIO' || userRole === 'SUPERVISOR' || userRole === 'JEFE_CALIDAD_SYST'

  if (incidente === null) {
    return { ...DENY_ALL, canView: userRole !== 'JEFE_CONTROL_DOCUMENTARIO', canCreate }
  }

  const { estado, deletedAt } = incidente
  // != null (no !== undefined): el backend real serializa deletedAt como `null` explícito cuando
  // no está eliminado (nunca omite la clave, a diferencia de los fixtures MSW) — `null !==
  // undefined` es `true` en JS, así que la comparación estricta marcaba TODO incidente como
  // eliminado contra el backend real, bloqueando canEdit/canDelete/canRestore por completo.
  // Hallazgo real de cutover-incidentes, ver design.md.
  const isDeleted = deletedAt != null
  const isActive = ACTIVE_STATES.includes(estado)
  const canCrearQE = esIncidenteActivoSinQE(incidente)

  switch (userRole) {
    case 'OPERARIO':
      return { ...DENY_ALL, canView: true, canCreate: true }

    case 'SUPERVISOR': {
      const canEdit =
        !isDeleted && (estado === 'ABIERTO' || estado === 'EN_INVESTIGACION')
      const canAddAC = !isDeleted && isActive && estado !== 'CERRADO' && estado !== 'ANULADO'
      // Solo el JCA cierra AC (PRD §2.2 "Verificado por", ac-ejecucion-verificacion-evidencias D10).
      const canCerrarAC = false
      const canChangeStatus = !isDeleted && isActive
      return {
        ...DENY_ALL,
        canView: true,
        canCreate: true,
        canEdit,
        canChangeStatus,
        canAddAC,
        canCerrarAC,
        canCrearQE,
      }
    }

    case 'JEFE_CALIDAD_SYST': {
      const canEdit = !isDeleted
      const canAddAC = !isDeleted && isActive
      const canCerrarAC = canAddAC
      const canDelete = !isDeleted && estado === 'ABIERTO'
      const canRestore = isDeleted
      const canAnular = ANULABLE_STATES.includes(estado)
      const canChangeStatus = !isDeleted && isActive
      return {
        ...DENY_ALL,
        canView: true,
        canCreate: true,
        canEdit,
        canChangeStatus,
        canAddAC,
        canCerrarAC,
        canDelete,
        canRestore,
        canAnular,
        canCrearQE,
      }
    }

    case 'AUDITOR_INTERNO':
      return { ...DENY_ALL, canView: true }

    case 'ALTA_DIRECCION':
      return { ...DENY_ALL, canView: true }

    case 'JEFE_CONTROL_DOCUMENTARIO':
      return { ...DENY_ALL }

    case 'ADMINISTRADOR_SISTEMA':
      return { ...DENY_ALL }

    case 'ADMINISTRADOR_EMPRESA':
      return { ...DENY_ALL }

    case 'SUPERADMIN':
      return { ...DENY_ALL }
  }
}
