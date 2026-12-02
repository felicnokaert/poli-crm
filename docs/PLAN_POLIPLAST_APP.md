# Plan: Poliplast App (una sola app para toda la empresa)

Acordado con Felipe el 25/11/2026. Este documento es el punto de partida del chat «Poliplast App». Mientras tanto, el chat del CRM
sigue con las mejoras de lo que ya existe (CRM, Entregas) y el chat de conteo con la app de conteo.

## Idea

Hoy hay tres links: el CRM (poli-crm.vercel.app), la app de conteo (poliplast-conteo-stock.netlify.app) y Poli-Recibos (en armado).
La idea es **una sola app, «Poliplast App»**, donde cada empleado ve solo los módulos que le corresponden. A futuro la empresa compra
poli-app.com.ar y se apunta ahí; los links viejos reenvían solos.

- La casa común es este repositorio (poli-crm): ya tiene usuario por persona, permisos por módulo (module_access, Más → Datos → Equipo
  y cuentas) y Vercel no gasta créditos al publicar.
- Todos los empleados tienen usuario propio, **excepto expedición**: una cuenta compartida (expedicion@) y adentro eligen quién son y
  desde qué depósito (como hoy la app de conteo), así lo usan en su celular, el de un compañero o el de la empresa sin loguearse cada uno.
- El nombre «CRM» desaparece de la app: pasa a llamarse **Poliplast App** (el link no se puede cambiar hasta tener el dominio).

## Reglas de trabajo

1. **Nadie se entera** hasta que Felipe diga: se arma en un link de prueba de Vercel que solo conoce Felipe
   (felipe@grupopoliplast.com.ar). Lo que está andando (CRM, conteo, Entregas) no se toca hasta que Felipe diga «pasamos».
2. Lo único visible antes es diseño: gráficos, UX/UI y estilo se mejoran también en los links actuales (no doble trabajo).
3. **Antes de cada paso que afecte a otra persona (ej. Diego) se lo prueba Felipe primero** (local o link de prueba) y él va diciendo.
4. El chat de Poliplast App coordina; los chats de conteo y de recibos siguen trabajando en SUS módulos y se avisan entre sí
   (send_message entre sesiones) para no pisarse.
5. Primero se arma en «papel» el orden de módulos y submódulos; después se ejecuta por etapas, cada una con pruebas.

## Decisión 28/11 (Felipe): UNA app nativa, sin apps adentro

«No quiero que una app esté dentro de otra… no quiero que sea un rompecabezas. Poliplast App es la aplicación y ya.»
Entregas, conteo, etiquetas, dosificado, recibos y cotizador fueron **pruebas piloto**. Cada uno pasa a ser un **módulo nativo** de
Poliplast App: mismo código (este repositorio), mismo login, mismo menú, mismo diseño, sin iframes ni builds metidos en `public/`.
Cuando un módulo ya vive nativo y Felipe lo aprueba, su app piloto se apaga (el link viejo reenvía a Poliplast App).

Orden:
1. **Entregas**: su código ya está en `entregas/` (React + TS): sus pantallas se importan como componentes del menú, con la sesión y el
   cliente de Supabase de la app (sin `crm:sesion`, sin alto por mensajes).
2. **Etiquetas, Conteo y Dosificado**: se pasan las pantallas de poliplast-app a este repositorio (con el chat de Logística). Su base
   (coldwrbfxpdfutbekysr) se sigue leyendo al principio con su propio cliente; unificar bases después.
3. **Cotizador**: sus pantallas pasan a ser el módulo Cotizador (hoy otro repositorio en iframe).
4. **Recibos**: lo último (Next.js con lectura de comprobantes en el servidor; hay que acomodarlo al límite de 12 funciones de Vercel).

Esto reemplaza el paso 3 de las Etapas («primero mostrados como hoy Entregas; después nativos»): se va directo a nativo.

## Menú propuesto (estilo Contabilium, por grupos)

