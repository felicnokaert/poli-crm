# Informe único: lo que se pisa en Poliplast App y qué propongo (1/12/2026)

Junta los 4 reportes:
- General: `docs/REPORTE_MODULOS_APP.md` (#371).
- CRM: `docs/REPORTE_MODULOS_CRM.md` (#378).
- Logística: `docs/REPORTE_MODULOS_LOGISTICA.md` (#377).
- Recibos: poli-recibos `docs/REPORTE_MODULO_RECIBOS.md` (#15).

No se fusiona nada sin el OK de Felipe. Va ordenado por cuánto simplifica el día a día.

## A. Un dato, un lugar (lo más importante)

| # | Qué se pisa | Propuesta | Quién |
|---|---|---|---|
| A1 | **Costo**: el de cada publicación de ML cargado a mano, `product_costs` (compras y Contabilium) y los costos a mano del Motor de precios. | Un solo costo por SKU en `product_costs`, con su fuente (compra > Contabilium > a mano). ML y el Motor lo leen; si se carga a mano, se carga ahí. | CRM + Logística |
| A2 | **Precio**: lista vigente del cotizador, Motor de precios, regla ML − 10 % en Shopify y el precio de Contabilium que muestra Productos. | La lista vigente es la única fuente. El Motor propone y «aplica a la lista»; ML − 10 % es una regla del canal que lee la lista; Contabilium se muestra solo para comparar. | Logística |
| A3 | **Qué vendimos**: Ventas (carga del comercial), Facturación (comprobantes de Contabilium), Ranking (renglones) y la columna Ventas de Stock. | Facturación = la verdad de lo facturado. Ranking y Stock usan el mismo cálculo (una vista). Ventas queda para la comisión de cada comercial. | CRM + Logística |
| A4 | **Pago a proveedores**: Compras marca la orden pagada y Recibos tiene Salidas → proveedores. | El pago se carga UNA vez en Recibos (Salidas) y Compras lo muestra vinculado a la orden. | Logística + Recibos |
| A5 | **Tipo de cambio**: BNA en vivo (/api/dolar), hoja TC de Recibos y el valor guardado en cada cotización u orden. | Tabla `tipo_cambio` con un cron diario del BNA; todos leen de ahí. Lo guardado en cada documento queda como foto de ese día. | CRM |
| A6 | **Contabilium sincronizado dos veces** (CRM y Recibos). | El CRM es el dueño; Recibos lee por empresa + CUIT. Se hace con la migración de Recibos, después de la presentación. | Recibos |

## B. Un solo lugar para mirar

| # | Qué se pisa | Propuesta |
|---|---|---|
| B1 | **Avisos** en 4–5 lugares: Qué atender hoy, campanita, Mi día / Plan de hoy / Radares y Trello. | `crm_alerts` como única fuente. La campanita es el buzón de cada persona; Qué atender hoy es la vista de administrador; Trello, solo una salida (si se sigue usando). |
| B2 | **«A quién contactar»** en 3 lugares: Cola del día, radares de Inicio y las tareas automáticas de las 03:00. | Que el mantenimiento NO cree tareas por esas señales; la Cola del día es la lista de trabajo e Inicio muestra solo el número con un link a la cola. |
| B3 | **Tareas** en Tareas, Rutina, Cierre del día, Mi día, Plan de hoy y Trello. | Una sola tarjeta «Hoy» en Inicio (Mi día + Plan de hoy). |
| B4 | **Inicio de Recibos** (Hoy, Tablero, Resumen). | Tarjeta «Cobranzas de hoy» en el Inicio de la app (Recibos #12) y se sacan esas tres pantallas. |
| B5 | **Guías** en 4 lugares (/guia, /guia-app, crm-guide del asistente, guía de Recibos). | Una sola /guia con una sección por módulo; el asistente lee de ahí. |

## C. Orden técnico (no cambia lo que ve la gente)

| # | Qué | Propuesta |
|---|---|---|
| C1 | **Dos sistemas de permisos** (perfiles + excepciones) y listas de módulos viejas (techdocs, mejoras, «Qué mejorar»). | Una sola lista de módulos, la del menú; el perfil da la base y las excepciones ajustan. Borrar los nombres viejos. |
| C2 | **Archivos que nadie usa**: CotizadorFrame, EntregasFrame, RecibosHub, board-model y unified-commercial-catalog. | Borrarlos. |
| C3 | **Crons** (73 en total): contabilium-api-probe ya no sirve; contabilium-ml-1…4 si la carga histórica terminó; los 16 de entrenamiento después del 20/12. | Sacar contabilium-api-probe ya. Los otros, en su fecha. |
| C4 | El entrenamiento del asistente tiene «hasta el 25/11» en el código; el 20/12 está solo en lo guardado. | Poner el 20/12 en el código. |
| C5 | Tres bases de datos y tres formas de entrar. | Seguir el plan de unificación: Recibos y conteo con los mismos permisos; links viejos (Netlify, poli-entregas) de baja con fecha. |

## D. Para decidir (Felipe)

1. **Avisos (B1):** ¿la campanita como único buzón? ¿Trello sigue o se apaga?
2. **Pago a proveedores (A4):** ¿quién los carga hoy y dónde?
3. **Pausa global de lo automático:** el 27–28/11 pediste sacarla («Sacar Pausar todo lo automático»). Hoy ya no está en ninguna pantalla, pero el servidor sigue respetándola. El CRM recomienda volver a ponerla como interruptor de emergencia, solo para administradores. **Mi recomendación:** un botón chico en Datos y conexiones, no en Inicio.
4. **Cola del día vs tareas (B2):** ¿la cola es la lista de trabajo y se dejan de crear tareas automáticas?
5. **«Cómo queda la app»:** ¿la sacamos (ya está la hoja de ruta)?
6. **Fecha de corte de los links viejos** (app de conteo en Netlify, poli-entregas suelto).

## E. Plan sugerido

- **Esta semana** (sin decisiones): C2, C3 (probe), C4 y la parte técnica de C1.
- **Con tu OK**: A1 y A2 (costo y precio únicos), B1 y B2 (avisos y contactos), B4 (Inicio de Recibos).
- **Después de la presentación**: A6 y C5 (migración de Recibos), A5 (tipo de cambio).
