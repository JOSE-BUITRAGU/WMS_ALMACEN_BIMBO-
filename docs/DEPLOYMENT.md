# DEPLOYMENT.md — Despliegue del WMS en la planta

> SO objetivo: **Windows Server / Windows 10/11** (ADR-008).
> Ruta recomendada para Pages: tareas de inicio bajo **SYSTEM**, con PocketBase
> y Caddy ligados a loopback. El modo de usuario queda para desarrollo y UAT.
> Puertos locales: **8085 TCP** (PocketBase) y **8086 TCP** (gateway).
> Para **UAT** (pruebas antes de producción) ir directamente a §1bis — un solo comando, sin Node, sin admin (ADR-010).

## 0. Topología

```
   ┌──────────────────────────────────────┐
   │  PC de planta (Windows)              │
   │                                      │
   │  pocketbase.exe                      │
   │   ├─ API REST + tiempo real          │  ── 127.0.0.1:8085
   │   ├─ Panel /_/                       │
   │   └─ Sirve pb_public/ (UI)           │
   │                                      │
   │  pb_data\  (SQLite + files)          │
   │  pb_migrations\                      │
   │  pb_hooks\                           │
   └──────────────────────────────────────┘
                 │
                 │ sólo loopback por defecto
                 │
    ┌────────────┼────────────┐
    ▼            ▼            ▼
  Tableta    Escritorio    Móvil
 (operación)(supervisión) (consulta)
```

El acceso LAN directo es un modo legado y exige arrancar con
`-BindHost 0.0.0.0` más una regla de firewall. Para Pages no se usa: los
clientes entran por Funnel y PocketBase permanece en loopback.

## 0ter. Acceso desde Internet: GitHub Pages + PocketBase local

Esta es la topología recomendada cuando no hay dominio corporativo ni Azure:

```text
Tableta / PC (cualquier red)
  ├─ UI estática HTTPS ──> https://htc480.github.io/wms/ (GitHub Pages)
  └─ API HTTPS ──────────> https://<pc-planta>.<tailnet>.ts.net (Tailscale Funnel)
                               │ túnel saliente cifrado
                               ▼
                         Caddy 127.0.0.1:8086
                         lista positiva de rutas WMS
                               ▼
                         PocketBase 127.0.0.1:8085
                         pb_data/ permanece en el PC
```

GitHub Pages aloja **solo HTML/CSS/JS**. No se suben `pb_data/`, SQLite,
adjuntos, respaldos, credenciales ni el panel técnico. El gateway devuelve
404 para `/_/`, superusuarios, administración de colecciones y rutas fuera
de la lista que consume WMS.

### Requisitos y límites

- GitHub Pages usa la URL fija `https://htc480.github.io/wms/`; no hace falta dominio propio.
- El repositorio `htc480/wms` es privado. Pages desde un repositorio privado requiere un plan de GitHub que lo incluya. Si la cuenta no lo tiene, **no volver público este repositorio completo**: crear un repo público de despliegue que reciba únicamente `frontend/dist`.
- Tailscale Funnel aporta un hostname estable `*.ts.net`, HTTPS y un túnel saliente (no requiere abrir 8085 en el router). Tiene límites de ancho de banda; la compañía debe aprobar el servicio y el plan aplicable.
- “24/7” requiere que el PC, PocketBase, Caddy y Tailscale estén encendidos. La UI de Pages seguirá disponible si el PC cae y mostrará “Base de datos no disponible”, pero no podrá consultar ni guardar en PocketBase.
- El acceso público a la API no reemplaza las reglas de PocketBase: usar contraseñas fuertes, desactivar usuarios retirados y mantener las API rules/hook de roles probados por la suite e2e.

### Configurar el PC empresarial

1. Hacer un respaldo comprobado de `backend\pb_data`.
2. Detener las tareas o servicios WMS anteriores para liberar 8085 y 8086.
3. Instalar Tailscale para Windows, iniciar sesión con una cuenta empresarial
   autorizada y habilitar MagicDNS/HTTPS/Funnel cuando lo solicite la consola.
4. Desde `backend\`, abrir PowerShell como Administrador y registrar el stack:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-public-stack-system.ps1
```

