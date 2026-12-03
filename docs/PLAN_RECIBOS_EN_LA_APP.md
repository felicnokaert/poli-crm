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
- **Leer un comprobante:** el navegador manda la foto/PDF a `/api/admin-users` (action `recibos`, op `leer`); el servidor de
  la app lo reenvía a `POST https://poli-recibos.vercel.app/api/v1/comprobantes` con `RECIBOS_API_KEY` (nunca llega al
  navegador). El motor lo guarda como pago y lo deja en la bandeja. El OCR pesado no entra en las funciones de la app.

## Qué hace hoy la gente en PoliRecibos y dónde queda

| PoliRecibos | En la app | Estado |
|---|---|---|
| `/pagos/subir`, enlaces `/cargar/<token>` | Cobros → **Por revisar** → «Subir comprobante» (foto o PDF; en el celular ofrece Cámara o Archivos; varios a la vez) | **Hecho (fase 1)**. Falta la clave. |
| `/pagos` bandeja: revisar, asignar cliente, confirmar, descartar | Cobros → **Por revisar** (sugerencias por CUIT, nombre ya visto y nombre parecido; freno anti doble recibo; cheques con fechas) | **Hecho (fase 1)** |
| `/pagos` asignar en lote, «ya tenía recibo», SERCOB, volver a leer | Por revisar | Pendiente (fase 2) |
| `/pagos/nuevo` carga a mano (efectivo) | Por revisar → «Cargar a mano» | Pendiente (fase 2) |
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
