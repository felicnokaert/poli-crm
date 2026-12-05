# Revisión global de Poliplast App — 7/12/2026

Qué se miró: el «esqueleto» de la app (menú, barra de arriba, barra de abajo del celular, búsqueda Ctrl+K, campanita, cambio de tema claro/oscuro, pantalla de carga), Gerencia, Configuración/Datos (Equipo y cuentas, permisos, Conexiones, Avisos por mail, Asistente y entrenamiento), Academia, Mesa de agentes, la guía (/guia/) y lo que cruza todo: velocidad, diseño, accesibilidad y seguridad del lado del navegador. Las pantallas de ventas, administración y depósito las revisaron otros agentes.

Cómo se midió: armado de producción (vite build) y tamaño de cada parte, prueba de humo en compu y celular, las 2.509 pruebas automáticas, asesores de Supabase (solo lectura), estado de los crons y tamaño de los espacios de trabajo (solo lectura). No se escribió nada en la base ni se publicó.

## Notas (1 a 10)

| Área | Diseño | Uso (UX) | Accesibilidad | Velocidad | Seguridad |
|---|---|---|---|---|---|
| **App en general** | **7** | **7** | **6** | **6** | **7** |
| Menú, barra de arriba y celular | 8 | 8 | 7 (era 6) | 7 | 8 |
| Búsqueda Ctrl+K y campanita | 7 | 8 | 7 (era 5) | 8 | 8 |
| Gerencia | 7 | 8 | 6 | 6 | 7 |
| Configuración / Datos | 6 | 6 | 6 | 7 | 8 |
| Academia | 7 | 7 | 6 | 7 | 8 |
| Mesa de agentes | 6 | 6 | 6 | 7 | 7 |
| Guía (/guia/) | 8 | 8 | 7 | 9 | 9 |

En una frase: la app está bien armada y es segura en lo importante; lo que más la frena es el **peso del arranque** y que **cada cambio sube el espacio de trabajo entero** (el de Felipe pesa 4 MB).

## Lo que arreglé en esta rama (`review-global`)

1. **Arranque más liviano (−21 %)**: el Cotizador y Stock se bajaban al abrir la app aunque se entrara a Inicio (Stock arrastraba precios, costos y el cotizador). Ahora se bajan aparte y se precargan en segundo plano como el resto. Lo que se baja al abrir pasó de **2,01 MB a 1,66 MB** (comprimido: de 560 kB a 442 kB). En el celular con datos se nota.
2. **«Saltar al contenido»**: quien usa teclado ahora, con el primer Tab, puede saltar el menú entero (más de 40 botones) e ir directo a la pantalla. Invisible para el resto.
3. **Los buscadores muestran dónde está el cursor**: los cuadros de búsqueda con borde propio (Ctrl+K, buscadores de listas, cotizador, facturación) borraban el contorno de foco; ahora el recuadro se marca en rojo al escribir.
4. **Búsqueda Ctrl+K accesible**: el foco queda adentro de la ventana mientras está abierta, Escape la cierra y el foco vuelve a donde estaba; el campo tiene nombre para lectores de pantalla y «Sin resultados» se anuncia.
5. **Letra mínima de 12 px** en 6 textos chicos que quedaban en 10–11 px (chips de clientes de Contabilium, BCRA, gastos del mes, «quién» en stock). Quedan 13 casos a propósito (contadores, celdas del calendario de RRHH, editor de PDF).
6. Botón «Registrar conversación» con `type="button"` y modo oscuro regenerado.

Pruebas: 2.509 de 2.509 en verde, armado bien, prueba de humo bien en compu y celular.

## Mejoras recomendadas, por impacto × esfuerzo

