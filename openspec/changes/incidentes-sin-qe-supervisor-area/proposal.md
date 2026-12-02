## Why

Al registrarse un incidente, el aviso de creación y el escáner del plazo sin QE (RN-INC-006) notifican a **todos** los SUPERVISOR de la empresa, pero el dashboard del Supervisor solo muestra los incidentes de sus áreas. Así, un supervisor de otra área recibe el aviso y no encuentra el incidente. Además, abrir el QE de un incidente es tarea del Supervisor o del JCA (incidentes-qe-estado-alertas D1), con un plazo de 24 a 72 h, y sin embargo no existe ningún pendiente en "Acciones requeridas" que lo indique.

## What Changes

- **Backend, destinatarios por área (D1):**
  - El aviso de creación de un incidente va a los JEFE_CALIDAD_SYST activos y a los **supervisores del área del incidente** (mismo criterio que `SupervisoresAreaResolver`), y además a ALTA_DIRECCION si la severidad es ALTA o CRITICA. Ya no llega a los supervisores de otras áreas.
  - El preaviso y el vencimiento del plazo sin QE (`VencimientoScanner`) siguen la misma regla: JCA más los supervisores del área del incidente.
  - `SupervisoresAreaResolver` expone `IdsAsync`, que reutiliza el criterio existente.
  - `IncidenteCreacionNotificacion` incorpora `AreaId`.
- **Frontend, pendiente "Crear QE" (D2):**
  - Nuevo tipo `INC_CREAR_QE` y nuevo dominio `INCIDENTE` en Acciones requeridas.
  - `extraerAccionesIncidente` genera un ítem por cada incidente activo sin QE: el supervisor ve los de sus áreas y el JCA los de toda la empresa. La fecha límite es `fechaEvento` más el plazo del tipo, y la prioridad es alta en preaviso o vencido, o si la severidad es ALTA o CRITICA.
  - El criterio "incidente activo sin QE" se extrae a una función compartida que usan `canCrearQE`, `getIncidentQEAlertLevel` y el extractor.
  - `SupervisorDashboard` agrega la tarjeta de alerta "Incidentes sin QE", alimentada por los mismos ítems, que filtra la lista de Acciones requeridas.
- **Red de seguridad (D3 de Toño, agregada el 24-nov):**
  - Al **vencer** el plazo sin QE, el escáner avisa también a los ALTA_DIRECCION activos de la empresa. El preaviso no cambia.
  - El resumen de Alta Dirección trae `incidentesSinQeVencidos` / `incidentesSinQeVencidosTotal`, con el mismo cálculo que el JCA (método compartido en `DashboardSummaryBuilder`). `AltaDireccionDashboard` muestra la tarjeta "Incidentes sin QE vencidos" y el mismo `IncidentesSinQeVencidosWidget` del JCA, en solo lectura.
  - `GET /api/incidents` acepta `sinQe=TODOS|VENCIDOS` (400 si es otro valor). El listado de Incidentes tiene un select "QE" (Todos / Sin QE / Sin QE vencidos) sincronizado con `?sinQe=`, y el widget de vencidos enlaza "Ver todos" a `/incidents?sinQe=VENCIDOS`.
- **MSW:** el alta de un incidente genera el aviso de creación con los mismos destinatarios que el backend (hoy el mock no genera ninguno). El vencimiento sin QE del mock incluye a Alta Dirección, el resumen de Alta Dirección trae los vencidos y `GET /api/incidents` filtra por `sinQe`.
- i18n es-PE y en-US para la tarjeta, el tipo y el dominio.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `be-incidentes-api`: el aviso de creación del incidente se limita a los supervisores del área del incidente (más JCA y, según severidad, ALTA_DIRECCION); el listado acepta el filtro `sinQe`.
- `be-notifications-api`: el escaneo del plazo para vincular un QE notifica a los supervisores del área del incidente, no a todos los de la empresa; el vencido escala además a ALTA_DIRECCION.
- `dashboard-acciones-requeridas`: nuevo ítem `INC_CREAR_QE` del dominio `INCIDENTE` y orden de grupos con ese dominio.
- `dashboard-supervisor-view`: nueva tarjeta de alerta "Incidentes sin QE".
- `notification-generation`: el mock genera el aviso de creación de incidentes con destinatarios por área, y el vencimiento sin QE incluye a Alta Dirección.
- `be-dashboard-api`: el resumen de ALTA_DIRECCION incluye los incidentes sin QE vencidos.
- `dashboard-altadireccion-view`: tarjeta y widget "Incidentes sin QE vencidos" en solo lectura.
- `incident-list-view`: filtro "QE" (Sin QE / Sin QE vencidos) en el listado.
- `incident-msw-handlers`: `GET /api/incidents` filtra por `sinQe`.

## Impact

- **Backend:** `Features/QualityEvents/Shared/SupervisoresAreaResolver.cs`, `Features/Incidentes/Shared/IIncidenteNotificationSender.cs`, `IncidenteNotificationSender.cs`, `CrearIncidente/CrearIncidenteHandler.cs`, `Features/Notifications/Shared/VencimientoScanner.cs`, `Features/Dashboard/ObtenerSummary/` (DTO, builder y handler), `Features/Incidentes/ListarIncidentes/` (query, endpoint, handler y el nuevo `IncidenteSinQeSql.cs`) y sus tests. Sin migración. La API cambia de forma aditiva: `sinQe` opcional en `GET /api/incidents` y dos campos nuevos en el resumen de Alta Dirección.
- **Frontend:** `features/dashboard/types/accionesRequeridas.types.ts`, `utils/accionesRequeridas.utils.ts`, `hooks/useAccionesRequeridas.ts`, `components/AccionesRequeridasWidget.tsx`, `pages/SupervisorDashboard.tsx`, `features/incidents/utils/incidentPermissions.ts` e `incidentQEAlert.ts`, `i18n/es-PE.json` y `en-US.json`. Para D3: `pages/AltaDireccionDashboard.tsx`, `components/IncidentesSinQeVencidosWidget.tsx`, `types/dashboardData.types.ts`, `features/incidents/components/IncidentList.tsx`, `hooks/useIncidentList.ts`, `api/incidents.api.ts` y el nuevo `utils/incidentSinQeFiltro.ts`.
- **MSW:** `mocks/fixtures/notificationGeneration.ts`, `mocks/handlers/incidents.handlers.ts` y `mocks/handlers/dashboard.handlers.ts`.
