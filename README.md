# Destiny 2 Build Advisor

Aplicación para **seleccionar actividad antes de entrar + ver build recomendada** en Destiny 2.

Diseñado para ser seguro: **no lee memoria del juego, no se inyecta, no automatiza nada**. Solo selector manual y datos oficiales de Bungie (solo lectura).

## Qué incluye

- Selector de actividad, variante, clase, subclase y prioridad; búsqueda rápida.
- Modificadores con iconos, agrupados por categoría (campeones, supervivencia, amenazas y sobrecargas).
- Checklist accionable por build: qué falta, cobertura de campeones y alternativas del inventario.
- Pestañas Recomendadas / Guardadas / Populares.
- Favoritos con conteo compartido entre usuarios: el ranking de Populares se basa en los votos reales guardados en el servidor.
- Conexión opcional con tu cuenta de Bungie (solo lectura) para importar tu inventario real de armas y armaduras, con filtros Todo / Armas / Exóticos / Armadura.
- Enlaces compartidos de builds (`?build=...&activity=...&variant=...`).
- Panel de admin para publicar builds propias, oculto para usuarios normales: solo se muestra a cuentas autorizadas en el servidor (el servidor responde 401/403 en cualquier otro caso).

## Arquitectura

La aplicación se ejecuta en Vercel y guarda builds, lista de cuentas autorizadas, likes y sesiones en Supabase. El navegador nunca recibe tokens ni claves del servidor. La lista de inventario muestra hasta 200 filas a la vez; la búsqueda y los filtros ayudan a acotar.

## Archivos

- `index.html` – UI
- `styles.css` – estilos
- `js/data.js` – catálogo base de actividades, ítems y builds
- `js/main.js` – lógica UI, recomendador, manifest, conexión de cuenta e inventario
- `server.mjs` – servidor, proxy de solo lectura a Bungie, sesiones por visitante y API de builds publicadas
- `api/app.js` – entrada de la función serverless para Vercel
- `vercel.json` – rewrites y cabeceras de seguridad para el despliegue
- `supabase/schema.sql` – esquema de las tablas del servidor (builds, cuentas autorizadas, likes y sesiones)
- `make-cert.ps1` – genera el certificado autofirmado local para HTTPS en desarrollo
- `assets/` – iconos locales de campeones (fallback)
- `.cert/`, `.cache/` y `.env` – datos locales y secretos del servidor, ignorados por git (no forman parte del repositorio)

## Seguridad / riesgo de ban

- No lee memoria del juego.
- No se inyecta en Destiny 2.
- No hace hooks gráficos.
- No automatiza inputs.
- Usa selector manual y API oficial de Bungie (solo lectura).

Los overlays/herramientas externas no son baneables por sí mismos según la guía de Bungie, pero funciones de overlay pueden ser incompatibles; evitar siempre memory reading/injection/automation.
