## ADDED Requirements

### Requirement: Ítem INC_CREAR_QE para incidentes activos sin QE
`AccionRequeridaTipo` SHALL incluir `'INC_CREAR_QE'` y `AccionRequeridaDominio` SHALL incluir `'INCIDENTE'`. `accionesRequeridas.utils.ts` SHALL exportar `extraerAccionesIncidente(incidentes: Incidente[], user: User): AccionRequerida[]`, que `useAccionesRequeridas` SHALL sumar a los demás extractores con los incidentes que ya consulta (`useIncidents({ page: 1, pageSize: 200 })`).

Un incidente genera un ítem cuando está activo y sin QE según `esIncidenteActivoSinQE` (`features/incidents/utils/incidentPermissions.ts`: sin `qeId`, sin `deletedAt` y en un estado de `ACTIVE_STATES`), la misma función que usan `canCrearQE` y `getIncidentQEAlertLevel`, y además:
- `user.rol === 'SUPERVISOR'` y `(user.areaIds ?? []).includes(incidente.areaId)`; o
- `user.rol === 'JEFE_CALIDAD_SYST'`, para cualquier incidente de la empresa.

Ningún otro rol recibe el ítem.

Campos del ítem:
- `id: INC-INC_CREAR_QE-{id}`, `dominio: 'INCIDENTE'`, `tipo: 'INC_CREAR_QE'`;
- `codigo: incidente.numero`, `descripcion: incidente.descripcion`, `ruta: /incidents/{id}`;
- `fechaLimite`: `fechaEvento` + `PLAZO_QE_HORAS[incidente.tipo]` horas, en ISO 8601;
- `prioridad`: `'alta'` si `getIncidentQEAlertLevel` devuelve `AMARILLO` o `ROJO`, o si la severidad es `ALTA` o `CRITICA`; `'normal'` en los demás casos.

La etiqueta del tipo es `t('dashboard:accionesRequeridas.tipo.INC_CREAR_QE')` ("Crear QE del incidente") y la del dominio `t('dashboard:accionesRequeridas.dominio.INCIDENTE')`. Al crear el QE desde el incidente, `useCreateQualityEvent` invalida `INCIDENT_QUERY_KEYS.all`, así que el ítem desaparece sin recargar.

#### Scenario: Supervisor del área ve el ítem
- **WHEN** un SUPERVISOR con `areaIds: ['area-010']` tiene en la lista un incidente `ABIERTO`, sin `qeId`, del `area-010`
- **THEN** `extraerAccionesIncidente` devuelve un ítem `INC_CREAR_QE` con `ruta: '/incidents/{id}'` y `codigo` igual al número del incidente

#### Scenario: Supervisor de otra área no lo ve
- **WHEN** el incidente es del `area-001` y el SUPERVISOR solo tiene `area-010`
- **THEN** no se genera ningún ítem

#### Scenario: El JCA ve todos
- **WHEN** el usuario es JEFE_CALIDAD_SYST y hay incidentes activos sin QE en dos áreas distintas
- **THEN** se genera un ítem por cada uno

#### Scenario: Incidentes excluidos
- **WHEN** el incidente tiene `qeId`, está `CERRADO` o `ANULADO`, o tiene `deletedAt`
- **THEN** no se genera ítem

#### Scenario: Fecha límite según el plazo del tipo
- **WHEN** un ACCIDENTE sin QE tiene `fechaEvento` `2026-11-20T10:00:00.000Z`
- **THEN** el ítem tiene `fechaLimite` `2026-11-21T10:00:00.000Z`

#### Scenario: Prioridad alta en preaviso o vencido
- **WHEN** un incidente de severidad `BAJA` lleva el 80 % de su plazo, o ya lo superó
- **THEN** el ítem tiene `prioridad: 'alta'`; si lleva menos del 75 % y su severidad es `BAJA` o `MEDIA`, tiene `prioridad: 'normal'`

## MODIFIED Requirements

