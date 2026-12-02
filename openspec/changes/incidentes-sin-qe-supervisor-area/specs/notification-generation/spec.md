## ADDED Requirements

### Requirement: createIncidenteCreacionNotifications al dar de alta un incidente
`src/mocks/fixtures/notificationGeneration.ts` SHALL exportar `createIncidenteCreacionNotifications({ incidente, actorId })`, que el handler MSW de `POST /api/incidents` SHALL llamar después de guardar el incidente. Replica el aviso de creación del backend:
- destinatarios: los usuarios con rol efectivo `JEFE_CALIDAD_SYST` en la empresa del incidente; los usuarios con rol efectivo `SUPERVISOR` cuyas `areaIds` incluyen el `areaId` del incidente; y, si la severidad es `ALTA` o `CRITICA`, los `ALTA_DIRECCION`;
- sin el actor y sin duplicados;
- `tipo` `SEVERIDAD_CRITICA` si la severidad es `CRITICA`, `CAMBIO_ESTADO` en los demás casos; `entidadTipo: 'INCIDENTE'`; mensaje "Nuevo {tipo} {numero} reportado (severidad {severidad})."; `link: /incidents/{id}`.

#### Scenario: Solo el supervisor del área
- **WHEN** se crea por MSW un incidente de severidad `MEDIA` en `area-010`
- **THEN** `supervisor@shac.pe` (áreas `area-010` y `area-011`) y el JCA reciben la notificación, y `supervisor.almacen@shac.pe` (áreas `area-001` y `area-002`) no

#### Scenario: Severidad ALTA incluye a Alta Dirección
- **WHEN** se crea por MSW un incidente de severidad `ALTA`
- **THEN** los ALTA_DIRECCION de la empresa también reciben la notificación

#### Scenario: El actor no se notifica a sí mismo
- **WHEN** el JCA crea por MSW un incidente
- **THEN** el JCA no recibe la notificación de creación

### Requirement: El vencimiento RN-INC-006 del mock escala a Alta Dirección
`generateVencimientoNotifications` SHALL incluir, en la notificación de un incidente sin QE con nivel `ROJO`, a los usuarios con rol efectivo `ALTA_DIRECCION` en la empresa del incidente, además del JCA y de los supervisores del área. Es el espejo de la rama vencido del escáner del backend (el mock no genera preaviso).

#### Scenario: Vencido notifica a Alta Dirección
- **WHEN** un ACCIDENTE sin QE del `area-001` lleva 25 h
- **THEN** `user-gerencia-001` (ALTA_DIRECCION de `empresa-001`) recibe la notificación junto al JCA y `user-supervisor-002`
