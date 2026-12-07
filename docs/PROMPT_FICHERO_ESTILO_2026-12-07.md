# Pedido para el chat del Fichero: que se vea como Poliplast App

Pegale esto al chat que mantiene el fichero (`https://poliplast2026.github.io/fichero-berazategui/`).

---

Hola. El fichero ahora también se usa **adentro de Poliplast App** (Depósito → Fichar, en un marco). Funciona bien: no hay que tocar la lógica, el PIN, el reconocimiento de cara, la ubicación ni la planilla. Solo el **estilo**, para que parezca parte de la app y no una página aparte (hoy es azul marino oscuro y botones de colores fuertes).

**Cómo saber que está adentro de la app:** la dirección llega con `?embed=poliplast&tema=light` o `&tema=dark`. Si `embed=poliplast`:
- Fondo **transparente** o `#f6f6f6` en claro / `#141416` en oscuro (sin el azul marino), sin márgenes grandes.
- Si `tema=dark` usar el oscuro; si `tema=light` el claro. Sin `embed` puede quedar como hoy.

**Estilo de Poliplast App:**
- Letra **DM Sans** (Google Fonts), números con `font-variant-numeric: tabular-nums`.
- Rojo de marca `#ed1c24` (acento, no para todo). **El relleno de un botón con texto blanco encima va en `#d11920`** (contraste 5,4:1, AA); `#ed1c24` con blanco da 4,4:1 y no llega. El resto de los usos del rojo quedan igual. Texto `#3d3e40`, texto secundario `#6b6c70`, bordes `#d9e2dd`.
- Tarjeta blanca (`#fff`; oscuro `#1c1c1f`), borde de 1 px, radio 10 px, sombra suave, ancho máximo 420 px centrada.
- Botones de 48 px de alto (se usan con guantes y en el celular), radio 10 px, texto en negrita.
- Los 4 botones de marcar **no** en verde/naranja/celeste/rojo fuertes: un botón principal grande con la acción que corresponde ahora (por ejemplo «Marcar entrada» si todavía no marcó, «Vuelta de almorzar» si salió a almorzar), en rojo de marca; los otros, secundarios (blanco con borde). Así no se toca el equivocado.
- Los 3 puntitos de Entrada · Almuerzo · Salida: pasarlos a una línea de pasos con la hora al lado de cada uno cuando ya se marcó (ej. «Entrada 07:58 ✓»).
- Mensajes de error y de éxito: franja con fondo suave (éxito verde `#1f9d55` sobre `#e8f5ee`, error `#b42318` sobre `#fdecea`), con texto claro («Listo, Marcos: entrada marcada a las 07:58»).
- Accesible: foco visible, contraste AA, botones con texto (no solo íconos), `prefers-reduced-motion` respetado.

**Dos cosas más (no son de estilo, pero salen al usarlo adentro de la app):**
1. **Nombre:** dice «Fichero Berazategui». El depósito ahora es Villa Domínico (Magdalena 962): cambiar el título a «Fichero Villa Domínico» (o solo «Fichero»). El link puede quedar igual.
2. **Equipo compartido:** adentro de Poliplast App lo usa la cuenta de Expedición, que comparten 5 personas en la misma compu/tablet. Además, el navegador guarda los datos de una página dentro de otra por separado: aunque el celular ya esté registrado en el fichero suelto, adentro de la app aparece «Primera vez en este celular — registrate». El riesgo es que alguien se **registre de nuevo** y quede duplicado (fichadas partidas en dos usuarios). Con `embed=poliplast`:
   - En lugar de «registrate», mostrar primero la **lista de personas ya registradas** (o «Ya me registré: vincular») y que cada uno elija su nombre, ponga el PIN y la cara.
   - Registrar una persona nueva, solo con un paso extra (que no sea lo primero que aparece).
   - Después de fichar, volver a la lista (el próximo que pase elige su nombre), sin quedar «pegado» en la persona anterior.

**No cambiar:** dónde guarda (la hoja «Fichajes»), el PIN, la cara, la ubicación, los nombres de los movimientos ni el link (Poliplast App apunta a esa dirección).

Cuando lo publiques, avisá: se prueba adentro de Poliplast App en claro y en oscuro, junto con la cámara y la ubicación (el marco de la app ya tiene `allow="camera; geolocation"`).
