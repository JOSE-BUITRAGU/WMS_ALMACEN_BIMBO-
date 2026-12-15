# CONVENTIONS.md — Convenciones del proyecto

## Ramas
- Una rama por tarea del roadmap: `fase-<n>/<ID>-<slug>`
  - Ej.: `fase-0/F0-02-esquema-datos`, `fase-1/F1-03-pois-layout`
- `main` siempre estable y desplegable. Nada se mergea sin cumplir la Definición de Hecho.

## Commits (Conventional Commits + ID de tarea)
Formato: `tipo(ID): descripción breve en presente`
- Tipos: `feat`, `fix`, `docs`, `refactor`, `chore`, `test`, `migration`
- Ejemplos:
  - `docs(F0-01): sembrar andamiaje de gobierno del repo`
  - `feat(F0-02): definir colecciones lots y movements`
  - `migration(F0-05): script de respaldo de pb_data`
- El cierre de sesión siempre incluye un commit que actualiza `STATE.md` y `SESSION_LOG.md`.

## Migraciones de PocketBase
- Todo cambio de esquema va como **migración versionada** dentro del repo (carpeta de migraciones de PocketBase), nunca a mano solo en el panel.
- Cada migración se prueba en local antes de aplicarse al servidor de planta.
- Motivo: PocketBase es pre-v1.0; sin esto, el esquema se desincroniza entre entornos.

## Estructura del repositorio (objetivo)
```
/
├── CLAUDE.md
├── README.md
├── .gitignore
├── docs/
│   ├── ARCHITECTURE.md
│   ├── ROADMAP.md
│   ├── STATE.md
│   ├── SESSION_LOG.md
│   ├── DECISIONS.md
│   ├── CONVENTIONS.md
│   ├── GLOSSARY.md
│   └── DATA_MODEL.md        (se crea en F0-02)
├── backend/                 (PocketBase: binario/config/migraciones — F0-03)
└── frontend/                (UI responsive — Fase 0/1)
```

## .gitignore (mínimo, desde el inicio)
Nunca versionar: `pb_data/`, binarios de PocketBase, archivos de entorno con secretos (`.env`), `node_modules/`, artefactos de build.

## Estilo y dominio
- Documentación y nombres del dominio en **español** (ver `GLOSSARY.md`).
- Documentos `docs/` cortos y específicos; `CLAUDE.md` < 200 líneas.
- Un cambio = una tarea = una rama = un propósito. Nada de cambios "de paso".