El instalador descarga Caddy 2.11.3 desde su release oficial, verifica
SHA-512, registra las tareas `WMSPocketBase` y `WMSPublicGateway` bajo
SYSTEM, y prueba que las rutas administrativas estén cerradas.

El origen CORS predeterminado es `https://htc480.github.io`. Si Pages se
publica desde otra cuenta, páselo de forma explícita y sin la ruta del repo:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-public-stack-system.ps1 `
  -AllowedOrigin 'https://<cuenta>.github.io'
```

Caddy elimina el CORS comodín que PocketBase emite por defecto y devuelve una
sola cabecera para ese origen exacto. Cualquier otro `Origin` recibe 403.

Antes de activar Funnel, cambie el superusuario y todos los usuarios UAT. El
script de activación prueba las credenciales demo documentadas y se detiene si
alguna continúa vigente.

5. En la misma consola elevada, habilitar la URL estable:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\enable-tailscale-funnel.ps1
```

`tailscale funnel --bg` conserva su configuración y la reanuda al reiniciar
Tailscale. Las dos tareas arrancan con Windows, sin login de usuario, y se
reinician al minuto si el proceso termina.

### Configurar GitHub Pages

1. En **Settings → Pages**, seleccionar **GitHub Actions** como fuente.
2. En **Settings → Secrets and variables → Actions → Variables**, crear:

```text
WMS_API_URL=https://<pc-planta>.<tailnet>.ts.net
WMS_BACKEND_MODE=local-pocketbase
```

La URL no es un secreto; nunca colocar allí credenciales. `POCKETBASE_URL` se
acepta sólo como alias heredado. El workflow `.github/workflows/pages.yml`
prueba y construye el frontend con base `/wms/`, audita que el artefacto no
cargue recursos externos y publica `frontend/dist`. Si la URL falta, usa HTTP
o la modalidad no es `local-pocketbase`/`cloud-sql`, falla antes de publicar.

Para pasar a SQL autorizado se cambian esas dos variables únicamente después
de completar la carga y conciliación descritas en `docs/MODALIDADES_DATOS.md`.

### Verificación desde una tableta fuera de la WiFi corporativa

1. Abrir `https://<pc-planta>.<tailnet>.ts.net/api/health`: debe responder 200.
2. Abrir `https://<pc-planta>.<tailnet>.ts.net/_/`: debe responder 404.
3. Probar `/api/collections/_superusers/auth-with-password`: debe responder 404.
4. Abrir `https://htc480.github.io/wms/`, iniciar sesión con un usuario operativo y consultar una vista.
5. Apagar PocketBase: en máximo 15 segundos debe aparecer el aviso global, incluso en el login.
6. Encender PocketBase: el aviso debe desaparecer solo en máximo 15 segundos o al pulsar **Reintentar**.

Después de publicar Pages, automatice las comprobaciones de HTTPS, salud,
CORS y rutas administrativas desde cualquier equipo con PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File ..\deployment\Test-GoLive.ps1 `
  -ApiUrl 'https://<pc-planta>.<tailnet>.ts.net' `
  -PagesUrl 'https://htc480.github.io/wms/'
