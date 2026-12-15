# MIGRATIONS.md — Flujo de migraciones de PocketBase

> PocketBase es pre-v1.0 (ADR-002). Toda mutación del esquema **debe** ir como una migración JS versionada en `backend/pb_migrations/`. **Nunca** se edita el esquema solo desde el panel de admin en el servidor de planta.

## Convenciones

- Nombre de archivo: `<timestamp_unix>_<descripcion_snake_case>.js`.
  - `<timestamp_unix>` ordena alfabéticamente y determina el orden de aplicación. Se genera con `Get-Date -UFormat %s` (Windows PowerShell) o `date +%s` (Linux/Mac).
  - Ejemplo: `1748275200_initial_schema.js`, `1750000000_add_lots_concentracion_field.js`.
- Cada migración exporta **un `up`** (forward) y **un `down`** (rollback). Ambos deben ser idempotentes en el sentido de que correr `up` dos veces no rompe, y `down` después de `up` deja el estado inicial.
- API: `migrate((db) => { ... }, (db) => { ... });` usando `new Dao(db)`, `Collection`, `SchemaField`, `Record`. Ver `backend/pb_migrations/1748275200_initial_schema.js` como plantilla.

## Flujo de desarrollo

```
                ┌─ docs/DATA_MODEL.md (verdad)
                ▼
   1. Editar DATA_MODEL.md (campos, indices, reglas)
                ▼
   2. Crear backend/pb_migrations/<ts>_<desc>.js
                ▼
   3. ./pocketbase migrate up           ← aplicar en local
                ▼
   4. Probar (scripts/e2e o manual)
                ▼
   5. ./pocketbase migrate down 1       ← verificar rollback
                ▼
   6. ./pocketbase migrate up           ← reaplicar
                ▼
   7. git commit + push
                ▼
   8. En el servidor de planta:
       - git pull
       - nssm restart WMSPocketBase  (las migraciones nuevas se aplican al arrancar)
```

## Reglas duras

1. **Nunca borrar una migración aplicada.** Si una migración tiene un bug, se crea **otra** migración que lo corrige. La historia de migraciones es append-only (análoga al ledger `movements`).
2. **No editar `_collections.go.json` ni similares a mano** desde el panel admin — provoca desincronización contra los entornos donde no se hizo el cambio.
3. **PocketBase puede autogenerar migraciones** cuando cambias colecciones por el panel admin si el flag `--automigrate` está activo (default). En desarrollo es útil; en producción **se desactiva con `--automigrate=0`** o bien se commitea inmediatamente la migración generada para que ambos entornos queden iguales.
4. Datos semilla obligatorios (settings, layout base) van en migraciones; **datos de prueba o de demo** van en scripts separados bajo `backend/scripts/` (ver F0-06).

## Comandos útiles

| Acción | Comando |
|---|---|
| Aplicar todas las pendientes | `./pocketbase migrate up` |
| Revertir la última | `./pocketbase migrate down 1` |
| Revertir N | `./pocketbase migrate down <N>` |
| Listar | `./pocketbase migrate history-sync` (sincroniza tabla `_migrations` con archivos) |
| Crear plantilla | `./pocketbase migrate create "add_xxx_field"` |

## Respaldo previo a migración en planta

Antes de reiniciar el servicio para aplicar una migración nueva en producción, **siempre** ejecutar:

```powershell
.\scripts\backup.ps1 -Dest 'D:\wms-backups\pre-migration'
```

Si la migración falla y necesitas restaurar, ver `scripts\restore.ps1`.

## Política de respaldo (referencia rápida)

- **Frecuencia:** diaria, a las 03:00 (hora local). Tarea programada de Windows que invoca `backup.ps1`.
- **Destino:** ruta UNC en NAS corporativo (`\\<NAS>\wms-backups\`). Falló si la ruta no responde — el log de la tarea avisa.
- **Retención:** 30 días (parámetro `-RetentionDays`).
- **Verificación:** una vez al mes, ejecutar `restore.ps1` con un snapshot reciente en un entorno de prueba.
- **Snapshot manual:** antes de cada despliegue/migración.
