import { render, screen, cleanup, waitFor, fireEvent, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { I18nextProvider } from 'react-i18next'
import { setupServer } from 'msw/node'
import { describe, expect, it, vi, beforeAll, afterEach, afterAll } from 'vitest'
import i18n from '../../../i18n'
import { localesHandlers } from '../../../mocks/handlers/locales.handlers'
import { incidentHandlers } from '../../../mocks/handlers/incidents.handlers'
import { areaHandlers } from '../../../mocks/handlers/areas.handlers'
import { AltaDireccionDashboard } from './AltaDireccionDashboard'
import type { DashboardSummaryData } from '../types/dashboardData.types'

const server = setupServer(...localesHandlers, ...incidentHandlers, ...areaHandlers)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  cleanup()
})
afterAll(() => server.close())

let mockData: DashboardSummaryData | undefined
let mockIsLoading = false

vi.mock('../hooks/useDashboardSummary', () => ({
  useDashboardSummary: () => ({ data: mockData, isLoading: mockIsLoading }),
}))

vi.mock('../hooks/useAccionesRequeridas', () => ({
  useAccionesRequeridas: () => ({ items: [], isLoading: false }),
}))

// Los anillos salen de GET /api/dashboard/kpis (useDashboardKpis), no del summary.
vi.mock('../hooks/useDashboardKpis', () => ({
  useDashboardKpis: () => ({
    data: [
      { kpiId: 'KPI-01', valor: 92, meta: 90, metaTipo: 'ABSOLUTO', semaforo: 'VERDE', periodo: '2026-11', calculadoEn: '2026-11-06T00:00:00Z', valorPeriodoAnterior: 90 },
      { kpiId: 'KPI-04', valor: 8, meta: 10, metaTipo: 'REDUCCION_INTERANUAL', semaforo: 'VERDE', periodo: '2026-11', calculadoEn: '2026-11-06T00:00:00Z' },
      { kpiId: 'KPI-05', valor: 88, meta: 85, metaTipo: 'ABSOLUTO', semaforo: 'VERDE', periodo: '2026-11', calculadoEn: '2026-11-06T00:00:00Z' },
    ],
    isLoading: false,
  }),
}))

function renderDashboard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <Routes>
            <Route path="/dashboard" element={<AltaDireccionDashboard />} />
            <Route path="/quality-events/:id" element={<div data-testid="detail-page">detail-page</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
}

