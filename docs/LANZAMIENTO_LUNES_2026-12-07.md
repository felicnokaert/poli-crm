# Lanzamiento de Poliplast App a toda la empresa · lunes 7/12

Revisión del 5/12 (solo lectura: no se cambió código, no se publicó nada, no se escribió en ninguna base).
Objetivo: que el lunes todos usen **Poliplast App** (https://poli-crm.vercel.app) y dejen de usar PoliRecibos,
la app de conteo de Netlify, Poli-Entregas suelta y el cotizador aparte.

---

## Resumen en 10 líneas

1. **Lo más importante: los datos NO se parten.** Las pantallas de Logística de la app (Conteo, Dosificado, Etiquetas)
   leen y escriben la MISMA base que la app de Netlify (`coldwrbfxpdfutbekysr`, `src/logistica/conteo-db.js`).
   Entregas, Cobros y Presupuestos usan la base de la app (`nghwmtccpovrdtzvllwe`), igual que las apps viejas.
   Si alguien sigue usando la app vieja unos días, no rompe nada: lo que carga se ve en las dos.
2. **Los automáticos siguen andando**: cortes de etiquetas, reporte de las 16/18 a Diego, archivo «Reporte en vivo» de Drive,
   resumen de Entregas, avisos por mail. Corren en el servidor (pg_cron + Edge Functions de la base de conteo), no en el
   celular del operario. Dejar de abrir la app de Netlify no los apaga.
3. **Bloqueante 1 · Imprimir remitos**: en Poliplast App **no existe** el botón «Imprimir / Imprimir todos» ni «Esta compu
   imprime sola». Solo está en la versión de conteo (`entregas/src/lib/cliente.ts`: `CON_IMPRIMIR = MODO_CONTEO || MAQUETA`).
   Si la compu de expedición deja la app de Netlify el lunes, los remitos no salen en tanda.
4. **Bloqueante 2 · Escanear etiquetas desde la app (verificar)**: el escaneo llama a la función `etiquetas-crm` de la
   base de conteo. En el código que tenemos (`poliplast-app`, rama `main-dae273`) esa función solo acepta pedidos desde
   la dirección de Netlify y rechaza otras con «origen» (403). Lo publicado puede ser más nuevo (existe `app-sesion`, que no
   está en ningún repo), pero **no lo pude comprobar** desde acá. Hay que escanear UNA etiqueta real desde la app antes del lunes.
5. **Bloqueante 3 · Cuentas**: los operarios hoy no tienen usuario. En la app entran con la cuenta compartida
   `expedicion@` + «¿Quién sos?». Esa cuenta entró por última vez el 20/11: hay que tener la contraseña y dejarla abierta en
   cada celular/compu del depósito. Además faltan cuentas de administración (Karen, Guadalupe, Juan Manuel) para Cobros.
6. **PoliRecibos casi no se usó de verdad**: en `recibos.pagos` hay 28 pagos y los 28 son pruebas descartadas del 3/12;
   0 recibos, 0 cobranzas, 0 movimientos de caja. Apagarlo no corta ningún proceso real; el lunes **empieza** el proceso en Cobros.
7. **Cotizador**: la app ya tiene Presupuestos completo, pero el **alta de productos y variantes del catálogo, importar
   listas de precios/costos por CSV y editar SKU** siguen solo en el cotizador viejo (Administración). Que lo sigan usando
   Felipe/Juan para eso; los comerciales no.
8. **Notificaciones al celular** (campanita con permiso del teléfono) solo existen en la app de Netlify. En Poliplast App hay
   campanita dentro de la app, pero no aviso «push» con la app cerrada.
9. **Guía**: https://poli-crm.vercel.app/guia/ no tiene secciones de Etiquetas, Conteo ni Dosificado. La guía de operarios
   está en Netlify (`/guia/`).
10. Recomendación: **lanzar el lunes con banner (no redirección)** en las apps viejas, dejar la compu de impresión en
    Netlify hasta que la app imprima, y redirigir recién cuando una semana ande sin problemas.

---

## 1. Tabla de paridad

### 1.a App de conteo / «App Poliplast» (Netlify, `poliplast-app`)

| Función | ¿En la app? | Dónde |
|---|---|---|
| Conteo por depósito (bulto, tambor, tira), catálogo principal y Producción | Sí | Logística → Conteo (`src/logistica/Conteo.jsx`) |
| Conteo → Administración (catálogo, agenda) | Sí | Conteo → Administración; admin = sesión firmada (`app-sesion`), ya no PIN |
| Informe de conteos / exportar a Excel | Sí | Conteo → Informe |
| Lista de productos a contar | A medias | La app filtra con los tildes de Stock → Clasificar (`stock_sku_config`): hoy oculta 1 SKU que Netlify sí muestra |
| Dosificado: Cargar, Registros, Resumen, Kits, planilla en Drive | Sí | Logística → Dosificado (Expedición no ve Resumen ni Kits, decisión del 2/12) |
| Etiquetas: escanear con cámara, a mano y masivo | Sí (verificar `etiquetas-crm`) | Logística → Etiquetas (`src/logistica/Etiquetas.jsx`) |
| Cola sin conexión (el escaneo queda en el celular y se manda solo) | Sí | misma pantalla (`etq_cola` en el celular: **lo que quedó en cola en el celular con Netlify NO pasa a la app**) |
| Pendientes por corte, «Qué falta preparar», Hecho con deshacer | Sí | Etiquetas |
| Cortes, Histórico, Productividad | Sí | Etiquetas (Histórico no lo ve Expedición) |
| Devoluciones de ML | Sí | Etiquetas → Devoluciones |
| Reclamos | Sí (extra) | Etiquetas → Reclamos (solo admin/depósito) |
| Entregas · Expedición hoy (despachar, frenar, lo retiró) | Sí | Ventas/Logística → Entregas (nativo) |
| Entregas · **Imprimir / Imprimir todos / «Esta compu imprime sola»** | **No** | Solo en modo conteo (`CON_IMPRIMIR`) |
| Entregas · Subir guías en tanda con emparejado | A medias | En la app se sube y se empareja, pero si no lo encuentra pide elegir el pedido; no existe «queda sin asignar» |
| Entregas · Pestaña «Sin asignar» | **No** | Solo modo conteo (`Expedicion.tsx`, `CON_SUBIR`) |
| Entregas · Firma del remito en el celular | Sí | Pedido → Archivos |
| Entregas · Tablero del depósito (pantalla grande) | Sí | Entregas → Tablero del depósito |
| Mostrador: Braian responde «Todo ok / Faltantes» | Sí | Entregas (arriba de Expedición) |
| Avisos al celular (push) por tipo y depósito | **No** | Solo Netlify (`src/Avisos.jsx` + `sw.js` + función `notificar`). La app tiene el service worker dado de baja a propósito |
| Instalar como app (PWA) | Sí | La app tiene manifest; hay que instalarla de nuevo (otro ícono) |
| Guía para operarios | **No** | La guía de la app no tiene Logística; la de operarios está en Netlify `/guia/` |
| PIN de administrador (Diego, Juan, David, Felipe) | Cambia | En la app el admin sale de su usuario; Diego tiene cuenta. Juan y David también |

### 1.b PoliRecibos (`poli-recibos`)

| Función | ¿En la app? | Dónde |
|---|---|---|
| Subir comprobante y que lo lea (IA) | Sí | Administración → Cobros → Por revisar (lectura en el servidor de la app, `lib/recibos-lector.mjs`) |
| Revisar, asignar cliente, confirmar, descartar, «ya tenía recibo», volver a leer | Sí | Por revisar |
| Carga a mano (efectivo, USD con TC) | Sí | Por revisar → Cargar a mano |
| Asignar en lote | No | Pendiente (fase 2) |
| Cobranzas (armar cobranza, elegir facturas) | Sí (pantalla) | Cobros → Cobranzas · la emisión en Contabilium sigue apagada en los dos lados |
| Recibos emitidos, PDF y envío por mail | Sí | Cobros → Recibos (mail sale desde info@: hay que tener info@ conectado) |
| Cheques (depositar, endosar, acreditar, rechazar) | Sí | Cobros → Cheques |
| Cajas, movimientos, pases, Salidas, Cierre/arqueo | Sí | Cobros → Cajas / Salidas / Cierre |
| MASTIN / SERCOB, Diferencia de cambio | Sí | Cobros → Terceros / Cambio |
| Resumen por empresa | Sí | Cobros → Resumen |
| Conciliación bancaria y cruce con el diario | Sí | Cobros → Conciliación / Diario |
| Cuentas, Clientes | Sí | Cobros → Cuentas / Clientes |
| Enlaces de carga para terceros | Sí | Cobros → Enlaces (página pública `/subir/?t=…`). Los 3 enlaces viejos de PoliRecibos ya vencieron |
| Hoy, Entrenamiento, Diagnóstico | Sí | Cobros |
| Claves de API | No (a propósito) | Ya no hacen falta |
| Feed del diario (`/api/diario/feed`, la planilla de Google lo lee con IMPORTDATA) y cron de Contabilium | Queda en PoliRecibos | **No borrar el proyecto de Vercel `poli-recibos`**: es el motor |

### 1.c Poli-Entregas suelta (poli-entregas.vercel.app)

| Función | ¿En la app? | Dónde |
|---|---|---|
| Pedidos, cargar remito (lectura del PDF), detalle, archivos, firma | Sí | Entregas (mismo código, carpeta `entregas/`) |
| Calendario, feriados | Sí | Entregas → Calendario |
| Entregas parciales, pendientes del cliente | Sí (solo en la app) | Entregas |
| Ajustes (operadores, expresos, ficha del expreso) | Sí | Entregas → Ajustes |
| Imprimir | No (tampoco en la suelta: solo conteo) | — |

Paridad completa: la suelta ya no aporta nada. Solo hay que avisar a quien la tenga en favoritos.

### 1.d Cotizador aparte (poliplast-cotizador.vercel.app)

| Función | ¿En la app? | Dónde |
|---|---|---|
| Buscar productos, precios por lista y tramo, reglas por cantidad, condiciones | Sí | Ventas → Presupuestos (`src/QuoteBuilder.jsx`) |
| Historial, plantillas, PDF/imprimir, WhatsApp, mail, precio congelado | Sí | Presupuestos |
| Cliente del CRM, «Coticé hoy», historial de compras | Sí | Presupuestos |
| Pasar a pedido de Mostrador | Sí (solo en la app) | Presupuestos |
| Precios y condiciones (editar precios, formas de pago) | Sí | Gerencia/Stock → Precios y condiciones (`src/PriceAdmin.jsx`) |
| **Alta de producto y variante, editar SKU/nombre, reactivar, importar listas de precios y costos por CSV (con deshacer)** | **No** | Solo cotizador → Administración (`src/lib/admin.ts`) |
| Plantillas guardadas | No migran | En el cotizador viven en el `localStorage` de cada equipo |

Dato: `sales_quotes` (la tabla compartida) tiene **0 cotizaciones guardadas** (ni desde el cotizador ni desde la app).
O nadie guardó cotizaciones o quedaron solo en cada equipo. No hay historial que migrar; el lunes es el primer uso real.

Detalle suelto: la ficha del cliente tiene un botón que todavía abre el cotizador VIEJO en otra pestaña
(`src/ClientDetail.jsx`, línea ~159, `cotizadorUrl`). Hay que cambiarlo a Presupuestos.

---

## 2. Datos: ¿lee lo mismo que escribe la app vieja?

| App vieja | Base | ¿La app usa la misma? | ¿Algo se apaga si nadie la abre? |
|---|---|---|---|
| Conteo / Dosificado / Etiquetas (Netlify) | `coldwrbfxpdfutbekysr` | **Sí**, misma base y misma clave pública (`src/logistica/conteo-db.js`) | No. `etiquetas-corte` (min. 2 de cada hora), `etiquetas-vivo` (cada 5 min), `avisos-mail`, `entregas-resumen`/`entregas-vivo`, `notificar` y el Apps Script del «Reporte en vivo» corren en el servidor. La planilla de Dosificado se sincroniza por la base (`dosif_resync_planilla`) |
| Entregas de expedición (Netlify) | Base de la app, vía `/api/entregas/*` con clave | Sí, misma tabla `entregas_pedidos` | No. Ojo: el mail de Entregas a Diego usa el operario de sistema «Resumen diario» por la misma API: sigue |
| PoliRecibos | Esquema `recibos` de la base de la app (desde el 2/12) | Sí | No, mientras el proyecto de Vercel siga publicado (cron de Contabilium y feed del diario). Última sincronización: 5/12 20:10 UTC |
| Poli-Entregas suelta | Base de la app | Sí | No |
| Cotizador | Base de la app (catálogo, precios, `sales_quotes`, `workspace_states`) | Sí | No |

Actividad real medida (últimos 7 días, `entregas_api_log`, solo lectura): desde la app de Netlify trabajan **Marcos**
(1.789 pedidos de lectura, 35 cambios), **Braian** (982 / 17), **Diego** (870 lecturas), **Neyen** (78 / 4),
**Facundo** (10) y **Juan** (8 / 3). Es decir: hoy expedición opera 100 % desde Netlify.
No pude consultar la base de conteo (`coldwrbf…`): el conector solo ve la base de la app.

Únicas cosas que NO pasan de una app a la otra:
- La **cola sin conexión de etiquetas** guardada en un celular con Netlify. Antes de cambiar, abrir Netlify en cada celular con
  señal y ver que «en cola» quede en 0.
- Las **suscripciones a avisos push** (se pierden; la app no tiene push).
- Las **plantillas** del cotizador (viven en cada equipo).

---

## 3. Acceso: quién entra cómo

Cuentas que existen hoy en la app (11): felipe@, felipecnokaert@gmail.com, juan@ (admin), david@ (gerencia),
yuliani@ (jefe de ventas), brenda@, ezequiel@, marketing@ (comercial), nahuel@ (administrativo), diegoraul@ (depósito),
expedicion@ (expedición, compartida). Hay un perfil preparado para **juanmanuel@** (administrativo) pero la cuenta no existe.

Cómo entra cada uno el lunes:

| Persona | Hoy | En Poliplast App | Estado |
|---|---|---|---|
| Marcos, Neyen, Jeremías, Facundo, Juan M. (Villa Domínico) | Netlify sin login, nombre + depósito | Cuenta compartida **expedicion@** en el celular/compu del depósito + «¿Quién sos?» (la lista sale de Entregas → Ajustes → Operadores) | **Falta**: la contraseña escrita en cada equipo. expedicion@ no entra desde el 20/11 |
| Braian (Mar del Plata, también Mostrador) | Netlify sin login | expedicion@ en su celular, depósito Mar del Plata | **Falta** lo mismo |
| Diego (jefe de depósito) | Netlify con PIN | Su cuenta diegoraul@ (ya la usa) | OK. Admin de Logística por su sesión |
| Comerciales (Brenda, Ezequiel, Yuliani) | CRM + cotizador | Sus cuentas | OK |
| Juan, David, Felipe | Todo | Sus cuentas | OK |
| Nahuel (administración) | PoliRecibos | nahuel@ | OK (no entra desde el 28/11) |
| **Karen** (jefa de administración, lectora de RRHH) | — | **No tiene cuenta** | **Afuera el lunes** |
| **Guadalupe** (administración) | — | **No tiene cuenta** | **Afuera el lunes** |
| **Juan Manuel D.** (administración) | — | Perfil listo, **sin cuenta** | **Afuera** hasta que se registre |
| Francisco, Adrián (técnica) y cualquier otro | — | Sin cuenta | Afuera (si tienen que usar algo) |

Cómo se registra quien falta: https://poli-crm.vercel.app → «Crear cuenta» con su mail @grupopoliplast.com.ar → confirma
el mail → un administrador le pone el perfil en Configuración → Equipo y cuentas. **Sin perfil, una cuenta nueva no ve
casi nada** (todo lo nuevo arranca oculto): el perfil hay que ponerlo el mismo día.

Sobre la cuenta compartida expedicion@:
- En `poliplast-app/CLAUDE.md` hay una regla: «nunca entregar al navegador la sesión de expedicion@». Desde el 5/12 está
  aplicada la migración `20261205_expedicion_lectura` y medí que expedicion@ ya **no lee** facturación, clientes de
  Contabilium, saldos, costos, precios, RRHH ni compras (las políticas usan `is_poliplast_oficina()`). Igual, **Felipe tiene
  que dar el OK explícito** a usar esa cuenta en los equipos del depósito (cambia una regla suya).
- Riesgo: es una contraseña compartida. Si un operario se va, hay que cambiarla. Recomendación: que la escriba Diego en cada
  equipo y no se la pase a los chicos.

---

## 4. Bloqueantes, riesgos y lo que puede esperar

### Bloqueantes (arreglar o decidir antes del lunes)

1. **Imprimir remitos.** La app no imprime (`entregas/src/lib/cliente.ts`, `CON_IMPRIMIR`). Opciones:
   a) (rápido, sin código) la compu de impresión de Villa Domínico sigue con el acceso directo de Netlify
      («Crear acceso Conteo imprime solo.bat») solo para imprimir; el resto ya usa la app.
   b) habilitar la barra de impresión en la app para Expedición y Depósito (cambio chico en `entregas/`, pruebas y
      publicar con OK de Felipe). El acceso directo con `--kiosk-printing` tendría que apuntar a poli-crm.vercel.app.
