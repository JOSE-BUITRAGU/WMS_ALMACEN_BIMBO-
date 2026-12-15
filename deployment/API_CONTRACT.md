# Contrato estable WMS API v1

`WMS_API_URL` siempre apunta a una API HTTPS. La interfaz no sabe si detrás
hay PocketBase local o Azure SQL. Para que el cambio de modalidad no exija
otro frontend, ambos adaptadores deben implementar `wms-api-v1`.

## Compatibilidad requerida

El frontend actual usa el SDK de PocketBase como cliente HTTP. Por eso la API
cloud debe conservar el subconjunto de rutas y formatos que utiliza WMS:

- `GET /api/health`: `2xx` sólo si la API y su sistema de registro pueden
  atender lecturas y escrituras; `503` si SQL no está disponible.
- `POST /api/collections/users/auth-with-password` y
  `POST /api/collections/users/auth-refresh`: respuestas compatibles con
  `{ token, record }` y autorización `Bearer`.
- `/api/collections/<coleccion>/records`: listado paginado, lectura, creación,
  actualización y borrado con las formas de respuesta de PocketBase. Debe
  soportar únicamente los parámetros usados por la UI: `page`, `perPage`,
  `sort`, `filter`, `fields` y `expand`.
- `/api/realtime`: protocolo SSE compatible con las suscripciones del SDK.
- `POST /api/files/token` y
  `GET /api/files/<coleccion>/<recordId>/<archivo>?token=...`: autorización
  breve para archivos privados. Los uploads multipart se reciben en las
  actualizaciones de registros de `users`, `settings`, `receipts` y
  `quality_checks`.
- `/api/wms/*`: operaciones transaccionales de negocio existentes, incluidas
  carga masiva de inventario y catálogo, importación de layout, ocupación de
  racks, recepción en celda, repaletizado, anulación de lote, inicio/cierre de
  conteo, identidad, usuarios y tareas administrativas autorizadas.

Las colecciones de dominio son las declaradas por las migraciones del
repositorio. IDs, fechas UTC, filtros, expansiones y errores de validación
deben conservar semántica y forma; de lo contrario, el SDK interpretará la
respuesta como incompatible.

## Seguridad del adaptador cloud

- La API es la única identidad con acceso a SQL y al almacén privado de
  archivos. El navegador nunca recibe una cadena de conexión.
- CORS permite sólo los orígenes exactos aprobados de Pages/UAT.
- No se publican panel administrativo, DDL, secretos, endpoints de
  superusuario ni consultas SQL arbitrarias.
- Roles y hooks actuales se trasladan a autorización y transacciones de la
  API; no se confía en controles de la interfaz.
- Cada mutación acepta una clave idempotente y deja auditoría correlacionable.
- Se recomienda devolver `X-WMS-API-Contract: wms-api-v1` para diagnóstico.

## Prueba de conformidad

Antes de cambiar `WMS_BACKEND_MODE`, la misma suite funcional debe ejecutarse
contra el endpoint local y el cloud. Como mínimo: login/refresh, permisos por
rol, CRUD de cada colección utilizada, filtros/expansiones, archivos,
realtime, operaciones `/api/wms/*`, idempotencia y caída simulada de la base.