| Grupo | Módulos (submódulos) |
|---|---|
| Inicio | Panel personal (ver abajo) |
| Ventas | Ventas, Cotizador, Prospección, Clientes y contactos, Mapa |
| Canales online | Mercado Libre, Shopify, Productos, Centro de mejoras |
| Logística | Entregas (Pedidos · Expedición hoy · Calendario · Tablero), Etiquetas (Escaneo · Pendientes · Devoluciones · Cortes), Conteo, Dosificado |
| Administración | Recibos (cuando esté listo), Compras (futuro), Facturación (futuro) |
| Equipo | Tareas, Academia, Base técnica |
| Configuración | Perfil, Equipo y cuentas (roles y permisos), Conexiones |

El menú tiene que seguir siendo liviano con muchos módulos: grupos plegables, solo lo que la persona tiene habilitado, buscador (Ctrl+K).

## Roles (conjuntos de módulos; después se ajusta por persona)

- **Administrador**: todo.
- **Comercial**: Ventas, Canales online, Entregas (vista de vendedor), Equipo.
- **Jefe de depósito (Diego)**: Logística completa (Entregas completa, Etiquetas, Conteo, Dosificado), reportes del depósito. Sin datos de ventas.
- **Expedición** (cuenta compartida + «¿quién sos? / ¿qué depósito?»): Logística sin cargar remitos; casi lo mismo que hoy en la app de conteo.
- **Administrativo**: a definir con Felipe (Recibos, Facturación…).

## Inicio (para TODOS)

- Se arma solo con los módulos que tiene la persona (expedición no ve tarjetas de ventas).
- Cada persona puede **ordenar** sus tarjetas (arriba/abajo, mostrar/ocultar). Es lo único que cualquiera puede editar de la app.
- Con IA: detectar qué usa cada uno y sugerir/reordenar según su uso (siempre dentro de sus módulos).

## Asistente según el usuario

- El asistente se adapta a los módulos de la persona: **nunca** le pasa datos de módulos que no tiene (ej. expedición no puede
  preguntar cuánto compró un cliente). Esto se controla en el SERVIDOR (qué contexto se arma y qué tablas se leen), no solo en el texto
  del prompt.
- Para cada rol ayuda con el uso de la app en sus módulos (expedición: cómo despachar, subir una guía, firmar un remito…).

## Seguridad (antes de habilitar expedición en Poliplast App)

- Hoy la cuenta expedicion@ puede leer facturación y ~50 tablas del CRM; por eso nunca se entrega su sesión en el navegador.
- Antes de que expedición entre a Poliplast App con esa cuenta hay que **limitar en la base** (RLS) lo que puede leer a lo de Logística.
  Felipe ya dio el OK para hacerlo cuando se llegue a ese paso (25/11). Probar en el link de prueba antes de publicar.
- Ocultar un módulo en el menú NO protege los datos: la protección real son las políticas de cada tabla (atarlas a module_access/rol).

## Bases de datos

- La app de conteo usa otra base de Supabase (coldwrbfxpdfutbekysr). Al principio queda como está y se conecta por API (como hoy
  Entregas para expedición); unificar las bases es para más adelante, sin apuro.
- Entregas ya es un solo código para CRM y conteo (`entregas/`, `vite build --mode conteo`): es el modelo a seguir para los demás módulos.

## Estado de la hoja de ruta (actualizado 30/11)

Hecho (tachado) y lo que sigue. Lo publicado está en producción; lo demás, en el link de prueba.

