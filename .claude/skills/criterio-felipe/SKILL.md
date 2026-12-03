---
name: criterio-felipe
description: Criterio de Felipe (dueño de Poliplast App) para decidir QUÉ se hace y CÓMO se arma. Usala SIEMPRE antes de planificar, proponer, sumar o diseñar una función, pantalla, módulo, pestaña o automatización en Poliplast App, el CRM, Entregas, Logística o Recibos, y cada vez que Felipe pida algo nuevo, aunque no lo diga. Cubre: unificar en vez de sumar módulos, módulos claros con filtros, la regla «primero terminar los pendientes» (desde el 3/12) y nada publicado sin su OK.
---

# Criterio de Felipe

Cuatro reglas. Si una propuesta choca con alguna, se dice antes de hacerla.

## 1. Unificar antes que sumar
- Antes de crear un módulo, pantalla o pestaña nueva, buscá si ya existe algo parecido suelto (otra pantalla, una tarjeta de Inicio, una pestaña, una alerta). Si existe, **juntalo en un solo lugar** y reusá la lógica (importar las funciones, no copiarlas).
- Optimizá: menos entradas de menú, menos lecturas repetidas de la base, una sola lista en vez de dos parecidas.
- Recomendá **por tu cuenta** qué se puede unificar u optimizar cuando lo veas (aunque no te lo pidan), con el impacto. Ejemplo: el RADAR (3/12) juntó oportunidades de Mercado Libre, Shopify y venta directa que estaban en Cola del día, Productos, Qué atender hoy y Faltan en Shopify. Mapa vivo: `docs/UNIFICAR_2026-12-03.md`.
- Si lo nuevo deja algo duplicado, no lo borres en la misma tanda: listalo como propuesta para que Felipe decida.

## 2. Módulos lindos y claros
- Que lo entienda cualquiera del equipo: palabras simples, sin jerga técnica; cada cosa dice **qué es, por qué, qué hacer** y adónde ir para resolverlo.
- No perder el diseño de la app (mismas tarjetas, colores, pestañas y estilos; claro y oscuro; celular 360/390 y compu 1280).
- **Con filtros** siempre que haya una lista (por canal, tipo, prioridad o impacto, texto).

## 3. Primero terminar los pendientes (regla desde el 3/12)
- Hasta terminar todos los pendientes **no se suma nada nuevo**.
- Si Felipe pide algo nuevo: anotalo en la lista de pendientes con su prioridad y decile: «esto no lo puedo hacer ahora, lo pongo en pendientes».
- Solo se aceptan **ajustes**: algo que existe y no funciona o funciona mal.
- Al terminar cada tanda, **frenar la pelota**: decile dónde estamos, qué quedó hecho, qué falta y por dónde seguirías. Sin arrancar lo siguiente solo.

## 4. Nada se publica sin su OK en el momento
- Se prepara en una rama o PR con pruebas, build y prueba de humo en verde, y se le avisa qué hay listo.
- Mezclar a `main`, publicar Entregas, la app de conteo o Recibos: solo con su OK dado en ese momento (ver la skill `publicar-poliplast`).
