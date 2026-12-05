# Links viejos → Poliplast App (preparado el 5/12, para el lunes 7/12)

Pedido de Felipe: desde el lunes 7/12 nadie usa los links viejos; todo se hace adentro de **https://poli-crm.vercel.app**.
Nada de esto está publicado: cada cambio está en una rama y se publica solo con el OK de Felipe.

Nota: `docs/LANZAMIENTO_LUNES_2026-12-07.md` recomendaba **banner sin redirigir** la primera semana. Esto va un paso más
allá (cartel + redirección a los 5 s), con una salida de emergencia en cada app. Si el lunes algo falla, se usa la
salida de emergencia o la vuelta atrás de cada una (abajo).

## Estado de cada link

| Link viejo | Qué pasa ahora (al publicar) | Rama | Qué sigue andando igual |
|---|---|---|---|
| **Poli-Entregas suelta** https://poli-entregas.vercel.app | Abierta directo (sin iframe y sin `?embed=` ni `?marco=`): cartel «Entregas ahora está en Poliplast App» con botón grande, «Esperar», link a la guía y paso solo a https://poli-crm.vercel.app/ a los 5 s (Menú → Depósito → Entregas). Si la dirección pide la guía (`/guia` o `#/guia`) lleva a https://poli-crm.vercel.app/guia/#entregas | `links-viejos` (poli-crm, carpeta `entregas/`) | CRM `?embed=1`, app de conteo `?embed=app` (también el tablero en pestaña aparte), Poliplast App `?marco=poliplast`, pantalla nativa (`nativo.tsx`), build de conteo (`--mode conteo`), maqueta y desarrollo. Links de Supabase (recuperar clave) terminan de entrar |
| **PoliRecibos** https://poli-recibos.vercel.app | Toda página para personas (incluidas `/login`, `/cargar/<token>`, `/acceso/<token>`, `/guia`) responde un aviso corto «Cobros ahora está en Poliplast App» (Administración → Cobros) y pasa sola a https://poli-crm.vercel.app/ a los 5 s | `redirigir-a-poliplast-app` (repo poli-recibos, subida, sin mezclar) | **Todo `/api/*`**: API v1 (`/api/v1`), cron de Contabilium (`/api/cron/contabilium`, 08:00 UTC), feed del diario (`/api/diario/feed`, la planilla lo lee con IMPORTDATA), `/api/cargar`, `/api/clientes`. También `/_next` y archivos estáticos. **No borrar el proyecto de Vercel `poli-recibos`: es el motor** |
| **Cotizador** https://poliplast-cotizador.vercel.app | Abierto directo (sin `?embed=1` en iframe): cartel «Los presupuestos ahora están en Poliplast App» (Vender → Presupuestos) y paso solo a los 5 s. Botón «Necesito Administración (Felipe y Juan)»: deja entrar y ese equipo lo recuerda (localStorage `cotizador-link-viejo-quedarse`). También `?admin=1` | `redirigir-a-poliplast-app` (repo poliplast-cotizador, subida, sin mezclar; el repo publica desde `master`) | Dentro del CRM (`?embed=1`). **La Administración (alta de productos y variantes, listas de precios y costos por CSV, SKU) todavía existe solo acá**: por eso no se corta del todo |
| **App de conteo** https://poliplast-conteo-stock.netlify.app | **No se toca desde acá** (la maneja el chat de conteo). Texto del aviso en `docs/BANNER_APPS_VIEJAS.md` | — | Todo. La compu que imprime remitos sola sigue en Netlify hasta que se pruebe imprimir desde la app |

## Salidas de emergencia (sin publicar nada)

- Entregas suelta: agregar `?vieja=1` a la dirección → https://poli-entregas.vercel.app/?vieja=1
- Cotizador: «Necesito Administración» en el cartel, o https://poliplast-cotizador.vercel.app/?admin=1 (queda recordado en ese equipo).
- PoliRecibos: no tiene salida por dirección (es a propósito: el proceso está en Cobros). Ver vuelta atrás.

## Cómo publicar (con OK de Felipe, una vez cada uno)

1. **Entregas**: mezclar `links-viejos` a `main` de poli-crm y publicar Entregas con `create_deployment` (gitSource
   felicnokaert/poli-crm, ref main, project poli-entregas, rootDirectory `entregas`, target production). Mezclar a main
   también publica el CRM (no le cambia nada). La app de conteo compila `entregas/` con `--mode conteo`: ahí el cartel
   nunca aparece.
2. **PoliRecibos**: mezclar `redirigir-a-poliplast-app` a `main` del repo poli-recibos (publica solo en Vercel).
3. **Cotizador**: mezclar `redirigir-a-poliplast-app` a `master` del repo poliplast-cotizador.

Después de publicar, comprobar: abrir cada link viejo en el celular (cartel + paso solo), Entregas dentro del CRM
(Menú → Depósito → Entregas) y dentro de la app de conteo, `GET https://poli-recibos.vercel.app/api/diario/feed` y que
el cron de Contabilium de PoliRecibos corra al otro día.

## Vuelta atrás

- **Entregas**: en Vercel, proyecto `poli-entregas` → Deployments → promover el despliegue anterior (Instant Rollback),
  o revertir el commit y volver a publicar.
- **PoliRecibos**: sin tocar código, cargar la variable `REDIRIGIR_A_POLIPLAST_APP=0` en Vercel (proyecto `poli-recibos`)
  y volver a publicar; o Instant Rollback al despliegue anterior.
- **Cotizador**: Instant Rollback en Vercel (proyecto `poliplast-cotizador`) o revertir el commit en `master`.

## Archivos

- poli-crm: `entregas/src/lib/linkViejo.ts`, `entregas/src/components/LinkViejo.tsx`, estilos al final de
  `entregas/src/styles.css`, `entregas/src/main.tsx`; pruebas `entregas/src/lib/linkViejo.spec.ts` y
  `entregas/src/components/LinkViejo.spec.tsx`.
- poli-recibos: `web/src/lib/aviso-poliplast-app.ts` y el comienzo de `web/src/middleware.ts`.
- poliplast-cotizador: `src/lib/linkViejo.ts` (+ `.test.ts`), `src/components/LinkViejo.tsx`, `src/components/link-viejo.css`, `src/main.tsx`.
