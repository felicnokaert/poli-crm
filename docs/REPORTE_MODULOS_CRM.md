# Inventario de módulos del CRM y solapamientos

Fecha: 1/12/2026 · Solo lectura (no se tocó nada).

**Para qué sirve:** tener en un solo lugar qué hace cada pantalla, pestaña y proceso automático del CRM, ver dónde hay dos cosas que hacen lo mismo y proponer qué juntar. Se armó leyendo el código (`src/`, `lib/`, `api/`, `vercel.json`) y el registro de cambios `CLAUDE.md`. Cuando los dos no coinciden, manda el código y queda anotado con **⚠ CLAUDE.md dice otra cosa**.

**Cómo leerlo:** horario siempre en hora argentina (UTC−3). «Workspace» = `workspace_states`, el espacio personal de cada cuenta (lo que cada uno carga y nadie más ve). Las tablas son de Supabase (proyecto del CRM).

**Fuera de este reporte:** Logística (Stock, Entregas, Etiquetas, Conteo, Dosificado), Recibos y Compras (tienen su propio reporte).

---

## 0. Mapa del menú real (según `src/AppSidebar.jsx`)

| Grupo | Pantallas |
|---|---|
| Inicio | Inicio |
| Ventas | Ventas · Cotizador · Prospección · Clientes y contactos · Por revisar (en pausa) · Historial (en pausa) · Mapa |
| Canales online | Mercado Libre · Shopify · Productos |
| Logística | Stock · Entregas · Etiquetas · Conteo · Dosificado |
| Administración | Recibos · **Facturación** · Compras |
| Equipo | Tareas · Academia |
| Configuración | Cómo queda la app · Equipo y cuentas · Avisos del equipo · Perfil · Datos y conexiones |

- ⚠ Facturación está en **Administración**, no en Ventas.
- ⚠ CLAUDE.md (24/10) habla de «Canales online entre Ventas y Cartera»: «Cartera» ya no existe como grupo; Clientes está dentro de Ventas.
- **Centro de mejoras** y **Base técnica** ya no están en el menú: la vista vieja redirige a Productos (Mejoras plegada) y a Academia → Fichas técnicas (`App.jsx`).
- Conviven **dos listas de permisos**: `MODULES` en `src/module-access.mjs` (tabla `module_access`) y `SUBMODULES`/roles en `src/poliplast-app-plan.mjs` + `src/team-access.mjs` (tabla `app_user_roles` + excepciones). Las dos tienen nombres de pestañas que ya no existen (ver §7).

---

## 1. Grupo Ventas

### 1.1 Ventas (`src/Sales.jsx`, `sales-model.mjs`, `SalesHistory.jsx`, `CommissionFloorPanel.jsx`, `PriceMemory.jsx`, `WeeklyTargets.jsx`)

- **Lista de ventas cargadas a mano** (alta, edición, borrado múltiple, CSV).
- **Importar facturas PDF**: lee el texto (`pdf-text.js` + `invoice-parser.mjs`) y arma una tabla de revisión antes de guardar.
- **Unidades de negocio** (punto de venta / CUIT → unidad, % de comisión).
- **Objetivos** mensuales/trimestrales y su avance.
- **Historial en gráficos** (mensual / trimestral / semestral, objetivo vs vendido).
- **Piso de comisión** (18/11): se aplica en tarjetas y lista; **no** en el gráfico ni en los objetivos de comisión (a medio hacer). Por mes: PR #374.
- **Memoria de precios** («a cuánto vendimos X», todo + IVA).
- **Metas semanales**.

Datos: todo en el **workspace** (`data.sales`, `salesGoals`, `businessUnits`, `commissionFloor`). No lee Contabilium. Automático: nada.
Es la **tercera** fuente de «qué se vendió» (junto a Facturación y al Ranking de Productos).

### 1.2 Facturación (`src/Facturacion.jsx`, `billing-view.mjs`) — menú Administración

