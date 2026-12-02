# Spec: dashboard-query-hooks

## Purpose

Define the TanStack Query v5 hooks, query keys and Axios client that expose Dashboard data (`useDashboardKpis`, `useDashboardSummary`) to components, following the three-layer MSW-backed pattern used by other modules. This slice (S01) exposes read-only hooks only; no mutations.

---

## Requirements

### Requirement: Query keys centralizadas para Dashboard
El sistema SHALL exportar `DASHBOARD_QUERY_KEYS` desde `src/features/dashboard/hooks/dashboardQueryKeys.ts`, con la estructura:
```typescript
export const DASHBOARD_QUERY_KEYS = {
  all:     ['dashboard'] as const,
  kpis:    (periodo?: string) => ['dashboard', 'kpis', periodo ?? 'current'] as const,
  summary: () => ['dashboard', 'summary'] as const,
} as const
```

#### Scenario: Uso en invalidación de caché
- **WHEN** se llama `queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEYS.all })`
- **THEN** se invalidan tanto la query de KPIs como la de summary, para cualquier `periodo`

---

### Requirement: Cliente API puro para dashboard
El sistema SHALL implementar `src/features/dashboard/api/dashboard.api.ts` con `getDashboardKpis(periodo?: string): Promise<KpiResult[]>` y `getDashboardSummary(): Promise<DashboardSummaryData>`, ambos usando la instancia Axios compartida (`lib/axios.ts`), sin lógica de UI ni de React dentro del cliente.

#### Scenario: getDashboardKpis llama al endpoint correcto
- **WHEN** se llama `getDashboardKpis('2026-03')`
- **THEN** se realiza `GET /api/dashboard/kpis?periodo=2026-03` vía la instancia Axios compartida

#### Scenario: getDashboardSummary no requiere argumentos
- **WHEN** se llama `getDashboardSummary()`
- **THEN** se realiza `GET /api/dashboard/summary` sin query params

---

### Requirement: Hook useDashboardKpis
El sistema SHALL implementar `useDashboardKpis(periodo?: string)` en `src/features/dashboard/hooks/useDashboardKpis.ts` usando `useQuery` de TanStack Query v5, con `queryKey: DASHBOARD_QUERY_KEYS.kpis(periodo)` y `queryFn: () => getDashboardKpis(periodo)`. `periodo` acepta los 3 formatos de la API (`yyyy-MM`, `yyyy-Qn` o `yyyy`). Los dashboards con zona de indicadores (JEFE_CALIDAD y ALTA_DIRECCION) SHALL llamarlo con el `periodo` de `usePeriodoKpi()` (`dashboard-layout`), y el hook SHALL conservar los datos anteriores mientras carga el período nuevo (`placeholderData: keepPreviousData`), para que los anillos no parpadeen a vacío.

#### Scenario: Consulta retorna los 9 KpiResult
- **WHEN** un componente llama `useDashboardKpis()`
- **THEN** el hook retorna `{ data, isLoading, isError }` con `data` poblado desde MSW conteniendo 9 elementos

#### Scenario: Reactividad ante cambio de periodo
- **WHEN** el argumento `periodo` cambia de `'2026-11'` a `'2026-Q4'`
- **THEN** TanStack Query dispara una nueva petición por el cambio de `queryKey`, a `['dashboard', 'kpis', '2026-Q4']`

### Requirement: Hook useDashboardSummary
El sistema SHALL implementar `useDashboardSummary()` en `src/features/dashboard/hooks/useDashboardSummary.ts` usando `useQuery` con `queryKey: DASHBOARD_QUERY_KEYS.summary()`, `queryFn: getDashboardSummary`, y `enabled: Boolean(authStore.user)` (no se ejecuta sin usuario autenticado).

#### Scenario: Consulta deshabilitada sin usuario autenticado
- **WHEN** `authStore.user` es `null` y se monta un componente que llama `useDashboardSummary()`
- **THEN** la query no se ejecuta (`enabled: false`, sin request a MSW)

