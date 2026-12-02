## Context

Hoy los avisos de incidentes (creación y plazo sin QE, RN-INC-006) van a **todos** los SUPERVISOR de la empresa (incidentes-qe-estado-alertas D3/D7). En cambio, el dashboard del Supervisor filtra por `AreaIds` (`ObtenerSummaryHandler.BuildSupervisorAsync`) y solo muestra los 10 incidentes más recientes. Además, ningún extractor de Acciones requeridas genera un pendiente para "abrir el QE". Toño decidió:
- **D1:** avisos por área del incidente;
- **D2:** un ítem "Crear QE" más una tarjeta de alerta en el dashboard del Supervisor.
- **D3 (agregada el 24-nov), red de seguridad:** si ni el supervisor del área ni el JCA actúan, el vencido escala a Alta Dirección, que lo ve en su dashboard en solo lectura, y cualquier rol con acceso al listado de Incidentes puede filtrarlos con "Sin QE".

Nota de numeración: las decisiones de Toño se llaman D1–D3; las decisiones de diseño de abajo, D1–D10. Las de la red de seguridad son D8–D10.

## Goals / Non-Goals

**Goals:**
- Que el supervisor que recibe el aviso de un incidente sea el mismo que lo ve en su dashboard.
- Que el Supervisor (de sus áreas) y el JCA (de toda la empresa) tengan un pendiente accionable para cada incidente activo sin QE, con la fecha límite del plazo RN-INC-006.

**Non-Goals:**
- Cambiar quién puede crear el QE (ver "Fuera de alcance").
- Migración de datos. Los cambios de API de D3 son aditivos (un query param opcional y dos campos nuevos en el resumen de Alta Dirección).

## Decisions

### D1. `SupervisoresAreaResolver.IdsAsync` reutiliza el `Query` privado
El método se agrega en `Features/QualityEvents/Shared/SupervisoresAreaResolver.cs`, que se queda donde está. `VencimientoScanner` ya importa `Features.QualityEvents.Shared`, y que `Features.Incidentes.Shared` importe el resolver es una dependencia de lectura sobre `ShacDbContext`, igual que las demás. Moverlo tocaría los usos de cierre de QE sin aportar nada. El criterio (usuario activo, `AreaIds` contiene el área, SUPERVISOR activo en la empresa) no se duplica.

### D2. Aviso de creación con destinatarios por área
`IncidenteCreacionNotificacion` incorpora `string AreaId` (el último parámetro antes de `ActorId`), y `CrearIncidenteHandler` lo pasa. El sender arma un `HashSet<Guid>` con:
1. los JCA activos de la empresa, más ALTA_DIRECCION si la severidad es ALTA o CRITICA, en una sola consulta por rol, como hoy;
2. `SupervisoresAreaResolver.IdsAsync(empresaId, areaId)`.

Luego quita al actor. El tipo, el mensaje y el link no cambian.

### D3. Escáner: caché por `(EmpresaId, AreaId)` y JCA por empresa
`EscanearIncidentesSinQeAsync` mantiene dos diccionarios locales a la corrida:
- `Dictionary<Guid, List<Guid>>` para los JCA por empresa;
- `Dictionary<(Guid, string), List<Guid>>` para los supervisores por área.

Se rellenan de forma perezosa, solo para los incidentes que pasan el filtro de nivel y de idempotencia. Así no se consulta nada para los incidentes en `NINGUNO` ni para los ya notificados, y cada grupo se resuelve una sola vez. No cambian ni la idempotencia (`QE_PREAVISO` / `QE_VENCIDO`), ni los mensajes, ni el audit `PLAZO_QE_VENCIDO`.

### D4. Criterio compartido `esIncidenteActivoSinQE`
Hoy el criterio está duplicado: en línea en `getIncidentPermissions` (`!isDeleted && isActive && !qeId`) y en `getIncidentQEAlertLevel`. Se extrae `esIncidenteActivoSinQE(incidente)` a `features/incidents/utils/incidentPermissions.ts`, junto a `ACTIVE_STATES`: `incidentQEAlert.ts` ya importa de ese archivo, así que ubicarlo en `incidentQEAlert.ts` crearía un ciclo. Lo usan `canCrearQE`, `getIncidentQEAlertLevel` y `extraerAccionesIncidente`.

### D5. Ítem `INC_CREAR_QE`, dominio `INCIDENTE`, y orden de grupos
El orden de dominios pasa a ser `QE`, `INCIDENTE`, `AC`, `DOCUMENTO`, tanto en `ordenarAccionesRequeridas` como en el `DOMINIO_ORDEN` del widget (hoy están duplicados y se mantienen alineados). El incidente va antes que las AC porque su plazo es de horas (24 a 72 h), no de días. El grupo usa la misma fila que los demás: el semáforo sale de `fechaLimite`.

