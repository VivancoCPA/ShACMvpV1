# INSTRUCCIONES PARA CLAUDE CODE — Incidentes sin QE: avisos al supervisor del área y pendiente "Crear QE" en el dashboard

- **Fecha:** 2026-11-23
- **Autor:** Cowork (para Toño)
- **Origen:** Toño reporta que, al registrarse un incidente, el Supervisor recibe la notificación, pero el incidente no aparece en su dashboard.
- **Change OpenSpec:** `incidentes-sin-qe-supervisor-area`
- **Flujo:** `/opsx:sync → /opsx:propose → /opsx:apply → /opsx:archive`
- **Migración:** no lleva.

---

## 1. Diagnóstico confirmado leyendo el código

### 1.1 Aviso y dashboard usan alcances distintos

- `IncidenteNotificationSender.NotificarCreacionAsync` notifica a **todos** los SUPERVISOR activos de la empresa, más los JEFE_CALIDAD_SYST, y además los ALTA_DIRECCION si la severidad es ALTA o CRÍTICA. Esto viene de D3 de `incidentes-qe-estado-alertas`.
- `VencimientoScanner.EscanearIncidentesSinQeAsync` (línea ~204) avisa el preaviso y el vencimiento del plazo sin QE también a **todos** los SUPERVISOR y JEFE_CALIDAD_SYST de la empresa.
- En cambio, el dashboard del supervisor filtra por sus áreas:
  - `ObtenerSummaryHandler.BuildSupervisorAsync` usa `incidentes.Where(i => areaIds.Contains(i.AreaId))`;
  - `BuildSupervisor` solo los muestra en `IncidentesRecientes` (los 10 más recientes por `FechaEvento`).
- **Resultado:** un supervisor que no pertenece al área del incidente recibe el aviso, pero no lo ve en su dashboard.

### 1.2 No existe un pendiente para "abrir el QE"

- Desde `incidentes-qe-estado-alertas` (D1), abrir el QE de un incidente es tarea del Supervisor o del JCA, con un plazo de 24 a 72 h según el tipo (`IncidentePlazoQe` en el backend y `incidentQEAlert.ts` en el frontend).
- Sin embargo, `extraerAccionesQE` y `extraerAccionesAC` (`features/dashboard/utils/accionesRequeridas.utils.ts`) **no generan ningún ítem para incidentes sin QE**: el tipo `AccionRequeridaTipo` no tiene uno.
- El supervisor solo ve el incidente en "Incidentes recientes", y solo si es de su área, sin ninguna indicación de que tiene que actuar.

---

## 2. Decisiones de Toño

- **D1. Alcance por área.** Los avisos de incidentes van a los **supervisores del área del incidente**, con el mismo criterio que la firma de cierre del QE (`SupervisoresAreaResolver`), más los JEFE_CALIDAD_SYST. Si el área no tiene supervisor activo, el aviso solo llega al JCA. Aplica a:
  - el aviso de creación (ALTA_DIRECCION se mantiene igual que hoy, para severidad ALTA o CRÍTICA);
  - el preaviso y el vencimiento del plazo sin QE del escáner.
- **D2. Pendiente y alerta.**
  - Se crea un ítem **"Crear QE"** en Acciones requeridas por cada incidente activo sin QE:
    - el **supervisor** ve los de sus áreas;
    - el **JCA** ve los de toda la empresa.
  - La prioridad y la fecha límite salen del plazo para vincular el QE.
  - En el dashboard del Supervisor se agrega una tarjeta de alerta **"Incidentes sin QE"**, cuya fuente es ese mismo ítem: es una sola fuente por tarjeta, como en `dashboard-alertas-coherentes` D2.