- ~~Menú por grupos y roles como conjuntos de módulos (Equipo y cuentas; los módulos nuevos solo los ve Felipe hasta habilitarlos)~~
- ~~Entregas nativa (un solo código para CRM, conteo y Poliplast App)~~
- ~~Cotizador nativo (con plantillas compartidas para todo el equipo e historial del cliente desde Contabilium)~~
- ~~Recibos dentro de la app (Resumen, Cheques, Cajas, Pagos por la API de PoliRecibos)~~ · falta: cargar RECIBOS_API_KEY o pasar Recibos a la base del CRM (plan del chat de Recibos, con OK de Felipe)
- ~~Compras: órdenes de compra con estado, pagada aparte de recibida, llegada estimada, origen y transporte; al recibir, pregunta si suma al conteo del depósito~~
- ~~Compras: «Qué se termina» (consumo 30/60/180 días, lo que está en camino se descuenta de la sugerencia)~~
- ~~Productos → Costos y kits: costo de Contabilium todas las madrugadas; la última compra recibida con costo lo reemplaza; kits de Dosificado por sus componentes~~
- ~~Compras: leer con IA la orden, factura, remito o presupuesto del proveedor (PDF o foto) y dejar una orden en borrador~~
- ~~Compras: comparar la orden con la factura del proveedor (coincide / cantidad o precio distinto / no pedido / no facturado), compensar o confirmar, y vincular el código del proveedor a nuestro SKU (tabla supplier_codes)~~ · falta: que lo pruebe Compras con facturas reales
- ~~Dosificado: borrar solo administrador o jefe de depósito~~
- ~~La COT de Contabilium es una venta (base de clientes, historial, asistente, Cola del día)~~
- ~~Logística: Cortes sin parpadeo, Expedición nunca es administrador, Entregas parciales pasa a Entregas (solo Felipe)~~
- Entregas parciales: pasos 1 a 4 (abajo) · lo lleva el chat de Logística
- Seguridad de expedición (RLS) y un solo link para los operarios (etapas 4 y 5)
- Rutina propia de cada usuario (Automatizaciones y las 3 piedras grandes siguen siendo solo de Felipe)
- Mercado Libre: «arreglar en tanda» de noche (necesita permiso de escritura en las 6 cuentas)

Ideas nuevas (30/11):
- Compras: aprender sola de cada factura confirmada (el código vinculado empareja la próxima; con el tiempo, sugerir el SKU por historial del proveedor).
- Compras: avisar en Inicio de Compras las facturas confirmadas con diferencias sin compensar y las órdenes pagadas sin factura.
- Compras: proveedores de Contabilium (la única ruta que responde) para elegir el proveedor de la orden y completar su CUIT.
- Cotizaciones que se cierran: volver a medirlo con las cotizaciones del cotizador (ya no con la COT), cruzando por CUIT contra facturas y COT.

Idea nueva (1/12, Felipe): **Depósito en 3D**
- Qué: una maqueta 3D del depósito (Villa Domínico; después Mar del Plata) armada a partir de fotos reales, para ver pasillos, racks, niveles y zonas (carga, expedición, dosificado).
- Paso 1, rápido y sin costo: sacar fotos de varios ángulos (pasillos, racks, altura, zona de carga), con algo de escala en la foto (un pallet, un autoelevador o una persona), más un croquis con medidas aproximadas (largo, ancho, alto). Con eso Claude arma una maqueta web interactiva en Three.js (rotar, zoom, etiquetas por sector) que se puede mostrar dentro de la app.
- Paso 2, cuando Logística tenga ubicaciones: conectar la maqueta al stock. Al tocar un rack se ve qué hay y cuánto; sirve de base para el pedido de Diego (zonas, pasillos y preparador por familia para ordenar Etiquetas) y para el conteo por ubicación.
- Opcional, para planos o renders de calidad: Blender con Blender MCP en la compu de Felipe (exporta .obj o .fbx). No hace falta para usarlo en la app.
- Decisión 1/12 (Felipe): primero una versión «esquemática» sin esperar las fotos. Dos depósitos, Villa Domínico y Mar del Plata, divididos por las zonas y pasillos de Diego (A, B, C, D y P, pasillos numerados dentro de cada zona; hoy en etq_config «ubicaciones» de la base de conteo). En cada pasillo se ven los productos que ya están contados, ordenados por familia. Después, con las fotos y videos (Villa Domínico el 2/12, Mar del Plata a pedir), se hace con las medidas reales.
- Quién: chat de Logística (es su pantalla y su base).

