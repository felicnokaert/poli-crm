# Recibos (Cobros) todo dentro de Poliplast App — plan para apagar poli-recibos.vercel.app

03/12/2026. Pedido de Felipe: que la gente no use más el link separado de PoliRecibos y haga todo desde
Administración → Cobros.

## Cómo queda armado
- **Una sola base.** PoliRecibos ya guarda todo en el esquema `recibos` de esta base (nghwmtccpovrdtzvllwe): sus variables
  de Vercel apuntan acá desde el 2/12 (`NEXT_PUBLIC_DB_SCHEMA=recibos`, buckets `recibos-comprobantes` y `recibos-recibos`).
- **PoliRecibos = motor, sin pantallas para la gente.** Sigue publicado solo para: leer comprobantes (OCR gratis + IA con tope),
  el cron diario de Contabilium (`/api/cron/contabilium`, trae clientes y comprobantes al esquema `recibos`) y el feed del
  diario (`/api/diario/feed`, lo lee la planilla de Google con IMPORTDATA).
- **La app hace todo lo demás** con la sesión de la persona: las políticas de `recibos.*` usan `public.recibos_puede()`
  (administradores, perfiles administrativo y gerencia, módulo «recibos» sumado a mano). No hizo falta migración.
- **Leer un comprobante (desde el 03/12 noche):** el navegador manda la foto/PDF a `/api/admin-users` (action `recibos`,
  op `leer`) y el servidor de la APP lo lee con IA (`lib/recibos-lector.mjs`, modelo `RECIBOS_READER_MODEL`, por defecto el
  Sonnet actual; tope mensual `RECIBOS_IA_TOPE_USD`, por defecto US$ 40, contado en `recibos.uso_ia` modo `app-*`) y lo
  guarda en el esquema `recibos` con la misma forma que PoliRecibos (pago, cheques, retenciones, orden de pago + transferencia
  = un cobro, COT/facturas descartadas, varios pagos en un archivo). Las correcciones de la gente (`correcciones_lectura`)
  van como ejemplos en cada lectura. `RECIBOS_API_KEY` ya NO hace falta (nunca se cargó); el motor de PoliRecibos solo se
  usa con `RECIBOS_LECTOR=motor`.

## Qué hace hoy la gente en PoliRecibos y dónde queda

| PoliRecibos | En la app | Estado |
|---|---|---|
| `/pagos/subir`, enlaces `/cargar/<token>` | Cobros → **Por revisar** → «Subir comprobante» (foto o PDF; en el celular ofrece Cámara o Archivos; varios a la vez) | **Hecho (fase 1)**. Falta la clave. |
| `/pagos` bandeja: revisar, asignar cliente, confirmar, descartar | Cobros → **Por revisar** (sugerencias por CUIT, nombre ya visto y nombre parecido; freno anti doble recibo; cheques con fechas) | **Hecho (fase 1)** |
| `/pagos` «ya tenía recibo», volver a leer, descartados/recuperar, desconfirmar (Pagos) | Por revisar / Pagos | **Hecho (03/12 noche)** |
| `/pagos` asignar en lote | Por revisar | Pendiente |
| `/pagos/nuevo` carga a mano (efectivo, con caja al confirmar; USD con TC) | Por revisar → «Cargar a mano» | **Hecho (03/12 noche)** |
| `/pagos/[id]/cobranza`, `/cobranzas` (armar cobranza, elegir facturas, borrador para Contabilium) | Cobros → Cobranzas | Pendiente (fase 3). La emisión en Contabilium sigue apagada en PoliRecibos (falta el formato del pedido). |
| `/recibos` (recibos emitidos, PDF y envío) | Cobros → Recibos | Pendiente (fase 3; depende de lo anterior) |
| `/cheques` (cartera: depositar, endosar, rechazar) | Cobros → Cheques | Hoy solo lectura. Pendiente: botones de estado (fase 2). |
| `/cajas`, `/cajas/salidas`, `/cajas/cierre`, `/cajas/pagos` (pagos a proveedores) | Cobros → Cajas | Hoy solo saldos. Pendiente: movimientos, salidas y cierre (fase 2), pagos a proveedores (fase 3). |
| `/resumen` | Cobros → Resumen | Hecho (lectura) |
| `/conciliacion`, `/diario` (cruces con Excel) | Cobros → Conciliación | Pendiente (fase 4: leer el Excel en el navegador y cruzar; la lógica `cruzar` es pura y se puede copiar) |
| `/clientes`, `/cuentas`, `/cuentas/saldos`, `/configuracion` | Cobros → Cuentas / Datos | Pendiente (fase 4) |
| `/hoy`, `/tablero` | Inicio / Gerencia → Tesorería | Parcial (Gerencia ya lee el esquema) |
| `/claves`, `/enlaces`, `/entrenamiento`, `/diagnostico` | Quedan en PoliRecibos para Felipe (administración del motor) | — |

## Para apagar el link viejo
1. Felipe crea la clave (abajo) y la carga en Vercel; se prueba subir un comprobante real desde la app.
2. Fase 2 (carga a mano, cheques y cajas con acciones) para que administración no necesite volver a PoliRecibos en el día a día.
3. En PoliRecibos, un cambio chico: todas las pantallas redirigen a `poli-crm.vercel.app` (Cobros), menos `/api/*`, `/claves` y
   `/login` para administradores. Se publica con OK de Felipe. El proyecto de Vercel NO se borra (es el motor).
4. Los enlaces `/cargar/<token>` que ya tienen clientes o vendedores: o se mantienen (son del motor) o se reemplazan por la
   subida de la app. Decidir con Felipe.

## Lo que tiene que hacer Felipe
1. Entrar a https://poli-recibos.vercel.app/claves con su mail → «Nueva clave» → nombre «Poliplast App», entorno **real**
   (si es «prueba», todo queda marcado como prueba), permiso **leer**. La clave se muestra una sola vez.
2. Vercel → proyecto **poli-crm** → Settings → Environment Variables → `RECIBOS_API_KEY` (Production) = la clave → volver a
   publicar. Nunca pegarla en el chat.

## Para más adelante (Felipe, 11/12): mandar recibo + cuenta corriente solo

Hoy Nahuel manda a mano, por mail, el recibo y el estado de cuenta corriente:

- Asunto: «Recibo y Cuenta Corriente»
- Texto: «Buenos días estimados. Adjunto recibo y estado de cuenta corriente. Saludos.» + su firma.

Idea: cuando el recibo ya está vinculado (Cobros → Recibos: empresa, facturas que cancela y su lugar en el diario) y tiene
los dos PDF, que la app lo mande sola con ese asunto y ese texto, desde la casilla de la empresa (info@) o la de quien lo
emitió con su firma, y deje el envío anotado. NO está hecho: falta decidir con Felipe desde qué casilla sale, si pide OK
antes de cada envío y de dónde sale el PDF de la cuenta corriente (Contabilium no lo da por API).
