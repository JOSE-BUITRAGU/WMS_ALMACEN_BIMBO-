@echo off
REM ============================================================================
REM  iniciar-servidor.bat - Inicio diario conservador para equipos con EDR/XDR
REM ----------------------------------------------------------------------------
REM  Este archivo NO descarga ejecutables, NO cambia ExecutionPolicy, NO quita
REM  marcas de seguridad, NO crea tareas programadas, NO crea accesos directos
REM  y NO inicia procesos ocultos. Solo utiliza componentes ya instalados.
REM ============================================================================

setlocal EnableExtensions EnableDelayedExpansion
title WMS BCOB - Inicio diario
cd /d "%~dp0"

set "BACKEND=%~dp0backend"
set "PB=%BACKEND%\pocketbase.exe"
set "CADDY=%BACKEND%\caddy.exe"
set "DATA=%BACKEND%\pb_data"
set "MIGRATIONS=%BACKEND%\pb_migrations"
set "HOOKS=%BACKEND%\pb_hooks"
set "WEBROOT=%BACKEND%\pb_public"
set "CADDYFILE=%BACKEND%\Caddyfile.daily"
set "CADDYLOG=%BACKEND%\caddy-start.log"
set "BEACON=%BACKEND%\scripts\publish-ip.ps1"
set "BEACON_CONFIG=%BACKEND%\publish-ip.config.json"

color 1F
cls
echo ============================================================
echo                  WMS BCOB
echo               INICIO DIARIO SEGURO
echo ============================================================
echo.

if not exist "%PB%" goto :missing_pocketbase
if not exist "%CADDY%" goto :missing_caddy
if not exist "%DATA%\data.db" goto :missing_database
if not exist "%WEBROOT%\index.html" goto :missing_frontend
if not exist "%CADDYFILE%" goto :missing_caddyfile
where powershell.exe >nul 2>nul
if errorlevel 1 goto :no_powershell

echo [1/6] Verificando PocketBase...
powershell.exe -NoLogo -NoProfile -Command "try { $r=Invoke-RestMethod 'http://127.0.0.1:8085/api/health' -TimeoutSec 2; if($r.code -eq 200){exit 0}; exit 1 } catch { exit 1 }" >nul 2>nul
if errorlevel 1 (
    echo PocketBase esta detenido. Aplicando migraciones locales...
    "%PB%" --dir "%DATA%" --migrationsDir "%MIGRATIONS%" migrate up
    if errorlevel 1 goto :migration_failed
    echo Iniciando PocketBase en una ventana minimizada...
    start "WMS PocketBase" /min /D "%BACKEND%" "%PB%" --dir "%DATA%" --migrationsDir "%MIGRATIONS%" --hooksDir "%HOOKS%" serve --http 127.0.0.1:8085
) else (
    echo PocketBase ya esta funcionando. No se toca la base abierta.
)

powershell.exe -NoLogo -NoProfile -Command "$ok=$false; 1..30 | ForEach-Object { try { $r=Invoke-RestMethod 'http://127.0.0.1:8085/api/health' -TimeoutSec 2; if($r.code -eq 200){$ok=$true; break} } catch {}; Start-Sleep -Milliseconds 500 }; if(-not $ok){exit 1}" >nul 2>nul
if errorlevel 1 goto :pocketbase_failed

echo.
echo [2/6] Validando gateway LAN...
pushd "%BACKEND%"
"%CADDY%" validate --config "Caddyfile.daily" --adapter caddyfile
set "CADDY_VALIDATE_RC=!ERRORLEVEL!"
popd
if not "!CADDY_VALIDATE_RC!"=="0" goto :caddy_validation_failed

