@echo off
REM start.bat - Arranca PocketBase local para desarrollo/pruebas (doble click).
REM Equivalente a scripts\start.ps1 con parametros por defecto.
cd /d "%~dp0\.."
if not exist "pocketbase.exe" (
    echo pocketbase.exe no encontrado.
    echo Ejecuta primero: powershell -ExecutionPolicy Bypass -File scripts\download-pocketbase.ps1
    pause
    exit /b 1
)
echo Arrancando PocketBase en http://127.0.0.1:8085
echo Panel admin: http://localhost:8085/_/
echo.
pocketbase.exe --dir "%CD%\pb_data" --migrationsDir "%CD%\pb_migrations" --hooksDir "%CD%\pb_hooks" serve --http 127.0.0.1:8085
pause
