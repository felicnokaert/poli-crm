# Informe mensual automático — plan (3/12, sin implementar)

Pedido de Felipe: un informe del mes con todo lo importante, sin tener que armarlo a mano.
**Regla del 3/12:** es algo nuevo, así que va a la lista de pendientes; se hace cuando terminen los pendientes.

## Qué junta (todo sale de tablas que ya existen; no se lee nada nuevo de afuera)
| Bloque | De dónde | Qué muestra |
|---|---|---|
| Ventas por canal y empresa | `contabilium_comprobantes` (FC + COT − NC, columnas `neto`, `moneda`, `tc`), `ml_account_metrics`, `shopify_daily` / `shopify_pedidos` | Mes contra mes anterior y contra el mismo mes del año pasado; directa / Mercado Libre / Shopify; por empresa (POLIPLAST, COMARG, FOAMFACTORY, POLIOCHO) |
| Vendedores y objetivos | lo mismo que Gerencia → Ventas | Avance del objetivo por persona |
| Mercado Libre | `ml_account_metrics`, `ml_item_economics`, `ml_item_health`, reputación, TACoS (`ml-ads:*`) | Ventas, conversión, comisión real, lo que queda, TACoS, publicaciones con calidad baja |
| Shopify | `shopify_pedidos`, `shopify_products` | Pedidos, facturado, productos sin stock / fuera de la regla ML − 10 % |
| RADAR | `src/radar.mjs` (mismo cálculo que la pantalla) | Cuántas oportunidades por canal al cierre, las 10 mejores y cuántas del mes anterior se resolvieron (si se guarda una foto mensual) |
| Competencia y tendencias | `ml_catalog_status`, `ml_competitor_items`, `ml_trends` | Catálogos ganados/perdidos, búsquedas que subieron |
| Cobranzas y saldos | `clientBalances` (Facturación → Saldos), `recibos.*` | Lo que nos deben por antigüedad, lo cobrado, cheques por vencer |
| Stock | Stock → Se termina, bajo el mínimo | Productos por terminarse y en camino |
| Clientes | `clientes_compras`, colas de venta directa | Clientes nuevos, perdidos, reactivados |

## Cómo se genera
1. **Cron del día 1 a las 09:10 (hora argentina)** — `?cron=informe-mensual` en `api/admin-users.js` (no hay lugar para otra función de Vercel: va como acción, como el resto).
2. El servidor calcula los números con las MISMAS funciones de las pantallas (nada de cuentas paralelas) y arma un resumen en JSON de ~40–60 mil tokens como máximo.
3. Una llamada a la IA redacta el texto: «qué pasó, por qué, qué conviene hacer», en palabras simples. Los números van tal cual (la IA no los calcula, solo los explica). Si la IA falla o no hay crédito, el informe sale igual, solo con números.
4. Se guarda en `crm_system_status` key `informe-mensual:<AAAA-MM>` (sin tabla nueva) para verlo después.

## Modelo y costo (precios por millón de tokens, 3/12)
| Modelo | Entrada / salida | Costo por informe (~60 mil de entrada, ~6 mil de salida) |
|---|---|---|
| Claude Haiku 5.5 | US$ 0,10 / 0,50 | ≈ US$ 0,01 |
| **Claude Sonnet 5.5 (recomendado)** | US$ 2 / 10 | ≈ US$ 0,20 |
| Claude Opus 5.5 | US$ 4 / 20 | ≈ US$ 0,36 |

Recomendación: **Sonnet 5.5**, ≈ US$ 0,20 por mes (US$ 2,40 por año). Haiku escribe peor el análisis; Opus no se justifica para un texto mensual. Un botón «Generar de nuevo» con tope de 3 por mes.

## Dónde se ve
- **Gerencia → Resumen**, tarjeta «Informe de <mes>» con el texto y los números (lo ven Gerencia y administradores; cada bloque respeta los permisos de su módulo, como hoy el Resumen).
- **Mail** el día 1 desde el Gmail conectado de Felipe a Felipe, Juan y David (lista editable), con el texto y el link a la app; sin adjuntos ni datos de clientes en el cuerpo más allá de nombres.

## Prioridad
Entra **después** de los pendientes actuales (seguridad, WhatsApp, Recibos fase 2, RRHH semilla, unificaciones de `docs/UNIFICAR_2026-12-03.md`). Orden sugerido dentro de lo nuevo: 1) unificaciones (sacan pantallas y bajan carga), 2) informe mensual, 3) foto mensual del RADAR para medir qué se resolvió.
