# Destiny 2 Build Advisor (MVP)

MVP local para: **seleccionar actividad antes de entrar + ver build recomendada**.

Diseñado para ser seguro: **no lee memoria del juego, no se inyecta, no automatiza nada**. Solo selector manual y (opcional) datos oficiales de Bungie (solo lectura).

## Qué incluye

- Búsqueda rápida + selector de actividad y variante.
- Selector de **clase** (Titán / Cazador / Hechicero), **subclase** y prioridad (supervivencia, DPS, ad-clear, soporte). La clase y la subclase filtran las builds de la pestaña Recomendadas (las builds “Cualquiera”/“A elección” siguen apareciendo).
- Modificadores: chips curados (campeones, supervivencia, amenazas y sobrecargas) con **iconos**, agrupados por categoría con su etiqueta para que no queden todos amontonados. Si cargas el manifest de Bungie, los ~350 modificadores oficiales quedan disponibles en el desplegable **“Añadir modificador…”** con buscador; solo se añaden como chip los que tú elijas (los añadidos sin categoría conocida van al grupo “Otros”; nada de renderizar todos y llenar la UI).
- **Checklist accionable** por build (qué te falta, cobertura de campeones, alternativas del inventario).
- Botón **Me gusta / Guardada** al final de cada build (debajo del loadout) para guardar favoritos (localStorage), con contador. La pestaña **Guardadas** muestra tus builds marcadas.
- Pestañas **Recomendadas / Guardadas / Populares** (popularidad social en demo local; en real iría a backend).
- **Integración opcional con Bungie API (manifest, solo lectura)** para cargar modificadores reales/iconos del juego.
- **OAuth de Bungie (solo lectura)** para importar tu inventario real de armas y armaduras (todos los ítems únicos del baúl, inventarios y equipo de tus personajes). “Tu inventario” es un buscador con filtros (Todo / Armas / Exóticos / Armadura) donde ves el icono, nombre y rareza de cada ítem y marcas lo que quieres tener en cuenta para las builds. El filtro **Exóticos** muestra solo armas exóticas y armaduras exóticas; los materiales, consumibles, naves, fantasmas, etc. se excluyen al importar y al cargar el inventario guardado. Los filtros son **excluyentes**: un arma o armadura exótica aparece solo en “Exóticos”, no se duplica en “Armas” ni en “Armadura” (los contadores de Armas + Exóticos + Armadura suman el total de “Todo”). Los ítems relevantes para el catálogo de builds se seleccionan solos al importar; puedes desmarcar/marcar manualmente. Si no conectas, se usa el inventario de ejemplo.
- Modo compacto y **Copiar enlace**: copia una URL para compartir la build por DM (`?build=<id>&activity=<id>&variant=<variante>`). Al abrirla se muestra esa build como “Build compartida” con su actividad/variante, y puedes volver a tus recomendaciones.
- **Panel de admin para publicar builds (oculto para usuarios normales)**: solo aparece a quien tiene sesión OAuth activa con una cuenta de Bungie incluida en la allowlist del servidor. Desde ahí puedes crear builds propias (clase, subclase, enfoque, etiquetas, contadores de campeones, ítems clave/recomendados, loadout y “por qué funciona”), editarlas y borrarlas. Se guardan en el servidor (`.cache/builds.json`) y entran en Recomendadas, Guardadas, Populares y enlaces compartidos como cualquier otra build. El resto de visitantes nunca ve el botón **Admin** ni puede llamar a la API de admin (el servidor responde 401/403).

## Ejecutar

### Opción A (recomendada, habilita API de Bungie)
Requiere Node.js.

```powershell
git clone https://github.com/<tu-usuario>/destiny-build-overlay-mvp.git
cd destiny-build-overlay-mvp
node server.mjs
```

Abre **`https://127.0.0.1:8787/`**.

> La primera vez el navegador mostrará un aviso de certificado local (autofirmado). Entra en “Avanzado” → “Continuar a 127.0.0.1”. Es normal: el certificado se generó solo en tu equipo para poder usar HTTPS en localhost, que Bungie exige para OAuth.

- El repositorio **no incluye** `.cert/` ni `.cache/` (están en `.gitignore`). El servidor usa el certificado de `.cert/dev.pfx`; si no existe, genéralo y reinicia el servidor:

```powershell
powershell -ExecutionPolicy Bypass -File .\make-cert.ps1
```

- Si no hay certificado, el servidor arranca igualmente en HTTP (`http://127.0.0.1:8787/`) pero OAuth no funcionará.

### Opción B (solo estático, sin API)
Abre `index.html` directamente, o:

