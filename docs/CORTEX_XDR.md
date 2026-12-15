# Cortex XDR y el inicio diario del WMS

## Alerta observada

El 5 de agosto de 2026 Cortex XDR bloqueó `cmd.exe` al ejecutar el antiguo
`iniciar-servidor.bat` con la regla `staged_malware_activity.93`. El archivo no
contenía una carga maliciosa conocida, pero su cadena de comportamiento reunía
varias técnicas que también usan instaladores maliciosos:

- `ExecutionPolicy Bypass`;
- `Unblock-File` sobre scripts descargados;
- descarga y ejecución de binarios durante el arranque;
- creación de tareas programadas;
- creación de accesos directos mediante COM;
- procesos PowerShell ocultos.

Cortex evalúa la cadena de procesos y el comportamiento, no solamente que
`cmd.exe` sea un binario legítimo de Microsoft. Por eso no se debe crear una
exclusión para el BAT antiguo.

## Corrección

El flujo diario actual es conservador:

- usa únicamente `pocketbase.exe`, `caddy.exe`, `pb_data` y scripts previamente instalados;
- no descarga ni copia ejecutables;
- no cambia políticas de PowerShell;
- no elimina marcas de seguridad;
- no crea persistencia ni tareas programadas;
- no crea accesos directos automáticamente;
- mantiene PocketBase y Caddy visibles como ventanas minimizadas;
- publica la baliza cifrada una vez por arranque.

La creación del acceso directo se hace manualmente mediante **Enviar a >
Escritorio (crear acceso directo)**. Si la red cambia durante el día, se vuelve
a ejecutar el acceso directo para publicar la nueva IP cifrada.

## Qué hacer si Cortex vuelve a bloquearlo

1. No desactivar Cortex y no crear una exclusión local.
2. Tomar una captura del aviso completo.
3. Abrir la vista de causalidad y revisar cuál proceso o acción concreta fue bloqueada.
4. Comparar el hash y el contenido del archivo con la versión de `main`.
5. Confirmar que se usa el lanzador nuevo y no una copia antigua en OneDrive.

La ruta del aviso permite identificar copias desactualizadas. Tras actualizar el
WMS, se debe eliminar o renombrar el BAT antiguo para evitar abrirlo por error.
