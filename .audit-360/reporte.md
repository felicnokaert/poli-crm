# Revisión de celular (360×844)

- Fecha: 2026-12-09 21:50 UTC · tardó 281 s
- Pantallas del menú: 30 · vistas revisadas (pantallas + pestañas + formularios «Nuevo», en claro y oscuro): 318
- Vistas con algo que se sale de la pantalla: **6** · con botones o campos muy angostos/altos: 18

## Se sale de la pantalla

Pantalla → problema → elemento

### Inicio (arranque) (claro) · captura: `.audit/claro-inicio-arranque.png`
- se sale 11 px (ancho 105 px) → `form.day-mode-add > button.secondary` «Agregar»

### Inicio (claro) · captura: `.audit/claro-inicio.png`
- se sale 11 px (ancho 105 px) → `form.day-mode-add > button.secondary` «Agregar»

### Datos y conexiones › Contabilium (claro) · captura: `.audit/claro-datos-y-conexiones-contabilium.png`
- se sale 16 px (ancho 349 px) → `div.table-scroll > table.sales-history-table` «Empresa Historial Llegó hasta Guardados Última vez»
- se sale 16 px (ancho 349 px) · arrastrado por su contenedor → `table.sales-history-table > thead` «Empresa Historial Llegó hasta Guardados Última vez»
- se sale 16 px (ancho 349 px) · arrastrado por su contenedor → `thead > tr` «Empresa Historial Llegó hasta Guardados Última vez»
- se sale 16 px (ancho 59 px) · arrastrado por su contenedor → `tr > th` «Última vez»

### Inicio (arranque) (oscuro) · captura: `.audit/oscuro-inicio-arranque.png`
- se sale 11 px (ancho 105 px) → `form.day-mode-add > button.secondary` «Agregar»

### Inicio (oscuro) · captura: `.audit/oscuro-inicio.png`
- se sale 11 px (ancho 105 px) → `form.day-mode-add > button.secondary` «Agregar»

### Datos y conexiones › Contabilium (oscuro) · captura: `.audit/oscuro-datos-y-conexiones-contabilium.png`
- se sale 16 px (ancho 349 px) → `div.table-scroll > table.sales-history-table` «Empresa Historial Llegó hasta Guardados Última vez»
- se sale 16 px (ancho 349 px) · arrastrado por su contenedor → `table.sales-history-table > thead` «Empresa Historial Llegó hasta Guardados Última vez»
- se sale 16 px (ancho 349 px) · arrastrado por su contenedor → `thead > tr` «Empresa Historial Llegó hasta Guardados Última vez»
- se sale 16 px (ancho 59 px) · arrastrado por su contenedor → `tr > th` «Última vez»

## Botones o campos muy angostos (< 32 px) o más altos que la pantalla

- Ventas › Resumen (claro) → angosto: 24 px de ancho → `div.sales-sum-bars > button.sales-sum-col` «Ene: vendido $ 7.494.000, sin objetivo»
- Tareas › Ideas (claro) → angosto: 18 px de ancho → `div.matrix-chart > button.matrix-bubble` «1. Aviso diario si una línea de WhatsApp se desconecta»
- Productos (claro) → angosto: 22 px de ancho → `span.stock-tip > button.stock-info` «Qué significa cada color»
- Shopify (claro) → angosto: 12 px de ancho → `div.ml-toolbar > button.hook-dot.off` «Aviso de pedidos apagado: tocá para activarlo»

Limitación: la app corre con una sesión falsa de administrador y tablas vacías; lo que solo aparece con datos no se revisa (con `--demo` se suman los datos de ejemplo).