echo.
echo [3/6] Verificando gateway LAN y version de la interfaz...
set "START_GATEWAY=0"
set "PORT_PID="
powershell.exe -NoLogo -NoProfile -Command "try { $r=Invoke-RestMethod 'http://127.0.0.1:8086/api/health' -TimeoutSec 2; if($r.code -eq 200){exit 0}; exit 1 } catch { exit 1 }" >nul 2>nul
if errorlevel 1 (
    for /f "tokens=5" %%P in ('netstat -ano ^| findstr ":8086" ^| findstr "LISTENING"') do if not defined PORT_PID set "PORT_PID=%%P"
    if defined PORT_PID goto :port_occupied
    set "START_GATEWAY=1"
) else (
    REM F8-11: el puerto puede pertenecer a una copia anterior extraida en otra
    REM carpeta. Se compara el asset JS del index local con el que entrega 8086.
    powershell.exe -NoLogo -NoProfile -Command "$local=[IO.File]::ReadAllText('%WEBROOT%\index.html'); $m=[regex]::Match($local,'/assets/index-[A-Za-z0-9_-]+\.js'); if(-not $m.Success){exit 3}; try { $remote=[string](Invoke-RestMethod 'http://127.0.0.1:8086/' -TimeoutSec 3); if($remote.Contains($m.Value)){exit 0}; exit 2 } catch { exit 3 }" >nul 2>nul
    set "FRONTEND_RC=!ERRORLEVEL!"
    if "!FRONTEND_RC!"=="0" (
        echo Gateway ya esta funcionando y sirve esta copia del WMS.
    ) else (
        echo Se detecto un gateway activo que sirve una interfaz anterior.
        echo Reiniciando solo Caddy para usar backend\pb_public de esta carpeta...
        for /f "tokens=5" %%P in ('netstat -ano ^| findstr ":8086" ^| findstr "LISTENING"') do if not defined PORT_PID set "PORT_PID=%%P"
        if not defined PORT_PID goto :gateway_failed
        powershell.exe -NoLogo -NoProfile -Command "$p=Get-Process -Id !PORT_PID! -ErrorAction SilentlyContinue; if($null -ne $p -and $p.ProcessName -ieq 'caddy'){exit 0}; exit 1" >nul 2>nul
        if errorlevel 1 goto :port_occupied
        taskkill /PID !PORT_PID! /T /F >nul 2>nul
        if errorlevel 1 goto :old_gateway_stop_failed
        timeout /t 1 /nobreak >nul
        set "START_GATEWAY=1"
    )
)

if "!START_GATEWAY!"=="1" (
    echo Iniciando gateway en una ventana minimizada desde esta carpeta...
    if exist "%CADDYLOG%" del /q "%CADDYLOG%" >nul 2>nul
    start "WMS Gateway" /min /D "%BACKEND%" "%CADDY%" run --config "Caddyfile.daily" --adapter caddyfile 1>"%CADDYLOG%" 2>&1
)

powershell.exe -NoLogo -NoProfile -Command "$ok=$false; 1..30 | ForEach-Object { try { $r=Invoke-RestMethod 'http://127.0.0.1:8086/api/health' -TimeoutSec 2; if($r.code -eq 200){$ok=$true; break} } catch {}; Start-Sleep -Milliseconds 500 }; if(-not $ok){exit 1}" >nul 2>nul
if errorlevel 1 goto :gateway_failed

REM Confirmacion final: el gateway debe entregar el mismo asset que el paquete.
powershell.exe -NoLogo -NoProfile -Command "$local=[IO.File]::ReadAllText('%WEBROOT%\index.html'); $m=[regex]::Match($local,'/assets/index-[A-Za-z0-9_-]+\.js'); if(-not $m.Success){exit 1}; try { $remote=[string](Invoke-RestMethod 'http://127.0.0.1:8086/' -TimeoutSec 3); if($remote.Contains($m.Value)){exit 0}; exit 1 } catch { exit 1 }" >nul 2>nul
if errorlevel 1 goto :frontend_mismatch