## Prioridad acordada (1/12, Felipe)
1. Saldos de PoliRecibos: limpiarlos primero (si los comerciales reciben deudas que no son, se pierde confianza en la app).
2. Facturar en Contabilium desde la app (etapa 2 de facturación): evita cargar dos veces y no toca nada fiscal propio.
3. Depósito en 3D esquemático por pasillos (Villa Domínico y Mar del Plata); después, con fotos y medidas.
4. Facturación propia con ARCA: arrancar cuando Felipe hable con el contador (preguntarle qué recibe cada mes de Contabilium).

## Facturación propia y AFIP/ARCA (1/12, Felipe: «ir dejando Contabilium»)
Plan por etapas, de menos a más riesgo. Cada paso que emite comprobantes reales pide OK de Felipe y del contador.
1. **Hoy:** leemos de Contabilium comprobantes, clientes, costos y stock. Ya está.
2. **Facturar en Contabilium desde la app:** del pedido o la cotización aprobada, armar la factura y mandarla a Contabilium por su API, que pide el CAE a ARCA. La contabilidad, los libros de IVA y las cuentas corrientes siguen en Contabilium. Falta confirmar con una prueba que la API deja crear comprobantes: hasta ahora solo probamos leer, y presupuestos, OC y remitos dan 404.
3. **Facturación propia en paralelo, en homologación (pruebas de ARCA, sin valor fiscal):** web services WSAA (acceso) y WSFEv1 (factura electrónica), con un certificado digital por CUIT (son 4 empresas: Poliplast, Comarg, Foam Factory y Poliocho) y un punto de venta «Web Services» nuevo en cada una. Sumar el padrón de ARCA para completar los datos del cliente por CUIT. ARCA no cobra nada.
4. **Pasar a producción de a un punto de venta:** empezar por uno chico, con el contador, cuidando lo que hoy resuelve Contabilium: factura A/B/C, notas de crédito, factura de crédito electrónica MiPyME para clientes grandes, percepciones de IIBB, libro IVA digital y cuenta corriente del cliente.
5. **Dejar Contabilium:** cuando los libros, las cuentas corrientes y el stock vivan en la app y el contador reciba lo que necesita (exportación mensual). Antes no.
- Riesgo principal: es fiscal; un error se paga en multas. Por eso las etapas 3 y 4 van con el contador.
- Mercado Libre factura por su lado o vía Contabilium: revisar cómo queda antes de la etapa 4.

## PoliRecibos: limpiar saldos y deudores por comercial (1/12, Felipe)
- Limpiar los saldos de PoliRecibos: hoy no son confiables.
- Después, cada comercial ve y recibe SUS deudores, con filtros por comercial, punto de venta y razón social (y empresa).
- Vendedor del cliente: puede salir de IDVendedor de Contabilium (Datos → Contabilium → Vendedores) o del vendedor asignado en la cartera.
- Quién: chat de Recibos.

## Idea: Ventas → «Panel del vendedor» (2/12, Felipe)

**Idea (aclarada por Felipe):** el módulo **Ventas** que ya existe (donde cada uno carga sus facturas, ve objetivos, comisión y piso de comisión) pasa a ser el **panel del vendedor**. Adentro de Ventas van también **Prospección** y lo demás que usa un comercial. No es una pantalla nueva aparte: es Ventas creciendo para ser «lo mío como vendedor».

**Qué ya tiene hoy Ventas:** carga de facturas (también desde PDF), objetivos, comisión con piso por mes, historial en gráficos, y Ventas por vendedor (IDVendedor de Contabilium).

**Cómo quedaría Ventas, por pestañas:**
- **Resumen** (lo de hoy, arriba): cómo voy este mes, vendido contra objetivo y comisión estimada.
- **Mis ventas** (lo de hoy): facturas cargadas, objetivos, piso de comisión e historial.
- **Prospección** (se muda adentro de Ventas): Hoy / Prospectos / Mensajes / Ajustes.
- **Me deben** (cuando estén los Saldos por comercial).
- **Mis cotizaciones**.
- **Mis entregas**.

