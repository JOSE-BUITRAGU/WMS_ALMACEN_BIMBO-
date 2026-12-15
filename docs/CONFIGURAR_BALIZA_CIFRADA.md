# Baliza cifrada del WMS sin Git ni permisos de administrador

Esta modalidad resuelve el cambio diario de IP del PC de planta sin publicar la dirección en texto claro. El PC cifra `IP + puerto + fecha` y actualiza `ip.enc.json` mediante la API HTTPS de GitHub. El repositorio público solo ve un bloque cifrado autenticado.

## Seguridad

- Cifrado: AES-256-CBC con IV aleatorio.
- Integridad y autenticidad: HMAC-SHA-256 antes de descifrar.
- Claves separadas derivadas con SHA-256 desde una clave aleatoria de 256 bits.
- La IP no aparece en el archivo público, commits, mensajes ni logs.
- El token fine-grained queda únicamente en `backend/publish-ip.config.json`.
- La clave del dispositivo viaja después de `#` en la URL; el fragmento no se envía al servidor de GitHub Pages. El lanzador la guarda localmente y limpia la barra de direcciones.

Esta baliza evita revelar la IP, pero no reemplaza el control de acceso del WMS ni autoriza el uso de servicios externos. El token debe limitarse al repositorio `htc480/wms-ip` con `Contents: Read and write` y sin permisos adicionales.

## Antes de extraer el ZIP en un PC corporativo

Para evitar que Windows marque cada script como descargado de Internet:

1. Haz clic derecho sobre el ZIP descargado.
2. Abre **Propiedades**.
3. Marca **Desbloquear**, si aparece.
4. Pulsa **Aplicar** y después extrae el ZIP.

Esto se hace manualmente con la interfaz de Windows. El WMS no ejecuta `Unblock-File` ni cambia la política de PowerShell.

## Primera configuración

1. Confirmar que existe el repositorio público y vacío `htc480/wms-ip`. Nunca subir allí un `ip.json` en texto claro. El script puede crear automáticamente el primer commit cifrado aunque el repositorio esté vacío.
2. Crear un Personal Access Token fine-grained:
   - acceso solo a `htc480/wms-ip`;
   - permiso `Contents: Read and write`;
   - expiración corta o la exigida por la política interna.
3. En el PC de planta, desde `backend`:

   ```powershell
   powershell.exe -NoLogo -NoProfile -File .\scripts\configure-encrypted-ip.ps1
   ```

4. Pegar el token cuando lo solicite. El script genera la clave, escribe la configuración local, crea el primer commit cifrado si hace falta y genera:

   ```text
   backend\enlace-tv-privado.txt
   ```

5. Abrir el enlace de ese archivo una sola vez en cada TV o tableta autorizada. No compartirlo públicamente: contiene la clave después de `#clave=`.
6. Crear el acceso directo mediante las instrucciones de `CREAR_ACCESO_DIRECTO.txt`.

## Uso diario en un equipo con Cortex XDR

Después de iniciar sesión en Windows, hacer doble clic en **Iniciar WMS BCOB**. El lanzador:

1. comprueba que `pocketbase.exe`, `caddy.exe`, `pb_data` y la interfaz ya existan;
2. aplica migraciones locales sin descargar componentes;
3. inicia PocketBase en `127.0.0.1:8085` en una ventana minimizada visible;
4. inicia el gateway LAN en `0.0.0.0:8086` en una ventana minimizada visible;
5. publica la IP cifrada una sola vez;
6. verifica `/api/health` y abre `http://127.0.0.1:8086/`.

El inicio diario no crea tareas programadas ni procesos ocultos. Normalmente la IP cambia durante el arranque del PC, por lo que una publicación por inicio es suficiente. Si la conexión de red cambia durante el día, vuelve a abrir el acceso directo.

## Componentes requeridos

El inicio diario no descarga ejecutables. Antes de usarlo deben existir:

```text
backend\pocketbase.exe
backend\caddy.exe
backend\pb_data\data.db
backend\pb_public\index.html
```

Si falta uno, el lanzador se detiene y muestra exactamente cuál falta. Copia los binarios y `pb_data` desde la instalación anterior validada o desde un paquete preparado y revisado antes de llevarlo al endpoint corporativo.

## Rotación de claves

Solo rotar la clave si se perdió un dispositivo o se sospecha exposición:

```powershell
powershell.exe -NoLogo -NoProfile -File .\scripts\configure-encrypted-ip.ps1 -RotarClave
```

Después hay que volver a abrir el nuevo enlace privado en cada dispositivo. Para borrar la clave guardada de un dispositivo:

```text
https://htc480.github.io/wms/tv/?olvidarClave=1
```

## Diagnóstico

```powershell
powershell.exe -NoLogo -NoProfile -File .\scripts\publish-ip.ps1 -Test
powershell.exe -NoLogo -NoProfile -File .\scripts\publish-ip.ps1 -Force
Get-Content .\publish-ip.log -Tail 30
```

`-Test` muestra la IP únicamente en la consola local y no publica datos.

## Tareas programadas

`install-publish-ip-startup.ps1` queda disponible para entornos no administrados que autoricen explícitamente esa persistencia. No forma parte del flujo diario recomendado en endpoints corporativos con EDR/XDR.