- **Comprobantes (Contabilium)**: facturas y notas de crédito juntas (NC en verde con signo menos); filtros por empresa, tipo, período y punto de venta (0006 = Poliplast); paginado de a 25 en la base.
- **Saldos**: saldo por cobrar por cliente (FC y ND con saldo) con antigüedad.
- Solo lee. Tabla: `contabilium_comprobantes` (la llena el cron de Contabilium, §4.3).

### 1.3 Cotizador (`QuoteBuilder.jsx`, `quote-*.mjs`, `pricing-engine.mjs`, `PriceAdmin.jsx`) — se cruza con Ventas y Tareas

- Nativo desde 28/11. Crea tareas `quote-followup` y marca `client.lastQuotedAt` («Coticé hoy»).
- Permiso aparte «Precios y condiciones» (`variant_prices`, `price_lists`, `payment_policies`).
- ⚠ `CotizadorFrame.jsx` y `EntregasFrame.jsx` ya no se importan (restos del iframe).

### 1.4 Prospección (`src/Prospeccion.jsx`, más de 1.000 líneas)

| Pestaña | Archivo | Qué hace |
|---|---|---|
| Cola del día | `DailyQueues.jsx`, `daily-queues.mjs` | Listas de trabajo con mensaje listo y resultado en un toque. |
| Prospectos | `ProspectParts.jsx`, `prospect-*.mjs` | Lista/planilla, ficha, importar, cola de trabajo, «Armar mails», WhatsApp con mensaje, «Buscar mails en sus sitios», búsqueda en OpenStreetMap/web. |
| Limpieza | `ProspectCleanup.jsx` | Prioridad / Revisar / Para bajar por rubro y teléfono; Descartar o Dejar. |
| Orden de llamada | `ProspectCalls.jsx` | Prioridad con teléfono por zona y ciudad; Hablé / No atendió / No le sirve. |
| Buscar con IA | dentro de `Prospeccion.jsx` | Arma un pedido para pegar en otra IA y pegar la tabla de vuelta. La IA propia está **apagada** (`PROSPECT_AI_UI = false`). |
| Respuestas rápidas | `QuickReplies.jsx`, `quick-replies.mjs`, `technical-replies.mjs` | ~40 textos para WhatsApp + arriba «Respuestas técnicas por producto». |
| Reglas | `ProspectRulesPanel.jsx`, `prospect-rules.mjs` | Pesos de puntaje, encaje, zona, radio y señales. |
| Bandeja de salida | `OutboxPanel.jsx`, `mail-sequence.mjs` | 3 mails por prospecto, aprobar, enviar por Gmail (manual o automático), leer respuestas. |
| No contactar | `DoNotContactPanel.jsx`, `do-not-contact.mjs` | Bloqueo por mail, teléfono, dominio, nombre. |

Cola del día — vistas: **Momentos de sorpresa** · **Se pasaron de su frecuencia** · **Reactivar** · **Cotizaron y no compraron** (solo «Coticé hoy»; desde 30/11 la COT es venta) · **Prospectos nuevos** · **Qué aprendimos** (por mensaje/familia/zona/motivo; «Cotizaciones que se cierran» **oculto**; «Coaching por vendedor», solo admins).

Datos: prospectos, cola, bandeja de salida, reglas y No contactar → **workspace**. Lee `contabilium_comprobantes`, `contabilium_clientes`, `team_shared_notes`, `prospect_requests`, `assistant_knowledge`, `search_ml_knowledge`; en el servidor `gmail_accounts`/`gmail_sends`.
APIs: `api/prospeccion.js` → OpenStreetMap, Google Maps (apagado por defecto), lectura de sitios; Gmail API.
Automático: cron `gmail-envios` (§4.4).

### 1.5 Clientes y contactos (`Clients.jsx`, `ClientDetail.jsx`, `CustomerBasePanel.jsx`, `ClientEmails.jsx`, `ClientsDataTools.jsx`, `customer-base.mjs`)