**Qué muestra cada parte** (detalle, sirve igual en el celular):

1. **Cómo voy este mes**
   - Vendido contra objetivo, comisión estimada (con el piso de comisión) y cuánto me falta para llegar.
   - Sale de Ventas por vendedor (IDVendedor → nombre, ya hecho).
2. **Hoy** (lo que antes era «Cola del día»)
   - Mis tareas que vencen hoy.
   - Clientes para llamar: se pasaron de su frecuencia, reactivar, cotizaron y no compraron, momentos de sorpresa.
   - Prospectos nuevos y Orden de llamada.
   - Todo con el mensaje listo para copiar y el resultado en un toque.
3. **Me deben**
   - Los saldos de mis clientes asignados (diseño «Saldos por comercial»), con días de atraso y «Copiar para WhatsApp».
   - Aparte, las consultas «Preguntarle» que me hicieron sobre facturas mías.
4. **Mis cotizaciones**
   - Enviadas sin respuesta, por vencer y aceptadas para facturar (cuando exista «Nueva factura», con un botón directo).
5. **Mis clientes**
   - Cartera asignada, con último pedido, frecuencia y estado (activo, dormido, inactivo).
   - Buscador y la ficha del cliente.
6. **Mis entregas**
   - Pedidos de Entregas que cargué: en qué estado están, guía lista o firmado, para avisarle al cliente.
7. **Herramientas** (pestañas o accesos abajo)
   - Prospección: Hoy / Prospectos / Mensajes / Ajustes.
   - Cotizador.
   - Respuestas rápidas.
   - Academia: práctica de objeciones y fichas técnicas.
   - Asistente.

**Quién ve qué**
- Cada comercial ve SOLO lo suyo.
- La jefa de ventas (Yuliani) y gerencia eligen el vendedor arriba («Ver como: Brenda»), para acompañar y hacer coaching. Es el panel de coaching por vendedor que ya existe, llevado a la pantalla de cada uno.
- La protección real va en la base: los saldos y las ventas se filtran por vendedor con RLS, no solo en la pantalla.

**Por qué conviene**
- El comercial entra y sabe qué hacer sin buscar en el menú.
- Felipe y Yuliani ven en un lugar cómo va cada uno.
- Junta cosas que hoy están en 5 lugares (Inicio, Tareas, Prospección, Ventas, Entregas): el menú queda más corto.

**Cómo hacerlo sin romper nada**
1. Primero solo la estructura: el panel muestra las piezas que ya existen (Cola del día, tareas, ventas del mes, cotizaciones), sin funciones nuevas.
2. Después «Me deben», cuando estén los Saldos por comercial.
3. Después «Cómo voy» con objetivos por vendedor (hay que cargar los objetivos).
4. Las pantallas viejas siguen existiendo un tiempo, hasta que el equipo se acostumbre.
- Ojo: hay otro chat reordenando el menú y los roles (gerencia, jefe_ventas). El panel tiene que encajar con ese orden. Lo coordina el orquestador cuando Felipe lo apruebe.

**A futuro, también adentro del panel** (Felipe, 2/12): **Historial de chats** y **Por revisar** (WhatsApp, hoy en pausa). En el caso de Felipe van en su panel. Así todo lo comercial queda unificado y nadie anda navegando por todos lados.

**Decisiones de Felipe (2/12)**
- **Objetivos:** no son automáticos. Arrancan VACÍOS para todos, menos Felipe, que ya los usa. Sin objetivo, el Resumen muestra solo lo vendido y la comisión, sin barra de avance.
- **Comisión:** cada comercial ve su comisión estimada («más o menos saben»).
- **«Comisión cobrada» automática:** hoy se tilda a mano «¿Se cobró?» en cada venta. Pasa a detectarse sola: si la factura de esa venta tiene saldo 0 en Contabilium o Recibos, queda «Saldada»; si tiene saldo, «Pendiente» y cuánto falta.
  - Cómo se cruza: empresa + punto de venta + número de la venta cargada contra el comprobante de Contabilium. `contabilium_comprobantes` ya trae `saldo`, así que se puede hacer antes de que termine la mudanza de Recibos; después se pasa a `recibos.comprobantes_cache`.
  - Si no encuentra la factura (por ejemplo, venta cargada a mano sin número), queda el tilde manual como hoy.
  - La persona puede corregirla a mano y manda lo manual («marcado a mano»).
  - Las notas de crédito asociadas restan: una factura anulada con NC no da comisión.

