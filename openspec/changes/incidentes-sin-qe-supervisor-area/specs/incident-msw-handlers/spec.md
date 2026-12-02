## ADDED Requirements

### Requirement: GET /api/incidents filtra por sinQe
El handler MSW de `GET /api/incidents` SHALL replicar el filtro `sinQe` del backend: `TODOS` filtra con `esIncidenteActivoSinQE`, `VENCIDOS` con `getIncidentQEAlertLevel(inc, ahora) === 'ROJO'`, y cualquier otro valor responde 400.

#### Scenario: TODOS y VENCIDOS
- **WHEN** el store tiene un ACCIDENTE sin QE de hace 25 h, un CUASI_ACCIDENTE sin QE de hace 30 h, uno `ANULADO` y uno con `qeId`
- **THEN** `sinQe=TODOS` devuelve los dos primeros y `sinQe=VENCIDOS` solo el ACCIDENTE

#### Scenario: Valor inválido
- **WHEN** se solicita `sinQe=todos`
- **THEN** el handler responde 400