2. **Escaneo de etiquetas desde la app.** Probar el sábado/domingo con una etiqueta real desde poli-crm.vercel.app
   (Logística → Etiquetas). Si sale «No puedo consultar el sistema ahora (origen)» o queda todo «en cola», hay que sumar
   `https://poli-crm.vercel.app` a la lista de orígenes de `etiquetas-crm` en la base de conteo (y de `etiquetas-corte`
   para los cortes de administrador). Eso lo publica el chat de conteo con OK de Felipe. Mismo chequeo con «Cortes» como Diego.
3. **Cuentas.** Tener la contraseña de expedicion@ y probar el ingreso en un celular del depósito; que Karen, Guadalupe
   y Juan Manuel creen su cuenta y que Felipe les ponga perfil (Administrativo). Sin esto, administración no puede usar Cobros.
4. **Gmail de info@ conectado** si el lunes se quieren mandar recibos por mail (Cobros → Recibos y el mail del Fichero).
   En el CLAUDE.md del 5/12 figura que hay que reconectar info@ por el permiso nuevo.

### Riesgos (se puede lanzar con un parche)

- **Sin avisos push en el celular.** Parche: que los operarios sigan con la campanita de la app abierta; y no apagar la
  función `notificar` (los que ya tienen avisos en Netlify los siguen recibiendo aunque usen la app).
