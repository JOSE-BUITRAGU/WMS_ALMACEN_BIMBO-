# Modalidades de datos y migración a SQL autorizado

## Decisión

La interfaz no se conecta a PocketBase ni a SQL por una dirección interna. Se conecta a una API HTTPS con un contrato estable. Esa API decide dónde persiste los datos.

| Modalidad | Interfaz | API | Sistema de registro | Archivos |
|---|---|---|---|---|
| `local-pocketbase` | GitHub Pages | Gateway del PC empresarial | PocketBase/SQLite en el PC | `pb_data/storage` local |
| `cloud-sql` | GitHub Pages o Azure Static Web Apps | API empresarial en App Service o equivalente autorizado | Azure SQL Database o SQL autorizado | Contenedor Blob privado o almacén autorizado |

En Pages se configuran dos variables públicas, nunca credenciales:

- `WMS_API_URL`: origen HTTPS de la API, sin ruta. Durante la transición se acepta `POCKETBASE_URL` como alias heredado.
- `WMS_BACKEND_MODE`: `local-pocketbase` o `cloud-sql`.

Cambiar `WMS_BACKEND_MODE` no migra datos ni crea infraestructura. Sólo activa el perfil que ya debe haber superado las pruebas de conciliación. El workflow rechaza valores desconocidos y endpoints HTTP.

La compatibilidad que debe implementar cada endpoint está definida en
`deployment/API_CONTRACT.md`. En particular, la futura API cloud conserva el
subconjunto HTTP de PocketBase que hoy consume el SDK, aunque por dentro use
SQL y Blob.

## Persistencia en el navegador

WMS consulta los registros al backend, pero en modo local cuenta con una cola
durable en `localStorage` para algunas capturas sin red. En `cloud-sql` la
interfaz no crea nuevas entradas en esa cola: si la API cae, la operación
falla y el aviso global indica que la base no responde. Antes del corte, la
cola local de cada tableta debe quedar en cero. Preferencias visuales y la
sesión del navegador no son el sistema de registro empresarial; si la política
exige cero perfil o token persistente, la API cloud deberá usar sesión
HttpOnly y limpiar el almacenamiento durante la activación.

Para declarar una política estricta `cloud-only`, las pruebas deben confirmar
además que logout/cierre elimina perfil y token, que el service worker no
cachea respuestas API y que no quedan payloads empresariales en localStorage,
sessionStorage, IndexedDB o Cache Storage. El cambio de `WMS_BACKEND_MODE` por
sí solo no sustituye esa aprobación de seguridad del cliente.

## Por qué no se copia simplemente `data.db`

PocketBase usa SQLite y añade autenticación, reglas, migraciones JavaScript, hooks, archivos y realtime. Azure SQL no ejecuta esas piezas. Una migración completa requiere mover cada responsabilidad:

| PocketBase | Destino cloud |
|---|---|
| Colecciones y relaciones | Tablas WMS con claves, índices y restricciones |
| Hooks de negocio | Transacciones y servicios de la API WMS |
| Usuarios, roles y estado | Proveedor de identidad autorizado + tabla de perfil/rol |
| Contraseñas PocketBase | No se exportan; activación o restablecimiento controlado |
| Campos `file` y `pb_data/storage` | Blob privado; SQL conserva metadatos y hashes |
| Realtime/SSE | SSE o SignalR desde la API |
| Backups locales | PITR/LTR de SQL y política de versión/retención de blobs |

Azure Database Migration Service no contempla SQLite como fuente para Azure SQL. La ruta prevista es un exportador propio, un área de *staging* y transformaciones explícitas; no una copia binaria.

## Arquitectura cloud recomendada

```mermaid
flowchart LR
  UI["GitHub Pages · WMS"] -->|"HTTPS + sesión de usuario"| API["API WMS · App Service"]
  API -->|"Identidad administrada"| SQL["Azure SQL · red privada"]
  API -->|"Identidad administrada"| BLOB["Blob privado · evidencias"]
  API --> IDP["Microsoft Entra o identidad autorizada"]
```

La API es el único componente con acceso a SQL. Para Azure se recomienda identidad administrada, acceso privado a SQL, TLS 1.2 o superior, contenedor Blob sin acceso anónimo y CORS limitado al origen exacto de Pages. Si se aprueba otro SQL, se conserva el mismo contrato y se reemplaza el adaptador de persistencia; sus secretos quedan en un vault autorizado, nunca en GitHub.

## Proceso de migración

### 1. Aprobación e inventario