```powershell
python -m http.server 8080
```

> Nota: el manifest, el inventario real y OAuth necesitan el servidor local (`node server.mjs`) porque el navegador bloquea CORS y la API requiere `X-API-Key`. Sin servidor la app funciona con datos de ejemplo.

## Conectar la API de Bungie

1. Crea una aplicación en https://www.bungie.net/en/Application
   - **OAuth Client Type**: `Public`
   - **Redirect URL**: `https://127.0.0.1:8787/` (exacta, con HTTPS y barra final)
   - **Scope**: solo “Read your Destiny 2 information (Vault, Inventory, and Vendors)”
   - No necesitas Client Secret (los clientes Public no lo usan).
2. Copia la **API Key** y el **OAuth Client ID** de tu app.
3. Ejecuta `node server.mjs` y abre `https://127.0.0.1:8787/`.
4. Despliega “Datos del juego (Bungie API)”:
   - Pega la **API key** y pulsa **Cargar manifest** para traer modificadores reales (incluidos iconos) desde el manifest oficial.
   - Pega el **OAuth Client ID** y pulsa **Conectar con Bungie**.
5. Autoriza en bungie.net. Bungie te devolverá a `https://127.0.0.1:8787/` y la app importará tu inventario automáticamente. Si no lo hace, pulsa **Importar inventario**. Si Bungie devuelve un error de autorización, la app muestra el mensaje en “Estado OAuth” (ya no se queda en blanco).
   - El servidor responde a `/api/profile` con `{ ok, account: { displayName, membershipType, membershipId }, characters, ownedItems }`; el frontend normaliza `ownedItems` y `account` (antes leía `items`/`displayName` planos y por eso parecía que “no cargaba el inventario”).
   - Si la sesión caduca o Bungie rechaza el token (401), el estado muestra “Sesión caducada / Bungie revocó la autorización” y el botón de importar queda deshabilitado hasta volver a conectar.

Notas:

- La primera importación descarga `DestinyInventoryItemDefinition` del manifest en inglés y español (es grande) y guarda un índice reducido en `.cache/items-index-v2-<versión>.json` para las siguientes veces. El índice incluye nombre en español, nombre en inglés (para mapear el catálogo de builds), icono, tipo, rareza y clase.
- La API key y el Client ID se guardan en `localStorage` de tu navegador. El token de acceso se guarda solo en el servidor (`.cache/sessions.json`), nunca en `localStorage` ni en la interfaz. Cada visitante tiene su propia sesión identificada por una cookie `HttpOnly` (`d2_sid`, `SameSite=Lax` y `Secure` cuando va por HTTPS): dos personas conectadas a la vez no comparten inventario ni permisos.
- Los clientes Public de Bungie normalmente no reciben refresh token: la sesión dura ~1 hora. Cuando caduque, pulsa **Conectar con Bungie** otra vez (si Bungie sí entrega refresh token, el servidor renueva la sesión solo). **Desconectar**, o **Salir** desde el panel de admin, borra la sesión de ese visitante en el servidor y su cookie.
- Si tu perfil/inventario de Destiny 2 es privado, la app mostrará un aviso: actívalo en bungie.net (Cuenta → Privacidad) o en el juego (Ajustes → Privacidad).
- La importación es **solo lectura**: nunca equipa, mueve ni modifica nada.

## Publicar builds (panel de admin con allowlist de Bungie)

El panel de admin está **oculto para usuarios normales**: el botón **Admin** solo se muestra cuando hay una sesión OAuth activa cuya cuenta de Destiny 2 (`membershipId`) está en la allowlist del servidor. Sin sesión válida, con una cuenta fuera de la lista o con la sesión caducada, el botón no aparece y los endpoints `/api/admin/*` responden `401 reauth` o `403 forbidden`.

La allowlist se define en el servidor (nunca en el navegador):

- Variable de entorno `ADMIN_MEMBERSHIP_IDS` (ids numéricos separados por comas), y/o
- `.cache/admins.json` (array de `membershipId`). Ese archivo está en `.gitignore` y no se sube al repositorio: usa la variable de entorno o créalo en tu servidor tras conectar tu cuenta de Bungie.

Cómo usarlo:

