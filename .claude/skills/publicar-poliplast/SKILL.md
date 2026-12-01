---
name: publicar-poliplast
description: Cómo y cuándo publicar Poliplast App (Vercel), Entregas (proyecto poli-entregas), la app de conteo (Netlify) y PoliRecibos (Vercel) sin romper producción ni pasar los topes de los planes gratis. Usala SIEMPRE antes de mezclar a main, subir una rama, publicar a mano, sincronizar el link de prueba o cuando Felipe diga «publicalo», «subilo», «que se vea» o «no aparece el cambio».
---

# Publicar en Poliplast

Producción la usa todo el equipo, y los planes gratis tienen topes. Si se pasa un tope, nada se publica hasta el día siguiente.

## Reglas
- Nada se publica sin el OK de Felipe. Si dio un OK general para una tanda, alcanza para esa tanda y no para la próxima.
- Antes de mezclar, corré la skill `qa-poliplast`.
- Juntá los cambios: una publicación por tanda, no una por cada arreglo.

## Poliplast App (Vercel, proyecto poli-crm)
- `vercel.json` publica solo `main` y `poliplast-app`, que es el link de prueba. Las otras ramas no publican: subilas tranquilo.
- El tope de la cuenta es de unas 100 publicaciones por día. Las publicaciones a mano también cuentan.
- Una vez mezclado a main, sincronizá el link de prueba: `poliplast-app` ← `main`.
- Si el cambio «no aparece», mirá primero el estado del despliegue: puede decir «rate limited» o haber fallado el build, por ejemplo por un lockfile hecho con otro pnpm. Si está rate limited, no reintentes en loop.
- Hay un límite de 12 funciones de servidor: lo nuevo va como acción de `api/admin-users.js`, con su reescritura en `vercel.json`.

## Entregas (proyecto Vercel poli-entregas, carpeta `entregas/`)
- Se publica aparte con `create_deployment`: gitSource del repo poli-crm, `rootDirectory` igual a `entregas` y target `production`. Primero el cambio tiene que estar en main.
- La app de conteo compila la misma carpeta con `vite build --mode conteo`. Si cambió Entregas, avisale al chat de Logística.

## App de conteo (Netlify, poliplast-conteo-stock)
- Cada publicación de producción gasta créditos, así que es poco y todo junto. El link no cambia nunca.
- Para que Felipe pruebe, usá el link de prueba de Vercel `poliplast-app-prueba`, no borradores de Netlify.

## PoliRecibos (Vercel, poli-recibos)
Publica desde `main` de su propio repositorio. Antes de subir, corré `npm run build`: si el build falla, Vercel deja la versión anterior.

## Después de publicar
Contale a Felipe qué cambió, cómo verlo (por ejemplo «cerrá la app y volvé a abrirla») y en qué link. Si algo no se pudo publicar, decilo con el motivo.