- **D3. Red de seguridad (agregada el 24-nov).** Toño planteó que un incidente puede quedar sin atender si el supervisor del área no entra al sistema. Hoy el respaldo es el JCA, que recibe todos los avisos y ve todos los pendientes. Para cubrir el caso en que tampoco el JCA actúe:
  - al **vencer** el plazo sin QE, el aviso también llega a los **ALTA_DIRECCION** activos de la empresa. El preaviso del 75 % no cambia, no va a Gerencia;
  - el dashboard de **Alta Dirección** muestra "Incidentes sin QE vencidos" **en solo lectura**, con el mismo widget y los mismos datos que el JCA;
  - el listado de Incidentes tiene un filtro **"Sin QE"** con dos opciones, "Todos sin QE" y "Vencidos", para que cualquier rol con acceso al listado los encuentre.
  - Contexto: el listado **no filtra por área**. Supervisores, JCA, Auditor y Alta Dirección ya ven todos los incidentes de la empresa. Con D1, el área solo decide a quién se avisa y a quién se le asigna el pendiente.

---

## 3. Qué implementar

### 3.1 Backend: destinatarios por área (D1)

**a) Exponer los ids de los supervisores del área**

- En `Features/QualityEvents/Shared/SupervisoresAreaResolver.cs`, agregar un método público:

  ```csharp
  public static Task<List<Guid>> IdsAsync(ShacDbContext db, Guid empresaId, string areaId, CancellationToken ct) =>
      Query(db, empresaId, areaId).Select(u => u.Id).ToListAsync(ct);
  ```

  Reutiliza el `Query` privado existente: usuario activo, con `AreaIds` que contiene el área, y SUPERVISOR activo en la empresa. **No duplicar ese criterio.**
- Si el helper debe vivir en un lugar compartido en vez de `QualityEvents/Shared`, moverlo y anotarlo en `design.md`.

**b) Aviso de creación** (`IncidenteNotificationSender.NotificarCreacionAsync`)

- **Destinatarios:**
  1. JEFE_CALIDAD_SYST activos de la empresa;
  2. los `SupervisoresAreaResolver.IdsAsync(empresaId, incidente.AreaId)`;
  3. ALTA_DIRECCION activos, si la severidad es ALTA o CRITICA.
- Sin el actor y sin duplicados.
- `IncidenteCreacionNotificacion` necesita el `AreaId`: agregarlo y pasarlo desde `CrearIncidenteHandler`.
- El tipo, el mensaje y el link no cambian.

**c) Escáner del plazo sin QE** (`VencimientoScanner.EscanearIncidentesSinQeAsync`)

- Destinatarios: JEFE_CALIDAD_SYST activos de la empresa más los supervisores del área del incidente, por cada incidente. Sin duplicados.
- No cambian ni la idempotencia (`CicloClave` `QE_PREAVISO` / `QE_VENCIDO`), ni los mensajes, ni el audit trail `PLAZO_QE_VENCIDO`.
- Ojo con el rendimiento: el escáner recorre varios incidentes. Agrupar por `(EmpresaId, AreaId)` y resolver los supervisores **una vez por grupo**, no una vez por incidente.

### 3.2 Frontend: ítem "Crear QE" en Acciones requeridas (D2)

**Tipos** (`features/dashboard/types/accionesRequeridas.types.ts`)
- Agregar `'INC_CREAR_QE'` a `AccionRequeridaTipo`.
- Agregar `'INCIDENTE'` a `AccionRequeridaDominio`.
- Revisar con grep cualquier `switch` o `Record` exhaustivo sobre esos tipos (iconos, etiquetas, orden, colores) y completarlo.

**Extractor** (`accionesRequeridas.utils.ts`)
- Nueva función `extraerAccionesIncidente(incidentes: Incidente[], user: User): AccionRequerida[]`, que incluye un incidente cuando:
  - está activo y sin QE. Usar el **mismo criterio** que `canCrearQE` / `incidentQEAlert.ts` (sin `qeId`, no eliminado, ni CERRADO ni ANULADO); extraerlo a una función compartida si hoy está duplicado;
  - y además:
    - `user.rol === 'SUPERVISOR'` y `(user.areaIds ?? []).includes(incidente.areaId)` (mismo patrón que `QE_FIRMAR_CIERRE`, línea ~86); o
    - `user.rol === 'JEFE_CALIDAD_SYST'` (todos los de la empresa).