1. Pulsa **Conectar con Bungie** (en “Datos del juego (Bungie API)” o en el propio modal de admin) y autoriza con tu cuenta de Bungie autorizada. Al volver, la barra superior muestra **Admin**.
2. Pulsa **Admin**. El servidor comprueba la cookie de sesión y la allowlist; si todo cuadra, se abre el formulario:
   - **Nombre** (obligatorio, mínimo 3 caracteres), **autor**, **clase** y **subclase**.
   - **Enfoque**, **actividades/etiquetas** y **campeones/contadores** (casillas).
   - **Equipo clave (requisitos)** y **equipo recomendado** del catálogo de builds. Un ítem marcado como requisito no se puede marcar también como recomendado; los requisitos alimentan la checklist y el aviso de “Te falta”.
   - **Loadout**: filas de slot + texto (Subclase, Exótico, Arma, Primaria, Especial, Energética, Pesada, Alternativa, Mods, Stats). Al menos una fila con texto.
   - **Por qué funciona**: una razón por línea (se muestran como puntos en la tarjeta).
3. Pulsa **Publicar build**. Aparece en la lista del panel y en las vistas públicas (Recomendadas / Guardadas / Populares); desde la lista puedes **Editar** o **Borrar** cada build.

Detalles y seguridad:

- Las builds publicadas se guardan en `.cache/builds.json` (se conservan al reiniciar el servidor) y reciben un id `admin_...`; se pueden compartir con **Copiar enlace** (`?build=admin_...&activity=...&variant=...`).
- Validación en cliente y servidor: nombre y loadout obligatorios, clase/subclase/contadores/etiquetas permitidos, listas sin duplicados y longitudes máximas.
- Endpoints: `GET /api/builds` (lectura pública) y, requiriendo cookie de sesión OAuth + `membershipId` en allowlist, `GET /api/admin/verify`, `POST /api/admin/builds`, `PUT /api/admin/builds/<id>` y `DELETE /api/admin/builds/<id>`. Las mutaciones rechazan peticiones con `Origin` de otro host o `Sec-Fetch-Site: cross-site`.
- No hay clave de admin en el navegador ni en `localStorage`: la sesión es la cookie `HttpOnly`. **Salir** (en el panel) cierra la sesión OAuth de ese visitante y vuelve a ocultar **Admin**.
- Si la sesión caduca mientras el panel está abierto (401) o la cuenta sale de la allowlist (403), el panel vuelve a la pantalla de acceso con el motivo, oculta **Admin** y ofrece **Conectar con Bungie** / **Reintentar**.
- La allowlist vacía con `ADMIN_BOOTSTRAP` activado (por defecto) registra como admin a la **primera** cuenta de Bungie que conecte. Para un servidor público, siembra antes tu `membershipId` (`.cache/admins.json` o `ADMIN_MEMBERSHIP_IDS`) y arranca con `ADMIN_BOOTSTRAP=0` para que nadie pueda “reclamar” el panel.
- El servidor bloquea el acceso estático a `.cache/` y `.cert/` (incluidas `sessions.json`, `admins.json`, `builds.json`).
- Sin servidor (abriendo `index.html` directamente) no hay OAuth ni API de admin: **Admin** nunca aparece y la app sigue funcionando con las builds de ejemplo.

## Levantar la app en un servidor (hosting)

El diseño ya soporta varios visitantes con sesiones OAuth independientes por cookie. Para publicarla:

1. **Bungie**: en tu app de https://www.bungie.net/en/Application añade la Redirect URL pública (p. ej. `https://tu-dominio/`, HTTPS y barra final). El cliente puede seguir siendo `Public` (sin Client Secret).
2. **HTTPS**: pon el servidor detrás de un proxy inverso con TLS (Caddy, Nginx, Traefik…) que envíe `X-Forwarded-Proto: https` y `X-Forwarded-Host: tu-dominio`; el proceso Node puede seguir escuchando en HTTP/HTTPS local. `Secure` en la cookie se activa solo cuando la petición llega como HTTPS.
3. **Variables de entorno del servidor**:

   | Variable | Uso |
   | --- | --- |
   | `BUNGIE_CLIENT_ID` + `BUNGIE_API_KEY` | Credenciales OAuth/API de tu app; al estar ambas, el modo servidor se activa y el navegador no necesita pegar Client ID ni API key. |
   | `OAUTH_REDIRECT_URI` | Redirect URL exacta registrada en Bungie (p. ej. `https://tu-dominio/`). Si se omite, se deriva del host/proto de la petición. |
   | `ADMIN_MEMBERSHIP_IDS` | Allowlist de `membershipId` de Bungie (separados por comas). |
   | `ADMIN_BOOTSTRAP=0` | Desactiva el auto-registro de la primera cuenta; úsalo en público. |
   | `PORT` / `HOST` | Puerto y bind del servidor (por defecto `8787` / `127.0.0.1`). |
   | `D2_CACHE_DIR` | Carpeta de datos persistentes (por defecto `.cache`): sesiones, builds, allowlist local e índice del manifest. |

   Ejemplo (Linux/macOS): `BUNGIE_CLIENT_ID=... BUNGIE_API_KEY=... OAUTH_REDIRECT_URI=https://tu-dominio/ ADMIN_MEMBERSHIP_IDS=4611686018400000001 ADMIN_BOOTSTRAP=0 node server.mjs` (sustituye el id de ejemplo por tu `membershipId`).