**Para decidir con Felipe**
- Prospección deja de estar suelta en el menú y queda adentro de Ventas: ¿de acuerdo?
- ~~Objetivos y comisión visible~~: resuelto el 2/12 (arriba).
- ¿Quién carga el objetivo de cada vendedor: él mismo, la jefa de ventas o Felipe?

## Idea: un panel por área (Felipe, 2/12)

Lo mismo que el panel del vendedor, para cada área: **Ventas (comercial)**, **Logística** y **Administración**. Cada persona entra a su panel y tiene ahí lo que usa todos los días. «A veces más es menos.»

**Cómo lo ordenaría: por área, con lo compartido una sola vez**
Todo se relaciona con todo, pero eso no quiere decir que todo tenga que estar en todos lados. La regla:
1. **Cada panel muestra «lo mío y lo de hoy»** de esa área: lo que la persona tiene que hacer, no todos los datos de la empresa.
2. **Las fichas son compartidas y únicas**: cliente, producto y pedido. Desde cualquier panel se abre la misma ficha del cliente (con sus ventas, saldos, entregas y chats) o del producto (con stock, costo y precio). No se repiten pantallas por área.
3. **Lo que cruza áreas aparece como aviso, no como pantalla duplicada**:
   - Logística ve «pedido sin factura».
   - Administración ve «factura sin entrega».
   - Ventas ve «tu pedido salió, avisale al cliente».

**Qué iría en cada panel** (primera idea, para charlar)
- **Ventas / Comercial**:
  - Resumen y comisión.
  - Mis ventas.
  - Prospección.
  - Me deben.
  - Mis cotizaciones.
  - Mis entregas.
  - Chats y Por revisar (a futuro).
- **Logística**:
  - Hoy: pedidos a preparar, etiquetas de ML y cortes.
  - Entregas y expedición.
  - Conteo y dosificado.
  - Stock: se termina y para reponer.
  - Compras: mercadería en camino y recibir.
  - Depósito 3D (a futuro).
- **Administración**:
  - Hoy: facturas por emitir y borradores, cobranzas del día.
  - Facturación.
  - Recibos y cajas.
  - Saldos de todos.
  - Compras: facturas de proveedores y pagos.
  - Costos y precios.
- **Gerencia / Felipe y David**: un resumen de las tres áreas, y desde ahí se entra a cualquiera.

**En qué orden lo haría**
1. **Ventas primero**: ya está pensado y es lo que más se usa.
2. **Logística**: ya tiene casi todo junto en su chat (conteo, etiquetas, entregas). Falta ordenarlo como panel.
3. **Administración**: depende de Recibos y de facturación, que están en mudanza y diseño.
4. **Gerencia**: al final, porque es el resumen de los otros tres.

**Cuidado**
- No mover todo de golpe: cada panel convive con el menú actual hasta que el equipo se acostumbre.
- El orden del menú y los roles (gerencia, jefe_ventas, depósito) lo está armando otro chat: estos paneles tienen que salir de ese mismo orden, coordinado por el orquestador.

## Ideas de Felipe del 2/12 (mañana): para pasar al orquestador cuando Felipe dé el OK

### 1. Depósito 3D: medidas de los bultos
- Sumar al depósito 3D las **medidas de cada bulto** (alto, ancho, largo y peso por producto o pack), así la maqueta ocupa el lugar real en cada rack y se puede calcular cuánto entra.
- Ya hay datos de dónde partir: los pesos y medidas de Zipnova que se cargaron en Shopify (`docs/pesos-shopify-desde-zipnova-2026-10-24.csv`) y el peso de Mercado Libre. Lo que falte se mide en el depósito.
- Lo hace el chat de Logística (es su pantalla).

