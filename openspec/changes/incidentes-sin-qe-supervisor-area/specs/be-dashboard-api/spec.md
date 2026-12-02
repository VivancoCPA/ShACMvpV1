## ADDED Requirements

### Requirement: Incidentes sin QE vencidos en el resumen ALTA_DIRECCION
El resumen de `ALTA_DIRECCION` SHALL incluir `incidentesSinQeVencidos` (máximo 10 `IncidenteResumen`, del más vencido al menos) e `incidentesSinQeVencidosTotal` (sin límite), calculados con **el mismo método** que el resumen de `JEFE_CALIDAD` (`IncidentePlazoQe.EsActivoSinQe` y nivel `VENCIDO`, orden por `IncidentePlazoQe.Vencimiento`). El predicado SHALL vivir en un único método privado de `DashboardSummaryBuilder`, usado por ambos resúmenes.

#### Scenario: Alta Dirección ve los mismos vencidos que el JCA
- **WHEN** la empresa tiene dos incidentes sin QE vencidos, uno en preaviso y uno `ANULADO` vencido
- **THEN** el resumen de `ALTA_DIRECCION` tiene `incidentesSinQeVencidosTotal = 2`, e `incidentesSinQeVencidos` lista los dos vencidos, del más vencido al menos
