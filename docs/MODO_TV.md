# Modo TV / Pantalla de planta (F6-40)

Proyectar el **layout del WMS en un televisor** de la LAN, **en tiempo real** y
**sin un computador** conectado. El mapa se auto-actualiza solo (realtime de
PocketBase + polling de respaldo), así que la pantalla queda viva y desatendida.

## La URL kiosko

```
http://IP_DEL_SERVIDOR:8086/?tv=1
```

- Ejemplo BCOB: `http://10.104.140.187:8086/?tv=1` (la IP cambia con cada
  arranque del PC — por eso el kiosko debe usar el **lanzador** de abajo, no
  la IP directa)
- `?tv=1` arranca **directo en proyección**, a pantalla completa, **sin barra
  lateral ni navegación** y **bloqueada** (no se puede salir con Esc ni con un
  botón) — pensada para un TV desatendido.
- Los datos requieren una sesión iniciada; con el auto-login del kiosko (ver
  "Cuenta pantalla") la sesión se restaura sola aunque la IP/origen cambie a
  diario. Después conserva localmente la última proyección válida para resistir
  cortes de la base.

Para el televisor de BCOB también existe un lanzador fácil de escribir — y es
la URL que conviene fijar como página de inicio del kiosko, porque **no cambia
aunque DHCP le asigne otra IP al servidor cada día**:

```
https://htc480.github.io/wms/tv/
```

El lanzador consulta la **baliza de IP** que el PC de planta publica (tarea
`WMSPublicarIP`, ver `docs/DEPLOYMENT.md` §0quater) y redirige a
`http://<IP-del-día>:8086/?tv=1`. No transporta datos por GitHub: solo la IP
privada del servidor. El TV debe estar dentro de la red del almacén. Variantes:
`…/tv/?app=1` abre la app normal (tableta), `…/tv/?tv=1&tema=oscuro&cicloLente=20`
reenvía los parámetros al kiosko, y `…/tv/?ip=10.x.y.z` fuerza una IP a mano si
la baliza está caída. Si el stick queda encendido mientras el servidor cambia
de IP, basta apagar y encender el TV (el kiosko recarga el lanzador y
re-resuelve).

El puerto 8086 corresponde al gateway LAN filtrado (`scripts/start-lan.ps1`):
sirve la interfaz y reenvía la API a PocketBase en loopback. El panel `/_/` no
queda expuesto a la LAN.

> ⚠️ Una **memoria USB** enchufada al TV **NO sirve**: solo reproduce fotos/
> videos del reproductor del televisor, no una web viva. Lo que se usa es un
> **stick HDMI alimentado por USB** que corre un navegador (abajo).

## Cómo montarlo (de menor a mayor robustez)

1. **Smart TV con navegador** (Android TV; algunos webOS/Tizen): abre la URL
   kiosko en el navegador del TV. Cero hardware extra; navegadores de TV a veces
   limitados.
2. **Stick HDMI + navegador kiosko** *(recomendado)* — se alimenta del **USB del
   TV**:
   - **Amazon Fire TV Stick** o caja **Android TV** + app **"Fully Kiosk
     Browser"** (o similar): fija la URL kiosko como inicio, autoarranque y
     pantalla completa.
   - **Raspberry Pi** (Pi 4 con su fuente; Pi Zero 2 W desde el USB del TV) con
     **Chromium en modo kiosko** autoarrancado al encender. El clásico de
     cartelería digital, escondido detrás del TV (Ethernet o WiFi).

### Ajustes del kiosko
- Desactivar el *sleep*/protector de la pantalla y del stick.
- Pantalla completa + autolanzar la URL al encender.
- El stick/TV debe estar en la **misma LAN** que el servidor PocketBase y poder
  alcanzar su `IP:PUERTO`.
- **No hace falta HTTPS**: la proyección es solo-lectura. (El HTTPS solo se
  necesita para el escaneo por cámara, y el TV no escanea.)

## Cuenta "pantalla" y auto-login del kiosko (F7-13)

Los datos exigen una sesión iniciada. Desde F6-51 existe el **rol `pantalla`**,
estrictamente **solo-lectura** (un guard global del backend rechaza cualquier
escritura de ese rol — verificado por e2e).

**El problema que resuelve F7-13:** el token de sesión vive en el navegador
**por origen** (`http://IP:8086`). Como DHCP cambia la IP del servidor, el
origen es otro cada mañana y el token anterior no aplica → el TV quedaba
"permanentemente deslogueado" y sin datos, aunque el lanzador ya lo llevara a
la IP correcta.

**Configuración (una sola vez en el TV):**

1. Crear un usuario con **rol `pantalla`** desde la vista Usuarios (p. ej.
   `pantalla@bcob.local`).