### 2. Contenido de marketing organizado (Poliplast)
- Juntar en un solo lugar toda la info para **historias, flyers y folletos (brochure)**: compresores, máquinas, sistemas y productos, con fotos, fichas técnicas, precios de referencia y argumentos de venta.
- **Por ahora, 2 unidades:** Poliplast general y Penosil.
- **Sumar Meta Business** (Instagram y Facebook): publicar desde ahí y, a futuro, leer métricas y mensajes. La recepción de mensajes de Instagram y Facebook ya está hecha y apagada (`META_SOCIAL_ENABLED`).
- Idea de cómo: una «Biblioteca de contenido» por unidad y producto (texto aprobado, fotos y piezas hechas), que reusa la Base técnica, las fotos del catálogo y las descripciones de Shopify. Desde ahí, borradores de historias y flyers (Canva) para que una persona los apruebe antes de publicar.

### 3. Mercado Libre: preguntas y reclamos en tiempo real desde «Canales online»
- **Responder preguntas desde la app**, en tiempo real, sin entrar a Administrado.
  - ML avisa cada pregunta nueva por webhook (notificaciones «questions»).
  - La app la muestra con la respuesta sugerida: la que más repetimos en ML, más el asistente.
  - Una persona la aprueba y se responde por la API.
  - **Cambia la regla de «el CRM solo lee ML»:** necesita el permiso de escritura de preguntas en la app de ML y el OK de Felipe. Hoy las atiende Brenda.
- **Reclamos:** leerlos (claims API) con estado, plazo y qué pide el comprador. Avisar cuando un reclamo pone en riesgo la reputación. Responder también requiere permiso de escritura.
- **Investigar Real Trends y Administrado** (qué tienen que nos sirva) y sumar a Canales online lo que valga la pena. Lo que ya tenemos y ellos también: calidad y «Qué mejorar», competencia por catálogo, tendencias, stock y ganancia, publicidad y TACoS.
- **Métricas que faltan o que ni ML ni ellos tienen** (primera lista para charlar):
  - Tiempo de respuesta a preguntas por persona y por hora del día.
  - Preguntas que terminan en venta (conversión de la pregunta).
  - Ganancia real por publicación con el costo de Contabilium (ya existe en parte) y por cuenta.
  - Cruce con Shopify y venta directa: el mismo producto en los tres canales, dónde conviene venderlo.
  - Reclamos y devoluciones por producto, para encontrar el producto problemático.
  - Publicaciones pausadas que antes vendían (pérdida estimada por día).
  - Alertas: caída de ventas de una publicación, competidor que bajó el precio, stock por terminarse.

### 4. Cómo seguimos
- Felipe termina lo que está haciendo y da el OK. Ahí se pasa todo esto al orquestador (junto con el panel del vendedor y los paneles por área) para repartirlo entre los chats.

## Etapas

0. **Nombre**: «CRM» pasa a «Poliplast App» en toda la app (títulos, menú, guía, asistente, manifest). Rápido y sin riesgo.
1. **Link de prueba solo para Felipe** con el menú nuevo por grupos y los roles como conjuntos de módulos.
2. **Inicio adaptable** (por módulos + orden editable por cada uno) y **asistente por rol** (contexto filtrado en el servidor).
3. **Logística adentro**: Etiquetas, Conteo y Dosificado como módulos (primero mostrados con la identidad de la app, como hoy Entregas;
   después nativos). Probado por Felipe → recién ahí Diego.
4. **Expedición en Poliplast App**: RLS de expedicion@ limitado + modo «¿quién sos? / depósito» en la misma app.
5. **Un solo link**: los operarios pasan a Poliplast App (link de Netlify reenvía); mensaje al depósito y guía actualizada el mismo día.
6. **Recibos** como módulo (hoy es un tercer link en armado; se deja pendiente).
7. **Futuro**: Compras (consumo de Contabilium/ML → qué se termina y quién lo vende → proveedores sugeridos, negociación por mail o
   WhatsApp con aprobación humana: condiciones, envío, calidad, reputación, experiencia previa) y Facturación.

