import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { PageWrapper } from '../../../components/layout/PageWrapper'
import { useDashboardSummary } from '../hooks/useDashboardSummary'
import { useAccionesRequeridas } from '../hooks/useAccionesRequeridas'
import { AccionesRequeridasWidget } from '../components/AccionesRequeridasWidget'
import { PanelPendientesAreaWidget } from '../components/PanelPendientesAreaWidget'
import { QEPorTipoWidget } from '../components/QEPorTipoWidget'
import { ACsVencidasWidget } from '../components/ACsVencidasWidget'
import { IncidentesRecientesWidget } from '../components/IncidentesRecientesWidget'
import { DashboardLayout } from '../components/layout/DashboardLayout'
import { AlertaCard } from '../components/layout/AlertaCard'
import { CardSkeleton, WidgetSkeleton } from '../components/layout/Skeletons'
import { contarIncidentesRecientes } from '../utils/alertasDashboard.utils'
import { algunaAccionVencida, filtrarAccionesPorTipo } from '../utils/accionesRequeridas.utils'
import { scrollADestino, useAlertaSeleccionada } from '../hooks/useAlertaSeleccionada'
import type { AccionRequeridaTipo } from '../types/accionesRequeridas.types'

// Una sola fuente por tarjeta (dashboard-alertas-coherentes D2).
const TIPOS_FIRMA_CIERRE: readonly AccionRequeridaTipo[] = ['QE_FIRMAR_CIERRE']
const TIPOS_INCIDENTE_SIN_QE: readonly AccionRequeridaTipo[] = ['INC_CREAR_QE']

const ALERTAS = {
  acVencidas: { destino: 'acs-vencidas' },
  firmaCierre: { destino: 'acciones-requeridas' },
  incidentesSinQe: { destino: 'acciones-requeridas' },
} as const

type AlertaId = keyof typeof ALERTAS

// Tarjetas que filtran AccionesRequeridasWidget: los mismos tipos dan el número de la tarjeta y
// las filas de la lista (incidentes-sin-qe-supervisor-area D6).
const FILTROS_ACCIONES: Partial<Record<AlertaId, { tipos: readonly AccionRequeridaTipo[]; etiquetaKey: string }>> = {
  firmaCierre: { tipos: TIPOS_FIRMA_CIERRE, etiquetaKey: 'alertas.supervisor.firmaCierre' },
  incidentesSinQe: { tipos: TIPOS_INCIDENTE_SIN_QE, etiquetaKey: 'alertas.supervisor.incidentesSinQe' },
}

function esAlertaId(id: string | null): id is AlertaId {
  return id !== null && id in ALERTAS
}

export function SupervisorDashboard() {
  const { t } = useTranslation('dashboard')
  const { data, isLoading } = useDashboardSummary()
  const { items: acciones } = useAccionesRequeridas()
  const { alerta, alternar, limpiar } = useAlertaSeleccionada()

  const summary = !isLoading && data?.rol === 'SUPERVISOR' ? data.data : undefined

  const esperanFirma = useMemo(() => filtrarAccionesPorTipo(acciones, TIPOS_FIRMA_CIERRE), [acciones])
  const incidentesSinQe = useMemo(() => filtrarAccionesPorTipo(acciones, TIPOS_INCIDENTE_SIN_QE), [acciones])
  const algunIncidenteVencido = useMemo(() => algunaAccionVencida(incidentesSinQe), [incidentesSinQe])
  const filtroActivo = esAlertaId(alerta) ? FILTROS_ACCIONES[alerta] : undefined

  const seleccionarAlerta = (id: AlertaId) => {
    alternar(id)
    scrollADestino(ALERTAS[id].destino)
  }

  // `incidentesRecientes` llega topado a 10 por el backend, así que este conteo también
  // (dashboard-layout-4-zonas design.md D9).
  const { total: incidentesUltimos7Dias, fechaDesde } = useMemo(
    () => contarIncidentesRecientes(summary?.incidentesRecientes ?? []),
    [summary],
  )

  const alertas = summary ? (
    <>
      <AlertaCard
        valor={summary.accionesCorrectivasVencidas.length}
        titulo={t('alertas.supervisor.acVencidas')}
        subtitulo={t('alertas.verLista')}
        nivel="error"
        activa={alerta === 'acVencidas'}
        onSelect={() => seleccionarAlerta('acVencidas')}
      />
      <AlertaCard
        valor={esperanFirma.length}
        titulo={t('alertas.supervisor.firmaCierre')}
        subtitulo={t('alertas.verLista')}
        nivel="warning"
        activa={alerta === 'firmaCierre'}
        onSelect={() => seleccionarAlerta('firmaCierre')}
      />
      <AlertaCard
        valor={incidentesSinQe.length}
        titulo={t('alertas.supervisor.incidentesSinQe')}
        subtitulo={t('alertas.verLista')}
        nivel={algunIncidenteVencido ? 'error' : 'warning'}
        activa={alerta === 'incidentesSinQe'}
        onSelect={() => seleccionarAlerta('incidentesSinQe')}
      />
      <AlertaCard
        valor={incidentesUltimos7Dias}
        titulo={t('alertas.supervisor.incidentesRecientes')}
        subtitulo={t('alertas.verLista')}
        nivel="info"
        to={`/incidents?fechaDesde=${fechaDesde}`}
      />
    </>
  ) : (
    <CardSkeleton count={4} height="h-[68px]" />
  )

  return (
    <PageWrapper title={t('supervisor.title')}>
      <DashboardLayout
        alertas={alertas}
        trabajoPrincipal={
          <>
            <div id="acciones-requeridas">
              {filtroActivo ? (
                <AccionesRequeridasWidget
                  filtroTipos={filtroActivo.tipos}
                  etiquetaFiltro={t(filtroActivo.etiquetaKey)}
                  onQuitarFiltro={limpiar}
                />
              ) : (
                <AccionesRequeridasWidget />
              )}
            </div>
            {summary ? (
              <PanelPendientesAreaWidget
                qesEnVerificacionArea={summary.qesEnVerificacionArea}
                accionesCorrectivasPendientesArea={summary.accionesCorrectivasPendientesArea}
              />
            ) : (
              <WidgetSkeleton />
            )}
          </>
        }
        trabajoLateral={
          summary ? (
            <>
              <div id="acs-vencidas">
                <ACsVencidasWidget accionesCorrectivasVencidas={summary.accionesCorrectivasVencidas} />
              </div>
              <IncidentesRecientesWidget incidentesRecientes={summary.incidentesRecientes} />
              <QEPorTipoWidget qeAbiertosPorTipo={summary.qeAbiertosPorTipo} />
            </>
          ) : (
            <>
              <WidgetSkeleton />
              <WidgetSkeleton />
            </>
          )
        }
      />
    </PageWrapper>
  )
}