1. TI aprueba suscripción/proveedor, región, retención, residencia, RPO/RTO y responsables.
2. Se identifica la versión real de PocketBase, tamaño de `data.db`, colecciones, registros, archivos y cuentas activas.
3. Se toma un backup probado. El original no se modifica durante los ensayos.
4. Se revisan credenciales antiguas, cuentas demo y datos que no deban salir del entorno autorizado.

### 2. Construcción del destino

1. Crear la API cloud conforme a `wms-api-v1` (`deployment/API_CONTRACT.md`): `/api/health`, autenticación, registros, rutas `/api/wms/*`, archivos y realtime.
2. Crear el esquema relacional WMS y sus migraciones versionadas.
3. Crear Blob privado para logos, avatares, fotos y adjuntos.
4. Configurar identidad administrada y mínimo privilegio. SQL no debe quedar abierto a todos los servicios de Azure.
5. Crear usuarios como perfiles sin copiar hashes de contraseña. Cada persona activa su cuenta o restablece su clave en el proveedor autorizado.

### 3. Ensayo de datos

1. Exportar desde una copia consistente de PocketBase a un formato canónico: NDJSON por colección, archivos separados y un manifiesto SHA-256.
2. Cargar primero a `migration.raw_records` y `migration.raw_files`.
3. Transformar a tablas WMS respetando IDs, fechas, relaciones y estados.
4. Subir archivos a Blob y comprobar tamaño y hash.
5. Ejecutar conciliación automática y UAT con una URL cloud distinta de producción.

La conciliación debe cubrir, como mínimo: cantidad por colección, IDs únicos, relaciones huérfanas, sumas de inventario por lote, movimientos, recepciones, conteos, usuarios activos y hashes de todos los archivos.

El exportador exige loopback por defecto, solicita la contraseña como
`SecureString` y se niega a escribir dentro del repositorio. Antes de copiar
datos compara el catálogo real de PocketBase con el inventario WMS conocido:
si encuentra una colección no clasificada, detiene la exportación. Los campos
de contraseña, hash y token de las cuentas se omiten del snapshot y el
manifiesto registra tanto las colecciones presentes como las esperadas ausentes:

```powershell
.\migration\Export-PocketBaseSnapshot.ps1 `
  -AdminIdentity '<superusuario-local>' `
  -OutputRoot 'D:\MigracionesAutorizadas'

.\migration\Test-PocketBaseSnapshot.ps1 `
  -SnapshotDir 'D:\MigracionesAutorizadas\wms-pocketbase-<fecha>'
```

El segundo comando vuelve a calcular todos los hashes, valida NDJSON, IDs,
conteos y rutas, y detiene el proceso si detecta campos de credenciales.

### 4. Corte

1. Abrir una ventana de mantenimiento y bloquear nuevas escrituras en PocketBase.
2. Crear backup final y repetir exportación/carga incremental o completa.
3. Repetir la conciliación. Cualquier diferencia detiene el corte.
4. Cambiar en GitHub `WMS_API_URL` al origen cloud y `WMS_BACKEND_MODE=cloud-sql`; ejecutar Pages.
5. Validar login, operación crítica, archivos, realtime y el aviso de base no disponible.
6. Mantener PocketBase sellado y sólo lectura durante el plazo de reversión aprobado.

### 5. Reversión y retiro

La reversión consiste en devolver las variables al endpoint local sólo si no hubo escrituras exclusivas en cloud. Si las hubo, primero se reconcilian; no se habilitan dos sistemas de escritura independientes. Tras la aceptación formal, el backup local se archiva o destruye según la política de TI y PocketBase deja de ser el sistema de registro.

## Condiciones para declarar `cloud-sql` listo

- La API cloud implementa el contrato completo; Pages nunca accede directamente a SQL.
- La conciliación final da cero diferencias no justificadas.
- No se copiaron contraseñas, tokens ni cuentas de servicio de PocketBase.
- Los blobs son privados y sólo se entregan mediante autorización breve.
- SQL tiene auditoría, backups, restauración probada y alertas.
- `/api/health` devuelve error cuando SQL no está disponible; la barra global de WMS lo muestra antes y después del login.
- La cola offline de cada dispositivo quedó vacía antes del corte y el perfil
  cloud no persiste nuevas operaciones empresariales localmente.

Referencias operativas: [App Service con identidad administrada y Azure SQL](https://learn.microsoft.com/en-us/azure/app-service/tutorial-connect-msi-azure-database), [reglas de red de Azure SQL](https://learn.microsoft.com/en-us/azure/azure-sql/database/firewall-configure?view=azuresql), [Private Link para Azure SQL](https://learn.microsoft.com/en-us/azure/azure-sql/database/private-endpoint-overview?view=azuresql) y [autorización de Blob con Microsoft Entra](https://learn.microsoft.com/en-us/azure/storage/blobs/authorize-access-azure-active-directory).
