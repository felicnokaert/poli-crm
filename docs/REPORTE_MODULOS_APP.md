# Reporte de módulos · parte general de Poliplast App (1/12/2026)

Lo escribe el chat **Poliplast App (orquestador)**. Cubre lo que no es de un área: menú, Inicio, permisos,
avisos, Tareas y Configuración. Lo de cada área va en su propio reporte:
- **Recibos:** poli-recibos `docs/REPORTE_MODULO_RECIBOS.md` (PR #15).
- **Ventas, Canales online, Clientes, Academia, Asistente y conexiones:** `docs/REPORTE_MODULOS_CRM.md` (chat del CRM).
- **Stock, Conteo, Dosificado, Etiquetas, Entregas, Compras y Presupuestos:** `docs/REPORTE_MODULOS_LOGISTICA.md` (chat de Logística).

Al final están los **solapamientos de toda la app** que ya se ven. Se completan cuando lleguen los otros dos reportes.

## 1. Menú (src/AppSidebar.jsx, NAV_GROUPS)

| Grupo | Pantallas |
|---|---|
| (suelto) | Inicio |
| Ventas | Ventas · Cotizador · Prospección · Clientes y contactos · Mapa (Por revisar e Historial en pausa, `PAUSED_MODULES`) |
| Canales online | Mercado Libre · Shopify · Productos |
| Logística | Stock · Entregas · Etiquetas · Conteo · Dosificado |
| Administración | Recibos · Facturación · Compras |
| Equipo | Tareas · Academia |
| Configuración | Cómo queda la app · Equipo y cuentas · Avisos del equipo (solo administradores) · Perfil · Datos y conexiones |

- **Celular:** barra de abajo con Inicio y 3 favoritas (⭐ en el Menú) y el Menú a pantalla completa.
- **Compu:** grupo «Acceso rápido» debajo de Inicio.

## 2. Inicio (src/Dashboard.jsx, src/home-layout.mjs, src/HomeEditor.jsx)

Tarjetas que cada persona ordena o esconde. Cada tarjeta se ve solo si la persona ve el módulo del que sale:

| Tarjeta | Sale de |
|---|---|
| Mi día | Tareas |
| Plan de hoy | Tareas |
| Números de la semana | Ventas |
| Qué atender hoy (admin) | crm_alerts |
| Clientes que se pasaron de su frecuencia | Prospección |
| Radares | Clientes |
| Resumen de la semana | Ventas |
| Lo automático | Tareas |
| Logística de hoy | Entregas |
| Actualizaciones automáticas (admin) | crons |

En la barra de arriba están la fecha, la hora, el dólar BNA, el clima, la campanita, el buscador (Ctrl+K), el tema, «Reportar» y «?» (guía).

## 3. Permisos (dos capas)

1. **Perfil** (`app_user_roles`, ROLES en `src/poliplast-app-plan.mjs`): Administrador, Comercial, Jefe de depósito, Expedición y Administrativo. El perfil «admin» es administrador de verdad en la base, en el servidor y en la pantalla.
2. **Excepciones por persona** (`module_access`): lo quitado (o lo sumado a mano) por módulo y submódulo. Se edita en Equipo y cuentas → «Qué ve» (src/AccessTree.jsx, árbol armado desde NAV_GROUPS).
3. **Submódulos que hay que habilitar a mano (opt-in):** «Precios y condiciones» (Cotizador). También lo protege la base: `is_poliplast_price_editor`.
4. **Ojo:** la pantalla esconde, pero lo que protege los datos es la RLS de cada tabla. Hoy casi todo lo puede leer cualquier cuenta @grupopoliplast.com.ar a propósito.

## 4. Avisos (cuatro canales distintos)

| Canal | Qué es | Dónde |
|---|---|---|
| Campanita | Por persona: tareas, Entregas (míos o todos), alertas, avisos del equipo y clientes. Cada uno elige qué recibe. | barra de arriba |
| Qué atender hoy | Alertas persistentes del servidor (crm_alerts: ML, Shopify, datos atrasados, stock entre canales). | Inicio (admin), Productos → Mejoras |
| Plan del día en Trello | Las alertas Urgente/Importante de cada mañana, como tarjeta en Trello. | Trello |
| Avisos del equipo | Reportes de errores e ideas que manda la gente con «Reportar». | Configuración |

## 5. Tareas (Equipo → Tareas)

- **Pestañas:** Tareas (en 3 grupos: Vender, Canales y gestión, Después), Rutina (solo Felipe; el resto ve Cierre del día), Calendario y Automatizaciones (solo Felipe: matriz impacto × facilidad × costo).
- **Fuentes que crean tareas solas:** seguimiento de prospectos y de cotizaciones, el asistente, la cola de atrasados, derivaciones e «Importar tareas de Trello».

## 6. Configuración

- **Cómo queda la app:** plan de la unificación, con la vista «como otro perfil».
- **Equipo y cuentas:** personas, perfil, «Qué ve» y borrar cuentas.
- **Avisos del equipo:** lo que la gente reporta con «Reportar».
- **Perfil:** datos de cada persona.
- **Datos y conexiones:** Mercado Libre, Contabilium, Shopify, Gmail, WhatsApp, Asistente y el estado de las actualizaciones automáticas.

## 7. Infraestructura

- **Tres bases de Supabase:**
  - CRM (`nghwmtccpovrdtzvllwe`): casi todo.
  - Conteo (`coldwrbfxpdfutbekysr`): conteo, dosificado y etiquetas.
  - Recibos (`dzqvhjhsfwdcxxmsdoqb`).
- **Vercel Hobby:** 12 funciones como máximo (casi todo va como acciones de `api/admin-users.js`). Publican solo `main` y `poliplast-app`, con un tope de 100 publicaciones por día.
- **Proyectos aparte:** el cotizador (repositorio propio), Entregas (`entregas/`, proyecto Vercel `poli-entregas`), la app de conteo (Netlify, link fijo) y PoliRecibos (Vercel).

## 8. Solapamientos que ya se ven (toda la app) y qué haría

| # | Qué se pisa | Qué haría |
|---|---|---|
| 1 | **Lista de módulos repetida:** `MODULES` en src/module-access.mjs está vieja (tiene techdocs y mejoras, que ya no son pantallas; no tiene recibos, facturación, compras, etiquetas, conteo ni dosificado). NAV_GROUPS, ROLES y `moduleTree` son otras listas. | Una sola lista (NAV_GROUPS + submódulos) y que todo lo demás salga de ahí. Es código, no cambia nada para el usuario. |
| 2 | **Cuatro canales de avisos** (campanita, Qué atender hoy, Plan del día en Trello, Mi día). | La campanita como único «buzón» de cada persona; Qué atender hoy como su vista de administrador (las mismas alertas); Trello solo si Felipe lo sigue usando. Preguntar a Felipe. |
| 3 | **Tareas en muchos lugares:** Tareas, Rutina, Cierre del día, Cola del día (Prospección), Mi día, Plan de hoy, Trello. | Que la Cola del día cree tareas en vez de ser otra lista; Mi día y Plan de hoy en UNA tarjeta de Inicio. |
| 4 | **Tipo de cambio:** /api/dolar (BNA en vivo, sin historia), hoja TC de Recibos (con historia) y `exchange_rate` guardado en cada cotización y orden de compra. | Una tabla `tipo_cambio` (fecha, fuente, valor) que la llene un cron diario del BNA; todos leen de ahí. Lo guardado en cada documento queda como foto de ese día. |
| 5 | **Pagos a proveedores:** Compras marca la orden pagada (fecha y referencia); Recibos tiene Salidas de caja → proveedores. | El pago se carga UNA vez en Recibos (Salidas) y Compras lo vincula a la orden. Preguntar a Felipe quién paga a los proveedores hoy. |
| 6 | **Sincronización de Contabilium:** el CRM trae clientes y comprobantes; Recibos tiene su propia sincronización y caché. | El CRM es el dueño del dato y Recibos lee por empresa + CUIT (ya acordado con el chat de Recibos; se hace en la migración, después de la presentación). Rotar a la vez las credenciales duplicadas. |
| 7 | **Inicio de Recibos** (Hoy, Tablero, Resumen) vs Inicio de la app. | Tarjeta «Cobranzas de hoy» en el Inicio de la app (PR #12 de Recibos ya lo deja listo) y sacar Hoy y Tablero de Recibos. |
| 8 | **Tres bases y tres maneras de entrar** (CRM, conteo con nombre + depósito, Recibos con su login). | Seguir el plan de unificación: Recibos a la base del CRM y conteo con los mismos permisos; links viejos de baja antes de fin de año. |
| 9 | **Guías repartidas:** /guia/ del CRM, src/crm-guide.mjs (asistente), guía de conteo y guía de Recibos. | Una sola guía /guia/ con una sección por módulo; crm-guide.mjs sale de ahí. Los textos explicativos de las pantallas pasan a la guía (Logística ya lo está haciendo en Stock). |
| 10 | **«Cómo queda la app»** (pantalla) y la hoja de ruta (artifact). | La hoja de ruta es la que se mantiene al día; «Cómo queda la app» se puede sacar o dejar solo con la vista «como otro perfil». Preguntar a Felipe. |
| 11 | **Precios:** cotizador (lista vigente), Motor de precios, Precios y condiciones, regla ML − 10 % en Shopify y el precio de Contabilium en Productos. | Lo detalla Logística (Motor de precios) junto con el CRM (Productos). La idea: un solo lugar donde se fija el precio y el resto lo muestra. |
| 12 | **Productos vs Stock:** Ranking y Costos se están mudando de Productos a Stock (Logística, rama stock-control). | Productos = la ficha de cada SKU (precios por canal, fotos, mejoras); Stock = la operación (cantidades, ventas por período, costos, kits). No duplicar la tabla de costos. |

## 9. Preguntas para Felipe

1. Avisos: ¿la campanita es el único buzón y Trello queda o se apaga?
2. Pagos a proveedores: ¿quién los carga hoy y dónde (Recibos o Compras)?
3. «Cómo queda la app»: ¿la sacamos (ya está la hoja de ruta)?
4. Cola del día: ¿la pasamos a tareas o queda como lista aparte?
