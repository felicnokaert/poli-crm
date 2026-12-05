# Genio CM (Marketing) ↔ Notion — solo lectura (07/12)

El Genio CM de la mesa chica (área Marketing) puede leer lo ya creado en UNA base de datos de contenido de Notion para no repetir y aprender qué formatos y temas se usan. **Nunca escribe en Notion.** Sin conexión, trabaja igual y anota en su memoria «falta conectar Notion».

## Qué tiene que hacer Felipe (una vez)
1. En Notion → Configuración → Conexiones → **Desarrollar integraciones** → «Nueva integración» (interna, del espacio de Grupo Poliplast), con permiso **solo «Leer contenido»**. Copiar el *token* (empieza con `secret_` o `ntn_`).
2. Abrir la base de contenido (la de publicaciones/ideas) → menú «…» → **Conexiones** → agregar la integración.
3. Copiar el link de la base (el id son los 32 caracteres del link).
4. En Vercel (proyecto poli-crm, Production) cargar:
   - `NOTION_TOKEN` = el token (nunca en el chat).
   - `NOTION_CONTENT_DB` = el id o el link entero de la base.
   - Opcional `NOTION_VERSION` (por defecto `2022-06-28`).
5. Redesplegar. En la próxima vuelta de Marketing el tablero dice «Notion (solo lectura, últimas N piezas creadas)».

## Qué lee
- `POST https://api.notion.com/v1/databases/{id}/query` (host **api.notion.com**; si la red del entorno está limitada, hay que permitir ese host), las 30 páginas editadas más recientemente.
- De cada página: título, estado (propiedad tipo estado o «Estado»), fecha, canal (propiedad select/multi-select con nombre canal/red/plataforma/cuenta/marca/formato) y el texto de las propiedades de texto (no lee el cuerpo de la página: serían 30 pedidos más).
- Código: `lib/notion-content.mjs` (`readNotionContent`, `notionSummary`); tablero: sección `contenido` de Marketing (`lib/mesa-chica.mjs`).

## Métricas de redes
No hay API de Instagram/Facebook/TikTok/YouTube conectada: el Genio CM no supone métricas. Le deja a Felipe una pregunta (una sola vez, `mesa:marketing:pregunta-metricas-redes`) pidiendo acceso a Meta Business Suite o la exportación semanal de estadísticas.
