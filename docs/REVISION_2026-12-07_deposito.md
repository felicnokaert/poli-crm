# Revisión de Depósito, Logística y Entregas (7/12)

Para Felipe. Miré las pantallas que usan los chicos del depósito en el celular: Stock (todas las pestañas), Se termina, Conteo, Dosificado, Etiquetas, Zonas, Reclamos y Devoluciones, Entregas completa (Inicio, Cargar remito, Pedidos, Detalle, Expedición, Calendario, Firma, Sin asignar, Ajustes) y Gerencia → Stock y Equipo.

**Cómo lo probé:** Entregas la abrí entera con la maqueta (datos de mentira) en celular (390 px) y compu (1280 px), en modo claro y oscuro: 28 pantallas, midiendo el tamaño de cada botón, la letra y si algo se sale de la pantalla. Las pantallas de Logística y Stock del CRM las revisé leyendo el código y los estilos (para abrirlas hace falta una sesión real, y no se puede desde acá). Las consultas a la base de la app de conteo las verifiqué contra la base real **solo leyendo**.

Rama: `review-deposito` (sin publicar, sin tocar la base).

---

## Notas por módulo (1 a 10)

| Módulo | Diseño | Uso para operarios | Accesibilidad | Velocidad |
|---|---|---|---|---|
| Entregas → Expedición | 8 | 7 → **8** | 6 → **7** | 7 → **8** |
| Entregas → Pedidos / Detalle | 8 | 7 | 6 → **7** | 8 |
| Entregas → Cargar remito | 8 | 8 | 7 | 8 |
| Entregas → Calendario | 7 | 6 | 5 → **6** | 8 |
| Entregas → Ajustes | 7 | 5 → **7** | 5 → **6** | 9 |
| Etiquetas (escáner) | 8 | 8 | 6 → **7** | 6 → **8** |
| Devoluciones | 7 | 7 | 6 → **7** | 6 → **8** |
| Dosificado | 7 | 7 | 6 → **7** | 8 |
| Conteo | 7 | 8 | 6 | 8 |
| Stock (todas las pestañas) | 7 | 6 | 6 | 5 → **7** |
| Zonas / Reclamos | 7 | 7 | 6 | 8 |
| Gerencia → Stock / Equipo | 8 | 7 | 7 | 8 |

(La flecha es «antes → después de lo que arreglé».)

En general está prolijo: no hay errores al abrir ninguna pantalla, nada se sale del ancho del celular y el modo oscuro anda en todas. Lo que más falla es lo mismo en todos lados: **botones chicos para usar con guantes** y **letra de 9 a 11 px** en etiquetas y calendario.

---

## Lo que arreglé

1. **Stock perdía 311 productos de Dosificado (error real).** La base de la app de conteo devuelve como mucho 1.000 filas por consulta, aunque se le pidan 10.000. El catálogo de Dosificado ya tiene 1.311, así que Stock → «Faltan en conteo y dosificado» y el desglose de kits en Clasificar trabajaban con 311 productos de menos. Ahora Stock lee de a 1.000 hasta traer todo. Lo mismo para las líneas de Dosificado, los escaneos de etiquetas y las devoluciones de 90 días (hoy son menos de 1.000, pero en unas semanas se iban a cortar en silencio y el stock «salió por Mercado Libre» iba a dar de menos).
2. **Consultas con el celular apagado.** Etiquetas preguntaba cada 15 s, Devoluciones cada 20 s, Pendientes y el tablero cada 60 s, y Entregas (Expedición, mostrador) cada 45-60 s, aunque la pantalla estuviera bloqueada en el bolsillo. Ahora con la pantalla apagada no consultan y, al volver, refrescan enseguida. Menos batería y menos datos móviles para los chicos; la cola de escaneos sin señal sigue igual.
3. **Pedidos de mostrador tapaban Expedición.** Braian tenía que bajar por todos los pedidos ya contestados antes de llegar a «Para despachar». Ahora arriba quedan solo los que esperan respuesta; los respondidos van plegados en «Ya respondidos (N)». El que se acaba de contestar se queda a la vista con su «Todo ok enviado».
4. **Entregas en el celular, botones más grandes:** Guía, Ajustes y Salir de la barra de arriba pasaron de 18-24 px a 44 px y separados (antes era fácil cerrar sesión sin querer); filtros por depósito y chips de Pedidos y Calendario a 40 px; casillas de «Seleccionar» en Expedición de 22 a 28 px; letra mínima de los globitos y eventos del calendario un poco más grande.
5. **Ajustes de Entregas:** la X para quitar un operario o un depósito medía 13 px y lo borraba al primer toque. Ahora es más grande y pregunta «¿Quitar a Marcos de la lista?».
6. **Logística en el celular:** la X para quitar una foto de devolución, la X de quitar renglón en Dosificado, las de los cortes y los desplegables de Reclamos y Escaneo masivo pasaron a 32-44 px.
7. **Lectores de pantalla y foco:** el buscador de Pedidos, el comentario del pedido y los campos de Ajustes tienen nombre; el recuadro que marca dónde estás con el teclado ahora se ve (antes era un celeste casi transparente).