| # | Mejora | Impacto | Esfuerzo | Por qué |
|---|---|---|---|---|
| 1 | **Guardar solo lo que cambió** del espacio de trabajo (hoy sube todo: 4 MB el de Felipe, ~670 kB en promedio, 1,5 s después de cada cambio) | Alto | Medio | Es lo que más datos móviles y tiempo gasta, y el mayor riesgo de pisar cambios entre dos equipos. Pasar listas grandes (clientes, tareas, bandeja) a tablas propias o mandar parches. |
| 2 | **Activar la protección de contraseñas filtradas** de Supabase | Alto | Muy bajo | Ya están en el plan Pro (antes se decía que era paga). Es un tilde en Authentication. |
| 3 | **Quitar el permiso público** a 3 funciones internas (`agent_profiles_guard_lectores`, `comision_liq_guard`, `comision_liq_sello`): hoy cualquiera sin iniciar sesión las puede llamar | Alto | Bajo | Son disparadores; no hacen daño solas, pero no tienen por qué estar expuestas. Una migración de 3 líneas (`revoke execute ... from anon`). |
| 4 | Achicar el archivo principal (737 kB): Inicio (Dashboard) arrastra muchas cosas al arranque | Medio | Medio | Cada tarjeta de Inicio que no se ve al abrir puede bajarse aparte. |
| 5 | Un solo CSS de 555 kB para toda la app (+ el oscuro) | Medio | Medio | Separar los estilos por pantalla junto con su código; ~240 clases ya no se usan (≈26 kB, se puede limpiar con cuidado). |
| 6 | Índices: 2 duplicados en comprobantes de Contabilium, 60 claves sin índice, 82 índices sin uso | Medio | Bajo | Borrar los duplicados acelera la escritura del cron. |
| 7 | 32 tablas con varias políticas de lectura superpuestas | Bajo hoy | Medio | Más lento a medida que crecen; unir en una por tabla. |
| 8 | Sistema de diseño: 431 colores sueltos, 8 radios de borde distintos, 43 tipos de «chip» y 53 de «pestañas» | Medio | Alto | Pasar a 3 tipos de chip y 2 de pestañas con tokens; se nota en la prolijidad. |
| 9 | Tablas: 110 tablas, solo 63 encabezados marcados para lectores de pantalla | Bajo | Bajo | `scope="col"` en los encabezados. |
| 10 | Borrar tablas de respaldo viejas (`tasks_backup_20261006`, `clients_backup_20261007`, `import_polio8_stage`) | Bajo | Muy bajo | Con OK de Felipe. |

## Lo que está bien (para no tocar)

- **Ninguna clave secreta viaja al navegador**: solo la pública de Supabase. Las de Mercado Libre, Contabilium, Shopify, Gmail y Anthropic viven en el servidor.
- Las pantallas de administración (Equipo y cuentas, Conexiones, Mercado Libre, Contabilium, Asistente) se ocultan a quien no es administrador **y** el servidor vuelve a chequearlo.
- Los crons andan: ninguno cortado por los 60 s en las últimas 30 h (el único «con error» es el de Mercado Libre de todas las cuentas juntas, que ya no corre solo desde el 29/10).
- Menú del celular con foco atrapado y Escape, modales con `role="dialog"`, contorno de foco rojo de 3 px, respeto por «reducir movimiento», idioma español declarado, zoom permitido.
- La guía (/guia/) es liviana, tiene modo oscuro y fotos con texto alternativo.

## Hoja de ruta técnica

**30 días**
- Tilde de contraseñas filtradas y revocar las 3 funciones expuestas (punto 2 y 3).
- Borrar los 2 índices duplicados y las tablas de respaldo viejas.
- Medir y achicar el arranque de Inicio (punto 4): meta < 1,2 MB al abrir.
- `scope="col"` en tablas de Gerencia y Datos.

**60 días**
- Guardado por partes del espacio de trabajo (punto 1): primero la bandeja y los registros de fusión, después clientes y tareas en tablas.
- Unir políticas superpuestas de las tablas más leídas (comprobantes, catálogo, roles).
- Tokens de diseño: un solo componente de chip, de pestañas y de botón ícono; reemplazar colores sueltos por variables.

**90 días**
- Estilos por pantalla (CSS junto a cada módulo) y limpieza de clases sin uso.
- Revisión de accesibilidad con lector de pantalla real (NVDA / VoiceOver en el celular) de las 10 pantallas más usadas.
- Tablero de velocidad: tiempo de arranque y de cada pantalla medido en producción.

## Mi punto de vista

La base es sólida: segura, probada (2.509 pruebas) y con buen cuidado del celular. El problema de fondo no es de diseño sino de **arquitectura del guardado**: mientras todo viva en un único «espacio de trabajo» que se sube entero, la app va a sentirse más lenta cuanto más se use, y es ahí donde conviene poner la próxima inversión grande. Lo de las contraseñas filtradas es gratis y de cinco minutos: lo haría ya.
