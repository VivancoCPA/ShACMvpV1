## MODIFIED Requirements

### Requirement: Notificación best-effort al crear un incidente
Tras confirmar la transacción de `POST /api/incidents`, el sistema SHALL notificar la creación a:
- los usuarios con rol `JEFE_CALIDAD_SYST` en estado `ACTIVO` de la empresa del incidente;
- los **supervisores del área del incidente**, resueltos con `SupervisoresAreaResolver` (usuario activo, con el `AreaId` del incidente en sus `AreaIds` y rol `SUPERVISOR` activo en la empresa). Un SUPERVISOR de otra área SHALL NOT recibir el aviso. Si el área no tiene supervisor activo, el aviso solo llega a los JCA (y a ALTA_DIRECCION según la severidad);
- si la severidad es `ALTA` o `CRITICA`, también los `ALTA_DIRECCION` activos.

Reglas de la notificación:
- se excluye al actor y no se repiten destinatarios;
- el tipo es `SEVERIDAD_CRITICA` si la severidad es `CRITICA`, y `CAMBIO_ESTADO` en los demás casos;
- `EntidadTipo = INCIDENTE`;
- el mensaje es "Nuevo {tipo} {numero} reportado (severidad {severidad}).";
- `link` es `/incidents/{id}`.

Un fallo del envío SHALL registrarse en el log y SHALL NOT impedir la respuesta 201. Esto cubre también los incidentes que llegan por la sincronización offline, que usa el mismo endpoint.

#### Scenario: Incidente de severidad MEDIA
- **WHEN** un SUPERVISOR del área A crea un incidente con severidad `MEDIA` en el área A
- **THEN** los JEFE_CALIDAD_SYST activos y los demás supervisores activos del área A reciben una notificación `CAMBIO_ESTADO`, ningún ALTA_DIRECCION la recibe y el actor no se notifica a sí mismo

#### Scenario: Supervisor de otra área no recibe el aviso
- **WHEN** se crea un incidente en el área A y existe un SUPERVISOR activo cuyas `AreaIds` solo incluyen el área B
- **THEN** el supervisor del área A y el JCA reciben la notificación, y el supervisor del área B no

#### Scenario: Área sin supervisor
- **WHEN** se crea un incidente de severidad `MEDIA` en un área sin supervisor activo
- **THEN** solo los JEFE_CALIDAD_SYST activos reciben la notificación

#### Scenario: Incidente de severidad CRITICA
- **WHEN** se crea un incidente con severidad `CRITICA` en el área A
- **THEN** los JCA, los supervisores del área A y los ALTA_DIRECCION activos reciben una notificación de tipo `SEVERIDAD_CRITICA`

#### Scenario: Usuarios inactivos o de otra empresa
- **WHEN** existe un JEFE_CALIDAD_SYST inactivo en la empresa y otro activo en una empresa distinta
- **THEN** ninguno de los dos recibe la notificación

#### Scenario: Fallo de notificación no bloquea la creación
- **WHEN** la persistencia de la notificación lanza una excepción
- **THEN** `POST /api/incidents` igual responde 201 con el incidente creado

## ADDED Requirements

### Requirement: Filtro sinQe en el listado de Incidentes
`GET /api/incidents` SHALL aceptar el query param opcional `sinQe`, con los valores exactos `TODOS` o `VENCIDOS`, combinable con los demás filtros:
- `TODOS`: solo incidentes activos sin QE (`qe_id IS NULL`, no eliminados y en un estado distinto de `CERRADO`/`ANULADO`), el mismo criterio que `IncidentePlazoQe.EsActivoSinQe`.
- `VENCIDOS`: lo anterior y además `fecha_evento + plazo del tipo <= ahora` (RN-INC-006). El plazo por tipo en SQL SHALL generarse desde `IncidentePlazoQe.PlazoHoras` (un `CASE` sobre todos los `IncidentTipo`), no copiarse a mano.
- Cualquier otro valor (incluidos minúsculas o números) SHALL responder **400** con `ApiResponse.Fail`.

El filtro no depende del área ni del rol: cualquier rol con acceso al listado ve los mismos resultados de la empresa activa.

#### Scenario: Sin QE (todos)
- **WHEN** se solicita `GET /api/incidents?sinQe=TODOS` y la empresa tiene un incidente vencido sin QE, uno en plazo sin QE, uno `ANULADO`, uno `CERRADO` y uno con QE
- **THEN** la respuesta incluye solo los dos sin QE activos

#### Scenario: Sin QE vencidos
- **WHEN** se solicita `GET /api/incidents?sinQe=VENCIDOS` con los mismos datos
- **THEN** la respuesta incluye solo el incidente cuyo plazo ya venció

#### Scenario: Valor inválido
- **WHEN** se solicita `GET /api/incidents?sinQe=todos`
- **THEN** el sistema responde 400

#### Scenario: Paridad del plazo SQL
- **WHEN** se evalúa en PostgreSQL el `CASE` generado para cada `IncidentTipo`
- **THEN** el resultado coincide con `IncidentePlazoQe.PlazoHoras(tipo)`
