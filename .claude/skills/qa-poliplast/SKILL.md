---
name: qa-poliplast
description: Control de calidad (QA) de Poliplast App antes de publicar o de dar algo por terminado. Usala SIEMPRE que vayas a mezclar a main, publicar en Vercel/Netlify, pasar algo al link de prueba, revisar un PR de otro chat, o cuando Felipe pida «probá todo», «testeo», «revisá que ande», «QA», «¿está listo?», aunque no diga QA. También al tocar Entregas, Logística (conteo, etiquetas, dosificado), precios, permisos, estilos o la base de Supabase. Cubre pruebas automáticas, celular, modo oscuro, permisos por rol, precios USD/ARS, archivos de cámara, seguridad de claves y el formato del informe para Felipe.
---

# QA de Poliplast App

Felipe no es programador y prueba desde el celular. Si algo se rompe en producción, el equipo deja de confiar en la app. Esta skill junta lo que ya nos pasó para que no vuelva a pasar. Corré lo automático, mirá lo que aplica según lo que cambió y respondé con el informe del final.

## 1. Lo automático (siempre)

Desde la raíz de `poli-crm`:

```bash
npx -y pnpm@10 test                 # ~1600 pruebas
npx -y pnpm@10 build
node scripts/smoke-app.mjs          # abre dist/ en 1280 y 390 px; falla si hay error de JS o pantalla en blanco
```

- Usá **pnpm@10**, nunca otro. Con pnpm 12 el lockfile quedó incompatible y Vercel rechazó tres publicaciones seguidas. Si tocaste dependencias: `CI=true npx -y pnpm@10 install --frozen-lockfile` tiene que pasar.
- Si tocaste `src/styles.css`: `node scripts/build-dark-theme.mjs`. Hay una prueba que falla si el modo oscuro quedó viejo.
- Si tocaste `entregas/`: `cd entregas && npm ci && npm test && npm run build`. Allá es npm, no pnpm. Si usa `MODO_CONTEO`, compilá también con `npx vite build --mode conteo`.
- Una prueba que falla «de a ratos» (por ejemplo Tasks.jsx) se vuelve a correr una vez. Si falla dos veces, es real.

## 2. Según lo que cambió

**Regla de Felipe (4/12):** después de cada publicación, test dirigido de lo que cambió y de lo que puede pisar, no un testeo general. Mirá el diff de la tanda, probá esas pantallas y funciones (con datos simulados y, en solo lectura, contra producción y la base) y buscá qué otros lugares usan lo mismo (funciones compartidas, estilos, permisos, avisos) para verificar que sigan andando.

Mirá `git diff --stat origin/main` y revisá solo lo que aplica.

**Celular (390 px) y modo oscuro.** La mayoría del equipo usa celular.
- No tiene que haber desborde horizontal (`scrollWidth > clientWidth`).
- Botones de 44 px o más y letra de 12 px o más.
- Los gráficos tienen que poder tocarse y mostrar el valor; no alcanza con pasar el mouse.
- Las barras de arriba no se pisan.
- Los menús nuevos tienen que respetar el modo oscuro.

**Permisos por rol.** Probá como administrador y como comercial. Para simular un comercial: `localStorage.setItem('poliplast-simulate-member','1')` y recargá.
- Expedición nunca ve administración ni costos.
- Pendientes SÍ lo ve Expedición.
- «Precios y condiciones» y «Costos y kits» son solo para administradores o habilitados.
- Ocultar un menú no protege los datos. Si la pantalla muestra algo delicado, verificá la política de la tabla en la base.

**Precios y costos.**
- Si el producto dice USD, queda en USD. Si dice ARS, se divide por el dólar BNA.
- El `PrecioFinal` de Contabilium siempre viene en pesos. Ya hubo un error que lo multiplicaba por el dólar: un producto de USD 22 mostraba $59 millones.
- Prioridad del costo: compra > Contabilium > manual.
- Ganancia en ML = precio − comisión − envío − costo. Si falta un dato, mostrá «sin medir», nunca 0.
- La COT de Contabilium es una venta sin factura, no una cotización.

**Entregas, fotos y archivos.**
- Nunca definas un componente adentro de otro componente. Se pierde el archivo al volver de la cámara; hay una prueba que lo frena.
- Probá: adjuntar foto con cámara, volver a la app y que el archivo suba.

**Base de datos (Supabase).**
- Toda tabla nueva lleva RLS.
- Las funciones de permiso van envueltas: `(select is_poliplast_crm_user())`, no `is_poliplast_crm_user()` suelto. Sin el `select` se evalúan en cada fila y una página tarda 700 ms en vez de 30.
- `= ANY ((select fn())::text[])` lleva el cast.
- Para leer de Supabase en el navegador usá `try/await`, no `.catch()` sobre el builder: eso dejó una pantalla colgada.
- Consultas que traen miles de filas: paginá en paralelo o pedí totales calculados en la base.

**Velocidad.** No agregues lecturas grandes al abrir Inicio. Lo pesado se carga al entrar a su pantalla, no antes.

## 3. Reglas que no se negocian

- Nunca imprimir, pegar ni pedir claves, tokens o contraseñas en el chat. Van en Vercel, Netlify o un `.env` local, y solo las carga Felipe.
- Nunca entregar al navegador la sesión de `expedicion@`: es una cuenta corporativa que lee facturación.
- Los datos de prueba se borran al terminar: escaneos, pedidos de prueba, filas de Drive.
- No borrar ni archivar datos reales sin el OK de Felipe. DELETE, DROP y TRUNCATE en la base piden OK.
- Publicar solo desde `main`, una vez por tanda y con el OK de Felipe. El plan gratis de Vercel tiene un tope de 100 publicaciones por día para toda la cuenta.
- Nada de identificadores de modelo en código, commits ni PRs.

## 4. Si mezclás a main o publicás

1. Esperá a que pasen todas las pruebas de GitHub. Si el PR quedó con conflictos tras otro merge, pedí al chat dueño que lo actualice; no lo fuerces.
2. Después del merge, sincronizá el link de prueba: `poliplast-app` ← `main`.
3. Si tocaste `entregas/`, Entregas se publica aparte (proyecto `poli-entregas`) y solo con OK.
4. Mirá el estado del despliegue. Si Vercel dice «rate limited», avisá: no reintentes en loop.

## 5. Informe para Felipe

Corto, en español rioplatense, sin jerga. Siempre con este formato:

```
**Qué probé:** pruebas (N/N), build, humo en compu y celular, [lo específico].
**Qué anda:** …
**Qué encontré y arreglé:** …
**Qué falta o no pude probar:** … (decí por qué: sin datos reales, sin acceso, etc.)
**Para que pruebes vos:** 2–4 pasos concretos en el celular.

**Mi punto de vista**
…
```

No digas «anda» de algo que no probaste: decí «no lo pude probar» y explicá por qué. Felipe prefiere una mala noticia honesta a una buena inventada.
