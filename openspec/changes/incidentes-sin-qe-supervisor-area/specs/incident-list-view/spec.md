## ADDED Requirements

### Requirement: Filtro "QE" (Sin QE) en IncidentList
`IncidentList` SHALL mostrar un select "QE" (`id="inc-sin-qe"`, con `<label>` asociado) con las opciones "Todos" (sin filtro), "Sin QE" (`TODOS`) y "Sin QE vencidos" (`VENCIDOS`), sincronizado con el search param `sinQe` como los demás filtros (incluido en `FILTER_PARAMS` y con chip activo). `useIncidentList` SHALL leer `sinQe` con `parseIncidentSinQeFiltro` (`features/incidents/utils/incidentSinQeFiltro.ts`), que descarta valores desconocidos, y pasarlo a `useIncidents`. `IncidentesSinQeVencidosWidget` SHALL mostrar un enlace "Ver todos" hacia `/incidents?sinQe=VENCIDOS` cuando el total es mayor que 0. Los textos van en `incidents:filters.sinQeLabel`, `incidents:filters.sinQe.{TODOS|VENCIDOS}` y `dashboard:incidentesSinQeVencidos.verTodos`.

#### Scenario: El filtro viaja por la URL
- **WHEN** el usuario elige "Sin QE vencidos"
- **THEN** la URL tiene `sinQe=VENCIDOS`, la consulta se hace con `sinQe: 'VENCIDOS'` y aparece el chip "Sin QE vencidos"

#### Scenario: Valor desconocido en la URL
- **WHEN** la URL tiene `sinQe=otro`
- **THEN** `useIncidentList` no envía `sinQe`, y el select muestra "Todos"