### D6. Tarjeta "Incidentes sin QE" (Supervisor)
Hoy el JSX tiene un ternario solo para `firmaCierre`. Se reemplaza por una tabla `FILTROS_ACCIONES: Partial<Record<AlertaId, { tipos; etiquetaKey }>>`, que alimenta tanto el número de la tarjeta como el filtro del widget, para no divergir (dashboard-alertas-coherentes D2). El nivel es `error` si algún ítem tiene `fechaLimite < ahora`, y `warning` si no. El JCA no recibe tarjeta, porque ya tiene "Incidentes sin QE vencidos".

### D7. Límite de 200 incidentes
`useAccionesRequeridas` trae los primeros 200 incidentes por `fecha_reporte DESC`. Como un incidente sin QE vence en 72 h como máximo, los pendientes relevantes siempre son recientes. El endpoint no cambia.

### D8. Escáner: Alta Dirección solo en la rama vencido
`EscanearIncidentesSinQeAsync` generaliza la caché de JCA por empresa a `Dictionary<(EmpresaId, UserRole), List<Guid>>` con una función local `UsuariosConRolAsync`. En la rama `QE_VENCIDO` suma los `ALTA_DIRECCION` activos de la empresa al `HashSet` de destinatarios. Se consultan solo si algún incidente de la corrida llega a vencido sin notificar, y una sola vez por empresa. La idempotencia por `(incidente, CicloClave)` evita que una segunda corrida repita el aviso. El mensaje y el audit trail no cambian.

El mock (`generateVencimientoNotifications`) solo genera el vencido (ROJO), así que ahí se suma Alta Dirección sin más condición.

### D9. Resumen de Alta Dirección con el mismo cálculo que el JCA
El predicado y el orden que estaban dentro de `BuildJefeCalidad` pasan a `DashboardSummaryBuilder.IncidentesSinQeVencidos(incidentes, ahora)`, que es privado. `BuildJefeCalidad` y `BuildAltaDireccion` lo usan los dos, y `BuildAltaDireccion` recibe ahora `DateTime ahora`. En el MSW pasa lo mismo con `buildIncidentesSinQeVencidos` en `dashboard.handlers.ts`.

En el frontend, `AltaDireccionDashboard` agrega:
- la tarjeta "Incidentes sin QE vencidos" (`incidentesSinQe`, nivel error, selectora con scroll a `#incidentes-sin-qe`). Va segunda, después de "QE críticos activos", porque es la otra alerta de nivel error;
- el widget en la columna lateral, después de `QEsCriticosWidget`.

La zona de alertas pasa de 3 a 4 tarjetas, como en el JCA y el Supervisor: entra en el layout de 4 zonas sin cambios.

### D10. Filtro `sinQe`: CASE generado desde `IncidentePlazoQe.PlazoHoras`
- **Backend.** El endpoint recibe `sinQe` como `string?` y lo valida a mano contra los nombres exactos de `IncidenteSinQeFiltro` (`TODOS`, `VENCIDOS`). Así responde 400 con `ApiResponse.Fail` en vez del 400 genérico del binder. Además, `Enum.TryParse` aceptaría "0" o "1", y esto los rechaza.
- **SQL.** El `CASE` del plazo **no se copia a mano**: lo genera `IncidenteSinQeSql.PlazoHorasCase` recorriendo `Enum.GetValues<IncidentTipo>()` y llamando a `IncidentePlazoQe.PlazoHoras`. Los literales son nombres de enum, nunca entrada del usuario. Un tipo nuevo sin plazo hace fallar el `switch` de `PlazoHoras`, así que no puede quedar con `NULL` en silencio. El test `PlazoHorasCase_CoincideConIncidentePlazoQeParaTodoTipo` evalúa el `CASE` en PostgreSQL para cada tipo y lo compara con el método.
- **Hora de referencia.** `VENCIDOS` compara contra `@Ahora = DateTime.UtcNow`, el mismo reloj que usan el escáner y el dashboard, y no contra `now()` del servidor de base de datos. Usa `<=`, que es el mismo umbral que `Evaluar` (`horas >= plazo`).
- **Frontend.** `parseIncidentSinQeFiltro` vive en `features/incidents/utils/incidentSinQeFiltro.ts`, no en `incidents.api.ts`. Así el handler MSW lo importa sin arrastrar Axios.

## Divergencias con la instrucción de Cowork