echo.
echo [4/6] Actualizando la direccion cifrada una vez...
if exist "%BEACON_CONFIG%" (
    powershell.exe -NoLogo -NoProfile -File "%BEACON%" -Force
    if errorlevel 1 (
        echo [AVISO] El WMS esta funcionando, pero la baliza no se actualizo.
        echo         Ejecuta de nuevo este acceso si cambia la red.
        if exist "%BACKEND%\publish-ip.log" (
            echo Ultimas lineas del registro de la baliza:
            powershell.exe -NoLogo -NoProfile -Command "Get-Content -LiteralPath '%BACKEND%\publish-ip.log' -Tail 5" 2>nul
        )
    ) else (
        echo Baliza cifrada actualizada.
    )
) else (
    echo [AVISO] La baliza cifrada no esta configurada.
    echo         El WMS local puede usarse normalmente.
)

echo.
echo [5/6] Comprobando el acceso local...
powershell.exe -NoLogo -NoProfile -Command "try { $r=Invoke-RestMethod 'http://127.0.0.1:8086/api/health' -TimeoutSec 3; if($r.code -eq 200){exit 0}; exit 1 } catch { exit 1 }" >nul 2>nul
if errorlevel 1 goto :gateway_failed

echo.
echo [6/6] Abriendo el WMS...
set "CACHE_BUST=%RANDOM%%RANDOM%"
start "" "http://127.0.0.1:8086/?v=!CACHE_BUST!"

color 2F
echo.
echo ============================================================
echo                    WMS LISTO
echo ============================================================
echo.
echo PocketBase y el gateway quedaron en ventanas minimizadas.
echo Para detener el WMS, cierra esas dos ventanas o reinicia el PC.
echo Si la IP cambia durante el dia, vuelve a abrir este acceso.
echo.
timeout /t 8 /nobreak >nul
exit /b 0

:no_powershell
set "ERROR_TEXT=PowerShell no esta disponible en este equipo."
goto :fatal
:missing_pocketbase
set "ERROR_TEXT=Falta backend\pocketbase.exe. El inicio diario no descarga programas."
goto :fatal
:missing_caddy
set "ERROR_TEXT=Falta backend\caddy.exe. El inicio diario no descarga programas."
goto :fatal
:missing_database
set "ERROR_TEXT=Falta backend\pb_data\data.db. Copia la base de datos respaldada antes de iniciar."
goto :fatal
:missing_frontend
set "ERROR_TEXT=Falta backend\pb_public\index.html. Extrae de nuevo el paquete completo."
goto :fatal
:missing_caddyfile
set "ERROR_TEXT=Falta backend\Caddyfile.daily. Extrae de nuevo el paquete completo."
goto :fatal
:migration_failed
set "ERROR_TEXT=No se pudieron aplicar las migraciones locales."
goto :fatal
:pocketbase_failed
set "ERROR_TEXT=PocketBase no respondio en 127.0.0.1:8085."
goto :fatal
:caddy_validation_failed
set "ERROR_TEXT=La configuracion diaria de Caddy no es valida."
goto :fatal
:port_occupied
set "ERROR_TEXT=El puerto 8086 esta ocupado por el proceso PID !PORT_PID!, pero no es el gateway Caddy esperado de este WMS."
goto :fatal
:old_gateway_stop_failed
set "ERROR_TEXT=Hay otra copia del WMS activa en 8086 y Windows no permitio cerrar su gateway. Cierra la ventana minimizada WMS Gateway o reinicia el PC y vuelve a ejecutar ESTE archivo."
goto :fatal
:frontend_mismatch
set "ERROR_TEXT=El gateway responde, pero no sirve backend\pb_public de esta carpeta. Cierra WMS Gateway o reinicia el PC y ejecuta ESTE archivo desde la carpeta actualizada."
goto :fatal
:gateway_failed
set "ERROR_TEXT=El gateway no respondio en 127.0.0.1:8086."
goto :fatal

:fatal
color 4F
echo.
echo [ERROR] !ERROR_TEXT!
echo.
if defined PORT_PID (
    echo Proceso que ocupa 8086:
    tasklist /FI "PID eq !PORT_PID!"
    echo.
)
if exist "%CADDYLOG%" (
    echo Registro de inicio de Caddy:
    type "%CADDYLOG%"
    echo.
)
echo No se intento descargar, desbloquear ni instalar nada.
echo Toma una foto de esta ventana para revisar el problema.
echo.
pause
exit /b 1