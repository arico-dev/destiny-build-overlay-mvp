# Destiny 2 Build Advisor (MVP)

MVP para **seleccionar actividad antes de entrar + ver build recomendada** en Destiny 2.

Diseñado para ser seguro: **no lee memoria del juego, no se inyecta, no automatiza nada**. Solo selector manual y datos oficiales de Bungie (solo lectura).

## Qué incluye

- Selector de actividad, variante, clase, subclase y prioridad; búsqueda rápida.
- Modificadores con iconos, agrupados por categoría (campeones, supervivencia, amenazas y sobrecargas).
- Checklist accionable por build: qué falta, cobertura de campeones y alternativas del inventario.
- Pestañas Recomendadas / Guardadas / Populares y botón de favorito por build.
- Integración opcional con la API oficial de Bungie (solo lectura) para modificadores, iconos e inventario real de armas y armaduras, con filtros Todo / Armas / Exóticos / Armadura.
- Enlaces compartidos de builds (`?build=...&activity=...&variant=...`).
- Panel de admin para publicar builds propias, oculto para usuarios normales: solo se muestra con sesión OAuth activa de una cuenta autorizada en el servidor (401/403 en caso contrario).

## Qué es real y qué sigue siendo demo

- **Real (Bungie API):** modificadores e iconos desde el manifest; inventario real importado (ítems únicos de arma y armadura con icono, nombre localizado, tipo, rareza y clase).
- **Demo/curado:** lista de actividades, variantes, builds y autores. Los “me gusta” y el ranking de Populares son locales a este MVP; las builds publicadas desde el panel de admin sí se persisten en el servidor.
- La lista de inventario muestra hasta 200 filas a la vez; la búsqueda y los filtros ayudan a acotar.

## Archivos

- `index.html` – UI
- `styles.css` – estilos
- `data.js` – datos de ejemplo (fallback) y catálogo de builds
- `app.js` – lógica UI, recomendador, manifest, OAuth e inventario
- `server.mjs` – servidor HTTPS, proxy de solo lectura a Bungie, OAuth, importación de perfil y API de builds publicadas
- `make-cert.ps1` – genera el certificado autofirmado local para HTTPS
- `assets/` – iconos locales de campeones (fallback)
- `.cert/` y `.cache/` – datos locales de ejecución, ignorados por git (no forman parte del repositorio)

## Seguridad / riesgo de ban

- No lee memoria del juego.
- No se inyecta en Destiny 2.
- No hace hooks gráficos.
- No automatiza inputs.
- Usa selector manual y API oficial de Bungie (solo lectura).

Los overlays/herramientas externas no son baneables por sí mismos según la guía de Bungie, pero funciones de overlay pueden ser incompatibles; evitar siempre memory reading/injection/automation.