#### Scenario: Consulta habilitada retorna la forma correcta para el rol autenticado
- **WHEN** `authStore.user.rol === 'SUPERVISOR'` y se llama `useDashboardSummary()`
- **THEN** el hook retorna `data.rol === 'SUPERVISOR'` y `data.data` con la forma de `SupervisorDashboardData`

---

### Requirement: Ningún hook de dashboard expone mutaciones en S01
Este change SHALL exponer únicamente hooks de lectura (`useDashboardKpis`, `useDashboardSummary`). Ningún `useMutation` SHALL agregarse en `src/features/dashboard/hooks/` en este change.

#### Scenario: Directorio de hooks de dashboard no contiene mutaciones
- **WHEN** se inspecciona `src/features/dashboard/hooks/`
- **THEN** ningún archivo exporta un hook que use `useMutation`

### Requirement: El dashboard se refresca con cada notificación y con cada acción
El sistema SHALL exportar `invalidarDashboard(queryClient)` en `src/features/dashboard/utils/invalidarDashboard.ts`, que invalida `DASHBOARD_QUERY_KEYS.all` (`['dashboard']`): el summary y los KPI de cualquier período. SHALL llamarse:
- al recibir **cualquier** notificación nueva, desde `invalidarQueriesDeEntidad` (`features/notifications/utils/`), que comparten el hub SignalR (`useNotificationsHub`) y el diffing del polling (`useNotificationToast`), sin importar `entidadTipo`;
- en el `onSuccess` de las mutaciones que cambian pendientes o alertas:
  - QE: crear, transicionar, asignar responsable, actualizar (guardar análisis), aprobar causa raíz, registrar cierre, firmar cierre, rechazar cierre, verificar eficacia, crear, actualizar y cerrar AC, y solicitar y revisar un ajuste de plazo;
  - NC: crear, actualizar y cerrar AC;
  - incidentes: crear (en línea y en la sincronización offline), y crear, actualizar y cerrar AC;
  - documentos: cambio de estado, firma, confirmar revisión periódica, nueva versión y copia controlada.

No SHALL agregarse polling del dashboard (`refetchInterval`).

#### Scenario: Una notificación invalida el dashboard
- **WHEN** el hub entrega una notificación con `entidadTipo: 'INCIDENTE'`
- **THEN** se invalidan las queries que empiezan con `['dashboard']`

#### Scenario: Aprobar causa raíz invalida el dashboard
- **WHEN** `useAprobarCausaRaiz` termina con éxito
- **THEN** se invalidan las queries que empiezan con `['dashboard']`

#### Scenario: Firmar cierre invalida el dashboard
- **WHEN** `useFirmarCierre` termina con éxito
- **THEN** se invalidan las queries que empiezan con `['dashboard']`

#### Scenario: La tarjeta cambia sin recargar
- **WHEN** el JCA está en el dashboard con "Aprobaciones y cierres pendientes" en `2` y se invalida `['dashboard']` tras aprobar una causa raíz
- **THEN** la tarjeta pasa a `1` sin recargar la página

### Requirement: invalidarDashboard también refresca el listado de AC
`invalidarDashboard(queryClient)` SHALL invalidar, además de `['dashboard']`, las queries que empiezan con `['acciones-correctivas', 'listado']`. Así, cada mutación de AC (crear, actualizar, iniciar, ejecutar, verificar, devolver y cerrar, en QE, NC e incidente) y cada notificación nueva refrescan el listado sin recargar. Las queries de configuración y de candidatos de responsables (`['acciones-correctivas', 'responsables-config' | 'candidatos', ...]`) NO SHALL invalidarse por esta vía.

#### Scenario: Una notificación refresca el listado
- **WHEN** llega una notificación nueva con el listado de AC montado
- **THEN** se invalida `['acciones-correctivas', 'listado', …]` y no se invalida `['acciones-correctivas', 'candidatos', …]`