### Requirement: AccionesRequeridasWidget agrupa por dominio, ordena por prioridad y fecha, limita a 10
El sistema SHALL exportar `AccionesRequeridasWidget` en `src/features/dashboard/components/AccionesRequeridasWidget.tsx`. El widget SHALL consumir `useAccionesRequeridas()` internamente, sin recibir `acciones` por props, y SHALL aceptar las props opcionales `filtroTipos?: AccionRequeridaTipo[]`, `etiquetaFiltro?: string` y `onQuitarFiltro?: () => void`.

SHALL agrupar los ítems por `dominio` en el orden `QE`, `INCIDENTE`, `AC`, `DOCUMENTO`, el mismo que usa `ordenarAccionesRequeridas`. Dentro de cada grupo, SHALL ordenarlos por `prioridad` (`'alta'` antes que `'normal'`) y luego por `fechaLimite` ascendente, con los ítems sin `fechaLimite` al final del grupo.

**Sin filtro**, SHALL mostrar como máximo 10 ítems en total, con un enlace "ver todos" cuando `acciones.length > 10`.

**Con `filtroTipos`**, SHALL:
- mostrar **todos** los ítems cuyo `tipo` está en `filtroTipos`, sin el corte de 10 y sin el enlace "ver todos";
- filtrar con `filtrarAccionesPorTipo(items, filtroTipos)`, la misma función pura exportada desde `accionesRequeridas.utils.ts` que usan las páginas para calcular el número de la tarjeta;
- mostrar arriba de la lista un chip con `t('dashboard:accionesRequeridas.mostrando', { etiqueta, n })` y un botón ✕ con `aria-label` `t('dashboard:accionesRequeridas.quitarFiltro')`, que llama a `onQuitarFiltro`.

Cuando la lista que corresponde mostrar está vacía y `!isLoading`, SHALL mostrar un estado vacío explícito, nunca un widget en blanco. Cada fila SHALL navegar a su `ruta` al hacer clic. Todas las clases Tailwind visibles SHALL tener su variante `dark:` correspondiente.

#### Scenario: Agrupación por dominio en el orden QE, Incidente, AC, Documento
- **WHEN** existen ítems de los cuatro dominios
- **THEN** el DOM renderiza primero el grupo `QE`, luego `INCIDENTE`, luego `AC` y luego `DOCUMENTO`

#### Scenario: Límite de 10 ítems con enlace ver todos
- **WHEN** `useAccionesRequeridas()` retorna 14 ítems y no hay filtro
- **THEN** se renderizan exactamente 10 filas y un enlace "ver todos"

#### Scenario: Con filtro se muestran todos los ítems del filtro
- **WHEN** `useAccionesRequeridas()` retorna 12 ítems `QE_APROBAR_CAUSA_RAIZ` y 5 `AC_EJECUTAR`, y el widget recibe `filtroTipos: ['QE_APROBAR_CAUSA_RAIZ']` con `etiquetaFiltro: 'Aprobaciones y cierres pendientes'`
- **THEN** se renderizan exactamente 12 filas, sin enlace "ver todos", y el chip "Mostrando: Aprobaciones y cierres pendientes (12)"

#### Scenario: Quitar el filtro desde el chip
- **WHEN** el widget está filtrado y el usuario pulsa el ✕ del chip
- **THEN** se llama a `onQuitarFiltro`

#### Scenario: Estado vacío explícito
- **WHEN** `useAccionesRequeridas()` retorna `{ acciones: [], isLoading: false }`
- **THEN** se muestra el texto localizado de "no tienes acciones pendientes", no un contenedor vacío

#### Scenario: Click en un ítem navega a su ruta
- **WHEN** el usuario hace clic en un ítem de dominio `DOCUMENTO` con `ruta: '/documentos/doc-123'`
- **THEN** el router navega a `/documentos/doc-123`

#### Scenario: Ítem Crear QE navega al detalle del incidente
- **WHEN** el usuario hace clic en un ítem `INC_CREAR_QE` con `ruta: '/incidents/inc-007'`
- **THEN** el router navega a `/incidents/inc-007`, donde está el botón "Crear QE"
