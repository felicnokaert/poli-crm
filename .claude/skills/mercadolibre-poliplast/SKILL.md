---
name: mercadolibre-poliplast
description: Qué permite y qué no la API de Mercado Libre para las cuentas de Grupo Poliplast, y cómo están armados la sincronización, los SKU, la competencia, la publicidad y las etiquetas. Usala SIEMPRE que toques publicaciones, ventas, preguntas, calidad, clips, catálogo, competencia, tendencias, TACoS, etiquetas de envío o devoluciones de Mercado Libre, aunque no digas «ML».
---

# Mercado Libre en Poliplast

## Cuentas
Hay 6 cuentas conectadas. Cada una tiene su color (`ACCOUNT_TONES` en `src/ml-board.mjs`):

| Cuenta | Color |
|---|---|
| COMARG | ámbar |
| FOAMFACTORY | azul |
| FOAMHOME | verde |
| HOMEARG1 | violeta |
| POLIPLAST SRL | rojo |
| PURMAC | verde azulado |

- Los crons van por cuenta, en orden de apodo (`mercadolibre-1..6`, `mercadolibre-ventas-1..6`). Si se suma una cuenta, sumá sus crons.
- Las preguntas, los reclamos y los pedidos los atiende Brenda: no son urgentes para Felipe ni entran a su plan del día.

## Lo que ML NO deja (probado, con token)
- `/sites/MLA/search`: da 403 en todas las formas. No se puede buscar publicaciones ajenas.
- `/items?ids=`: deprecado para las cuentas. Pedí de a una con `itemsBatch` o `getItems`, que ya caen solas a pedir de a una.
- Leer publicaciones de otros vendedores (e incluso una nuestra con otra cuenta nuestra): 403.
- Los highlights de categoría: no autorizado.

## Lo que SÍ anda
- `/users/{id}/items/search` y `/items/{id}` con el token de la cuenta dueña.
- Catálogo: `/products/{id}`, `/products/{id}/items` e `/items/{id}/price_to_win`. Así se ve quién gana el catálogo, que es la única forma de mirar a la competencia.
- `/trends/MLA/{categoría}`. Que una categoría no tenga tendencias no es un error.
- Calidad: `/item/{id}/performance`. La regla UP_HAS_SHORTS dice si la publicación tiene clip.
- Publicidad (Product Ads, solo lectura) para el TACoS.
- Envíos: `/shipments/{id}` con `x-format-new: true` y la cuenta dueña. Probar cuenta por cuenta, porque las otras dan 403.

## SKU
- El SKU puede estar en la publicación o en cada variación (`variations[].seller_custom_field` o el atributo SELLER_SKU). Se guarda en `ml_items.sku` y `variation_skus`.
- Ese SKU es la llave para cruzar con el catálogo, Shopify y Contabilium. Sin SKU no se cruza.

## Plata
- Ganancia por unidad = precio − comisión real (`sale_fee`) − envío − costo. Si falta un dato, se muestra «sin medir», nunca 0.
- Regla de Shopify: precio = precio de ML − 10 %, con el precio de ML tachado.

## Escribir en ML
Hoy la app solo lee. Escribir (pausar, editar precios, responder) necesita permiso de escritura en la app de ML y el OK de Felipe por cada tipo de cambio.