- **Ruta i18n de los tipos:** la ruta real es `dashboard:accionesRequeridas.tipo.<TIPO>` (en singular), no `...tipos...`. La etiqueta del dominio va en `dashboard:accionesRequeridas.dominio.INCIDENTE`.
- **Aviso de creación en MSW:** el handler `POST /api/incidents` no generaba ninguna notificación de creación, así que no había nada que filtrar. Se agrega `createIncidenteCreacionNotifications`, con los mismos destinatarios que el backend.
- **Vencimiento sin QE en MSW:** `generateVencimientoNotifications` ya filtraba los supervisores por `areaIds.includes(inc.areaId)` y solo dispara en ROJO (ver CLAUDE.md, RN-INC-006). No cambia.
- **Fixtures de incidentes:** ya cumplen lo pedido sin cambios:
  - `inc-007` (ABIERTO, sin QE, `area-010`) es del área de `supervisor@shac.pe` (`area-010`, `area-011`);
  - `inc-004` e `inc-010` (ABIERTO, sin QE, `area-001`) son de otra área, la de `supervisor.almacen@shac.pe`.
- **Valor de retorno de `useAccionesRequeridas`:** el spec vigente lo describe como `{ acciones }`, pero el código devuelve `{ items }`. Es una diferencia previa, no se toca.

- **Etiqueta del dominio:** se usa "Incidentes" / "Incidents", en plural, y no "Incidente". Es el encabezado de grupo del widget, y los demás dominios ya están en plural ("Quality Events", "Acciones correctivas", "Documentos").
- **Nivel de la tarjeta:** el cálculo de "algún ítem vencido" vive en `algunaAccionVencida(items, now)`, en `accionesRequeridas.utils.ts`, y no dentro del `useMemo`. La regla `react-hooks/purity` no permite llamar a `Date.now()` durante el render.
- **`getIncidentQEAlertLevel`:** antes descartaba los incidentes eliminados con `if (incidente.deletedAt)` y ahora usa `esIncidenteActivoSinQE` (`deletedAt == null`). Para los valores reales (string ISO, `null` o ausente) el resultado es el mismo.

- **`soloLectura` en `IncidentesSinQeVencidosWidget` (D3):** no hizo falta. El widget no tiene ninguna acción, solo filas que enlazan al detalle. Es igual de solo lectura para el JCA y para Alta Dirección, y el test de `AltaDireccionDashboard` comprueba que no hay botones.
- **"Ver todos" del widget de vencidos (D3):** el widget no tenía ese enlace. Se agregó, hacia `/incidents?sinQe=VENCIDOS`, y solo se muestra si el total es mayor que 0. Sin él, el filtro nuevo no tenía cómo llegar desde el dashboard, y el widget solo muestra 10.
- **Ubicación del filtro (D3):** la instrucción menciona `IncidentListPage.tsx`, pero los filtros viven en `features/incidents/components/IncidentList.tsx` (`FILTER_PARAMS`, chips y selects) y se leen en `useIncidentList`. El select "QE" se agregó ahí.
- **Exportación del dashboard de Alta Dirección:** `buildAltaDireccionExportSections` no incluye los incidentes sin QE vencidos. La instrucción no lo pide, y queda para otro cambio si Toño lo quiere.

## Verificación

Estos resultados existían antes del change: se reprodujeron en HEAD con los cambios de `src/` guardados en un stash.
- `npx tsc -b`: hay errores en `mocks/fixtures/documents.fixtures.ts`, `mocks/handlers/documents.handlers.ts`, `types/documents.types.test.ts` y `PanelPendientesAreaWidget.test.tsx`.
- `npm run lint`: 53 errores en otros archivos; los archivos de este change no tienen ninguno.
- `vitest`: falla 1 test, `router/documentReplaceOriginal.test.tsx` ("SUPERVISOR asignado como Revisor…"), y hay 3 unhandled errors en `IncidentQuickReportForm.test.tsx` (`useAuthStore.getState`).

## Fuera de alcance

- **Quién puede abrir el QE:** el botón "Crear QE" se habilita para cualquier SUPERVISOR sin validar el área, tanto en el frontend (`incidentPermissions.ts`) como en el backend (`CrearQualityEvent`). Se deja como está; Cowork se lo plantea a Toño por separado.
- **No conformidades sin QE:** no hay plazo para vincular el QE (no existe un equivalente a RN-INC-006), así que no generan ítem.
- **`areaIds` en la sesión:** el ítem usa `user.areaIds` de la sesión. Si a un supervisor le cambian las áreas, lo verá después de volver a iniciar sesión, igual que `QE_FIRMAR_CIERRE`.

## Risks / Trade-offs

- **Un supervisor que antes recibía avisos de todas las áreas deja de recibir los ajenos.** Es justamente lo que se buscaba (D1).
- **Área sin supervisor:** el aviso solo llega al JCA. Además, el JCA ve el ítem de todos los incidentes, así que nada queda sin dueño.