```

El comando sólo termina correctamente cuando Pages entrega HTML, PocketBase
está online, el origen exacto está autorizado y las rutas sensibles devuelven
404.

## 0bis. Acceso desde tabletas por WiFi + HTTPS (para la cámara)

### URL local recomendada (interfaz + API en un solo origen)

No apuntar el navegador a `hostname:8085`: PocketBase permanece ligado a
`127.0.0.1` y rechaza esa conexión. El gateway LAN sirve la UI y reenvía
internamente solo las rutas WMS permitidas:

```powershell
cd backend
powershell -ExecutionPolicy Bypass -File .\scripts\install-lan-startup.ps1
```

La tarea de usuario sustituye el gateway público anterior, lo inicia y no
requiere administrador. Las direcciones quedan:

```text
WMS:      http://<hostname>:8086/
Modo TV:  http://<hostname>:8086/?tv=1
Lanzador: https://htc480.github.io/wms/tv/
```

PocketBase sigue en `127.0.0.1:8085`; `/_/`, superusuarios y administración de
colecciones devuelven 404 en el puerto 8086. Si la URL abre en el PC pero no en
la tableta/TV, pedir a TI una excepción inbound TCP 8086 y revisar aislamiento
de clientes WiFi.

### ¿Llegan las tabletas por WiFi?
PocketBase permanece en `127.0.0.1` y el gateway LAN escucha en `8086`. Para
que una tableta por Wi-Fi llegue al gateway hacen falta estas condiciones:

1. **Enrutamiento:** la tableta y el host deben estar en la misma red/subred o en redes enrutadas entre sí. Si el host tiene un **hostname** corporativo (lo usan otras apps), la tableta puede usar `http(s)://<hostname>:<puerto>` siempre que el **DNS corporativo sea resoluble desde el WiFi**.
2. **Sin aislamiento de clientes:** muchas redes WiFi corporativas/invitados activan *client/AP isolation* — los dispositivos solo ven el gateway/internet, **no entre sí**. Si la tableta está en una WiFi así, **no llegará al host aunque ambos tengan internet**. Pedir a TI que el WiFi permita tráfico cliente→host en el puerto del WMS, o poner las tabletas en el mismo segmento que el host.
3. **Firewall del host:** excepción inbound TCP del puerto (pedir a TI; ver §2.4).

> **Prueba rápida desde la tableta:** abrir `http://<hostname>:8086/api/health`. Debe responder `{"code":200,...}`. Si da *timeout* → es firewall del host o aislamiento del WiFi (no es la app).

### Por qué hace falta HTTPS (la cámara)
El escaneo de QR **por cámara** (tabletas sin lector USB) usa `getUserMedia`, que el navegador **solo** permite en **contexto seguro**: HTTPS o `localhost`. `http://<hostname>:8085` **no** es seguro → la cámara queda **bloqueada**. (El **lector USB-HID sí** funciona por HTTP.) Para escanear con la cámara en tableta hay que servir por **HTTPS con un certificado en el que la tableta confíe**.

### Cómo: proxy inverso HTTPS (Caddy, sin admin)
`scripts/start-https.ps1` pone **Caddy** (un binario, proceso de usuario) delante de PocketBase: termina TLS en `https://<hostname>:8443` y reenvía a `127.0.0.1:8085`. El frontend usa `window.location.origin`, así que funciona **sin cambios de código**.

```powershell
# Con cert de la CA corporativa (RECOMENDADO: tabletas gestionadas ya confían en esa CA → sin advertencias)
powershell -ExecutionPolicy Bypass -File .\scripts\start-https.ps1 `
  -Hostname <hostname> -CertFile C:\certs\wms.crt -KeyFile C:\certs\wms.key

# Sin TI: CA interna de Caddy (hay que instalar su raíz en cada tableta)
powershell -ExecutionPolicy Bypass -File .\scripts\start-https.ps1 -Hostname <hostname>
```

- **Certificado (clave para la cámara):** la tableta debe **confiar** en el cert, si no Chrome lo marca inválido y **bloquea la cámara**.
  - *Recomendado:* pedir a TI un cert TLS para `<hostname>` de su **CA interna** (las tabletas corporativas ya la tienen instalada → cero advertencias).
  - *Alternativa:* `tls internal` (CA local de Caddy) + **instalar su raíz** (`%USERPROFILE%\AppData\Roaming\Caddy\pki\authorities\local\root.crt`) como CA de confianza en cada tableta (idealmente por MDM).
- **Firewall:** pedir a TI inbound TCP **8443** (se puede dejar 8085 cerrado a la red y exponer solo 8443).
- **Las tabletas usan:** `https://<hostname>:8443`.
- *Let's Encrypt no aplica* para un hostname interno (no es públicamente resoluble ni accesible por inbound 80/443).

## 0quater. La IP cambia cada día (DHCP): URL estable sin admin ni túneles

**Problema real de planta:** el PC que hospeda el WMS se apaga todos los días;
al encenderlo, DHCP puede asignarle **otra IP**. El TV y la tableta que tenían
guardada `http://<IP-vieja>:8086` dejan de llegar, y **no resuelven el
hostname** del PC (el DNS corporativo no lo publica hacia el WiFi y los
navegadores de Android/TV no hacen mDNS/LLMNR). No hay admin en el PC y TI
bloquea túneles (Tailscale/ngrok), así que ni IP fija local ni Funnel aplican.

