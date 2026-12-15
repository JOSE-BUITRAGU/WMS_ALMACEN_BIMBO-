# CLAUDE.md — Plataforma WMS · BIMBO Planta BCOB

> Este archivo es el **contrato de comportamiento** del proyecto. Claude Code lo lee al inicio de cada sesión y sobrevive a la compactación. Manténlo corto (< 200 líneas). Lo detallado vive en `docs/`.

## Regla suprema

**El chat y la auto-memoria son desechables. El repositorio es la única fuente de verdad.**
Si algo no está escrito en un archivo versionado de este repo, **no existe** para una sesión futura. Nunca asumas contexto de conversaciones anteriores: reconstrúyelo desde los documentos.

## Qué es este proyecto

Plataforma **WMS** (gestión de almacén) para la Planta BCOB de BIMBO de Colombia. Arquitectura **modular**: varios módulos interconectados por un **ledger de eventos inmutable**. Backend **PocketBase** (SQLite, auth, REST/tiempo real) servido en **LAN**, accesible por URL local desde escritorio, **tableta** (operación) y móvil. UI **responsive**.
Detalle completo en `docs/ARCHITECTURE.md`.

## Protocolo de INICIO de sesión (obligatorio, en orden)

1. `git pull` para sincronizar el repo.
2. Lee **`docs/STATE.md`** — fase activa, tarea en curso, bloqueos.
3. Lee la **última entrada** de `docs/SESSION_LOG.md`.
4. Lee la tarea activa en **`docs/ROADMAP.md`** y su *Definición de Hecho (DoD)*.
5. **Confirma con el humano** qué tarea se ejecuta hoy antes de codificar.
6. Crea/cámbiate a la rama de la tarea (ver `docs/CONVENTIONS.md`).

## Protocolo de CIERRE de sesión (obligatorio, sin excepción)

1. Actualiza **`docs/STATE.md`**: qué cambió, cuál es la siguiente tarea, bloqueos abiertos.
2. Añade una entrada a **`docs/SESSION_LOG.md`** (fecha, tarea, qué se hizo, decisiones, siguiente paso, hash de commit).
3. Si se tomó una decisión de diseño, regístrala como ADR en **`docs/DECISIONS.md`**.
4. Marca el avance de la tarea en **`docs/ROADMAP.md`**.
5. `git commit` (mensaje convencional con ID de tarea) y `git push`.

> Si una sesión termina sin completar estos 5 pasos, la siguiente sesión empieza por **cerrar correctamente la anterior** antes de hacer nada más.

## Reglas innegociables del proyecto

- **Nada de código hasta que la tarea esté en `ROADMAP.md` con su DoD.** Una tarea a la vez.
- **Auditoría inmutable**: el ledger de eventos (`movements`) es solo-creación; jamás se edita ni se borra.
- **Segregación de funciones**: respeta los roles (Operador, Calidad, Supervisor, Admin). Quien recibe no libera de cuarentena.
- **FEFO antes que FIFO** en toda lógica de salida/consumo.
- **Disciplina de migraciones**: todo cambio de esquema de PocketBase va versionado (PocketBase es pre-v1.0).
- **No metas secretos ni `pb_data/` en git.** Usa `.gitignore`.
- Idioma del dominio y de la documentación: **español** (ver `docs/GLOSSARY.md`).

## Mapa de documentos

- `docs/ARCHITECTURE.md` — visión, módulos, modelo de datos, estándares.
- `docs/ROADMAP.md` — fases → tareas con ID y Definición de Hecho.
- `docs/STATE.md` — **dónde estamos ahora mismo** (ancla de reanudación).
- `docs/SESSION_LOG.md` — bitácora append-only de sesiones.
- `docs/DECISIONS.md` — registro append-only de decisiones (ADR).
- `docs/CONVENTIONS.md` — git, ramas, commits, migraciones, estilo.
- `docs/GLOSSARY.md` — términos del dominio.