describe('AltaDireccionDashboard', () => {
  it('renders a loading skeleton while useDashboardSummary is loading', () => {
    mockData = undefined
    mockIsLoading = true
    const { container } = renderDashboard()
    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0)
    expect(screen.queryByTestId('kpi-card-qes-abiertos')).not.toBeInTheDocument()
  })

  it('renders the widgets in their zones, in order, once useDashboardSummary resolves', async () => {
    mockIsLoading = false
    mockData = {
      rol: 'ALTA_DIRECCION',
      data: {
        kpisEstrategicos: [
          { kpiId: 'KPI-01', valor: 92, meta: 90, metaTipo: 'ABSOLUTO', semaforo: 'VERDE', periodo: '2026-07', calculadoEn: '2026-07-08T00:00:00Z' },
          { kpiId: 'KPI-04', valor: 8, meta: 10, metaTipo: 'REDUCCION_INTERANUAL', semaforo: 'VERDE', periodo: '2026-07', calculadoEn: '2026-07-08T00:00:00Z' },
          { kpiId: 'KPI-05', valor: 88, meta: 85, metaTipo: 'ABSOLUTO', semaforo: 'VERDE', periodo: '2026-07', calculadoEn: '2026-07-08T00:00:00Z' },
        ],
        resumenPorModulo: {
          documentos: { total: 10, publicados: 8, vencidosRevision: 1 },
          noConformidades: { total: 5, abiertas: 2, cerradas: 3 },
          incidentes: { total: 4, conLesionados: 1 },
          qualityEvents: { total: 20, criticosAbiertos: 1, abiertos: 12, vencidos: 3 },
        },
        alertasCriticas: [
          {
            id: 'qe-2026-010',
            numero: 'QE-2026-010',
            estado: 'EN_INVESTIGACION',
            severidad: 'CRITICA',
            tipo: 'SST',
            origen: 'O1_INCIDENTE_CAMPO',
            areaId: 'area-002',
            fechaHoraReporte: '2026-07-01T00:00:00Z',
          },
        ],
        tendenciaTrimestral: [],
        comparativaMensual: {
          'KPI-01': { actual: 92, anterior: 90, tendencia: 'ESTABLE' },
          'KPI-04': { actual: 8, anterior: 10, tendencia: 'BAJA' },
          'KPI-05': { actual: 88, anterior: 80, tendencia: 'SUBE' },
        },
        reaperturas: [
          {
            id: 'qe-2026-005',
            numero: 'QE-2026-005',
            estado: 'REABIERTO',
            severidad: 'ALTA',
            tipo: 'SST',
            origen: 'O1_INCIDENTE_CAMPO',
            areaId: 'area-001',
            fechaHoraReporte: '2026-01-10T09:30:00Z',
            ciclo: 2,
            fechaReapertura: '2026-05-01T09:00:00Z',
          },
          {
            id: 'qe-2026-006',
            numero: 'QE-2026-006',
            estado: 'REABIERTO',
            severidad: 'MEDIA',
            tipo: 'CALIDAD',
            origen: 'O2_NC_DETECTADA',
            areaId: 'area-001',
            fechaHoraReporte: '2026-01-10T09:30:00Z',
            ciclo: 2,
            // Siempre dentro del mes actual: cuenta en "Reaperturas del período" (mes por defecto).
            fechaReapertura: new Date().toISOString(),
          },
        ],
        acsConSolicitudAjustePlazo: [
          {
            qeId: 'qe-2026-005',
            qeNumero: 'QE-2026-005',
            qeSeveridad: 'ALTA',
            acId: 'ac-qe-005-2',
            acDescripcion: 'Auditoría sorpresa de uso de EPP',
            plazoFechaActual: '2026-03-15',
            solicitudesAjustePlazo: [
              {
                id: 'sol-ac-qe-005-2-1',
                fechaSolicitada: '2026-04-15',
                justificacion: 'Rotación de personal.',
                estado: 'PENDIENTE',
                solicitadoPorId: 'user-operario-001',
                solicitadoEn: '2026-03-05T09:00:00Z',
                requiereAprobacionGerencia: true,
              },
            ],
          },
          // Solicitud que no requiere a Gerencia: no cuenta en la tarjeta ni aparece en la lista.
          {
            qeId: 'qe-2026-007',
            qeNumero: 'QE-2026-007',
            qeSeveridad: 'BAJA',
            acId: 'ac-qe-007-1',
            acDescripcion: 'Rotulado de pasillos',
            plazoFechaActual: '2026-03-15',
            solicitudesAjustePlazo: [
              {
                id: 'sol-ac-qe-007-1-1',
                fechaSolicitada: '2026-04-01',
                justificacion: 'Proveedor demorado.',
                estado: 'PENDIENTE',
                solicitadoPorId: 'user-operario-001',
                solicitadoEn: '2026-03-05T09:00:00Z',
                requiereAprobacionGerencia: false,
              },
            ],
          },
        ],
        tendenciaMensualKpis: {
          'KPI-01': [{ periodo: '2026-10', valor: 90 }, { periodo: '2026-11', valor: 92 }],
          'KPI-04': [],
          'KPI-05': [],
        },
        // incidentes-sin-qe-supervisor-area D9: la tarjeta y el widget salen de la misma fuente.
        incidentesSinQeVencidos: [
          {
            id: 'inc-900',
            numero: 'INC-2026-900',
            tipo: 'ACCIDENTE',
            estado: 'ABIERTO',
            severidad: 'ALTA',
            fechaEvento: '2026-01-01T00:00:00Z',
            areaId: 'area-001',
          },
        ],
        incidentesSinQeVencidosTotal: 3,
      },
    }
    renderDashboard()
    expect(screen.getByTestId('kpi-card-qes-abiertos')).toHaveTextContent('12')
    expect(screen.getByTestId('kpi-card-KPI-01').querySelector('polyline')).not.toBeNull()
    expect(screen.getByRole('link', { name: `1 ${i18n.t('dashboard:alertas.altaDireccion.qeCriticos')}` })).toHaveAttribute('href', '/quality-events?severidad=CRITICA')
    expect(screen.getByRole('link', { name: `1 ${i18n.t('dashboard:alertas.altaDireccion.reaperturas')}` })).toHaveAttribute('href', '/quality-events?soloReincidencias=true')
    // Extensiones: la tarjeta cuenta lo mismo que muestra ACsExtensionPlazoWidget (solo las de Gerencia).
    const extensiones = screen.getByRole('button', { name: `1 ${i18n.t('dashboard:alertas.altaDireccion.extensiones')}` })
    expect(within(document.getElementById('acs-extension-plazo')!).getAllByRole('button')).toHaveLength(1)
    fireEvent.click(extensiones)
    expect(extensiones).toHaveAttribute('aria-pressed', 'true')
    // Incidentes sin QE vencidos: solo lectura — enlace al detalle y al listado filtrado, sin "Crear QE".
    const sinQe = screen.getByRole('button', { name: `3 ${i18n.t('dashboard:alertas.altaDireccion.incidentesSinQe')}` })
    fireEvent.click(sinQe)
    expect(sinQe).toHaveAttribute('aria-pressed', 'true')
    const widgetSinQe = within(document.getElementById('incidentes-sin-qe')!)
    expect(widgetSinQe.getByRole('link', { name: /INC-2026-900/ })).toHaveAttribute('href', '/incidents/inc-900')
    expect(widgetSinQe.getByRole('link', { name: i18n.t('dashboard:incidentesSinQeVencidos.verTodos') })).toHaveAttribute(
      'href',
      '/incidents?sinQe=VENCIDOS',
    )
    expect(widgetSinQe.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByText(i18n.t('dashboard:altaDireccion.comparativaMensual.title'))).toBeInTheDocument()
    expect(screen.getByText(i18n.t('dashboard:altaDireccion.qesCriticos.title'))).toBeInTheDocument()
    expect(screen.getByText(i18n.t('dashboard:altaDireccion.reaperturas.title'))).toBeInTheDocument()
    expect(screen.getByText(i18n.t('dashboard:altaDireccion.acsExtensionPlazo.title'))).toBeInTheDocument()

    await waitFor(() =>
      expect(screen.getByText(i18n.t('dashboard:heatmapIncidentes.title'))).toBeInTheDocument(),
    )

    const titles = screen
      .getAllByRole('heading', { level: 2 })
      .map((el) => el.textContent)
    expect(titles).toEqual([
      i18n.t('dashboard:layout.zonas.alertas'),
      i18n.t('dashboard:layout.zonas.indicadores'),
      i18n.t('dashboard:layout.zonas.trabajo'),
      i18n.t('dashboard:accionesRequeridas.title'),
      i18n.t('dashboard:altaDireccion.comparativaMensual.title'),
      i18n.t('dashboard:altaDireccion.qesCriticos.title'),
      // El encabezado incluye el total (3) en su pill.
      `${i18n.t('dashboard:incidentesSinQeVencidos.title')}3`,
      i18n.t('dashboard:altaDireccion.reaperturas.title'),
      i18n.t('dashboard:altaDireccion.acsExtensionPlazo.title'),
      i18n.t('dashboard:layout.zonas.mapa'),
      i18n.t('dashboard:heatmapIncidentes.title'),
    ])
  })

  it('does not render the incidents heatmap widget for a rol other than ALTA_DIRECCION', () => {
    mockIsLoading = false
    mockData = {
      rol: 'AUDITOR',
      data: {
        hallazgosPorNorma: [],
        hallazgosPorEstado: {
          ABIERTO: 0,
          EN_INVESTIGACION: 0,
          ANALISIS_COMPLETADO: 0,
          EN_EJECUCION: 0,
          PENDIENTE_CIERRE: 0,
          CERRADO: 0,
          EN_VERIFICACION: 0,
          VERIFICADO: 0,
          REABIERTO: 0,
        },
        evidenciasHallazgos: { conEvidencia: 0, sinEvidencia: 0 },
        tasaCierreEnPlazoPorArea: [],
      },
    }
    renderDashboard()
    expect(screen.queryByText(i18n.t('dashboard:heatmapIncidentes.title'))).not.toBeInTheDocument()
  })
})