Tres capas complementarias, de la más definitiva a la más autónoma:

### a) Pedir a TI una reserva DHCP (definitivo, sin tocar el PC)

Una reserva por MAC hace que el router entregue **siempre la misma IP** al PC.
No requiere admin del PC (es un cambio en el servidor DHCP) y además estabiliza
el **origen** del navegador: las sesiones guardadas en tableta/TV dejan de
perderse. Texto sugerido:

> *"Solicitar reserva DHCP permanente para el PC `<hostname>` (MAC
> `XX-XX-XX-XX-XX-XX`, ver `ipconfig /all` → Dirección física) en la subred del
> almacén. Justificación: aplicación interna WMS BCOB; los clientes (tableta y
> pantalla de planta) acceden por IP y hoy se pierde el acceso en cada
> reinicio."*

Mientras TI responde, las capas b) y c) resuelven el día a día.

### b) Baliza de IP + lanzador de Pages (sin TI, sin admin, sin túneles)

El PC **publica su IP actual** hacia afuera (HTTPS saliente, lo único que ya
funciona seguro) y el **lanzador estable** `https://htc480.github.io/wms/tv/`
la consulta y redirige. Nadie vuelve a teclear una IP:

```text
PC de planta ──(tarea de usuario, cada 5 min)──> baliza pública ip.json
                                                     │
TV / tableta ──> https://htc480.github.io/wms/tv/ ───┘ (lee la baliza)
                        └── redirige a http://<IP-del-día>:8086/?tv=1
```

**Instalación (una vez):**

1. Crear el repositorio **público** `htc480/wms-ip` en GitHub (vacío, solo
   contendrá `ip.json` con la IP privada del día — un dato inocuo fuera de la
   LAN). Alternativa: un gist público (canal `gist` del config).
2. En el PC de planta:

```powershell
cd $env:USERPROFILE\wms\repo\backend
Copy-Item .\publish-ip.config.example.json .\publish-ip.config.json
notepad .\publish-ip.config.json     # habilitar el canal "repo" (habilitado: true)
powershell -ExecutionPolicy Bypass -File .\scripts\install-publish-ip-startup.ps1
```

   La tarea `WMSPublicarIP` corre al iniciar sesión y cada 5 min; solo publica
   cuando la IP cambia (y un refresco cada 12 h). Log en
   `backend\publish-ip.log`. Probar sin publicar: `.\scripts\publish-ip.ps1 -Test`.
   Si la GPO pregunta por scripts descargados, `iniciar-servidor.bat` ya les
   quita el Mark-of-the-Web (`Unblock-File`).
3. Los dispositivos guardan **URLs que no cambian nunca**:

```text
TV / kiosko:  https://htc480.github.io/wms/tv/            (redirige a ?tv=1)
Tableta:      https://htc480.github.io/wms/tv/?app=1      (abre la app normal)
Con opciones: https://htc480.github.io/wms/tv/?tv=1&tema=oscuro&cicloLente=20
```

   El lanzador reenvía sus parámetros a la app, valida que la baliza contenga
   una IP **privada** y reintenta solo si la baliza aún no se actualizó. Vía de
   escape manual: `.../tv/?ip=10.x.y.z` fuerza una IP sin tocar nada.

**Requisitos:** el PC necesita salida HTTPS a github.com y credenciales git que
puedan hacer push a `wms-ip` (las mismas con las que hace `git pull`; probar
`git push` una vez a mano). El TV/tableta necesitan alcanzar `github.io` y
`raw.githubusercontent.com` (ya lo hacen: el lanzador actual vive ahí).

**Límites conocidos:** cada cambio de IP cambia el **origen** del navegador,
así que la tableta pedirá login de nuevo ese día (el token vive por-origen); el
kiosko del TV no lo sufre si su *página de inicio* es el lanzador (al encender
el TV se re-resuelve la IP). Si el stick queda encendido mientras cambia la IP,
apagar/encender el TV (el kiosko recarga el lanzador). La capa c) o la reserva
DHCP eliminan también ese re-login.

