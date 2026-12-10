# Aviso «Ahora se usa Poliplast App» para las apps viejas (5/12)

Texto listo para que cada chat lo agregue arriba de su app vieja **después del OK de Felipe**. Ninguna de estas apps
se tocó desde acá. La app es una sola: **https://app.grupopoliplast.com.ar** (no tiene links directos por pantalla: se entra
y se elige en el menú; el camino de menú va en el texto).

Reglas para todos:
- El aviso va arriba de todo, una franja que no tape nada y que se pueda cerrar por ese día (no bloquea: la app vieja sigue andando esa semana).
- Botón «Ir a Poliplast App» que abre https://app.grupopoliplast.com.ar en la misma pestaña (en la app instalada del celular, en una nueva).
- Mismo texto en claro y oscuro; en el celular, en dos renglones como máximo.

## 1. PoliRecibos (poli-recibos.vercel.app) → Cobros

> **Ahora se usa Poliplast App.** Los cobros se cargan en **Administración → Cobros** (subir comprobante, revisar, confirmar y recibos). Esta página queda solo para consultar hasta el {fecha}.
> [Ir a Poliplast App](https://app.grupopoliplast.com.ar)

## 2. App de conteo (poliplast-conteo-stock.netlify.app) → Logística

> **Ahora se usa Poliplast App.** Conteo, Dosificado, Etiquetas y Entregas están en el menú **Depósito** (entrás con tu cuenta y elegís quién sos y el depósito una sola vez).
> [Ir a Poliplast App](https://app.grupopoliplast.com.ar)

Ojo (chat de conteo): NO tocar `sw.js` ni la función `notificar`. La compu que imprime remitos sola puede seguir con el
acceso directo de Netlify hasta que se pruebe imprimir desde la app (ver abajo); el banner es UNA publicación de Netlify.

## 3. Poli-Entregas suelta (poli-entregas.vercel.app) → Depósito → Entregas

> **Ahora se usa Poliplast App.** Los remitos y pedidos están en **Depósito → Entregas** (los comerciales cargan el remito ahí; expedición imprime y despacha ahí mismo).
> [Ir a Poliplast App](https://app.grupopoliplast.com.ar)

Nota: en el menú actual Entregas está en el grupo **Depósito** (no en Ventas). El código de Poli-Entregas vive en
`entregas/` de este repositorio: el banner es una prop/condición de la versión suelta (no de la nativa ni de la de conteo).

## 4. Cotizador (poliplast-cotizador.vercel.app) → Presupuestos

> **Ahora se usa Poliplast App.** Los presupuestos se arman en **Vender → Presupuestos** (y desde la ficha del cliente, botón «Cotizar»). Acá queda solo Administración (alta de productos, variantes y listas por CSV) para Felipe y Juan.
> [Ir a Poliplast App](https://app.grupopoliplast.com.ar)

Las plantillas del cotizador viven en el navegador de cada equipo y no pasan solas a la app.

## Imprimir remitos desde la app (para decidir cuándo apagar Netlify)

Desde el 5/12 (rama `lanzamiento-arreglos`, sin publicar) Depósito → Entregas → Expedición hoy muestra «Imprimir»,
«Imprimir todos» y «Esta compu imprime sola» a Expedición, Depósito y administradores (si su rol de Entregas también
puede pasar a «impreso»). Para la compu de la impresora: acceso directo de Chrome con `--kiosk-printing` apuntando a
https://app.grupopoliplast.com.ar, entrar, abrir Depósito → Entregas y tildar «Esta compu imprime sola». Recién cuando eso
ande una semana se redirige la app de conteo.