2. Abrir en el navegador del TV/stick, **una vez**:

```
https://htc480.github.io/wms/tv/?usuario=pantalla@bcob.local&clave=LA_CLAVE
```

El lanzador guarda esas credenciales en **su propio origen (github.io), que sí
es estable**, las borra de la barra de direcciones y desde entonces las reenvía
en cada redirección. La página de inicio del kiosko sigue siendo la limpia:
`https://htc480.github.io/wms/tv/`.

3. La app, al recibir `?usuario=&clave=` **en modo TV**, inicia sesión sola,
   remonta el mapa con el token nuevo y limpia la clave de la URL. Si
   PocketBase aún está arrancando (PC y TV encienden a la vez), reintenta cada
   30 s hasta lograrlo.

**Reglas de seguridad del auto-login:**
- Solo funciona con `?tv=1` (nunca en la app normal de la tableta) y **solo
  acepta usuarios con rol `pantalla`**: si la cuenta tiene otro rol, la app
  rechaza la sesión y muestra el motivo en pantalla — nadie puede "colar"
  credenciales de admin/operador en una URL de kiosko.
- La clave viaja en la query de una URL LAN y queda guardada en el navegador
  del TV: es aceptable **solo** porque la cuenta pantalla no puede escribir
  nada ni leer más de lo que el televisor ya muestra a toda la planta.
- `…/tv/?olvidar=1` borra las credenciales guardadas del lanzador.

**Renovación:** mientras la página siga abierta, la app refresca el token cada
12 h. Si PocketBase está apagado cuando el token vence o el TV se recarga, la
pantalla mantiene la última proyección y muestra un aviso flotante; al volver
la base, se actualiza sola.

## Tiempo real (cómo funciona por dentro)

- El Mapa se **suscribe a realtime** de PocketBase sobre `lots`, `locations`,
  `cuartos`, `racks`, `layout_pois` y `product_types`. Ante cualquier cambio,
  **recarga el mapa con un pequeño debounce** (≈0,7 s para agrupar ráfagas).
- Como **red de seguridad**, además recarga por **polling cada 45 s** (por si la
  conexión realtime se cae). PocketBase reconecta el realtime automáticamente.
- Cada sincronización correcta guarda una copia local de solo lectura. Si la API
  o PocketBase se desconectan, el mapa, el panel de alérgenos y las alertas
  permanecen en pantalla con el último dato disponible; el aviso de desconexión
  flota por encima y nunca cambia el tamaño ni saca al TV del modo proyección.
- Las leyendas se muestran dentro del panel derecho. No reservan una franja bajo
  el plano, de modo que el layout conserva el mismo alto al cambiar de lente.
- Esto aplica a **cualquier** pantalla (tablet/escritorio), no solo el TV.

---

## TV sin red (export USB → MP4/PNG, F8-08)

Para el televisor **sin red ni HDMI**: Mapa → **"Exportar TV"** genera PNG por escena y un **MP4 en loop** para reproducir desde USB con repetición.

> **Gotcha del MP4 por HTTP:** el generador de video (WebCodecs) solo existe en **contexto seguro** (`https://` o `localhost`). Servida la app por `http://` en la LAN, Edge/Chrome lo ocultan aunque estén al día (el modal lo avisa). Es **política del navegador cliente** — el servidor no puede cambiarla. Salidas, de la más práctica a la más formal:
>
> 1. **Marcar el WMS como origen confiable en cada equipo (sin certificados, una sola vez):**
>    - Abrir `edge://flags/#unsafely-treat-insecure-origin-as-secure` (Chrome y tablets Android: `chrome://flags/#unsafely-treat-insecure-origin-as-secure`).
>    - Escribir la **URL exacta** del WMS (p. ej. `http://servidor:8086`; admite varias separadas por coma).
>    - Cambiar a **Enabled** y reiniciar el navegador.
>    - Esto habilita el **MP4** y también la **cámara de escaneo GS1** (mismo bloqueo de F6-34). Si TI administra los equipos, existe la versión por política corporativa: `OverrideSecurityRestrictionsOnInsecureOrigin` (Edge y Chrome, GPO/registro).
>    - **Gotcha de EDGE (verificado en planta):** en Chrome la flag funciona a la primera; en Edge puede "no aplicar" por dos causas: (1) **Edge no se reinicia de verdad** — el *Startup boost* lo deja vivo en segundo plano: mátalo desde el Administrador de tareas (todos los procesos Edge) o desactiva `edge://settings/system` → Aceleración de inicio; (2) hay versiones de Edge con esa flag rota → usar la **política por registro** (CMD como administrador): `reg add "HKLM\SOFTWARE\Policies\Microsoft\Edge\OverrideSecurityRestrictionsOnInsecureOrigin" /v 1 /t REG_SZ /d "http://servidor:8086" /f` y reiniciar Edge (verificar en `edge://policy`). **Diagnóstico:** F12 → Console → `window.isSecureContext` debe dar `true`.
> 2. **En el PC del servidor**, abrir `http://localhost:8086` y exportar el MP4 ahí (localhost cuenta como seguro).
> 3. Habilitar **HTTPS** (`scripts/start-https.ps1`, F6-34) — la vía formal si algún día llega el certificado corporativo.
>
> El **export PNG funciona desde cualquier equipo sin nada de esto**: el slideshow USB del televisor reproduce los PNG en bucle igual que un video (suele ser lo más compatible en TVs viejos).