- Campos de cada ítem:
  - `id: INC-INC_CREAR_QE-{id}`, `dominio: 'INCIDENTE'`, `tipo: 'INC_CREAR_QE'`;
  - `codigo: incidente.numero`, `descripcion: incidente.descripcion`, `ruta: /incidents/{id}`;
  - `fechaLimite`: `fechaEvento` + `PLAZO_QE_HORAS[tipo]`, en ISO;
  - `prioridad`: `'alta'` si el nivel de `getIncidentQEAlertLevel` es AMARILLO o ROJO, o si la severidad es ALTA o CRITICA; `'normal'` en los demás casos.
- Agregarla en `useAccionesRequeridas` junto a las demás: `...extraerAccionesIncidente(incidentes, user)`. `useIncidents` ya se consulta en ese hook.
- **Límite de la consulta:** el hook trae los primeros 200 incidentes ordenados por `fecha_reporte DESC`. Es suficiente, porque un incidente sin QE vence en 72 h como máximo. Anotarlo en `design.md` y no cambiar el endpoint.

**Visual del ítem** (`AccionesRequeridasWidget` y donde se rendericen los ítems)
- Etiqueta: "Crear QE del incidente". El semáforo o la fecha límite usan `fechaLimite` igual que los demás ítems (`calcularEstadoSemaforoDesdeFecha`).
- Al hacer clic se abre el detalle del incidente, donde ya está el botón "Crear QE".
- Al crear el QE, el ítem desaparece. Verificar que la mutación de crear QE desde el incidente invalide la query de incidentes que usa `useAccionesRequeridas`. Debería, por `INCIDENT_QUERY_KEYS.all`.

### 3.3 Frontend: tarjeta de alerta en el dashboard del Supervisor (D2)

En `features/dashboard/pages/SupervisorDashboard.tsx`:

- `const TIPOS_INCIDENTE_SIN_QE: readonly AccionRequeridaTipo[] = ['INC_CREAR_QE']`
- `const incidentesSinQe = useMemo(() => filtrarAccionesPorTipo(acciones, TIPOS_INCIDENTE_SIN_QE), [acciones])`
- En `ALERTAS`, agregar `incidentesSinQe: { destino: 'acciones-requeridas' }`.
- Nueva `AlertaCard`, ubicada antes de "Incidentes recientes":
  - `valor = incidentesSinQe.length`;
  - `titulo = t('alertas.supervisor.incidentesSinQe')`;
  - `nivel = 'error'` si algún ítem ya pasó su `fechaLimite`, `'warning'` si no;
  - al seleccionarla, filtra `AccionesRequeridasWidget` con `filtroTipos={TIPOS_INCIDENTE_SIN_QE}`, con el mismo patrón que `firmaCierre`.
  
  Generalizar el ternario actual para que soporte las dos alertas que filtran la lista.
- Ajustar `CardSkeleton count` al nuevo número de tarjetas.
- **JCA:** no se agrega tarjeta, porque ya tiene "Incidentes sin QE vencidos". El ítem en Acciones requeridas sí le aparece.

### 3.4 Red de seguridad (D3)

**a) Escáner: escalar el vencido a Alta Dirección**
- En `VencimientoScanner.EscanearIncidentesSinQeAsync`, **solo en la rama de vencido** (`QE_VENCIDO`), sumar a los destinatarios los `UsuariosEmpresa` de la empresa con `Rol == ALTA_DIRECCION` y `Estado == ACTIVO`. Sin duplicados.
- Mensaje para todos, igual que hoy. La idempotencia por `CicloClave` ya evita duplicados por usuario.

**b) Dashboard de Alta Dirección (solo lectura)**
- `AltaDireccionDashboardData` (`DashboardSummaryDtos.cs`): agregar `IncidentesSinQeVencidos` (`List<IncidenteResumen>`, máximo 10) e `IncidentesSinQeVencidosTotal`.
- En `DashboardSummaryBuilder`, extraer el cálculo que hoy arma el JCA (líneas ~234–254: `EsActivoSinQe` + `Evaluar == VENCIDO`, orden por `Vencimiento`) a un método privado compartido. Usarlo en los dos dashboards, **sin duplicar el predicado**.
- `AltaDireccionDashboard.tsx`: mostrar `IncidentesSinQeVencidosWidget`, el mismo del JCA, con su total.
  - Si el widget trae alguna acción ("Crear QE"), ocultarla para este rol con una prop `soloLectura`. El enlace al detalle del incidente se mantiene.
  - Alta Dirección no tiene `canCrearQE` (`incidentPermissions.ts`), así que el detalle ya es de solo lectura.
