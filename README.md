# Plataforma WMS — BIMBO de Colombia · Planta BCOB

Sistema de gestión de almacén (WMS) **modular, auditable y bajo estándares internacionales**, para operación en red local (LAN) desde escritorio, tableta y móvil.

Aplicativo de almacenaje de materias primas.

## Inicio en el PC de planta

Para el uso diario no se necesita Git, Node ni permisos de administrador:

1. Crear el acceso directo con la función nativa de Windows siguiendo `CREAR_ACCESO_DIRECTO.txt`.
2. Después de cada arranque de Windows, hacer doble clic en **Iniciar WMS BCOB** en el escritorio.
3. El lanzador verifica componentes ya instalados, inicia PocketBase y Caddy en ventanas minimizadas visibles, actualiza la baliza cifrada una vez, comprueba la salud y abre el navegador.

El inicio diario está diseñado para endpoints corporativos con EDR/XDR: **no descarga ejecutables, no usa `ExecutionPolicy Bypass`, no ejecuta `Unblock-File`, no crea tareas programadas, no crea accesos directos por COM y no oculta procesos**. Si falta un componente, se detiene y muestra el archivo faltante.

La configuración inicial de tabletas/TV con IP dinámica está en `docs/CONFIGURAR_BALIZA_CIFRADA.md`. **No usar ni publicar un `ip.json` con la IP en texto claro.**

## Actualizar desde un ZIP sin Git ni administrador

Seguir `ACTUALIZAR_DESDE_ZIP.txt`. El ZIP se copia **sobre la carpeta instalada**, preservando `backend/pb_data`, `pocketbase.exe`, `caddy.exe` y la configuración privada. No debe quedar una carpeta `wms-main` anidada dentro de la instalación ni reutilizarse un acceso directo que apunte a otra copia.

Desde F8-11, `iniciar-servidor.bat` compara el asset de `backend/pb_public/index.html` con el que entrega el puerto 8086. Si detecta un Caddy del mismo usuario sirviendo una copia anterior, reinicia únicamente el gateway y abre la interfaz con un parámetro anticaché. El gateway local también envía `Cache-Control: no-store` para evitar que el navegador conserve una build reemplazada.

## Stack
- **Backend:** PocketBase (SQLite embebido, auth, REST + tiempo real, panel admin) en un servidor de la planta.
- **Frontend:** aplicación web responsive publicable 24/7 en GitHub Pages; la build local también puede seguir servida desde PocketBase.
- **Datos:** el perfil inicial mantiene PocketBase y `pb_data/` en el PC de
  planta; el perfil `cloud-sql` apunta la misma interfaz a una API autorizada
  sobre Azure SQL u otro SQL aprobado. El navegador nunca accede a SQL.

## Cómo trabajar en este proyecto (léelo antes de tocar nada)

Este proyecto se ejecuta **a lo largo de múltiples sesiones** de Claude Code. La regla suprema:

> **El chat y la auto-memoria del agente son desechables. El repositorio es la única fuente de verdad.**

Toda sesión **empieza** leyendo `docs/STATE.md` y **termina** actualizándolo. El protocolo completo está en `CLAUDE.md` y se cumple sin excepción.

## Mapa de documentación
| Archivo | Para qué |
|---|---|
| `CLAUDE.md` | Contrato de comportamiento + protocolo de sesión (lo lee Claude Code al inicio) |
| `docs/STATE.md` | **Dónde estamos ahora** — primera lectura de cada sesión |
| `docs/ROADMAP.md` | Fases y tareas con ID y Definición de Hecho |
| `docs/ARCHITECTURE.md` | Visión, módulos, modelo de datos, estándares |
| `docs/DEPLOYMENT.md` | Pages, Tailscale Funnel, tareas SYSTEM y diagnóstico de tabletas |
| `docs/CONFIGURAR_BALIZA_CIFRADA.md` | IP dinámica sin Git, sin admin y sin exponer la dirección en texto claro |
| `CREAR_ACCESO_DIRECTO.txt` | Acceso directo nativo de Windows sin automatización sospechosa |
| `ACTUALIZAR_DESDE_ZIP.txt` | Actualización de la instalación local sin Git ni permisos de administrador |
| `docs/MODALIDADES_DATOS.md` | Cambio local/cloud, exportación, conciliación, corte y reversión |
| `deployment/API_CONTRACT.md` | Contrato que deben compartir PocketBase local y la API cloud |
| `docs/SESSION_LOG.md` | Bitácora append-only de sesiones |
| `docs/DECISIONS.md` | Decisiones de arquitectura (ADR) |
| `docs/CONVENTIONS.md` | Git, ramas, commits, migraciones, estilo |
| `docs/GLOSSARY.md` | Términos del dominio |

## Estado actual
**Fase 6 — Hardening para producción** (Bloque 1 completo; Bloque 2 en curso). Las Fases 0–5 (cimientos, almacén, recepción/cuarentena, despacho FEFO, análisis/conteo, multiplanta) están completas. Ver `docs/STATE.md` para el detalle vivo y `docs/ROADMAP.md` para el plan por fases.

## Pruebas y CI
- **e2e backend:** `bash tests/e2e/run.sh` levanta un PocketBase 0.22 efímero, migra, siembra y valida los invariantes de negocio (segregación de funciones, ledger inmutable+blindado, FEFO, integridad de salidas, alertas, layout, usuarios).
- **Gate frontend:** `cd frontend && npx tsc -b && npm run build && npm run lint`.
- **Baliza cifrada:** `node frontend/scripts/test-encrypted-beacon.mjs` valida compatibilidad criptográfica y ausencia de IP privada incrustada.
- **Lanzador corporativo:** `tests/security/check-cortex-safe-launcher.ps1` impide reintroducir persistencia, bypass, descargas o procesos ocultos en el inicio diario.
- **CI:** `.github/workflows/ci.yml` corre frontend, backend e inspección de sintaxis Windows PowerShell 5.1 en cada push/PR.
