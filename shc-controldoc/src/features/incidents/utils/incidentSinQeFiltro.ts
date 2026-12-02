// incidentes-sin-qe-supervisor-area D10: filtro "Sin QE" del listado de incidentes (`?sinQe=`).
// TODOS = activos sin QE (esIncidenteActivoSinQE); VENCIDOS = además con el plazo RN-INC-006 vencido.
export const INCIDENT_SIN_QE_FILTROS = ['TODOS', 'VENCIDOS'] as const
export type IncidentSinQeFiltro = (typeof INCIDENT_SIN_QE_FILTROS)[number]

export function parseIncidentSinQeFiltro(value: string | null): IncidentSinQeFiltro | undefined {
  return INCIDENT_SIN_QE_FILTROS.find((f) => f === value)
}