4. **Persistencia y una sola instancia**: sesiones, builds y allowlist viven en disco (`D2_CACHE_DIR`). Monta un volumen persistente y no escales horizontalmente sin mover sesiones a un almacén compartido.
5. **Antes de abrir al público**: conecta tu cuenta una vez desde tu copia o pon tu `membershipId` en `ADMIN_MEMBERSHIP_IDS`, confirma que `ADMIN_BOOTSTRAP=0` y que `.cache/` no se sirve estáticamente.
6. En hosting, el modo servidor usa `BUNGIE_API_KEY` también para `/api/manifest/modifiers` y como respaldo del proxy `/Platform/*`.

> Nota: `HOST=127.0.0.1` es lo recomendado detrás del proxy; si expones Node directamente, usa `HOST=0.0.0.0` solo con TLS terminado por el proxy o con el certificado local y un firewall delante. Las cabeceras `X-Forwarded-*` se confían tal cual, así que el proxy debe sobrescribirlas (no reenviar las del cliente).

## Qué es real y qué sigue siendo demo

- **Real (Bungie API):** modificadores e iconos desde el manifest; tu inventario de armas y armaduras importado (todos los ítems únicos con su icono oficial, nombre localizado, tipo, rareza, clase, “En uso” y cantidad). Solo se incluyen ítems de tipo arma (3) y armadura (2); materiales, consumibles, naves, fantasmas y similares se descartan en `/api/profile` y también en el cliente (limpiando inventarios antiguos guardados en `localStorage`). La lista se guarda en `localStorage` para no pedir el perfil a Bungie en cada carga; el botón **Importar inventario** la actualiza y respeta lo que hayas marcado/desmarcado.
- **Demo/curado:** lista de actividades, variantes, builds y autores. Los “me gusta” y la pestaña Populares son locales (localStorage + contadores de ejemplo); un ranking social real necesitaría backend. Las builds publicadas desde el panel de admin sí se persisten en el servidor (`.cache/builds.json`) y el acceso de admin se valida en el servidor (sesión OAuth + allowlist), pero los “me gusta” siguen siendo locales a este MVP.
- El checklist, las alternativas y la puntuación de builds usan los ítems de tu inventario que coinciden con el catálogo de builds (`INVENTORY_ITEMS` en `data.js`): al marcar/desmarcar un ítem del inventario real se actualiza si la build lo da por disponible. Los ítems fuera del catálogo se pueden buscar y seleccionar igualmente (quedan guardados), pero ninguna build de ejemplo los referencia todavía.
- La lista muestra hasta 200 filas a la vez para mantener la UI ligera; usa la búsqueda (en español o inglés) o los filtros para acotar. Si un ítem no tiene icono en el manifest o la imagen falla, se muestra un marcador ◆.

## Archivos

- `index.html` – UI
- `styles.css` – estilos
- `data.js` – datos de ejemplo (fallback); `bungieName` mapea cada ítem con su nombre en el manifest
- `app.js` – lógica UI + recomendador + manifest + OAuth/inventario
- `server.mjs` – servidor local HTTPS + proxy a Bungie + OAuth (intercambio de código y sesión) + importación de perfil + API de builds publicadas por admin
- `make-cert.ps1` – genera el certificado autofirmado local para HTTPS
- `assets/` – iconos locales de campeones (fallback)
- `.cert/` – certificado autofirmado local para HTTPS (ignorado por git; no compartir)
- `.cache/` – datos de ejecución ignorados por git (no compartir ni subir): sesiones OAuth por visitante (`sessions.json`), allowlist de admin (`admins.json`), builds publicadas (`builds.json`) e índice de ítems del manifest

## Seguridad / riesgo de ban

- No lee memoria del juego.
- No se inyecta en Destiny 2.
- No hace hooks gráficos.
- No automatiza inputs.
- Usa selector manual y API oficial de Bungie (solo lectura).

Los overlays/herramientas externas no son baneables por sí mismos según la guía de Bungie, pero funciones de overlay pueden ser incompatibles; evitar siempre memory reading/injection/automation.

## Siguiente paso técnico

Empaquetar con **Tauri** (ligero) cuando se valide el MVP: ventana always-on-top, hotkey mostrar/ocultar, modo compacto.