### c) DuckDNS (opcional): la misma URL y el mismo origen todos los días

`publish-ip.ps1` también puede actualizar un dominio gratuito
`<nombre>.duckdns.org` para que apunte a la **IP privada** del PC. No es un
túnel: el tráfico nunca sale de la LAN; solo la resolución DNS es pública.

```text
Tableta / TV:  http://<nombre>.duckdns.org:8086/        (siempre igual)
```

Ventaja sobre b): el **origen es estable**, la sesión de la tableta sobrevive
al cambio de IP y no hace falta pasar por el lanzador. Requisito: que el DNS
que usan los dispositivos no filtre `duckdns.org` ni bloquee respuestas con IP
privada (*rebind protection*). **Prueba rápida** antes de adoptarla: con el
canal activo, desde la tableta abrir `http://<nombre>.duckdns.org:8086/api/health`.
Si no responde pero `http://<IP>:8086/api/health` sí, el DNS corporativo lo
está filtrando → quedarse con la capa b).

Configuración: crear la cuenta en duckdns.org (dominio + token), habilitar el
canal `duckdns` en `publish-ip.config.json` y reinstalar/correr la tarea.

## 1. Requisitos del equipo (sin admin)

- **SO:** Windows 10/11 con cuenta de usuario propia (no se necesita admin local).
- **Hardware mínimo:** 4 GB RAM, 50 GB libres en el perfil del usuario. Recomendado para 12 meses de historial: 8 GB / 200 GB.
- **Red:** puerto **8085** TCP. Si el firewall del PC bloquea entrada en ese puerto, **pedir a TI corporativo** una excepción puntual (no se puede crear con `New-NetFirewallRule` sin admin). Puertos ≥1024 como 8085 no requieren admin para *escuchar*; el bloqueo solo viene del firewall.
- **Auto-login (recomendado):** el WMS arranca al iniciar sesión del usuario. Si nadie inicia sesión, el WMS no se levanta tras reinicio. Coordinar con TI para configurar auto-login en este PC, **o** dejar el PC con la sesión iniciada permanentemente.

## 1bis. UAT — Pruebas antes de producción (sin Node ni admin) — ADR-010

Pensado para el ciclo previo a producción. La carpeta `backend/pb_public/` ya viene con el frontend **compilado** en el repo, así que no hace falta `npm` ni `node` en el PC de planta.

### Atajo de un clic (sin consola)

Para quien no quiere abrir PowerShell: en la **raíz del repo** hay **`iniciar-servidor.bat`**. Con **doble clic** hace exactamente lo de §1bis (descarga PocketBase si falta, migra, crea usuarios, arranca el server en segundo plano y siembra el dominio) y abre la app en el navegador. Es idempotente; reenvía parámetros al bootstrap (p. ej. arrastrar/ejecutar con `-Reset` para empezar de cero).

### Pasos (3 comandos)

```powershell
# 1. Obtener el repo (git o ZIP) y entrar a backend\
cd $env:USERPROFILE\wms\repo\backend

# 2. Levantar el UAT completo (descarga PocketBase, migra, siembra,
#    crea usuarios demo, arranca el server). Una sola invocacion.
powershell -ExecutionPolicy Bypass -File .\scripts\bootstrap-uat.ps1
```

Al terminar imprime las URLs y credenciales:

```
  UI:           http://localhost:8085
  Panel admin:  http://localhost:8085/_/

  Superuser PB: superuser@bcob.local / Demo1234!
  Usuarios demo (contrasena: Demo1234!):
    operador     operador@bcob.local
    calidad      calidad@bcob.local
    supervisor   supervisor@bcob.local
    admin        admin@bcob.local
```

### Operaciones UAT

| Acción | Comando |
|---|---|
| Reiniciar tras cambios en el repo | `Stop-Process -Name pocketbase -Force; .\scripts\bootstrap-uat.ps1 -SkipDownload` |
| Empezar de cero (borra `pb_data`) | `.\scripts\bootstrap-uat.ps1 -Reset` |
| Ver logs en tiempo real | `Get-Content .\pb_data\uat.log -Wait -Tail 50` |
| Detener UAT | `Stop-Process -Name pocketbase -Force` |