- Si encaja en el layout de 4 zonas, agregar también una `AlertaCard` "Incidentes sin QE vencidos" (nivel `error`) con el total, con la misma fuente que el widget. Si no encaja, anotarlo en `design.md`.

**c) Filtro "Sin QE" en el listado de Incidentes**
- **Backend:** agregar a `ListarIncidentesQuery` un parámetro opcional `SinQe` (`string?`: `TODOS` | `VENCIDOS`), y agregarlo al endpoint como query param `sinQe`.
  - `TODOS`: `i.qe_id IS NULL AND i.estado NOT IN ('CERRADO','ANULADO')`; el filtro de eliminados ya existe.
  - `VENCIDOS`: lo mismo, más `fecha_evento + plazo < now()`. El plazo depende del tipo, así que en SQL se usa un `CASE i.tipo WHEN 'ACCIDENTE' THEN 24 WHEN 'INCIDENTE' THEN 48 WHEN 'CUASI_ACCIDENTE' THEN 72 WHEN 'CONDICION_INSEGURA' THEN 48 END * interval '1 hour'`.
  - **Riesgo de deriva:** esos valores están copiados de `IncidentePlazoQe.PlazoHoras`. Agregar un test que recorra todos los `IncidentTipo` y compare el SQL con `IncidentePlazoQe.PlazoHoras`, o generar el `CASE` desde ese método.
  - Un valor inválido responde 400.
- **Frontend** (`IncidentListPage.tsx`): agregar un select "QE" con las opciones "Todos", "Sin QE" y "Sin QE vencidos", sincronizado con `?sinQe=` en la URL, igual que los filtros existentes. Pasarlo al hook `useIncidents`.
  - Si el widget de vencidos (JCA y Alta Dirección) tiene un "Ver todos", que enlace a `/incidents?sinQe=VENCIDOS`.
  - La tarjeta del supervisor de §3.3 **no** cambia: sigue filtrando Acciones requeridas.

### 3.5 i18n (es-PE y en-US)

| Clave | es-PE | en-US |
|---|---|---|
| `dashboard:alertas.supervisor.incidentesSinQe` | Incidentes sin QE | Incidents without QE |
| `dashboard:accionesRequeridas.tipos.INC_CREAR_QE` (o la ruta real de las etiquetas de tipo) | Crear QE del incidente | Create QE for incident |
| Etiqueta del dominio `INCIDENTE`, si se muestra | Incidente | Incident |
| `incidents:filtros.qe.label` | QE | QE |
| `incidents:filtros.qe.todos` | Todos | All |
| `incidents:filtros.qe.sinQe` | Sin QE | Without QE |
| `incidents:filtros.qe.vencidos` | Sin QE vencidos | Overdue without QE |
| `dashboard:alertas.altaDireccion.incidentesSinQeVencidos` | Incidentes sin QE vencidos | Overdue incidents without QE |

### 3.6 MSW

- `notificaciones` de creación: en los fixtures, filtrar los supervisores por el área del incidente.
- Que los fixtures de incidentes incluyan al menos uno sin QE en el área del supervisor de prueba, y otro en un área distinta.
- Soportar `?sinQe=TODOS|VENCIDOS` en el handler del listado y el campo nuevo del summary de Alta Dirección.

---

## 4. Tests

**Backend**
- `SupervisoresAreaResolver.IdsAsync`:
  - devuelve solo los SUPERVISOR activos con el área;
  - excluye a los inactivos, a los de otra empresa y a los de otra área.
- Aviso de creación:
  - incidente en el área A → recibe el supervisor de A; **no** recibe el supervisor de B; recibe el JCA;
  - área sin supervisor → solo el JCA (y ALTA_DIRECCION si la severidad es ALTA o CRÍTICA);
  - el actor no se notifica a sí mismo.
