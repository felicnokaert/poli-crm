# Revisión 7/12 · Vender y canales (diseño, uso, accesibilidad y velocidad)

**Qué miré:** Inicio, Tareas y Rutina, Ventas (Mis ventas, Resumen, Cargadas a mano, Deudores, Objetivos), Mostrador, Presupuestos, Prospección (todas las pestañas), Clientes y la ficha del cliente, Mapa, Productos (Productos y Mejoras), RADAR, Mercado Libre (todas las pestañas), Shopify (todas las pestañas) y la ventana de Poli.

**Cómo:** la app armada (`dist/`) abierta en Chromium con los datos de prueba (`?demo=1`), en compu (1280 px) y celular (390 px), en claro y oscuro, tocando cada pestaña; en cada una medí desborde horizontal, letra menor a 12 px, botones y campos sin nombre, y pasé **axe** (la herramienta estándar de accesibilidad, reglas WCAG A y AA). Además leí el código de cada pantalla.

**Límite honesto:** sin cuenta en línea, Mercado Libre, Shopify, Productos, RADAR, Mis ventas, Deudores y Mostrador muestran el aviso de «necesita conexión». Esas pantallas las revisé por código, no con datos reales. Poli (el asistente) solo aparece con sesión: lo revisé por código.

---

## Puntajes (1 a 10)

| Módulo | Diseño | Uso (UX) | Accesibilidad | Velocidad |
|---|---|---|---|---|
| Inicio | 8 | 7 | 7 → 8 | 7 |
| Tareas y Rutina | 7 | 6 | 6 → 8 | 6 → 7 |
| Ventas | 7 | 6 | 7 | 7 |
| Mostrador | 7 | 7 | 7 | 8 |
| Presupuestos (cotizador) | 7 | 7 | 7 | 7 |
| Prospección | 6 | 5 | 7 → 8 | 6 |
| Clientes y ficha | 7 | 6 | 5 → 8 | 7 |
| Mapa | 6 | 5 | 7 | 6 |
| Productos y RADAR | 7 | 7 | 7 | 7 |
| Mercado Libre | 7 | 6 | 7 → 8 | 6 |
| Shopify | 7 | 6 | 7 | 7 |
| Poli (asistente) | 8 | 7 | 6 → 8 | 6 |

(«6 → 8» = cómo estaba y cómo queda con lo arreglado en esta rama.)

**Lo bueno:** a 390 px ninguna pantalla se sale de ancho; el modo oscuro está parejo; los botones casi todos tienen nombre; los avisos de «sin conexión» y de error ya estaban unificados en casi toda la app; el menú del celular con barra de abajo funciona bien.

---

## Lo que arreglé en esta rama (`review-ventas`)

1. **Ventanas (fichas y formularios) usables con teclado y lector de pantalla.** La ficha del cliente, «Nueva tarea», «Registrar venta», «Registrar conversación», el detalle de conversación y la búsqueda global: al abrirse el foco entra en la ventana (antes quedaba en la lista de atrás), Tab no se escapa a la pantalla de atrás, al cerrar vuelve al botón que la abrió y la ventana se anuncia con su título. Si hay dos ventanas abiertas, Escape cierra solo la de arriba (antes cerraba las dos). Se hizo en un solo lugar (`useModalEscape` en `src/app-shared.jsx`), así que vale para todas las que lo usan.
2. **Avisos de «sin conexión» iguales en todas partes.** Mercado Libre usaba un ícono de globito de charla y texto gris claro; Mostrador un recuadro verde. Ahora los dos usan el mismo aviso que el resto de la app.
3. **Contraste (texto que no se leía bien):** días de fin de semana del Calendario, títulos chicos de «Sugerencias para vender» en la ficha, los textos de «vacío» de toda la app, el nombre del agente en la Mesa (ahora un puntito de color + texto oscuro), y la burbuja gris «No automatizar» de la matriz de Automatizaciones. En oscuro, el veredicto de cada idea de Automatizaciones ahora se lee.
4. **Letra mínima de 12 px:** el «Meta: 15» de las tarjetas de números de Inicio estaba en 11,7 px.
5. **Estructura para lectores de pantalla:** el Calendario decía ser una «grilla» sin filas (error grave para lectores), los filtros de Respuestas rápidas se anunciaban como pestañas sin serlo (ahora son botones que dicen si están marcados) y el gráfico de burbujas decía ser una imagen pero tenía botones adentro.
6. **Poli:** la conversación ahora se anuncia sola cuando llega una respuesta (antes un lector de pantalla no se enteraba) y Escape ya no cierra Poli si hay una ficha abierta encima.
7. **Textos:**
   - La ficha del cliente repetía la misma frase dos veces en «Próxima pregunta»: ahora sale una.
   - Prospección mostraba botones apagados que decían «Armar los mails de 0 prospecto(s)» y «Buscar mails (0 por leer)»: ahora solo aparecen cuando hay algo para hacer, con singular/plural correcto.
   - La pestaña «Objetivos · falta tu unidad» de Ventas ahora es «Objetivos» con un puntito rojo (al pasar el mouse explica qué falta).
8. **Tareas más livianas:** ordenar y filtrar la lista se hacía en cada tecla y cada redibujo; ahora solo cuando cambian las tareas o el filtro.

Pruebas: 2509/2509, build y prueba de humo (compu y celular) en verde. Después de los cambios axe no marca nada en las pantallas revisadas, salvo un detalle de color en oscuro que se corrigió con un ajuste visual.

---

## Recomendaciones, de más a menos conveniente (impacto × esfuerzo)

