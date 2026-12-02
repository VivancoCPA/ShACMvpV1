## 1. Backend — destinatarios por área (D1)

- [x] 1.1 `SupervisoresAreaResolver.IdsAsync(db, empresaId, areaId, ct)`, que reutiliza el `Query` privado
- [x] 1.2 `IncidenteCreacionNotificacion` incorpora `AreaId`, y `CrearIncidenteHandler` lo pasa
- [x] 1.3 `IncidenteNotificationSender.NotificarCreacionAsync`: JCA más supervisores del área, y ALTA_DIRECCION si la severidad es ALTA o CRITICA; sin el actor y sin duplicados
- [x] 1.4 `VencimientoScanner.EscanearIncidentesSinQeAsync`: JCA por empresa más supervisores del área, con caché por `(EmpresaId, AreaId)` (design D3)
- [x] 1.5 Tests de `IdsAsync`: solo SUPERVISOR activos del área; se excluyen los inactivos, los de otra empresa y los de otra área
- [x] 1.6 Tests del aviso de creación:
  - área A → recibe el supervisor de A y el JCA, no el de B;
  - área sin supervisor → solo el JCA (y AD si la severidad es ALTA o CRITICA);
  - el actor no se notifica a sí mismo
- [x] 1.7 Tests del escáner: el preaviso y el vencido llegan al supervisor del área y al JCA, no al de otra área; la idempotencia se mantiene

## 2. Frontend — criterio compartido e ítem "Crear QE" (D2)

- [x] 2.1 `esIncidenteActivoSinQE` en `incidentPermissions.ts`, usado por `canCrearQE` y `getIncidentQEAlertLevel`
- [x] 2.2 Tipos: `'INC_CREAR_QE'` en `AccionRequeridaTipo`, `'INCIDENTE'` en `AccionRequeridaDominio`; revisar con grep los switch/Record exhaustivos
- [x] 2.3 `extraerAccionesIncidente(incidentes, user)` en `accionesRequeridas.utils.ts`, y el orden de dominios `QE, INCIDENTE, AC, DOCUMENTO`
- [x] 2.4 `useAccionesRequeridas` suma `extraerAccionesIncidente`
- [x] 2.5 `AccionesRequeridasWidget`: `DOMINIO_ORDEN` incluye `INCIDENTE`
- [x] 2.6 `SupervisorDashboard`:
  - tarjeta "Incidentes sin QE" (nivel error/warning);
  - tabla de filtros que generaliza el ternario;
  - `CardSkeleton count={4}`
- [x] 2.7 i18n es-PE y en-US: `alertas.supervisor.incidentesSinQe`, `accionesRequeridas.tipo.INC_CREAR_QE` y `accionesRequeridas.dominio.INCIDENTE`
- [x] 2.8 Tests de `extraerAccionesIncidente`:
  - supervisor del área sí, de otra área no; el JCA ve todos;
  - con QE, CERRADO, ANULADO o eliminado no genera ítem;
  - prioridad alta en preaviso o vencido;
  - `fechaLimite` es `fechaEvento` + el plazo
- [x] 2.9 Tests de `SupervisorDashboard`: la tarjeta muestra el mismo número que la lista filtrada; el clic filtra; el nivel es `error` con un ítem vencido
- [x] 2.10 Tests del widget: orden de grupos con `INCIDENTE`

## 3. MSW

- [x] 3.1 `createIncidenteCreacionNotifications` en `notificationGeneration.ts`, llamada desde `POST /api/incidents`
- [x] 3.2 Tests: notifica al supervisor del área y no al de otra área; AD si la severidad es ALTA; sin el actor
- [x] 3.3 Verificar que los fixtures tengan un incidente sin QE en el área del supervisor de prueba y otro en un área distinta (`inc-007`, `inc-004`)

## 4. Red de seguridad (D3 de Toño, 24-nov)

- [x] 4.1 Escáner: en la rama vencido suma los ALTA_DIRECCION activos de la empresa, con caché por `(empresa, rol)`; el preaviso no cambia (design D8)
- [x] 4.2 `AltaDireccionDashboardData` (backend y frontend): `IncidentesSinQeVencidos` (máximo 10) e `IncidentesSinQeVencidosTotal`; el predicado pasa al método privado compartido `IncidentesSinQeVencidos` del builder (design D9)
- [x] 4.3 `AltaDireccionDashboard`: tarjeta "Incidentes sin QE vencidos" (error, selectora) e `IncidentesSinQeVencidosWidget` en solo lectura; `CardSkeleton count={4}`
- [x] 4.4 `GET /api/incidents?sinQe=TODOS|VENCIDOS`, 400 si es otro valor, con el `CASE` generado desde `IncidentePlazoQe.PlazoHoras` (design D10)
- [x] 4.5 Listado: select "QE" sincronizado con `?sinQe=`, con chip; "Ver todos" del widget de vencidos hacia `/incidents?sinQe=VENCIDOS`
- [x] 4.6 MSW: el vencimiento sin QE incluye a Alta Dirección, el resumen de Alta Dirección trae los vencidos, y `GET /api/incidents` filtra por `sinQe`
- [x] 4.7 i18n es-PE y en-US: `dashboard:alertas.altaDireccion.incidentesSinQe`, `dashboard:incidentesSinQeVencidos.verTodos`, `incidents:filters.sinQeLabel` e `incidents:filters.sinQe.{TODOS,VENCIDOS}`
- [x] 4.8 Tests del backend:
  - escáner: Alta Dirección recibe el vencido y no el preaviso, sin duplicar;
  - resumen de Alta Dirección: mismo criterio y orden que el JCA;
  - filtro `sinQe`: TODOS, VENCIDOS, 400 y paridad del `CASE` con `PlazoHoras`
- [x] 4.9 Tests del frontend:
  - `AltaDireccionDashboard`: tarjeta, widget, solo lectura y "Ver todos";
  - widget: "Ver todos";
  - handler MSW: `sinQe`;
  - `notificationGeneration`: Alta Dirección en el vencido

## 5. Verificación

- [x] 5.1 Suite completa del frontend (`npx vitest run`), `npx tsc -b` y `npm run lint`: cero errores en los archivos del change. Los fallos que quedan existían antes del change (ver design.md, "Verificación")
- [ ] 5.2 Suite completa del backend (`dotnet test`). Las clases afectadas pasan, 18 de 18: `IncidenteSinQeScannerTests` (10), `IncidenteCreacionNotificacionTests` (5), `IncidenteNotificationFailureTests` (2) y el test del resolver. La suite completa no terminó en esta sesión: cada test que corre el escáner tarda entre 40 y 80 s contra la base de test compartida, y tras 45 min se detuvo sin resultado. Falta correrla de punta a punta
- [ ] 5.3 Prueba manual con MSW apagado (la hace Toño, según la instrucción §6)