Pestañas: **Empresas** · **Personas de contacto** · **Sin mail** · **Directorio e importar**.
- Empresas: cartera, duplicados (fusionar / no es duplicado / posponer / deshacer).
- Ficha: datos, historial, tareas, sugerencias técnicas, guía comercial y panel **Facturación** (última compra, frecuencia, activo/dormido/inactivo, grande, recurrente).
- Sin mail: cruza con `contabilium_clientes`.
- Directorio: `shared_companies`, CSV.

Datos: cartera en el workspace; facturación de `contabilium_comprobantes` + `contabilium_clientes` (CUIT primero).

### 1.6 Mapa (`MapaCobertura.jsx`)

Pestañas: **Aplicadores (RAPYP)** (Felipe, Juan, David) · **Ventas** · **Prospectos**. Datos del workspace + `public/mapa/data`. Mapa público en `api/mapa-publico.js`.

### 1.7 Por revisar e Historial — EN PAUSA

- `PAUSED_MODULES = ['inbox', 'conversations']` (30/11): ocultos para todos.
- Leen `whatsapp_events`. El webhook sigue vivo; la respuesta automática (`lib/whatsapp-autoreply.mjs`) sigue en el servidor, **apagada**.
- ⚠ CLAUDE.md dice que el botón «Pausar todo lo automático» (`AutomationPause.jsx`) está en Inicio y Por revisar, y que la respuesta automática se configura en Conexiones (`WhatsAppAutoReply.jsx`). **Ninguno de los dos se importa** hoy (se cayeron en #301 y en el commit 50b4407). Hoy no hay botón para pausar lo automático ni para prender/apagar la respuesta automática.

---

## 2. Canales online

### 2.1 Mercado Libre (`MercadoLibreBoard.jsx`, `Ml*.jsx`, `ml-*.mjs`; servidor `lib/mercadolibre.mjs`, `lib/ml-*.mjs`)

6 cuentas (COMARG, FOAMFACTORY, FOAMHOME, HOMEARG1, POLIPLAST SRL, PURMAC), con un color por cuenta.

| Pestaña | Sub | Qué hace |
|---|---|---|
| Resumen | — | Ventas, visitas, conversión, reputación, alertas, gráfico, TACoS, «Lo que preguntan y no está en la descripción». |
| Publicaciones | Todas | Lista filtrable (estado, problema, sin SKU, clip). |
| Publicaciones | Qué mejorar (solo al abrirse desde Productos → Mejoras) | `MlImprove` + `MlFixPanel` (**escribe en ML**: copia descripción/fotos de otra publicación propia con el mismo SKU; lo dispara un admin). |
| Mercado | Competencia | Catálogo: quién gana, precio para ganar, competidores por catálogo, cambio de envío, CSV. |
| Mercado | Tendencias | Búsquedas en alza. |
| Dinero | Stock y ganancia | Reponer, comisión real, envío, lo que queda, margen (costo manual por publicación o `product_costs`). |
| Dinero | Publicidad (solo Felipe) | Pegar campañas, «Probar conexión», «Actualizar inversión (TACoS)». |

Tablas: `ml_accounts`, `ml_items`, `ml_questions`, `ml_account_metrics`, `ml_item_health`, `ml_item_economics`, `ml_catalog_status`, `ml_competitor_items`, `ml_competitor_snapshots`, `ml_trends`, `ml_competition_reports`, `crm_system_status`, RPC `ml_account_names`, `search_ml_knowledge`.
API: Mercado Libre (OAuth). No deja buscar (`/sites/MLA/search` da 403) ni leer publicaciones ajenas; `/items?ids` está deprecado (se pide de a una).
En Datos → Mercado Libre (`MercadoLibreSync.jsx`): conectar, «Actualizar todo», clips a mano, reportes de competencia pegados.
Restos en el servidor: ops `competitors-discover` y `competitors-probe` (403), `write-probe`, `ads-probe` (diagnóstico).

### 2.2 Shopify (`ShopifyBoard.jsx`, `ShopifyDrafts.jsx`, `shopify-*.mjs`; servidor `lib/shopify*.mjs`)

| Pestaña | Qué hace |
|---|---|
| Resumen | Facturado/pedidos, productos con algo para mejorar, gráfico. |
| (Qué mejorar) | Ya no es pestaña: se abre desde Productos → Mejoras. |
| Faltan en Shopify | Propuesta desde ML (ML −10 %, descripción + metacampos, SEO), decisiones, «Crear como borrador», CSV, «Ordenar los SKU de ML». |
| Operación | Pagos sin despachar > 24 h, retiros > 7 días (carritos y embudo se sacaron el 30/11). |
| Ordenar catálogo | Fusionar en variantes; «Crear producto unificado como borrador». |

Tablas: `shopify_products`, `shopify_variants`, `shopify_daily`, `shopify_orders`, `shopify_checkouts` (ya no se muestra), `shopify_pedidos` (aviso a Brenda/info@ y tarjeta en Entregas), `crm_system_status`, `ml_items`.
API: Shopify Admin GraphQL, webhooks orders/create y orders/cancelled, Gmail para los avisos. Escribe **solo borradores** y webhooks.
⚠ `SUBMODULES.shopify` y `module-access.mjs` siguen listando «Qué mejorar».

### 2.3 Productos (`ProductHub.jsx`, `product-hub.mjs`, `product-hub-data.js`)

Pestañas: **Productos** · **Ranking de ventas** (`ProductRanking.jsx`, renglones de Contabilium).
Productos = ficha por SKU: Contabilium, lista del cotizador (dólar BNA), ML de todas las cuentas, Shopify, costo, combo, avisos y «dónde conviene». Filtros: Todos, Con avisos, Precio raro, Perdiendo catálogo, En tendencia, No están en el cotizador, Shopify fuera de la regla, Combos, Sin foto.

Herramientas plegadas abajo:
- **Mejoras por canal** = `ImprovementCenter.jsx` (ex Centro de mejoras): arriba `AttentionPanel` («Qué atender hoy»), lista ML + Shopify con % limpio y avance (`improvement_snapshots`).
- **Fotos y cruce con ML** = `MlCatalogLink.jsx` (+ `MlProductSheets.jsx`) y `PhotoBulkUpload.jsx` (admins).
- **Costos y kits** (admins) = `ProductCosts.jsx` (`product_costs`).

Tablas: `catalog_*`, `variant_prices`, `price_lists`, `catalog_product_photos`, `product_costs`, `contabilium_items`, `dosif_catalogo` (base de conteo), `ml_*`, `shopify_*`, `improvement_snapshots`, `crm_alerts`. API: dólar BNA.
⚠ `SUBMODULES.productos` lista «Costos y kits» y «Mejoras» como pestañas; hoy son plegables. El chat de conteo va a mover Ranking y Costos y kits a Stock.

---

## 3. Academia, Asistente, Datos e Inicio

### 3.1 Academia (`Academy.jsx`)

| Pestaña | Qué hace |
|---|---|
| Productos (`ProductGuides.jsx`) | Guías + lo respondido en ML; «Preguntale al asistente». |
| Cómo vender | E-C-E-R-A, objeciones, perfiles (`commercial-knowledge.mjs`). |
| Competencia (`Competencia.jsx`) | Competidores de venta directa, battlecard. |
| Equipo (`TeamSelf.jsx`) | `team_self_profiles`; notas de Felipe en `team_felipe_notes`. |
| Práctica (`PracticeRoleplay.jsx`) | Cliente simulado por IA + evaluación. |
| Fichas técnicas (`TechnicalDocuments.jsx`, `TechnicalUpload.jsx`) | Documentos y «Qué productos tienen ficha» (era Base técnica). |

Tablas: `technical_documents`, `technical_document_history`, `product_guides`, `competitors`, `team_self_profiles`, `team_felipe_notes`, `ml_competition_reports`.

### 3.2 Asistente (`AssistantButton.jsx`, `AssistantWindow.jsx`, `assistant-*.mjs`, `lib/assistant-ai.mjs`)

- Botón flotante; chat con IA (Haiku 5.5), o buscador si no hay crédito.
- Contexto: `assistant_knowledge`, `search_ml_knowledge`, fichas, precios de lista, compras del cliente, espacio de trabajo, números del negocio, `crm_alerts`, Productos por SKU, competencia, reglas, RAPYP.
- Calculadoras sin IA: Krypton, espuma por molde, spray.
- Propone acciones (tarea, nota, mensaje) que la persona confirma. Tope de 150 preguntas por día por persona (admins sin tope).
- Entrenamiento (Datos → Asistente): prueba lado a lado, sugeridas, 👎, conflictos, juez, «Redactar con IA», **Entrenamiento intensivo** (`lib/ai-training.mjs`, Opus 5.5, US$ 20/día, filas `ia-entrenamiento`, se puede deshacer) y **Examen** (`lib/ai-exam.mjs`).
- ⚠ `ai-training.mjs` arranca con `until: '2026-11-25'` por defecto; la extensión al 20/12 vive solo en el estado guardado. El comentario del examen dice «semanal», pero corre a diario.

### 3.3 Datos y conexiones (`DataSettings.jsx`) y Perfil (`Settings.jsx`)

| Sección | Quién | Qué tiene |
|---|---|---|
| Respaldo | todos | Respaldo y estado. |
| WhatsApp | canales/admins | `ChannelsAdmin`, conectar con Meta, `MetaRegisterNumber`, diagnóstico. |
| Equipo y cuentas | admins | `AdminUsers.jsx` (perfil, «Qué ve», borrar) + limpieza «Datos tuyos en otras cuentas». |
| Conexiones | admins | `IntegrationsStatus.jsx` + `DataHealth.jsx`. |
| Mercado Libre | admins | `MercadoLibreSync.jsx`. |
| Contabilium | admins | `ContabiliumTest.jsx`. |
| Asistente | admins | `AssistantTraining.jsx`. |
| Errores y pruebas | admins | `ErrorLog.jsx`. |

En Configuración, además: **Equipo y cuentas** (`TeamAccess.jsx`), **Cómo queda la app** y **Avisos del equipo**.
⚠ «Equipo y cuentas» existe **dos veces** sobre las mismas tablas.

### 3.4 Inicio y avisos

Inicio (`Dashboard.jsx`, bloques ordenables): Mi día · Plan de hoy (vencidas, hoy, leads, cotizaciones frías/vencidas, recompra, clientes quietos) · Números de la semana · Resumen de la semana · Qué atender hoy (admins) · Clientes que se pasaron de su frecuencia (`OverdueCard`) · Radares · Lo automático · Logística de hoy · Actualizaciones automáticas (admins).
Campanita (`NotificationBell.jsx`): Tareas, Entregas, Alertas (`crm_alerts`), Avisos del equipo, Clientes sin mail.

---

## 4. Procesos automáticos e integraciones

`vercel.json` tiene **73 crons**. Todos menos el mantenimiento pasan por `api/admin-users.js?cron=…` y dejan constancia en `crm_system_status` (`integration:<nombre>`).

### 4.1 Mantenimiento — 03:00 (`api/cron-daily-maintenance.js`, `src/daily-maintenance.mjs`)

- Cierra las tareas **vencidas hasta ayer** (`autoClosed`).
- Calcula señales y **crea tareas** `auto-hot-lead`, `auto-cold-quote`, `auto-stale-client`, `auto-expired-quote`.
- Respaldo diario y limpieza.
- Chequeo de WhatsApp (`lib/whatsapp-health.mjs`).
- Los «leads calientes» dependen de la bandeja de WhatsApp, que está en pausa.

### 4.2 Mercado Libre

| Cron | Hora ART | Qué hace |
|---|---|---|
| `mercadolibre-1…6` | 06:30, 06:35, 06:45, 07:15, 07:20, 07:40 | Por cuenta: publicaciones, preguntas, visitas, calidad. |
| `mercadolibre-ventas-1…6` | 06:40, 06:50, 08:00, 07:45, 07:50, 08:05 | Órdenes de 60 días, comisiones, envíos. |
| `mercadolibre-mercado` | 08:15 | Catálogo + tendencias. |
| `mercadolibre-publicidad` | 08:30 | Inversión de Product Ads (TACoS). |
| `mercadolibre-clips-1…10` | 00:05 a 04:35 (cada 30 min) | Clips leídos de la calidad. |
| `mercadolibre` | solo a mano | Las cuentas juntas. |

Al sumar una 7.ª cuenta hay que agregar los crons `-7`.

### 4.3 Contabilium y Shopify

| Cron | Hora ART | Qué hace |
|---|---|---|
| `contabilium` | 07:00 | Comprobantes + fichas de clientes. |
| `contabilium-ml-1…4` | 00:05, 00:35, 03:05, 03:35 | Facturas de ML de 12 meses: era «una vuelta», sigue a diario. |
| `contabilium-renglones-1…4` | 01:25, 01:55, 02:25, 02:55 | Renglones → `contabilium_items`. |
| `contabilium-stock-1…6` | 08:25, 08:55, 12:25, 12:55, 16:25, 16:55 | Stock por depósito. |
| `contabilium-costos-1/2` | 03:40, 04:10 | CostoInterno → `product_costs`. |
| `contabilium-api-probe` | 13:25 | Diagnóstico «de una vez» que corre a diario (ya dio 404). |
| `shopify` | 07:30 | Espejo + respaldo de `shopify_pedidos`. |

### 4.4 Alertas, Trello, Gmail, devoluciones, asistente

| Cron | Hora ART | Qué hace |
|---|---|---|
| `alertas` | 08:45 | `crm_alerts` (abre, suma días, resuelve). |
| `trello-plan` | 08:55 lun-sáb | Refresca las alertas y crea «🎯 Plan del día» (hasta 5 ítems). |
| `gmail-envios` ×6 | 09:40, 11:10, 12:40, 14:10, 15:40, 17:10 lun-vie | Envía los aprobados si la persona prendió el envío automático. |
| `devoluciones-1…3` | 10:05 (lun-sáb), 14:05 y 17:05 (lun-vie) | Devoluciones de ML «A revisar» → mail a Yuliani y Brenda. |
| `examen-1/2` | 09:05, 09:45 | Examen del asistente. |
| `entrenamiento-1…16` | cada ~90 min | Entrenamiento intensivo. |

### 4.5 Sin cron

- WhatsApp/Meta: webhook (mensajes; Instagram/Facebook apagado; avisos de Shopify por la misma función). La línea General no entrega desde el 4/11.
- Gmail: OAuth por persona, envío y lectura de respuestas.
- Entregas, Etiquetas y Recibos: APIs con clave (fuera de este reporte).

### 4.6 Tipos en `crm_alerts`

Servidor: `datos-atrasados`, `integracion`, `ml-envio-competidor`, `ml-token`, `shopify-caida`, `shopify-pedido` (baja), `shopify-precio-ml`; más las de `src/crm-alerts.mjs` (reputación, preguntas, sin stock, clip, sobreventa/reposición, Shopify sin fotos/descripción/peso, SKU repetido…). PR #372 suma `ml-catalogo-revisar`, `ml-catalogo-perdemos` y `ml-sin-sku`.

---

## 5. Tabla de solapamientos

| Qué se pisa | Dónde está cada uno | Qué haría |
|---|---|---|
| **Competencia** | Academia → Competencia (`competitors`) · ML → Mercado → Competencia (`ml_competitor_items`) · Datos → ML → reportes pegados (`ml_competition_reports`) | **Mantener separadas** (decisión de Felipe del 23/10) pero **renombrar** la de ML («Catálogo: quién gana» / «Vendedores de ML»). Pasar los reportes pegados a la pestaña de ML, o borrarlos si nadie los usa. |
| **Listas de mejoras** | Productos → Mejoras · ML → Qué mejorar (`MlImprove`/`MlFixPanel`) · Shopify «mejorar» · filtro «Con avisos» de Productos | Ya casi es una sola. Sacar «Qué mejorar» de los permisos y **fusionar Mejoras con «Con avisos»** (por SKU), dejando el % limpio como cabecera. |
| **Centro de mejoras vs Productos → Mejoras** | Módulo `mejoras` en `MODULES`/`SUBMODULES` · plegable en Productos | **Dejar uno y redirigir** (ya redirige). Borrar `mejoras` de los permisos. |
| **Avisos (4-5 lugares)** | «Qué atender hoy» (Inicio y Mejoras) · campanita (Alertas) · Inicio: Mi día / Plan de hoy / Radares · Trello Plan del día · «Actualizaciones automáticas» + alertas `integracion`/`datos-atrasados` | **Fusionar**: `crm_alerts` como única fuente y «Qué atender hoy» como única lista; la campanita y Trello, solo como salidas. En Inicio, un bloque «Hoy» con Mi día + Plan de hoy + Radares. Sacar «Actualizaciones automáticas» de Inicio (ya avisa la alerta). |
| **Cola del día vs Tareas vs seguimientos automáticos** | Cola del día · `OverdueCard` de Inicio (misma `overdueQueue`) · Radares (recompra, quietos, cotizaciones frías/vencidas) · mantenimiento que crea tareas `auto-*` · tareas `quote-followup`, `prospect-followup`, `cola-atrasados` | **Fusionar las señales**: recompra, atrasados y quietos son casi lo mismo con reglas distintas → una sola regla. La Cola del día como única lista de «a quién contactar»; el mantenimiento deja de crear tareas de lo que ya está en la Cola. Tareas, para compromisos con fecha. |
| **Respuestas** | Respuestas rápidas · Respuestas técnicas · Asistente · Academia → Objeciones · Sugerir respuesta (en pausa) · borradores de prospección | **Separadas, con una fuente**. Llevar Respuestas técnicas al asistente (o un «Copiar para WhatsApp» en el asistente). Respuestas rápidas queda como biblioteca de textos. |
| **Tres fuentes de ventas** | Ventas (manual/PDF) · Facturación (Contabilium) · Ranking de Productos · panel Facturación de la ficha | **Contabilium como verdad**. Convertir Ventas en «Mis ventas y comisión» leyendo comprobantes; la carga manual, solo para lo no facturado. |
| **Cartera vs Contabilium** | Clientes (workspace) · `contabilium_clientes` · Facturación/Saldos · `shared_companies` | **Separados por ahora**, pero con un enlace visible por CUIT (ficha ↔ Facturación/Saldos). |
| **Costos** | ML → Stock y ganancia (`unit_cost` por publicación) · Productos → Costos y kits (`product_costs` por SKU) | **Dejar `product_costs`**: Stock y ganancia solo lee de ahí (o su carga escribe en `product_costs`). |
| **Margen / dónde conviene** | ML → Stock y ganancia · ficha de Productos | **Fusionar** en Productos; en ML queda solo «para reponer». |
| **Precio Shopify vs ML** | Filtro de Productos · alerta `shopify-precio-ml` · Faltan en Shopify | Bien: una sola regla (`shopify-prices.mjs`). Verificar que los tres usen la misma función. |
| **Prospección vs Mapa** | Prospección busca (OSM/Google/IA externa) · Mapa → Prospectos muestra | **Separados**; en el Mapa, un botón «buscar más en esta zona» que lleve a Prospección. |
| **Equipo y cuentas duplicado** | Configuración (`TeamAccess`) · Datos (`AdminUsers`) | **Dejar el de Configuración y redirigir**; Datos conserva solo la limpieza. |
| **Dos sistemas de permisos** | `module_access`/`MODULES` · `app_user_roles`/`SUBMODULES` | **Fusionar** en perfiles; limpiar los nombres viejos. |
| **Conexiones** | `IntegrationsStatus` + `DataHealth` · bloque de Inicio · alertas | **Fusionar** en una tabla por fuente; en Inicio, solo la alerta. |
| **Fichas, guías y asistente** | Academia → Productos · Fichas técnicas · «Descripción y preguntas» de ML · asistente | **Separados**; en la ficha por SKU de Productos, link a la ficha técnica y a la guía. |
| **Coaching vs Resumen de la semana** | Cola del día → Qué aprendimos · Inicio → Resumen de la semana | Llevar Coaching al Resumen de la semana (lo leen Felipe y David). |

---

## 6. Propuesta de orden (top 5 por valor / esfuerzo)

1. **Una sola lista de «a quién contactar»** (valor alto / esfuerzo medio): juntar recompra + atrasados + quietos + cotizaciones frías en la Cola del día; el mantenimiento deja de crear tareas repetidas; Inicio muestra un resumen.
2. **Una sola pantalla de avisos** (alto / bajo-medio): `crm_alerts` única fuente, «Qué atender hoy» única lista, campanita y Trello como salidas, bloque «Hoy» en Inicio.
3. **Un solo sistema de permisos y un solo «Equipo y cuentas»** (medio / bajo-medio).
4. **Costo por SKU en un solo lugar** (medio / bajo).
5. **Ventas leyendo Contabilium** (alto / alto).

Rápidos para la misma tanda: renombrar «Competencia» de ML; fusionar IntegrationsStatus + DataHealth; llevar Coaching al Resumen de la semana.

---

## 7. Obsoleto o para borrar

Archivos que nadie importa (búsqueda en `src/`, `lib/`, `api/`; verificado el 1/12):
- `src/CotizadorFrame.jsx`, `src/EntregasFrame.jsx`, `src/RecibosHub.jsx`.
- `src/AutomationPause.jsx` — **ojo**: es la pausa global; se cayó en #301. Recomendación: **volver a ponerlo** (Datos → Conexiones), porque el envío automático de Gmail y la respuesta de WhatsApp siguen existiendo en el servidor.
- `src/WhatsAppAutoReply.jsx` — se sacó de Conexiones (50b4407); devolverlo junto con la pausa, o borrarlo mientras WhatsApp siga en pausa.
- `src/board-model.mjs`, `src/unified-commercial-catalog.mjs` — solo los usan las pruebas.

Crons que ya cumplieron:
- `contabilium-api-probe` → sacar.
- `contabilium-ml-1…4` → si en Conexiones figura terminada la carga, sacar.
- `entrenamiento-1…16` → sacar después del 20/12.
- `mercadolibre` (todas juntas) → se puede dejar (solo a mano).

Restos sin pantalla o sin datos:
- Ops de ML `competitors-discover`/`competitors-probe` y el plegable «pegar links».
- `shopify_checkouts`: se llena y no se muestra.
- Señal «leads calientes» (`hot-leads-radar`, `auto-hot-lead`): depende de WhatsApp, que está en pausa.
- Búsqueda con IA propia (`PROSPECT_AI_UI = false`, acción `ai-search`).
- «Cotizaciones que se cierran» (`QUOTE_TYPES` vacío).
- Permisos viejos: `techdocs`, `mejoras`, `shopify.mejorar`, «Costos y kits»/«Mejoras» como pestañas, «Catálogo ↔ Mercado Libre» en techdocs.

Diferencias entre CLAUDE.md y el código, para corregir en CLAUDE.md:
- Facturación está en Administración.
- La pausa global y la respuesta automática de WhatsApp no tienen botón.
- `ai-training.mjs` tiene `until: 2026-11-25` por defecto.
- El examen corre a diario (el comentario dice semanal).
- `contabilium-api-probe` es «de una vez» pero corre a diario.