### De UAT a producción

Cuando termine UAT y se vaya a producción:
1. `.\scripts\bootstrap-uat.ps1 -Reset` para limpiar los datos de prueba.
2. Borrar los 4 usuarios demo desde el panel admin (o crear los reales y desactivar los demo).
3. Cambiar contraseñas: superuser y todos los usuarios.
4. Seguir §2 para arranque automático con `install-startup-user.ps1`.

## 2. Instalación paso a paso (cuenta de usuario)

### 2.1 Carpeta base

```powershell
$root = Join-Path $env:USERPROFILE 'wms'
New-Item -ItemType Directory -Path $root -Force | Out-Null
git clone <repo-url> "$root\repo"
cd "$root\repo\backend"
```

> Si TI no permite `git`, copiar el ZIP del repo manualmente a `%USERPROFILE%\wms\repo`.

### 2.2 Descargar el binario

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\download-pocketbase.ps1
```

Esto descarga PocketBase `0.22.47`, verifica el SHA-256 oficial antes de extraerlo y deja `pocketbase.exe` en `backend\`. No se aceptan versiones sin un hash fijado y revisado en el script.

### 2.3 Primera ejecución (interactiva, en primer plano)

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
```

- Abre `http://localhost:8085/_/` en el navegador del PC.
- Crea el **superusuario** (admin de PocketBase). Esta cuenta solo se usa para administrar el servidor; **no** es un usuario operativo del WMS.
- Aplica las migraciones automáticamente al arrancar.
- Detener con `Ctrl+C`.

### 2.4 Verificar acceso desde la LAN

Sin tocar el firewall todavía:

```powershell
# En el PC anfitrión, por el gateway LAN:
curl http://localhost:8086/api/health
```

Desde otro equipo de la LAN:

```powershell
curl http://<IP-del-PC>:8086/api/health
```

Si el segundo falla con timeout, el firewall del PC está bloqueando entrada en 8086 → pedir a TI corporativo:

> *"Crear regla inbound TCP 8086 en el PC `<hostname>` para origen de la subred `<x.y.z.0/24>`. Justificación: aplicación interna WMS BCOB."*

### 2.5 Cargar datos semilla (opcional en producción)

Sólo si quieres poblar los catálogos con los datos extraídos del prototipo (16 tipos, 12 proveedores, 75 materiales, 210 ubicaciones, 6 POIs). En producción quizá prefieras crear los registros reales desde el panel admin.

Con PocketBase corriendo:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\seed-domain.ps1 `
  -Url http://localhost:8085 `
  -Admin <superuser@bcob.local> `
  -Password '<pwd>'
```

Idempotente: re-ejecutar no duplica. (Si en tu máquina de desarrollo tienes Node, también existe el equivalente `seed-domain.js`.)