| # | Qué | Por qué | Esfuerzo |
|---|---|---|---|
| 1 | **Prospección: sacar el párrafo explicativo de arriba y dejar 3 pestañas en vez de 4 + subpestañas + chips.** Hoy hay pestañas (Hoy/Prospectos/Mensajes/Ajustes), dentro subpestañas (Lista/Buscar con IA/Limpieza) y dentro chips que se cortan a los costados («Se pasaron de su f…»). Propuesta: «Hoy» (cola del día + orden de llamada), «Prospectos» (lista con filtros; buscar con IA y limpieza como botones arriba) y «Mensajes y ajustes». El párrafo de 5 renglones pasa a un «¿Cómo funciona?» plegado. | Es la pantalla más usada por comerciales y la que más cuesta entender. | Medio |
| 2 | **Mercado Libre: nombres de pestañas en criollo.** «SKU», «RADAR» y «Mercado» no dicen qué hay adentro. Propuesta: «Códigos» (o «Sin código»), «Qué hacer» y «Competencia». Además se ve a la vez el desplegable «Cuenta» y los chips de cuentas en compu: dejar uno solo. | Menos dudas al entrar; nadie pregunta «qué es SKU». | Chico |
| 3 | **Mapa duplicado.** «Mapa» en el menú abre Clientes con la pestaña Mapa, con dos filas de pestañas (Empresas… y Aplicadores/Ventas/Prospectos, que se corta en el celular). Propuesta: que Mapa sea solo el mapa con un selector «Qué ver: aplicadores / clientes / prospectos». | Unificar (criterio de Felipe). | Chico |
| 4 | **Clientes: la columna «Clasificación» dice «A confirmar» en casi todas las filas.** Mientras no esté clasificada, que no ocupe columna: un chip «Sin clasificar» al lado del nombre y un filtro. | Menos ruido, se ve lo importante (familia, temperatura). | Chico |
| 5 | **Ficha del cliente: ordenar por lo que se usa.** Hoy arriba están Clasificación, «Marqué que coticé hoy», «Sugerencias para vender» y «Base técnica» antes de lo que el comercial busca (última compra, saldo, contactos, próximo paso). Propuesta: arriba «Última compra · Saldo · Próximo paso», después contactos, y las sugerencias plegadas. | La ficha se abre muchas veces por día; ahorra bajar. | Medio |
| 6 | **Tareas: listas «Completadas» y «Todas» sin tope.** Se dibujan todas las tareas juntas (con meses de historia pueden ser cientos). Usar el paginador que ya existe (`Pager`) con 50 por página. | Pantalla más rápida en celulares viejos. | Chico |
| 7 | **Fila «Mar del Plata · Villa Domínico» debajo de cada título en el celular.** Ocupa un renglón en todas las pantallas. En el celular podría ir dentro del menú o en Inicio solamente. | Más lugar útil arriba. | Chico |
| 8 | **Ventas → Objetivos:** los 4 desplegables de distinto ancho y el campo «meta» sin etiqueta visible. Ponerlos en una grilla pareja con etiquetas («Período», «Medir por», «Unidad», «Familia», «Meta»). | Se entiende sin explicación. | Chico |
| 9 | **Ventas → Resumen en el celular:** el gráfico de barras no muestra meses ni valores; al tocar una barra debería mostrar el mes y el monto (hoy solo con el mouse). | Regla de QA: los gráficos tienen que poder tocarse. | Chico |
| 10 | **Peso de la app al abrir.** El archivo principal pesa ~910 KB (sin comprimir) y 2,5 s después de abrir se bajan en segundo plano todas las pantallas (incluidas Excel, PDF y el 3D del depósito, ~2 MB). En datos móviles conviene precargar solo las 5 de la barra de abajo y lo demás al entrar. | Menos datos y batería en el celular. | Medio |
| 11 | **Automatizaciones:** «Quick win opcional» está en inglés. Proponer «Rápida (opcional)». | Idioma parejo. | Muy chico |
| 12 | **Ventanas grandes en el celular** (ficha, nueva tarea): que ocupen toda la pantalla con la barra de título fija y el botón Guardar abajo fijo, como una app. | Hoy hay que bajar para encontrar «Guardar». | Medio |

---

## Ideas audaces

- **«Modo llamada» para comerciales:** una sola pantalla a pantalla completa en el celular que va pasando los clientes de la Cola del día de a uno: nombre, última compra, el mensaje listo, botón grande «Llamar / WhatsApp» y después tres botones gigantes «Hablé / No atendió / No le sirve». Junta Cola del día, Orden de llamada y la ficha. Es lo que más horas ahorra.
- **Inicio que cambia según la hora:** a la mañana «Plan de hoy» y la cola; a la tarde «Cierre del día» arriba. Hoy todo está siempre en el mismo orden.
- **Un único «Qué hacer» por cliente en la ficha** (de RADAR, Cola del día, sorpresa, deuda y cotización abierta) en una tarjeta con un solo botón. Hoy esas señales están repartidas en 4 pantallas.
- **Buscador global que actúe:** escribir «tarea llamar a X mañana» o «venta X 500 USD» en Ctrl+K y que arme la tarea o abra la venta precargada.

---

## Pendiente que no toqué (para no cambiar comportamiento sin OK)

- Los modales de Por revisar e Historial (fuera de este alcance).
- Reorganizar pestañas de Prospección, Mercado Libre y Mapa (cambia dónde está cada cosa: decide Felipe).
- Paginado de Tareas y precarga selectiva (fácil, pero cambian lo que se ve o cuándo se baja).
