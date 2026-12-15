# backend/ — PocketBase del WMS BCOB

Servidor del WMS: **un único binario** (`pocketbase.exe`) que sirve API REST, panel admin y archivos estáticos de la UI compilada.

## Estructura

```
backend/
├── README.md                  (este archivo)
├── pocketbase.exe             (binario, no se versiona — ver .gitignore)
├── pb_data/                   (BD SQLite + adjuntos, NO se versiona)
├── pb_public/                 (UI compilada — la copia Vite tras `npm run build`)
├── pb_migrations/             (migraciones de esquema, sí versionadas)
├── pb_hooks/                  (hooks JS para reglas de negocio, versionados)
└── scripts/
    ├── install-service.ps1    (registra PocketBase como servicio Windows)
    ├── start.ps1              (arranca PocketBase en modo desarrollo)
    ├── start.bat              (idem, doble click)
    ├── backup.ps1             (respaldo de pb_data)
    └── download-pocketbase.ps1
```

## Despliegue

Ver `docs/DEPLOYMENT.md` para la guía completa de instalación en el servidor de planta.

## Migraciones

Cada cambio de esquema va como archivo JS en `pb_migrations/`. PocketBase los aplica al arrancar. Ver `docs/CONVENTIONS.md` §Migraciones y `docs/DATA_MODEL.md` §8.