- Escáner:
  - preaviso y vencido llegan al supervisor del área y al JCA, no al supervisor de otra área;
  - la idempotencia se mantiene;
  - el vencido llega además a ALTA_DIRECCION; el preaviso no.
- Dashboard de Alta Dirección: trae `IncidentesSinQeVencidos`, ordenados, con un máximo de 10, y con los mismos resultados que el del JCA para los mismos datos.
- Listado:
  - `sinQe=TODOS` excluye los incidentes con QE, CERRADO, ANULADO y eliminados;
  - `sinQe=VENCIDOS` aplica el plazo por tipo (ACCIDENTE de 25 h entra; CUASI_ACCIDENTE de 25 h no);
  - un valor inválido responde 400;
  - test de paridad entre el `CASE` del SQL e `IncidentePlazoQe.PlazoHoras`.

**Frontend**
- `extraerAccionesIncidente`:
  - un supervisor del área ve el ítem; un supervisor de otra área no lo ve;
  - el JCA ve todos;
  - un incidente con QE, ANULADO, CERRADO o eliminado no genera ítem;
  - la prioridad es alta en preaviso o vencido;
  - `fechaLimite` es `fechaEvento` + el plazo del tipo.
- `SupervisorDashboard`:
  - la tarjeta "Incidentes sin QE" muestra el mismo número de ítems que la lista filtrada;
  - al hacer clic filtra la lista;
  - el nivel es `error` cuando hay algún ítem vencido.
- `AltaDireccionDashboard` muestra el widget de vencidos sin acción "Crear QE".
- `IncidentListPage`: el select "QE" lee y escribe `?sinQe=` y lo pasa al hook.

---

## 5. Fuera de alcance (anotar en `design.md`)

- **Quién puede abrir el QE.** Hoy el botón "Crear QE" se habilita para cualquier SUPERVISOR, sin validar el área, tanto en el frontend (`incidentPermissions.ts`) como en el backend (`CrearQualityEvent`). Se deja como está; Cowork se lo plantea a Toño por separado.
- **No conformidades sin QE.** No tienen un plazo para vincular el QE (no hay equivalente a RN-INC-006), así que no generan ítem. Se decidirá después.
- **`areaIds` en la sesión.** El ítem usa `user.areaIds` de la sesión. Si a un supervisor le cambian las áreas, lo verá después de volver a iniciar sesión. Es el mismo comportamiento que `QE_FIRMAR_CIERRE`.

---

## 6. Reglas de siempre

- Toda divergencia entre esta instrucción y el código real va en `design.md`, con su motivo.
- Correr la **suite completa** (frontend y backend), `tsc --noEmit` y **`npm run lint` con cero errores**.
- Antes de la prueba manual: **detener el backend → `dotnet build` → `dotnet run` → Ctrl+F5** (no hay migración). Si aparece un comportamiento viejo, cerrar el `ShcMvpEndPoint.exe` que quedó colgado.
- **Prueba manual con MSW apagado:**
  1. Entrar como OPERARIO y registrar un incidente en el área de luis.peralta (Logística y Operaciones).
  2. Entrar como luis.peralta:
     - le llegó la notificación;
     - el dashboard muestra la tarjeta "Incidentes sin QE" con 1;
     - al hacer clic, la lista filtrada muestra "Crear QE del incidente";
     - el ítem lleva al detalle del incidente.
  3. Entrar como un supervisor de **otra** área: no recibió la notificación y no ve el ítem.
  4. Como luis.peralta, crear el QE desde el incidente: el ítem y la tarjeta bajan a 0.
  5. Entrar como JCA: ve el ítem "Crear QE del incidente" mientras el incidente no tiene QE.
  6. Crear un incidente ACCIDENTE con `fechaEvento` de hace 30 h y no abrirle QE. En el siguiente escaneo, Alta Dirección recibe el aviso de vencido y su dashboard lo muestra en "Incidentes sin QE vencidos", sin botón para crear el QE.
  7. En el listado de Incidentes, el filtro "Sin QE vencidos" muestra ese incidente. Al recargar con `?sinQe=VENCIDOS`, el filtro se mantiene.
- Toño avisa con **"listo"** para que Cowork verifique.