Pruebas: CRM 2.509 de 2.509, compilación y prueba de humo (compu y celular) bien. Entregas 146 de 146 y compilación normal y «modo conteo» bien.

---

## Lo que recomiendo (ordenado por impacto ÷ esfuerzo)

| # | Qué | Impacto | Esfuerzo |
|---|---|---|---|
| 1 | **Ventas del CRM con el mismo tope de 1.000 filas.** Stock lee remitos de Entregas de 90 días con `limit(3000)`; Etiquetas lee escaneos de la semana con `limit(3000)` y el tablero de 8 días con `limit(5000)`. Hoy alcanzan, pero con 6 cuentas de ML en temporada alta se cortan solos. Pasarlos a lectura por páginas como hice en Stock. | Alto | Bajo |
| 2 | **Calendario de Entregas en el celular:** los eventos se leen en 10 px dentro de cada día. Para operarios conviene que en celular abra directo la vista «Lista del día» (ya existe CalendarioDia) en vez de la grilla del mes. | Alto | Bajo |
| 3 | **Tabla de Stock en el celular:** es una planilla ancha (Villa Domínico, Mar del Plata, Contabilium, salió por remito/ML). En el celular conviene una tarjeta por producto con «Hay ≈ N» grande y lo demás plegado, y un buscador arriba fijo. | Alto | Medio |
| 4 | **Stock carga todo de una:** al abrir trae catálogo, ventas, precios, costos, conteos, dosificado, etiquetas, devoluciones y remitos (10+ consultas, varias de miles de filas). Que cada pestaña cargue lo suyo recién al entrar. | Medio | Medio |
| 5 | **Pedidos de Entregas: chips de estado de 11,5 px** (Preparando, Sin imprimir, Falta guía). Son la información más importante de cada tarjeta: subirlos a 13 px en celular. | Medio | Bajo |
| 6 | **Contraste del filtro de depósito:** los chips sin elegir están al 75-90 % de opacidad; al sol se pierden. Mejor colores llenos y un tilde en el elegido. | Medio | Bajo |
| 7 | Cabeceras de tablas (Etiquetas, Stock, Gerencia) en 11 px mayúsculas: subir a 12 px. | Bajo | Bajo |
| 8 | Etiquetas: el resultado del escaneo podría ocupar toda la pantalla un segundo con verde/rojo y vibración (ya suena), para que se entienda de reojo con la caja en la mano. | Medio | Bajo |

---

## Ideas más audaces

- **Modo depósito:** un tilde «Uso con guantes» que agrande todo (botones de 56 px, letra 17 px) solo en ese celular. Un solo cambio de estilo, sin tocar las pantallas.
- **Escanear para despachar:** en Expedición, escanear el código del remito o la etiqueta del bulto abre directo ese pedido en «Despachar». Cero búsqueda, cero tipeo.
- **Una sola cola del día para expedición:** hoy el operario mira Expedición (Entregas) y Etiquetas (ML) por separado. Una lista única «Lo que sale hoy» con los dos, ordenada por hora de corte, con el mismo botón grande de «Listo».
- **Pantalla del depósito (el monitor):** que muestre en grande lo que falta para el próximo corte de ML y los pedidos de Entregas que llevan más de 24 h sin moverse, con colores que se vean desde lejos.
- **Aviso por voz:** al escanear un envío cancelado, que el celular diga «Cancelado, no despachar» además del sonido.

---

## Lo que no pude probar

- Las pantallas de Logística y Stock del CRM con datos reales: hacen falta una sesión de administrador y la base, que desde acá no se pueden abrir. Se revisaron por código y estilos.
- La cámara (escáner de etiquetas y foto del remito) en un celular de verdad.
- Si la base del CRM también corta en 1.000 filas (la de conteo sí, lo comprobé). Por eso el punto 1 de recomendaciones.