- **«Sin asignar» de guías no existe en la app.** Parche: al subir guías en tanda, elegir el pedido a mano; si no se sabe,
  subirlas desde Netlify esa semana.
- **Guía de operarios.** La guía de la app no tiene Etiquetas, Conteo ni Dosificado. Parche: mandar el link de la guía de
  Netlify (https://poliplast-conteo-stock.netlify.app/guia/) esa semana; las pantallas son las mismas.
- **Cola sin conexión vieja.** Vaciarla en cada celular antes de pasarse (ver punto 2).
- **Primer uso real de Cobros y Presupuestos** (0 pagos reales, 0 cotizaciones guardadas). Que el lunes Nahuel suba 2 o 3
  comprobantes reales acompañado, y un comercial guarde una cotización real.
- **Lista de Conteo un poco distinta** (la app oculta 1 SKU marcado «no contar» en Stock → Clasificar). Diego lo confirma.
- **Cotizador viejo**: los comerciales lo tienen en favoritos y la ficha del cliente todavía lo abre (`src/ClientDetail.jsx`).
- **PWA**: en los celulares hay que instalar la app nueva (Android: menú ⋮ → Instalar app; iPhone: Compartir → Agregar a
  pantalla de inicio) y sacar el ícono viejo después de la semana de prueba.
- **Tope de Vercel** (100 publicaciones por día, plan gratis): no hacer muchas publicaciones el lunes; juntar arreglos.
- **Netlify**: cada publicación de la app de conteo gasta créditos; el banner de la app vieja es UNA publicación.

### Lindo de tener (después)

- Avisos push en Poliplast App (necesita reactivar el service worker: decisión técnica aparte).
- Alta de productos, variantes e importar listas por CSV dentro de la app, y recién ahí apagar el cotizador para los admin.
- Asignar pagos en lote en Cobros; emisión del recibo en Contabilium (falta el formato del pedido).
- Guía de Logística dentro de https://poli-crm.vercel.app/guia/.
- Unificar la base de conteo con la de la app (hoy son dos; no hace falta para el lunes).

---

## 5. Plan paso a paso

### Sábado 6 y domingo 7 (antes)

| Quién | Qué |
|---|---|
| Felipe | Dar el OK a usar expedicion@ en los equipos del depósito y decidir impresión (opción a o b del bloqueante 1) |
| Felipe | Pasar/confirmar la contraseña de expedicion@ (o cambiarla y anotarla) |
| Nosotros | Escanear UNA etiqueta real desde la app como expedicion@ (o como Diego) y ver que se guarde y aparezca en Pendientes/Hecho; probar Cortes como Diego; si falla, pedirle al chat de conteo el origen nuevo |
| Nosotros | Preparar (sin publicar) el banner para las apps viejas y, si Felipe elige la opción b, la impresión en la app; pruebas + build en verde |
| Nosotros | Cambiar el botón de la ficha del cliente que abre el cotizador viejo para que abra Presupuestos (mismo PR) |
| Felipe | Mandar a Karen, Guadalupe y Juan Manuel: «creá tu cuenta en poli-crm.vercel.app con tu mail de la empresa» |

### Lunes 7 a la mañana

1. **Felipe**: OK para publicar la tanda (app) y el banner en las apps viejas (una sola publicación en cada una).
2. **Felipe**: poner perfil a las cuentas nuevas (Configuración → Equipo y cuentas). Verificar con «Ver como…».
3. **Diego** (con nosotros por chat):
   - En cada celular de Netlify: abrir Etiquetas con señal y esperar que «en cola» quede en 0.
   - Entrar a poli-crm.vercel.app con expedicion@ en cada celular y en la compu, instalar la app, elegir «quién sos» y depósito.
   - Braian igual en Mar del Plata.
   - La compu de impresión: según lo decidido (sigue Netlify solo para imprimir, o acceso directo nuevo).
4. **Operarios**: escanean, cuentan y dosifican desde la app. Si algo falla, vuelven a Netlify ese mismo rato (los datos
   son los mismos) y avisan a Diego.
5. **Administración** (Nahuel, Karen, Guadalupe, Juan Manuel): Cobros → Por revisar → subir 2-3 comprobantes reales
   acompañados; confirmar uno.
6. **Comerciales**: usar Ventas → Presupuestos en vez del cotizador; guardar una cotización real cada uno.

### Cómo apuntar los links viejos sin romper

- **Semana del 7 al 11/12: solo banner**, sin redirigir: «Ahora se usa Poliplast App → poli-crm.vercel.app» con botón.
  - App de conteo (Netlify): banner arriba; NO tocar `sw.js` ni la función `notificar`; la compu de impresión sigue andando.
  - PoliRecibos: banner en todas las pantallas; `/api/*` intacto (motor, cron y feed del diario).
  - Poli-Entregas suelta y cotizador: banner. El cotizador conserva Administración para Felipe/Juan.
- **Desde el lunes 14/12, si la semana anduvo bien**: redirigir las pantallas (no las APIs) de PoliRecibos, Poli-Entregas
  suelta y el cotizador (salvo Administración) a la app; Netlify recién cuando la app imprima y tenga la guía de Logística.
  El link de Netlify es fijo y está instalado en celulares (regla de `poliplast-app/CLAUDE.md`): no se borra el sitio,
  solo se redirige.
- Todo esto se publica **solo con OK de Felipe en el momento** (regla del 27/11). Netlify: una publicación con todo junto.

### Vuelta atrás (rollback)

- Como las apps viejas no se apagan y comparten la base, volver atrás es solo decir «usen el link de antes»: no hay que
  mover datos.
- Si una publicación de la app rompe algo: volver a la publicación anterior en Vercel (proyecto poli-crm → Deployments →
  la anterior → «Promote»/rollback). No toca datos.
- Si el banner molesta: se saca con una publicación (o se deja; no bloquea nada).
- Si la redirección del 14/12 trae problemas: sacar la regla de redirección y republicar; los PWA viejos vuelven a abrir.
- Lo único que no vuelve solo: suscripciones a avisos que alguien haya dado de baja en Netlify (se reactivan desde Avisos).

---

## Verificado y no verificado

- Verificado con consultas de solo lectura a la base de la app (5/12): cuentas y perfiles, uso de la API de Entregas por
  operario, uso real de Recibos (solo pruebas), 0 cotizaciones en `sales_quotes`, políticas de expedicion@, migraciones
  aplicadas hasta `20261207_mercado_financiero`.
- No verificado: la base de conteo `coldwrbf…` (el conector no la ve) ni qué versión de `etiquetas-crm`/`etiquetas-corte`/
  `app-sesion` está publicada; no se probó un escaneo ni una impresión real; no se revisó qué publicación de Vercel está en
  producción contra `main`.