## Carrusel de escenas legibles (F8-09)

La vista `?tv=1` ya no comprime todo el almacén y los paneles en una sola imagen. Rota, en este orden:

1. almacén principal con solo los racks;
2. layout físico 3D de R1–R7;
3. cada cuarto configurado: frío, conservación y cartones;
4. alérgenos y aditivos, en una o dos escenas compactas;
5. resumen operativo.

La barra superior ofrece anterior, pausa y siguiente. Cada escena dura **120 segundos** por defecto; al terminar la última, la presentación vuelve a la primera y sigue repitiéndose mientras esté abierta y no se pause. El intervalo se cambia en la URL con `cicloVista`, por ejemplo `?tv=1&cicloVista=30` (entre 8 y 180 segundos). Los controles existentes de POI, tamaño de texto y tema continúan disponibles.

### Paginación operativa y cuartos activos

El modo TV usa un solo temporizador: cada página de categorías, vencimientos, no-rotación, cuarentena y puntos de seguridad es una escena independiente del carrusel principal. Aunque existan varias páginas de vencimientos, todas permanecen en pantalla durante el valor completo de `cicloVista`.

Los cuartos guardados como borrador o inactivos no aparecen. Se incorporan automáticamente después de activarlos en el Editor de layout.

## Interfaz tipo PowerPoint (F8-10)

El modo TV muestra desde el primer segundo un marco de diapositiva, título, número, cinta inferior de escenas y barra de progreso. La cinta permite saltar directamente a cualquier escena visible. También funcionan `←`/`→`, `PageUp`/`PageDown`, `Home`/`End` y la barra espaciadora para pausar o reanudar.

El tiempo de cada diapositiva sigue controlado por `cicloVista`; al cambiar manualmente de escena, el contador vuelve a comenzar para que la diapositiva reciba su tiempo completo.

## Escena panorámica y alertas (F8-12)

La diapositiva **Almacén principal** no usa el marco 16:9 interno: expande la envolvente de R1–R7 hasta los bordes del cuerpo de la diapositiva. Los POI de seguridad se dibujan con la misma transformación; los POI que solo representan accesos a cuartos se omiten porque esos cuartos tienen sus propias escenas.

Los POI ya no consumen una diapositiva. El deck siempre presenta vencimientos, sin rotación, repaletización pendiente, cuarentena y bloqueos de calidad. Cuando una familia está en cero, la diapositiva confirma explícitamente **Sin alertas activas**.

Alérgenos y aditivos se agrupan en una o, como máximo, dos diapositivas compactas. Cada fila conserva código, clasificación, tipo, proveedor, unidad, estado físico, dosis, almacenamiento, vida útil, umbral de alerta, racks, stock, lotes, estados, vencimiento más próximo y notas disponibles.

## Layout 3D, referencia de espejo y títulos (F8-14)

La segunda diapositiva muestra R1–R7 en perspectiva desde el paso entre R4 y R5. El eje central señala **Norte**, **Sur** y el punto de vista para que el personal pueda relacionar la pantalla con su posición física. La geometría procede del levantamiento vigente, no de las filas/columnas antiguas de un backup. La escena tiene movimiento suave de entrada y cámara; si el sistema tiene activado “reducir movimiento”, se muestra estática por accesibilidad.

En la vista normal del Mapa, el selector **Plano / Vista 3D** abre el mismo modelo. Al pulsar un espacio se muestra su detalle y las operaciones habilitadas para el rol —ingresar, corregir, mover, bloquear, liberar, despachar o consumir— usando los flujos habituales del WMS. La preferencia de vista se conserva en ese navegador.

Un administrador puede pulsar **Editar títulos** desde la vista normal y cambiar `Almacén principal` o cualquier otro título del slideshow. Los valores se guardan globalmente y el modo TV los recibe en tiempo real; restablecer un campo vacío recupera el título predeterminado.