### 2.6 Arranque automático al iniciar sesión

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-startup-user.ps1
```

Registra una **tarea programada de usuario** con trigger "Al iniciar sesión" — no requiere admin. Para arrancarla inmediatamente sin cerrar sesión:

```powershell
schtasks /Run /TN WMSPocketBase
```

Para verificar / desinstalar:

```powershell
schtasks /Query /TN WMSPocketBase /V /FO LIST
schtasks /Delete /TN WMSPocketBase /F
```

> **Limitación operativa importante:** si el usuario cierra sesión o reinicia el PC y nadie vuelve a iniciar sesión, PocketBase no arranca. Soluciones:
> 1. Configurar auto-login del usuario (lo más simple si TI lo permite).
> 2. Dejar la sesión iniciada de forma permanente (`rundll32 user32.dll,LockWorkStation` bloquea pero mantiene la sesión).
> 3. Pedirle a TI registrar la tarea como del sistema (sí requiere admin).

## 3. Operación diaria

| Tarea | Comando |
|---|---|
| Arrancar ahora mismo | `schtasks /Run /TN WMSPocketBase` o `.\scripts\start.ps1` |
| Detener | `Stop-Process -Name pocketbase -Force` |
| Reiniciar (tras migraciones nuevas) | `Stop-Process -Name pocketbase -Force; schtasks /Run /TN WMSPocketBase` |
| Ver logs (stdout en consola activa) | Mantener `start.ps1` en primer plano, o redirigir a archivo |
| Actualizar PocketBase | `Stop-Process -Name pocketbase -Force`, `.\scripts\download-pocketbase.ps1 -Version X.Y.Z`, arrancar de nuevo |

## 4. Despliegue de la UI

`backend/pb_public/` **viene pre-buildeado en el repo** (ADR-010). Cada vez que se hace `git pull` el frontend queda actualizado sin pasos extra; PocketBase lo sirve directamente bajo `/`.

Para regenerar la build (solo en máquinas de desarrollo con Node):

```powershell
cd $env:USERPROFILE\wms\repo\frontend
npm ci
npm run build
$pub = "$env:USERPROFILE\wms\repo\backend\pb_public"
Remove-Item -Recurse -Force "$pub\*" -ErrorAction SilentlyContinue
Copy-Item -Recurse dist\* $pub
git add ..\backend\pb_public; git commit -m "build: refresh pb_public"
```

En el PC de planta basta con:

```powershell
cd $env:USERPROFILE\wms\repo
git pull
Stop-Process -Name pocketbase -Force -ErrorAction SilentlyContinue
schtasks /Run /TN WMSPocketBase
```

## 5. Respaldo

Política recomendada:

- **Frecuencia:** diaria, 03:00 (modo `user`).
- **Destino:** carpeta del usuario en NAS corporativo (`\\<NAS>\<usuario>\wms-backups\`) o un disco local/USB si TI no aprueba NAS. La cuenta del usuario debe tener permisos de escritura ahí.
- **Retención:** 30 días.

Registrar con `schtasks` (sin admin):

```powershell
schtasks /Create /TN "WMSBackup" /SC DAILY /ST 03:00 /TR `
  "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$env:USERPROFILE\wms\repo\backend\scripts\backup.ps1`" -Dest `"<ruta-destino>`""
```

`backup.ps1` corre por defecto en modo `user`: termina el proceso `pocketbase.exe` del usuario actual (solo el que vive en este `backend\`), copia `pb_data\` con timestamp y lo reinicia. Para validar la restauración, usar `.\scripts\restore.ps1 -Source <snapshot>`.

## 6. Solución de problemas

| Síntoma | Causa probable | Acción |
|---|---|---|
| `start.ps1` falla con "port already in use" | Otra instancia de PB ya corre | `Get-NetTCPConnection -LocalPort 8085`, identificar PID, `Stop-Process -Id <pid>` |
| Otros equipos no acceden | Firewall del PC bloqueando 8085 | Pedir a TI excepción inbound (§2.4) |
| 401 en todas las peticiones | Tokens expirados / contraseña incorrecta | Reset desde `http://localhost:8085/_/` |
| Tras reinicio el WMS no arranca | Nadie inició sesión todavía | Iniciar sesión del usuario o activar auto-login |
| El TV/tableta no llegan tras encender el PC (IP nueva) | DHCP asignó otra IP y los clientes guardaron la vieja | Usar las URLs estables de §0quater (lanzador `…/wms/tv/` o DuckDNS); verificar la tarea `WMSPublicarIP` y `backend\publish-ip.log` |
| El lanzador `…/wms/tv/` se queda "Reintentando…" | La baliza no se actualizó (tarea caída, sin internet saliente, push sin credenciales) | `schtasks /Run /TN WMSPublicarIP`; revisar `publish-ip.log`; vía de escape: `…/wms/tv/?ip=<IP-actual>` |
| `schtasks /Create` falla con acceso denegado | Intentando crear tarea de sistema | `install-startup-user.ps1` ya usa la modalidad de usuario; verificar que no se modificó el XML |
| El respaldo deja la BD detenida | El restart del proceso falló | `schtasks /Run /TN WMSPocketBase` |

## 7. Modo "servicio Windows" (sólo si se obtienen privilegios de administrador)

ADR-008 contemplaba esta ruta. Se conserva el script `install-service.ps1` (usa NSSM) y el modo `service` de `backup.ps1` para esta variante. Esta ruta sólo es relevante si TI corporativo concede acceso administrativo al PC.
