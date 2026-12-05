# Etiquetas: sábados, domingos y feriados (5/12)

## Qué pasaba
El sábado 5/12, en Etiquetas → «Cortes de hoy» aparecían los cortes de lunes a viernes (08:00, 10:00 y 12:00
«Cerrado con faltantes», con 28, 2 y 3 etiquetas) y «Hasta 14:00 Cerrado».

**Causa:** `cortesPorLlegada` (src/logistica/tableroCortes.mjs) armaba las tarjetas para cualquier día, sin mirar si ese
día tenía corte. A las 11 del sábado, los cortes de 8 y 10 ya «habían pasado» y lo pendiente del viernes (después de la
Flex) y del sábado se repartía en esos cortes como faltantes. Además:
- el tablero no recibía el calendario de Diego (`etq_config.calendario`) ni los feriados;
- `tramoDeLlegada` (Histórico) solo salteaba sábados y domingos, no feriados ni los días marcados «sin corte»;
- el aviso «Llegaron después de la Flex… van al primer corte del próximo día hábil» no decía qué día.

## Regla (Felipe)
- Hay cortes de **lunes a viernes**. No hay corte los **feriados** (los «puente» o días no laborables sí tienen corte,
  salvo que Diego los marque) ni los días que Diego marca **«Sin corte»** o **«Feriado»** en el calendario de Etiquetas.
  **«Con corte»** obliga a que haya (por ejemplo, un sábado).
- Todo lo que llega un día sin corte va al **primer corte (08:00) del próximo día con corte**.
- Lo que llega después de la colecta/Flex de un día hábil va al primer corte del próximo día con corte
  (viernes 15:00 → lunes 08:00; si el lunes es feriado → martes 08:00).
- El corte de las 08:00 de ese día junta lo del último día hábil después de la Flex + el fin de semana/feriado.

## Qué se cambió en el CRM (Poliplast App)
- `src/logistica/tableroCortes.mjs`: `diaDeCorte`, `proximoDiaDeCorte`, `diaDeCorteAnterior`, `motivoSinCorte`,
  `textoSinCorte`, `textoProximoCorte`. `tramoDeLlegada`, `tramoDeEscaneo` e `historicoCortes` reciben
  `dias = { calendario, feriados }`. `cortesPorLlegada(…, despacho, dias)`:
  - día sin corte → sin tarjetas; devuelve `sinCorte` (motivo, próximo corte, etiquetas/unidades, escaneadas,
    pendientes y cuántas son atrasadas de antes);
  - día con corte → el primer corte suma lo escaneado o pendiente que llegó después de la Flex del último día con corte
    y lo preparado el fin de semana/feriado;
  - `proximo` = { fecha, hora } del próximo corte, para el aviso de «después de la Flex».
- `src/logistica/Etiquetas.jsx`: tarjeta «Hoy no hay cortes (sábado). Lo que llega hoy y mañana va al corte de las 08:00
  del lunes 07/12» con el conteo; el aviso de la Flex dice el día; el Histórico usa calendario y feriados; en el
  calendario de Diego los feriados nacionales se ven como fin de semana.
- Feriados: `/api/feriados/AAAA` (respaldo 2026 en lib/feriados.mjs).
- Pruebas: `test/etiquetas-finde.test.mjs` (sábado, domingo, lunes feriado → martes, viernes después de la Flex,
  lunes 08:00 con el fin de semana, sábado marcado «Con corte», histórico).

## Qué tiene que cambiar la app de conteo (función `etiquetas-corte`, repositorio poliplast-app)
Revisado en `origin/main-dae273` (solo lectura). Lo que ya está bien:
- `hayCorte(f)` en index.ts ya usa el calendario y lunes a viernes, y el envío automático por hora corta con
  `if (!hayCorte(a.fecha)) return … 'día sin corte'`: los sábados NO manda mails de corte ni el reporte de las 18.
- `armarCorte` busca el corte anterior saltando los días sin corte (el mail del lunes 08:00 junta desde el viernes 12:00).

Lo que hay que cambiar para que haga lo mismo que la pantalla:
1. **Feriados nacionales en `hayCorte`.** Hoy un feriado que Diego no marcó en el calendario (ej. 8/12) tiene corte:
   manda mails a las 8, 10 y 12 y el reporte de las 18. Leer `https://poli-crm.vercel.app/api/feriados/AAAA` (público,
   CORS abierto; tipos `inamovible`, `trasladable`, `puente`, `empresa`, `empresa-medio-dia`) una vez por corrida y
   tratar como sin corte los que NO son `puente` ni `empresa-medio-dia`. Orden de la regla, igual que `diaDeCorte`:
   `cal[f] === 'con'` → sí; `'sin'`/`'feriado'` → no; feriado nacional → no; si no, lunes a viernes.
   Si la API no responde, seguir como hoy (solo calendario + lunes a viernes).
2. **`cortesDia.js` (copia de tableroCortes.mjs):** `tramoDeLlegada`, `tramoDeEscaneo` e `historicoCortes` tienen que
   recibir `dias = { calendario, feriados }` y usar `diaDeCorte` / `proximoDiaDeCorte` en vez de `habil` /
   `siguienteHabil` (copiar las funciones nuevas tal cual de src/logistica/tableroCortes.mjs). En `hojaCortesPorDia`
   pasar `{ calendario: cal, feriados }` a `historicoCortes`. Sin eso, la hoja «Cortes por día» del archivo en vivo pone lo
   de un lunes feriado en el lunes (y lo de un sábado escaneado sin hora de llegada, en el sábado).
3. **«Atrasadas» (pendientes(), línea ~157, y `preparar.js` línea ~50):** hoy `atrasada = date_created < hoy`, así que el
   lunes a las 10 el mail «etiquetas de días anteriores sin escanear» y la columna Atraso cuentan como atrasado todo lo
   que llegó el viernes después de la Flex, el sábado y el domingo. Regla correcta: atrasada solo si
   `tramoDeLlegada(date_created, cortes, despacho, dias).fecha < hoy` (el día al que le tocaba ya pasó). El CRM ya lo
   corrigió en su `preparar.mjs` el 4/12 para fines de semana (`arrastreDesde`); copiarlo usando `diaDeCorte`.
4. **Mail del lunes 08:00:** no hace falta otro mail el sábado. Opcional: en el asunto del corte de las 08:00 de un día
   que viene después de días sin corte, decir «incluye viernes después de la Flex, sábado y domingo».
5. Pruebas en `test/cortes-por-dia.test.mjs`: copiar los casos de `test/etiquetas-finde.test.mjs` del CRM.