## Diseño común

- La base es el diseño del CRM (DESIGN.md, tokens de color, botones, tablas, gráficos, modo oscuro, la P de carga).
- Se cede: estilos propios de cada app (emojis, botones gigantes). Se unifica: menú, tarjetas, tablas, gráficos, avisos.

## Fechas

- No se toca nada de esto durante el lanzamiento de Entregas (prueba 24-30/11, obligatorio desde el 01/12).
- Arranque sugerido: primera semana de diciembre.

## ENTREGAS PARCIALES (Felipe, 30/11) — hoja de ruta

En Contabilium el stock lo mueven la **factura** y la **COT** (salida) y la **nota de crédito** (entrada); el remito NO
mueve stock. Pasa que el cliente factura 2 y retira 1: queda 1 pendiente. El sistema tiene que avisarle al comercial
(no a expedición) qué le queda por retirar a cada cliente y evitar entregar de más.

- Por cada factura/COT: lo facturado por SKU (renglones de Contabilium, `contabilium_items`) menos lo entregado (remitos
  vinculados) = pendiente. Las notas de crédito no generan «pendiente»: suman stock al depósito (lo administrativo del
  dinero queda aparte).
- El comercial sube el remito (o se toma el que ya está en Entregas) y dice a qué factura pertenece; de cada remito se leen
  los renglones (SKU y cantidad; el PDF de Contabilium trae el texto) y se descuentan.
- Colores: **amarillo** = entregado en parte; **verde** = cerrado (todo entregado y firmado); **rojo** = remito sin factura
  vinculada. Nunca se puede entregar más de lo facturado: si un remito supera lo pendiente, avisa.
- Dónde: en Entregas (ficha del pedido y una vista «Pendientes por cliente» para cada comercial) y en la ficha del cliente.
- Pasos: 1) tabla de vínculos remito ↔ factura con renglones; 2) cálculo de pendientes y la vista del comercial; 3) lectura
  automática de los renglones del PDF del remito; 4) aviso en Inicio del comercial («a X le quedan 3 sistemas por retirar»).

## Decisiones 30/11
- Permisos: el rol propone los módulos y además se elige módulo por módulo (ya funciona así en Equipo y cuentas).
- TODO nativo en Poliplast App (Dosificado, Conteo, Etiquetas, Entregas, Recibos, Cotizador): sin apps adentro.
- Recibos: la app lee el DIARIO real en vivo (sin subir archivos) y avisa lo que está en uno y no en el otro.
- Contabilium siempre al día: sincronización frecuente de todo lo que se usa (comprobantes, stock, costos, cobranza).

## Lo que Contabilium no deja leer (30/11) y el plan B
Prueba real de la API (cron contabilium-api-probe): solo responde /api/proveedores/search; presupuestos, compras, órdenes de compra, remitos y pagos dan 404. Queda la idea pendiente (si Contabilium abre esas rutas, se conectan):
- Cotizador ↔ presupuestos de Contabilium (hoy solo se ven las COT que vienen en comprobantes).
- Compras ↔ compras/facturas de proveedor de Contabilium.
Plan B HECHO: Compras → «Leer documento del proveedor» (src/ReadSupplierDoc.jsx, lib/purchase-reader.mjs, action 'purchase-read'): se sube el PDF o la foto de una orden de compra, factura, remito o presupuesto del proveedor, la IA (claude-sonnet-5-5, PURCHASE_READER_MODEL lo cambia) saca proveedor, CUIT, número, fecha, moneda y renglones, y queda una orden en BORRADOR para revisar. Solo los códigos que coinciden con el catálogo quedan como SKU (el resto entra sin SKU, con el código del proveedor en el nombre). No suma stock ni costo hasta recibirla. Archivo hasta 3 MB (las fotos se achican a 2000 px).
