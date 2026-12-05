# Revisión de Administración · 7/12

Revisé como diseñador, programador y especialista en accesibilidad todo lo de **Administración**: Facturación, Cobros, Gastos, Compras, Editor de PDF, RRHH y Gerencia (Administración y Tesorería).

**Cómo lo probé:** dibujé cada pantalla con datos inventados (sin tocar la base ni Contabilium), en computadora (1280 px) y en celular (390 px), en modo claro y oscuro: 34 pantallas × 4 vistas. Una prueba automática midió en cada una si algo se sale de la pantalla, la letra de menos de 12 px y el contraste del texto. También leí el código de cada módulo.

**Lo que NO pude probar:** con datos reales y con una persona real usando la app (los datos de prueba no traen todos los campos, así que algunas pantallas se vieron más vacías de lo que se ven de verdad).

## Puntaje por módulo (1 a 10)

| Módulo | Diseño | Facilidad de uso | Accesibilidad | Velocidad |
|---|---|---|---|---|
| Facturación (6 pestañas) | 8 | 7 | 8 | 8 |
| Cobros (19 pestañas en 2 grupos) | 7 | 5 | 8 | 7 |
| Gastos | 8 | 8 | 8 | 8 |
| Compras | 8 | 8 | 7 → 8 | 8 |
| Editor de PDF | 8 | 7 | 7 → 8 | 7 |
| RRHH (7 pestañas) | 8 | 7 | 8 | 8 |
| Gerencia → Tesorería | 7 → 8 | 6 → 7 | 8 | 8 |

En general está **prolijo y parejo**: nada se sale de la pantalla en el celular, las tablas pasan a tarjetas, las ventanas de RRHH y del Editor de PDF atrapan el foco y cierran con Escape, y los estados de «cargando», «vacío» y «error» están en casi todos lados. Lo más flojo es **cuánto hay que elegir antes de trabajar**: Cobros tiene 11 pestañas solo en el grupo «Cobros».

## Lo que arreglé (rama `review-admin`)

Nada de esto cambia cuentas, saldos ni lo que se guarda. Solo cómo se ve y cómo se usa.

1. **Tesorería: «Para revisar hoy» pasó arriba**, pegado a «Disponible hoy». Antes estaba al final de todo; un gerente tenía que bajar toda la página para ver qué hacer.
2. **Tesorería: columnas parejas.** Cada grupo (Cajas, Mostrador, Bancos, MAS TIN, SERCOB) tenía la columna «Moneda» y «Saldo» en otro lugar. Ahora todas las tablas tienen las mismas columnas. En el celular, el nombre de la caja y «todavía no está creada» quedan juntos.
3. **Saldos (Facturación y Gerencia): la columna del importe ya no baila.** En cada fila cambiaba de ancho y la del medio quedaba torcida.
4. **Cobros → Hoy:** en el celular, el ícono de alerta y el número de la etiqueta se partían en dos renglones. Ahora van juntos.
5. **Cobros → Cajas:** la tarjeta decía «cajas activas» sin número. Ahora dice «suma de las cajas activas».
6. **Compras → Recibir mercadería:** la ventana no atrapaba el foco ni cerraba con Escape. Ahora sí (y no se cierra mientras está guardando).
7. **Letra mínima de 12 px:** textos chicos de Facturación, Cobros, Controles y Tesorería (11,7 px), los rótulos de la cinta del Editor de PDF y los números de página (11 px) y las etiquetas de Compras (11 px).
8. **Contraste:** la pestaña elegida de Compras (rojo sobre blanco, 4,4:1) y el botón «Vertical/Horizontal» del Organigrama ahora usan el rojo oscuro de la marca (5,3:1). En modo oscuro, la pestaña de Compras usa un rojo claro.
9. **Lectores de pantalla:** 60 encabezados de tabla en Cobros, Compras y Facturación ahora dicen que son encabezados de columna, y las columnas vacías de botones tienen nombre («Acciones»). El cuadro para pegar el extracto en Conciliación ahora tiene nombre.

## Mejoras recomendadas (de más a menos conveniente)

| # | Qué | Impacto | Esfuerzo |
|---|---|---|---|
| 1 | **Cobros en 3 o 4 pantallas, no 19 pestañas.** «Hoy» ya junta lo urgente: que sea la puerta de entrada y que el resto quede en «Más». Las pestañas que casi no se usan (Enlaces, Entrenamiento, Diagnóstico) a un menú de configuración. | Alto | Medio |
| 2 | **Facturación en el celular: filtros plegados.** Hoy son 4 listas desplegables una debajo de la otra antes de ver el primer comprobante. Un botón «Filtros (2)» que las abra. | Alto | Bajo |
| 3 | **Un solo «Saldos».** Facturación → Saldos, Gerencia → Saldos y Ventas → Deudores muestran lo mismo con distinto envoltorio. Dejar uno con filtros por rol. | Alto | Medio |
| 4 | **Calendario de Vacaciones y Fichero:** la grilla usa letra de 9 a 10,5 px para que entre el mes. En el celular, mostrar de a una semana con letra normal. | Medio | Medio |
| 5 | **Botones rojos por pantalla:** en RRHH, «Nueva persona» aparece en todas las pestañas (incluso en Vacaciones e Indumentaria). Dejar un solo botón principal por pestaña. | Medio | Bajo |
| 6 | **El rojo de la marca sobre blanco no llega al contraste mínimo (4,4:1)** en las pestañas elegidas de toda la app. Usar el rojo oscuro (#c9151c) para texto y fondos con letra blanca. Lo dejé solo en Administración porque es una decisión de marca. | Medio | Bajo |
| 7 | **Compras: botones de 32 px en la computadora** (filtros «Abiertas, Atrasadas…»). En pantallas táctiles cuesta tocarlos; llevar a 40 px. | Bajo | Bajo |
| 8 | **Saldos sin paginar:** hoy son ~150 clientes y anda bien; si pasan de 500, conviene mostrar de a 50. | Bajo | Bajo |

## Ideas grandes

- **«Cierre del día» automático para administración:** a las 17 h, un mail a Karen con lo que quedó sin confirmar en Por revisar, cheques que vencen mañana y cajas sin cierre. Todo eso ya lo calcula Cobros → Hoy; solo falta mandarlo.
- **Factura del proveedor que llega por mail → orden de compra sola:** si el proveedor manda la factura a una casilla, la IA ya sabe leerla y compararla con la orden. Faltaría leer esa casilla y dejar el resultado en «Revisar factura».
- **Asistente para Cobros:** «¿qué cobros de MAS TIN faltan liquidar?» o «¿cuánto entró hoy en efectivo?» contestado con los datos de Cobros, como ya hace el asistente con ventas.
- **Conciliación que aprende:** cuando alguien marca «esta comisión del banco se ignora», que la próxima vez la ignore sola.

**Mi punto de vista:** la base es buena y pareja; el problema ya no es de diseño sino de **cantidad**. Cobros con 19 pestañas asusta a quien entra por primera vez, aunque cada pestaña esté bien hecha. Lo que más rinde ahora es juntar (Cobros, Saldos) antes de sumar cosas nuevas.
