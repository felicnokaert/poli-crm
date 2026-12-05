# Poliplast App contra los mejores sistemas del mundo

**Fecha:** 7/12/2026 (preparado el 5/12). **Para:** Felipe.
**Qué es esto:** una comparación honesta, módulo por módulo, de lo que hace Poliplast App contra los sistemas líderes de cada rubro. Dice qué copiar, dónde estamos mejor y si conviene seguir haciendo todo en casa.

**Cómo se armó.** Lo que hace la app sale del código y de las notas del proyecto (src/crm-guide.mjs, la guía /guia/, CLAUDE.md desde el 24/10 y src/module-access.mjs). Lo de los otros sistemas sale de búsquedas web hechas el 5/12/2026 (fuentes al final). **Ojo con los precios:** casi ningún líder publica lista de precios. Los números son estimaciones de terceros (Vendr, G2, Capterra, blogs de partners) y lo marco **«sin verificar»** cuando no viene del sitio oficial. Las funciones de los líderes que no pude confirmar en una fuente de 2025-2026 también van marcadas «sin verificar».

**Referencias de las tablas:** ✔ = lo tiene completo · parcial = lo tiene a medias o con trabajo manual · ✘ = no lo tiene.

---

## Resumen en 10 líneas

1. Para una pyme argentina de 25 personas con 6 cuentas de Mercado Libre, Shopify y Contabilium, **ningún sistema líder del mundo hace todo lo que hace la app junta**. Los grandes (SAP, Oracle, Salesforce, Manhattan) son para empresas 20 a 100 veces más grandes y cuestan de USD 50.000 a 500.000+ por año.
2. **Donde somos claramente mejores:** Mercado Libre multi-cuenta, Contabilium/AFIP con reglas argentinas (COT, NCT, dólar BNA de cada factura, corte de saldos), Cobros que leen comprobantes argentinos (e-cheq, órdenes de pago con retenciones), y la velocidad de cambio (algo pedido hoy está mañana).
3. **Donde somos claramente peores:** planificación (presupuesto, proyección de caja a 13 semanas, pronóstico de demanda), producción (no hay órdenes de producción ni MRP), auditoría y controles formales, y robustez (una sola persona + IA mantienen 500+ archivos).
4. **Lo que más conviene copiar** (detalle al final): proyección de caja a 13 semanas, pronóstico de demanda con punto de pedido, órdenes de producción simples para Carrozados/dosificado, tablero de «salud del cliente», registro de auditoría único, y conciliación bancaria automática.
5. **Veredicto:** seguir construyendo en casa. No comprar un ERP entero. Sí conviene **no reinventar** tres cosas: liquidación de sueldos (que la siga haciendo el estudio contable), la facturación electrónica (que la siga haciendo Contabilium) y, si algún día hace falta, un BI de terceros solo para análisis ad hoc (Power BI Pro, USD 14 por usuario).

---

## 1. Tablero para el dueño / gerencia (BI y planificación)

**Líderes:** Power BI, Tableau, Qlik Sense, Looker, SAP Analytics Cloud. Para planificar: Anaplan, Workday Adaptive Planning.
**Nuestro equivalente:** Gerencia (Resumen, Ventas por vendedor, Administración, Canales, Stock), Inicio con «Qué atender hoy», Productos por SKU, RADAR, Resumen de la semana, Mesa chica (CEO con top 5 diario).

| Capacidad | Power BI | Tableau | Qlik | Looker | SAP Analytics Cloud | **Poliplast App** |
|---|---|---|---|---|---|---|
| Tableros armados por el usuario (arrastrar y soltar) | ✔ | ✔ | ✔ | ✔ (con modelo LookML) | ✔ | ✘ (los arma el programador) |
| Tableros listos para el negocio, sin configurar | ✘ | ✘ | ✘ | ✘ | parcial (contenido de negocio SAP) | ✔ (Gerencia hecha para Poliplast) |
| Preguntar en lenguaje natural | ✔ Copilot | ✔ Tableau Agent/Pulse | ✔ Insight Advisor | ✔ Gemini | ✔ Joule | ✔ Poli (con contexto de negocio) |
| Alertas automáticas sobre los números | ✔ | ✔ Pulse | ✔ | ✔ | ✔ | ✔ (crm_alerts, «Qué atender hoy») |
| Ventas en dólares sin IVA con dólar de cada factura | parcial (hay que modelarlo) | parcial | parcial | parcial | parcial | ✔ |
| Objetivos vs. real por vendedor/unidad | ✔ (si se modela) | ✔ | ✔ | ✔ | ✔ | ✔ |
| Presupuesto anual y escenarios («¿y si el dólar sube 20 %?») | parcial | ✘ | parcial | ✘ | ✔ | ✘ |
| Pronóstico estadístico (forecast) | ✔ | ✔ | ✔ | parcial | ✔ | ✘ |
| Exportar / compartir / suscribirse por mail | ✔ | ✔ | ✔ | ✔ | ✔ | parcial (copiar, CSV, algunos mails) |
| Datos de muchas fuentes sin programar | ✔ (cientos de conectores) | ✔ | ✔ | ✔ | ✔ | ✘ (cada fuente se programa) |
| Acceso por rol a nivel fila | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ (RLS de Supabase) |

**Dónde somos mejores**
- **Ya viene armado para nuestro negocio.** Un Power BI recién comprado está vacío: hay que contratar a alguien que modele «venta en USD sin IVA, sin impuesto interno, con la COT como venta, el 0003 de Poliocho repartido entre vendedores». La app ya lo hace.
- **Avisa qué hacer, no solo muestra números.** RADAR, «Qué atender hoy» y la Mesa chica proponen acciones con responsable. Los BI muestran; nosotros decimos «llamá a este cliente».
- **Costo cero en licencias** y cambios en el día.

**Dónde somos peores**
- No hay forma de que alguien que no programa arme su propio gráfico o cruce dos datos que no pensamos. En Power BI un analista lo hace en una tarde.
- No hay **presupuesto anual** ni **escenarios**. No hay pronóstico de ventas.
- Los números se calculan en varios lugares del código (riesgo de que dos pantallas den distinto; ya pasó con los saldos y se unificó el 2/12).

**Qué nos conviene copiar** (impacto × esfuerzo; todo se puede hacer con React + Supabase)
1. **Escenarios simples en Gerencia** (como Anaplan/SAC, en chico): «ventas del mes que viene si se repite el ritmo de las últimas 8 semanas», con banda alta/baja. Impacto alto, esfuerzo medio.
2. **Presupuesto del año por unidad y razón social** cargado una vez, contra real mes a mes (los objetivos por vendedor ya existen; falta el presupuesto de la empresa y de gastos). Impacto alto, esfuerzo bajo.
3. **Una sola «capa de números»** (como el modelo semántico de Power BI o LookML): funciones SQL o vistas únicas para venta, margen y saldo que usen todas las pantallas. Impacto medio (evita errores), esfuerzo medio.
4. **Mail semanal al dueño** con 5 números y la flecha contra la semana anterior (Tableau Pulse hace esto). Impacto medio, esfuerzo bajo (ya hay Gmail conectado e info@).

**Precio de los líderes para 25 personas:** Power BI Pro USD 14 por usuario/mes desde abril 2025 (antes 10) y Premium por usuario USD 24 → con 5 personas que miran tableros, unos USD 840/año más el trabajo de armarlo. Tableau y Qlik andan en USD 15-75 por usuario/mes según el rol (sin verificar). SAP Analytics Cloud, Anaplan y Adaptive: precio a pedido, en general desde decenas de miles de dólares por año (sin verificar).

---

## 2. ERP (el sistema de gestión central)

**Líderes mundiales:** SAP S/4HANA, Oracle NetSuite, Microsoft Dynamics 365 (Business Central para pymes), Infor CloudSuite, Odoo.
**Locales:** Tango Gestión (Axoft), Contabilium, Colppy, Xubio, Bejerman.
**Nuestro equivalente:** Poliplast App **no es un ERP completo**: usa a Contabilium como libro fiscal (facturas, AFIP/ARCA, stock de allá) y suma arriba Compras, Stock con conteo, Cobros/cajas/cheques, Gastos, Saldos, Presupuestos, Mostrador, Entregas.

| Capacidad | SAP S/4HANA | NetSuite | D365 Business Central | Odoo | Tango / Contabilium | **Poliplast App (+ Contabilium)** |
|---|---|---|---|---|---|---|
| Factura electrónica AFIP/ARCA | parcial (con localización) | parcial (con partner local) | parcial (con partner local) | ✔ (localización Argentina) | ✔ | ✔ vía Contabilium (la app no factura) |
| Contabilidad general, libro diario, balance | ✔ | ✔ | ✔ | ✔ | ✔ (Tango) / parcial (Contabilium) | ✘ (lo hace el estudio/Contabilium) |
| Multi-empresa (4 razones sociales) consolidado | ✔ | ✔ OneWorld | ✔ | ✔ (plan Custom) | parcial | ✔ (Gerencia suma las 4 en USD) |
| Compras con orden, recepción y factura (3 vías) | ✔ | ✔ | ✔ | ✔ | parcial | ✔ (orden ↔ factura con IA, recibir mercadería) |
| Stock por depósito | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ (conteo propio + Contabilium) |
| Costeo (promedio, FIFO) y margen | ✔ | ✔ | ✔ | ✔ | parcial | parcial (último costo de compra) |
| Cuentas corrientes de clientes y cobranzas | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ (con reglas propias y corte al 01/01/2026) |
| Cheques y e-cheq argentinos | ✘ | ✘ | ✘ | parcial (módulo local) | ✔ (Tango) | ✔ |
| Listas de precios por tramo y moneda | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ (motor del cotizador) |
| Registro de auditoría de cada cambio | ✔ | ✔ | ✔ | ✔ (chatter) | parcial | parcial (en algunos módulos) |
| Flujos de aprobación configurables | ✔ | ✔ | ✔ | ✔ | parcial | parcial (fijos en código) |

**Dónde somos mejores**
- **Argentina real:** COT como venta, NCT de ajuste, saldos con el dólar de cada comprobante, Poliocho 0003 repartido, cheques, e-cheq, retenciones, dólar BNA billete vendedor. Los ERP globales necesitan un partner local que lo programe.
- **IA dentro del circuito:** leer facturas de proveedor y compararlas con la orden, leer comprobantes de pago, controles del «agente contador». NetSuite y SAP tienen cosas parecidas pero caras y en inglés.
- **Costo:** cero licencias contra USD 12.000-60.000/año de NetSuite para 10 usuarios (sin verificar).

**Dónde somos peores**
- **No hay contabilidad.** Dependemos de Contabilium y del estudio. Eso está bien, pero significa que la app **no puede cerrar un balance** ni dar el resultado contable oficial.
- **Dos verdades:** el stock y los saldos de Contabilium y los de la app no siempre coinciden (ya hay «Reporte de saldos» para explicar diferencias, pero un ERP único no tiene ese problema).
- **Controles formales:** un ERP tiene permisos por acción (quién puede aprobar una orden de compra de más de X), registro completo de cambios y cierre de período. La app los tiene a medias.
- **La API de Contabilium es limitada** (no da recibos, cuenta corriente ni presupuestos). Eso nos ata.

**Qué nos conviene copiar**
1. **Registro de auditoría único** («quién cambió qué y cuándo») para precios, costos, saldos, cajas y permisos, como el «chatter» de Odoo o el audit trail de NetSuite. Impacto alto (confianza y control), esfuerzo bajo-medio (un trigger de Postgres genérico + una pantalla).
2. **Aprobaciones por monto** en Compras y Gastos (orden de más de USD X la aprueba Gerencia). Impacto medio, esfuerzo bajo.
3. **Cierre de mes** (bloquear cambios en cajas y gastos de un mes cerrado), como el period close de NetSuite. Impacto medio, esfuerzo bajo.
4. **Costo promedio ponderado** por SKU con cada recepción (hoy manda el último costo). Impacto medio en el margen, esfuerzo medio.
5. **Facturar como borrador en Contabilium desde la app** (ya está pendiente): cierra el círculo presupuesto → pedido → factura. Impacto alto, esfuerzo medio (depende de la API).

**Precio de los líderes para 25 personas** (estimaciones):
- NetSuite: base ~USD 999/mes + USD 99-199 por usuario/mes; pymes de 10 usuarios pagan USD 12.000-60.000/año, más implementación de 1 a 2 veces la licencia (sin verificar, terceros).
- Dynamics 365 Business Central: Essentials USD 80 y Premium USD 110 por usuario/mes desde octubre/noviembre 2025 (antes 70 y 100) → 10 usuarios completos ≈ USD 9.600/año más el partner local.
- Odoo: Standard ~USD 25-31 y Custom ~USD 37-61 por usuario/mes según región y promoción (las fuentes difieren); multi-empresa solo en Custom → 25 usuarios ≈ USD 11.000-18.000/año más implementación.
- SAP S/4HANA Cloud (GROW): precio a pedido.
- Tango Gestión: no publica precio; un competidor estima ~ARS 640.000/mes con IVA más implementación (sin verificar). Colppy y Xubio: ARS 90.000-310.000/mes + IVA según cantidad de comprobantes (fuente: competidor, sin verificar).

---

## 3. CRM (ventas y clientes)

**Líderes:** Salesforce Sales Cloud, HubSpot Sales Hub, Dynamics 365 Sales, Zoho CRM, Pipedrive. **LatAm:** Kommo (CRM por WhatsApp), Tiendanube/Nuvemshop para tienda.
**Nuestro equivalente:** Clientes (ficha con facturación, memoria del cliente, vendedores, BCRA), Prospección (cola del día, limpieza, orden de llamada, señales, reglas editables, no contactar), Presupuestos, Tareas, Bandeja de salida con Gmail, Respuestas rápidas, Academia, Poli.

| Capacidad | Salesforce | HubSpot | Dynamics 365 Sales | Zoho | Pipedrive | **Poliplast App** |
|---|---|---|---|---|---|---|
| Ficha del cliente con historial | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ (más facturación real de Contabilium) |
| Embudo de oportunidades (pipeline) por etapa con monto y probabilidad | ✔ | ✔ | ✔ | ✔ | ✔ (su fuerte) | parcial (etapas de prospecto, sin embudo de oportunidades con monto) |
| Pronóstico de ventas del equipo | ✔ | ✔ | ✔ | ✔ | ✔ | ✘ |
| Secuencias de mails con seguimiento | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ (3 pasos por Gmail, con aprobación) |
| WhatsApp integrado | parcial (add-on) | parcial | parcial | ✔ | parcial | ✘ por ahora (en pausa por Meta) |
| Puntaje de prospectos (lead scoring) | ✔ (IA) | ✔ (IA) | ✔ | ✔ | parcial | ✔ (reglas editables + señales del sitio) |
| Búsqueda de prospectos nuevos (mapa, web) | parcial (add-ons) | parcial | parcial | parcial | parcial | ✔ (Google Maps + lectura de sitio) |
| Reactivar clientes dormidos con datos de facturación | parcial (si se integra el ERP) | parcial | ✔ (si es D365 completo) | parcial | ✘ | ✔ (Cola del día, se pasaron de su frecuencia) |
| Lista de «no contactar» y baja | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| App de celular nativa | ✔ | ✔ | ✔ | ✔ | ✔ | parcial (web instalable) |
| Coaching y práctica de vendedores con IA | ✔ (Agentforce) | parcial | ✔ (Copilot) | parcial | ✘ | ✔ (práctica con IA, coaching por vendedor, E-C-E-R-A) |
| Estado crediticio del cliente (BCRA) | ✘ | ✘ | ✘ | ✘ | ✘ | ✔ |

**Dónde somos mejores**
- **El CRM sabe lo que el cliente compró de verdad** (Contabilium por CUIT), su saldo, su riesgo BCRA y su frecuencia de compra. En Salesforce o HubSpot eso exige un integrador.
- **Prospección pensada para Poliplast:** familias (Penosil, Resinplast, Carrozados, Adheplast), revendedor vs. aplicador, orden de llamada por zona, celulares vs. fijos.
- **Conocimiento técnico en la venta:** el asistente calcula material de espuma y spray con la relación de la ficha. Ningún CRM hace eso.

**Dónde somos peores**
- **No hay embudo de oportunidades con monto y probabilidad.** Es lo básico de Pipedrive. Por eso tampoco hay pronóstico de ventas del equipo.
- **WhatsApp no anda** (desde el 4/11). Kommo vive de eso y en Argentina se vende por WhatsApp.
- **Mucho del CRM vive en el «espacio de trabajo» de cada persona** (un JSON por usuario). Es frágil para un equipo: lo que anota uno no lo ve el otro salvo lo que se comparte aparte.

**Qué nos conviene copiar**
1. **Embudo de oportunidades** estilo Pipedrive: cada presupuesto enviado es una oportunidad con monto en USD, etapa (enviado → negociando → ganado/perdido), fecha estimada y motivo de pérdida. Ganado = se encuentra la COT/factura por CUIT (ya existe el cruce). Impacto muy alto, esfuerzo medio.
2. **Pronóstico de ventas** a partir de ese embudo (monto × probabilidad por etapa) + recurrencia de clientes. Impacto alto, esfuerzo bajo una vez hecho el embudo.
3. **Tablero de «salud del cliente»** (como el health score de Salesforce/HubSpot): verde/amarillo/rojo según frecuencia, tendencia de 12 meses, saldo vencido y BCRA. Los datos ya están todos. Impacto alto, esfuerzo bajo.
4. **Pasar los datos de clientes del espacio personal a tablas compartidas** (como cualquier CRM). Impacto alto (equipo), esfuerzo alto. Hacerlo de a poco.
5. **WhatsApp:** resolver la coexistencia con Meta o un número propio para el CRM. Sin eso, el CRM pierde el canal principal. Impacto muy alto; el esfuerzo es trámite, no código.

**Precio para 25 personas** (10 vendedores con licencia):
- HubSpot Sales Hub Professional: USD 90 por puesto/mes anual (100 mensual) + USD 1.500 de alta; incluye 3.000 créditos de IA/mes → 10 puestos ≈ USD 10.800/año + alta.
- Pipedrive Growth: USD 39 por puesto/mes anual (49 mensual) → ≈ USD 4.700/año.
- Salesforce: el agregado de Agentforce para Sales Cloud Enterprise arrancó en USD 125 por usuario/mes, la edición Agentforce 1 desde USD 550 por usuario/mes; Flex Credits USD 500 por 100.000 créditos (USD 0,10 por acción). La licencia de Sales Cloud Enterprise no la pude confirmar en una fuente oficial (sin verificar; históricamente ~USD 165-175).
- Zoho y Kommo: no lo verifiqué en esta búsqueda.

---

## 4. Depósito, transporte y canales online (WMS, TMS, OMS)

**Líderes WMS:** Manhattan Active WM, SAP EWM, Blue Yonder, Infor WMS, Körber. **TMS:** Oracle OTM, SAP TM, Manhattan TM, Blue Yonder TMS, Descartes. **OMS:** Manhattan Active Omni, Salesforce OMS. **Integradores de marketplace en Argentina:** Real Trends, Nubimetrics, Administrado. **Para pymes:** ShipStation (pick, pack y escaneo).
**Nuestro equivalente:** Stock (Hoja, Se termina, conteo por depósito, Depósito 3D), app de conteo (Conteo, Dosificado, Etiquetas de ML con cortes 8/10/12), Entregas (remito → impreso → despachado → entregado, guías, firma en el celular), Mercado Libre (6 cuentas: resumen, publicaciones, calidad, clips, catálogo, tendencias, stock y ganancia, publicidad/TACoS, preguntas), Shopify (operación, faltan, ordenar catálogo, borradores), Productos por SKU, RADAR.

### 4a. Depósito y despacho

| Capacidad | Manhattan | SAP EWM | Blue Yonder | Körber | ShipStation (pyme) | **Poliplast App** |
|---|---|---|---|---|---|---|
| Ubicaciones (pasillo, estante, nivel) y dónde está cada SKU | ✔ | ✔ | ✔ | ✔ | ✔ | parcial (Depósito 3D y zonas; falta conectar al stock) |
| Recepción contra orden de compra | ✔ | ✔ | ✔ | ✔ | parcial | ✔ |
| Picking guiado con escaneo de código | ✔ | ✔ | ✔ | ✔ | ✔ | parcial (escaneo de etiquetas de ML; no picking por ubicación) |
| Conteo cíclico | ✔ | ✔ | ✔ | ✔ | parcial | ✔ (conteo por depósito con quién y cuándo) |
| Control de despacho por corte horario | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ (cortes, alertas, mail a Diego) |
| Lotes y vencimientos (químicos) | ✔ | ✔ | ✔ | ✔ | parcial | ✘ |
| Prueba de entrega (firma, foto) | parcial (con TMS) | parcial | ✔ | parcial | parcial | ✔ (firma estampada en el PDF del remito) |
| Productividad por operario | ✔ | ✔ | ✔ | ✔ | parcial | parcial (quién escaneó, quién contó) |
| Ruteo y cotización de fletes | ✔ (TMS) | ✔ (TM) | ✔ | parcial | ✔ (etiquetas multi-transportista) | ✘ (se elige expreso a mano) |

### 4b. Canales online (OMS e integradores de Mercado Libre)

| Capacidad | Manhattan Omni | Salesforce OMS | Real Trends | Nubimetrics | Administrado | **Poliplast App** |
|---|---|---|---|---|---|---|
| Varias cuentas de ML en un tablero | ✘ | ✘ | ✔ | ✔ | ✔ | ✔ (6 cuentas, color por cuenta) |
| Pedidos de todos los canales en una lista | ✔ | ✔ | ✔ | ✘ | ✔ | parcial (ML, Shopify y directa en pantallas distintas; Entregas junta el despacho) |
| Responder preguntas de ML desde el sistema | ✘ | ✘ | ✔ | ✘ | ✔ (su fuerte) | parcial (sugerencias; las responde Brenda en ML) |
| Calidad de publicación y qué mejorar | ✘ | ✘ | ✔ | ✔ | parcial | ✔ (calidad, experiencia, clips, sin SKU) |
| Competencia y tendencias | ✘ | ✘ | ✔ | ✔ (su fuerte: análisis de mercado) | parcial | parcial (catálogo «quién gana» y tendencias; ML bloquea la búsqueda de otros vendedores) |
| Ganancia real por publicación (comisión + envío + costo) | ✘ | ✘ | ✔ | parcial | parcial | ✔ |
| Sincronizar stock y precios entre canales | ✔ | ✔ | ✔ | ✘ | ✔ | parcial (propone; escribe en Shopify a mano/borrador; no escribe en ML) |
| Cruce con el ERP y el depósito propio | ✔ | ✔ | parcial | ✘ | parcial | ✔ (Contabilium, conteo, Entregas) |

**Dónde somos mejores**
- **Un solo lugar para ML + Shopify + venta directa + depósito.** Real Trends o Nubimetrics solo ven Mercado Libre; Manhattan no conoce ML.
- **Etiquetas de ML con cortes, cancelados y SKU por variación**, hecho a medida del depósito de Villa Domínico y Mar del Plata.
- **Firma del cliente en el remito real** (el PDF de Contabilium) desde el celular. Eso no lo trae ningún WMS chico.
- **Costo:** un WMS de primera línea arranca en cientos de miles de dólares por año.

**Dónde somos peores**
- **No hay ubicaciones conectadas al stock** ni picking guiado por ubicación (el Depósito 3D es una maqueta).
- **No hay lotes ni vencimientos**, y vendemos químicos (polioles, isocianatos, resinas) que vencen. Es el hueco más serio de esta sección.
- **No escribimos en ML** (precios, stock, respuestas): Administrado sí responde preguntas y Real Trends sincroniza.
- No hay cotización de flete ni comparación de expresos.

**Qué nos conviene copiar**
1. **Lotes y vencimientos de químicos** (como SAP EWM o cualquier WMS): al recibir, cargar lote y vencimiento; en el despacho, sugerir el que vence primero (FEFO); alerta 60 días antes. Impacto alto (plata perdida y reclamos), esfuerzo medio.
2. **Ubicaciones reales**: conectar el Depósito 3D/zonas al SKU y ordenar la lista de preparación por pasillo (Diego ya lo pidió). Impacto medio, esfuerzo medio.
3. **Una sola bandeja de pedidos** (como Manhattan Omni, en chico): ML, Shopify, Mostrador y remitos directos en una lista con estado de despacho. Impacto alto, esfuerzo medio (los datos ya están).
4. **Sincronizar stock a Shopify** desde el conteo (ya hay permiso write_inventory). Impacto medio, esfuerzo bajo.
5. **Tablero de despacho por expreso** (pedidos por transportista y días de demora, como un TMS básico). Impacto medio, esfuerzo bajo.

**Precio de los líderes** (estimaciones de terceros, sin verificar): Manhattan, contratos de USD 400.000 a 4 millones/año; WMS de primera línea suelen pasar USD 500.000/año; Blue Yonder WMS USD 20.000-60.000/mes más ~USD 750.000 de implementación. ShipStation para pymes: decenas a cientos de dólares por mes (no verificado el precio exacto). Real Trends y Nubimetrics no publican precios (hay que pedir cotización).

---

## 5. Producción (MES / MRP)

**Líderes:** Siemens Opcenter, Rockwell FactoryTalk, SAP Digital Manufacturing, DELMIA, AVEVA. **Para pymes:** Katana, MRPeasy.
**Nuestro equivalente:** casi nada. Hay **Dosificado** (en la app de conteo: kits químicos, solo cantidad), cálculos técnicos en el asistente (espuma, spray, poliurea Krypton) y el agente de Producción de la Mesa chica. **No hay órdenes de producción.** El proceso de Carrozados está pendiente de charlar con Felipe.

| Capacidad | Siemens Opcenter | SAP Digital Mfg | AVEVA | Katana | MRPeasy | **Poliplast App** |
|---|---|---|---|---|---|---|
| Lista de materiales (receta / BOM) | ✔ | ✔ | ✔ | ✔ | ✔ | parcial (kits en Dosificado; relación de mezcla en fichas) |
| Orden de producción con estado | ✔ | ✔ | ✔ | ✔ | ✔ | ✘ |
| Consumo de materia prima al producir | ✔ | ✔ | ✔ | ✔ | ✔ | ✘ (lo dosificado no se resta) |
| MRP: qué comprar según lo que hay que producir | ✔ | ✔ | parcial | ✔ | ✔ | ✘ (sí hay «Se termina» por ventas) |
| Planificación de capacidad (máquinas, personas) | ✔ | ✔ | ✔ | parcial | ✔ | ✘ |
| Trazabilidad de lote producto ↔ materia prima | ✔ | ✔ | ✔ | ✔ | ✔ | ✘ |
| Control de calidad por lote | ✔ | ✔ | ✔ | parcial | ✔ | ✘ |
| Datos de máquina en tiempo real (OEE) | ✔ | ✔ | ✔ | ✘ | ✘ | ✘ |
| Costo real de lo producido | ✔ | ✔ | ✔ | ✔ | ✔ | ✘ |

**Dónde somos mejores**
- Solo en **conocimiento técnico al vender**: calcular kg de poliol e isocianato por la relación de la ficha y cuántos tambores cerrados hacen falta. Eso es más útil para el comercial que un MES.

**Dónde somos peores**
- En todo lo demás. Es el módulo más flojo de la app. Para una empresa que fracciona químicos, arma kits y hace planchas para carrozados, falta la base: receta, orden, consumo y costo.

**Qué nos conviene copiar** (nivel MRPeasy, no nivel Siemens: no tiene sentido un MES de fábrica grande)
1. **Órdenes de producción simples**: receta (de qué está hecho un kit, un fraccionado o una plancha), orden con cantidad, «producido» que descuenta materia prima y suma producto terminado, con quién y cuándo. Impacto alto, esfuerzo medio. Empezar por dosificado/fraccionado, que ya existe en la app de conteo.
2. **Costo del producto fabricado** (materia prima + envase + mano de obra estimada) para el margen real de los kits. Impacto alto, esfuerzo bajo una vez hecha la receta.
3. **Necesidades de compra** (MRP básico): ventas promedio + órdenes abiertas − stock → qué comprar y cuándo, con el plazo real del proveedor que ya mide Compras. Impacto alto, esfuerzo medio.
4. **Lote de producción con el lote de la materia prima** (trazabilidad ante un reclamo). Depende de tener lotes (punto 4.1). Impacto medio, esfuerzo medio.
5. **Antes de programar Carrozados, dibujar el proceso con Felipe** (ya está anotado como pendiente).

**Precio de los líderes:** MRPeasy USD 49-149 por usuario/mes (Starter a Unlimited), con 5 usuarios ≈ USD 3.000-9.000/año; Katana no está claro (las fuentes van de USD 199 a 399/mes según plan y volumen, sin verificar). Siemens, SAP, AVEVA, DELMIA: proyectos de cientos de miles de dólares (sin verificar), fuera de escala para Poliplast.

---

## 6. Recursos humanos (HCM / HRIS)

**Líderes:** Workday, SAP SuccessFactors, Oracle HCM, ADP, UKG. **LatAm:** Humand, Factorial, Buk.
**Nuestro equivalente:** RRHH (legajos, organigrama, vacaciones LCT + CCT 797/22, licencias, indumentaria con constancia y firma, cumpleaños, datos que faltan), Fichero (lectura del reloj, tarde/almuerzo/horas extra, mail diario a Diego), Coach en Poli.

| Capacidad | Workday | SuccessFactors | ADP | Factorial | Humand | **Poliplast App** |
|---|---|---|---|---|---|---|
| Legajo digital | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Organigrama | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ (editable arrastrando) |
| Vacaciones con la ley argentina y convenio | parcial (localización) | parcial | parcial | ✔ | ✔ | ✔ (LCT + CCT 797/22, días hábiles lun-sáb) |
| Control horario / fichadas | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ (Fichero) |
| Liquidación de sueldos argentina | parcial (partner) | parcial | ✔ (en algunos países) | parcial | parcial | ✘ (plan; hoy el estudio) |
| Autogestión del empleado (pide vacaciones, ve su recibo) | ✔ | ✔ | ✔ | ✔ | ✔ (su fuerte, app de celular) | ✘ (lo carga RRHH) |
| Evaluación de desempeño y objetivos | ✔ | ✔ | ✔ | ✔ | ✔ | ✘ (a propósito: el coach no evalúa) |
| Capacitación (LMS) | ✔ | ✔ | parcial | ✔ | ✔ | parcial (Academia, solo ventas/producto) |
| Comunicación interna (muro, encuestas) | parcial | parcial | parcial | parcial | ✔ (su fuerte) | ✘ |
| Ropa de trabajo con talle, firma y próxima entrega | ✘ | ✘ | ✘ | parcial | ✘ | ✔ |
| Documentos del empleado (DNI, título, ART) | ✔ | ✔ | ✔ | ✔ | ✔ | ✘ (pendiente: bucket privado) |

**Dónde somos mejores**
- **Hecho para el convenio del plástico** y para el depósito (indumentaria con constancia legal, fichero que cruza vacaciones y licencias).
- **Gratis** contra USD 5-10 por empleado/mes de Buk (sin verificar) o Workday, que ni siquiera atiende empresas de 25 personas (su piso ronda los 200 empleados según terceros).

**Dónde somos peores**
- **El empleado no tiene autogestión**: no pide sus vacaciones ni ve su saldo desde el celular. Humand y Factorial se venden justamente por eso.
- No hay documentos adjuntos ni comunicación interna.

**Qué nos conviene copiar**
1. **Autogestión mínima** (como Humand/Factorial): cada empleado entra con su usuario, ve su saldo de vacaciones, pide días y ve su ropa entregada; RRHH aprueba. Impacto alto (menos consultas a Karen/Diego), esfuerzo medio. Ojo: muchos operarios no tienen usuario; se puede usar el mismo esquema de «nombre + depósito» de la app de conteo con un PIN.
2. **Documentos por legajo** en bucket privado (DNI, título, alta temprana, ART) con aviso de vencimiento. Impacto medio, esfuerzo bajo. Ya está pendiente.
3. **Avisos y lectura confirmada** (un comunicado que cada uno marca como leído, como Humand). Impacto medio, esfuerzo bajo.
4. **No hacer liquidación de sueldos en casa.** Es la parte más riesgosa (leyes, aportes, F.931) y la hace bien el estudio o un sistema de nómina. Conviene solo importar el total por persona para la ganancia neta.

**Precio de los líderes:** Workday: estimaciones de USD 35-100+ por empleado/mes y piso de ~200 empleados (sin verificar). Buk en Argentina: USD 5-10 por empleado/mes según un blog (sin verificar) → 25 personas ≈ USD 1.500-3.000/año. Humand y Factorial: no publican precio para Argentina (hay que cotizar).

---

## 7. Tesorería y cobranzas

**Líderes de tesorería:** Kyriba, GTreasury, SAP Treasury. **Cobranzas (AR):** HighRadius, Esker, Upflow.
**Nuestro equivalente:** Cobros (lectura de comprobantes con IA, cobranzas para Contabilium, recibos con PDF y mail, cheques en cartera, cajas, salidas, cierre de caja, conciliación con el extracto, cruce con el diario, diferencia de cambio), Tesorería en Gerencia (disponible hoy por moneda, cajas, «Qué hacer con la plata» con fondos y tasas), Saldos y Deudores, aviso quincenal a comerciales, reclamos con tono y bloqueo de despacho a más de 30 días.

| Capacidad | Kyriba | GTreasury | HighRadius | Esker | Upflow | **Poliplast App** |
|---|---|---|---|---|---|---|
| Posición de caja de hoy (todas las cuentas) | ✔ (conexión con bancos) | ✔ | parcial | ✘ | parcial | ✔ (cajas cargadas; sin conexión bancaria) |
| Proyección de caja a 13 semanas | ✔ (con IA y prueba de acierto) | ✔ | parcial | ✘ | parcial | ✘ (solo «comprometido» y 30 días en el agente) |
| Conexión automática con bancos | ✔ | ✔ | ✔ | ✔ | ✔ | ✘ (se sube el extracto) |
| Conciliación bancaria | ✔ | ✔ | ✔ (cash app) | ✔ | ✔ | parcial (cruce de extracto, manual) |
| Aplicar cobros a facturas automáticamente (cash application) | parcial | parcial | ✔ (su fuerte) | ✔ | ✔ | ✔ (lee el comprobante, sugiere cliente y facturas) |
| Secuencias de reclamo de deuda | ✘ | ✘ | ✔ | ✔ | ✔ (su fuerte) | ✔ (tono que sube, aviso a comerciales) |
| Portal para que el cliente pague o suba el comprobante | ✘ | ✘ | ✔ | ✔ | ✔ | ✔ (enlaces de carga) |
| Riesgo de crédito del cliente | parcial | parcial | ✔ | ✔ | parcial | ✔ (BCRA, saldo vencido, bloqueo) |
| Cheques y e-cheq argentinos | ✘ | ✘ | ✘ | ✘ | ✘ | ✔ |
| Pronóstico de cuándo paga cada cliente | ✔ | parcial | ✔ (IA) | ✔ | ✔ | ✘ |
| Inversión de excedentes | ✔ | ✔ | ✘ | ✘ | ✘ | parcial (sugiere fondos y plazo fijo, no opera) |

**Dónde somos mejores**
- **Leer comprobantes argentinos:** transferencias, e-cheq (fecha de emisión vs. pago), cheques en papel, órdenes de pago con retenciones, COT. Ningún sistema global hace eso sin años de adaptación.
- **Cobranza unida a la venta y al despacho:** el comercial recibe la lista de su cliente, contesta «por qué no pagó» y Entregas bloquea al moroso. HighRadius lo hace en empresas enormes, no en una pyme.
- **Costo:** Kyriba para empresas medianas se estima en USD 75.000-200.000/año (sin verificar). Upflow arranca en ~USD 440/mes.

**Dónde somos peores**
- **No hay proyección de caja.** Es lo que más le sirve al dueño en Argentina (inflación, dólar, cheques diferidos) y no existe todavía.
- **No hay conexión con bancos:** todo depende de que alguien suba el extracto o el comprobante.
- La conciliación es un cruce, no una conciliación con reglas que aprende.

**Qué nos conviene copiar**
1. **Proyección de caja a 13 semanas como Kyriba** (la mejora número uno de todo el informe): entradas = facturas por vencer × probabilidad de cobro por cliente (sale de cuánto tarda cada uno en pagar) + cheques en cartera por fecha; salidas = órdenes de compra a pagar, cheques propios diferidos, sueldos (total), gastos fijos promedio, MAS TIN. Por moneda (pesos y dólares), semana por semana, con «semana en rojo». Y medir cada semana cuánto le erramos (Kyriba lo llama backtesting). Impacto muy alto, esfuerzo medio. Todos los datos ya están en la base.
2. **Días que tarda en pagar cada cliente** (DSO por cliente) y aviso «este cliente suele pagar a 45 días, va 60». Impacto alto, esfuerzo bajo.
3. **Reglas de conciliación que se aprenden** (como HighRadius: «la transferencia de este CBU siempre es de este cliente»): ya existe el alias aprendido; llevarlo a la conciliación del extracto. Impacto medio, esfuerzo bajo.
4. **Lectura automática del extracto** (descarga diaria del home banking) queda para más adelante: los bancos argentinos casi no tienen API abierta para pymes. Mientras, que subir el extracto sea un paso diario de 1 minuto.

**Precio de los líderes:** Kyriba mid-market USD 75.000-200.000/año + implementación (terceros, sin verificar). Upflow: Grow ~USD 440-489/mes y Scale ~USD 880-978/mes (terceros; el sitio oficial muestra USD 390/mes de plataforma). HighRadius y Esker: a pedido, en general para empresas mucho más grandes (sin verificar).

---

## 8. IA: agentes y copilotos

**Líderes:** Salesforce Agentforce, Microsoft Copilot para Dynamics 365, SAP Joule, HubSpot Breeze, Odoo AI (Odoo 19).
**Nuestro equivalente:** Poli (asistente que responde con el agente del área, cálculos técnicos, «Pensarlo con la mesa»), Mesa de agentes y Mesa chica (CEO + 12 áreas con propuestas filtradas y top 5 diario), entrenamiento intensivo y examen diario, lectura de facturas/comprobantes/gastos con IA, respuestas sugeridas para ML y WhatsApp, coach.

| Capacidad | Agentforce | Copilot D365 | SAP Joule | HubSpot Breeze | Odoo AI | **Poliplast App** |
|---|---|---|---|---|---|---|
| Preguntar sobre los datos del sistema | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Agentes que actúan (crear tarea, mandar mail) | ✔ | ✔ | ✔ | ✔ | ✔ (sin verificar alcance) | parcial (propone; la persona confirma) |
| Agentes que trabajan solos en segundo plano | ✔ | ✔ | ✔ | ✔ | parcial | ✔ (Mesa chica cada 2 h, alertas, entrenamiento) |
| Leer documentos (facturas, comprobantes) | ✔ | ✔ | ✔ | parcial | ✔ | ✔ (formatos argentinos) |
| Conocimiento técnico propio (fichas, recetas) | parcial (con Data Cloud) | parcial | parcial | parcial | parcial | ✔ (fichas, ML, enseñanzas de Felipe) |
| Medir el acierto de la IA (examen, juez) | ✔ (Testing Center) | parcial | parcial | ✘ | ✘ | ✔ (juez con preguntas reales) |
| Controles: no inventar precios, aprobación humana | ✔ (Trust Layer) | ✔ | ✔ | ✔ | parcial | ✔ (reglas en el prompt, nada se envía sin OK) |
| Costo predecible | parcial (créditos por acción) | parcial | parcial (AI Units) | parcial (créditos) | parcial | ✔ (tope diario en USD por función) |

**Dónde somos mejores**
- **La IA está metida en los procesos reales** (cobros, compras, gastos, ML, cálculo técnico), en español y con reglas argentinas. Con los líderes, eso es un proyecto aparte.
- **Una «mesa de directorio» de agentes con CEO que filtra** es más de lo que trae cualquier producto de mercado para una pyme.
- **Costo:** se paga solo el uso de la API (centavos por respuesta, con topes). Agentforce cobra USD 125+ por usuario/mes o USD 0,10 por acción.

**Dónde somos peores**
- **Acierto medido todavía bajo:** la evaluación con juez dio entre 33 % y 48 % de respuestas correctas y 63-73 % «que sirven» en noviembre. Hay que seguir midiendo antes de dejar que la IA hable sola con clientes.
- **Riesgo de ruido:** la Mesa chica llegó a dejar 48 propuestas en un día (ya se filtró con el CEO). Los productos de mercado son más conservadores.
- Dependemos de un solo proveedor de IA y de una sola persona que la configura.

**Qué nos conviene copiar**
1. **Tablero de acierto de la IA** (como el Testing Center de Agentforce): % correcto por tema y por semana, siempre visible, con meta. Impacto alto (confianza), esfuerzo bajo (el juez ya existe).
2. **Registro único de «lo que hizo la IA sola»** (ya existe para WhatsApp/Gmail; sumar Mesa chica, entrenamiento y lecturas). Impacto medio, esfuerzo bajo.
3. **Acciones con aprobación de un toque en el celular** (como las «acciones» de Copilot): «el agente propone pasar esta orden a pagada → Sí/No». Impacto medio, esfuerzo medio.
4. **Límites por agente y por mes, visibles** (cuánto gastó cada uno contra cuánto valor dejó). Impacto medio, esfuerzo bajo.

**Precio:** Agentforce: agregado para Sales Cloud desde USD 125 por usuario/mes, Agentforce 1 desde USD 550, Flex Credits USD 500 por 100.000 (USD 0,10 por acción). HubSpot Breeze: incluido con créditos (3.000/mes en Professional; créditos extra USD 0,01). SAP Joule básico incluido, lo «premium» en AI Units a pedido. Copilot para D365: no lo verifiqué. Odoo AI: incluido en Odoo 19 con su propio consumo (alcance de los agentes sin verificar en fuente oficial).

---

## Las 10 mejoras más valiosas (todas las áreas)

Ordenadas por **impacto en la plata o en el tiempo del equipo, dividido el esfuerzo**. Todas se pueden hacer con React + Supabase + Vercel, sin licencias.

| # | Mejora | Copiado de | Por qué | Esfuerzo |
|---|---|---|---|---|
| 1 | **Proyección de caja a 13 semanas** por moneda, con semana en rojo y medición de acierto | Kyriba | Es la decisión más cara del dueño en Argentina; los datos ya están | Medio |
| 2 | **Embudo de oportunidades** (presupuesto = oportunidad con monto, etapa y motivo de pérdida; ganado = factura por CUIT) | Pipedrive / HubSpot | Hoy no se sabe cuánta venta hay «en la calle» ni se puede pronosticar | Medio |
| 3 | **Lotes y vencimientos de químicos** con despacho FEFO y aviso | SAP EWM / cualquier WMS | Producto vencido = plata perdida y reclamos | Medio |
| 4 | **Órdenes de producción simples** (receta, producir, consumir, costo) empezando por dosificado/fraccionado | MRPeasy / Katana | El margen real de kits y fraccionados hoy no se conoce | Medio |
| 5 | **Necesidades de compra** (ventas + producción − stock, con el plazo real del proveedor) | MRP de Odoo/NetSuite | Comprar a tiempo sin sobrestock | Medio |
| 6 | **Salud del cliente** (verde/amarillo/rojo: frecuencia, tendencia, deuda, BCRA) y días que tarda en pagar | Salesforce / HubSpot / HighRadius | Todo el dato está; falta la vista única | Bajo |
| 7 | **Registro de auditoría único** + cierre de mes + aprobación por monto | NetSuite / Odoo | Control y confianza cuando crezca el equipo | Bajo-medio |
| 8 | **Una sola bandeja de pedidos** de todos los canales con estado de despacho | Manhattan Active Omni | Expedición y ventas miran una sola lista | Medio |
| 9 | **Autogestión del empleado** (saldo y pedido de vacaciones, ropa, comunicados) | Humand / Factorial | Menos consultas a RRHH; más adopción | Medio |
| 10 | **Tablero de acierto de la IA** y registro de lo que hizo sola | Agentforce Testing Center | Antes de soltar la IA con clientes hay que poder ver cuánto acierta | Bajo |

Fuera de la lista porque no dependen del código pero valen tanto como el #1: **resolver WhatsApp** (coexistencia con Meta o número propio) y **facturar como borrador en Contabilium** desde la app.

---

## Veredicto: ¿seguir haciéndolo en casa o comprar algo?

**Seguir construyendo en casa.** Razones:
1. **Ningún producto cubre la combinación** Contabilium + 6 cuentas de ML + Shopify + cheques/e-cheq + convenio del plástico + conocimiento técnico de poliuretano. Lo más parecido (Odoo con localización argentina + un integrador de ML + Humand) costaría del orden de USD 15.000-25.000/año en licencias, más implementación, y igual habría que programar lo de Poliplast (estimación propia sumando las fuentes de arriba; sin verificar como paquete).
2. **La velocidad de cambio es una ventaja real.** Lo que Felipe pide hoy está mañana. Con un ERP, cada cambio es un presupuesto del partner.
3. **El costo actual** es Supabase Pro, Vercel gratis y el uso de IA con topes: una fracción de cualquier licencia.

**Pero siendo honesto, hay riesgos que hoy no están cubiertos:**
- **Dependencia de una sola persona** (Felipe) + IA para mantener 500+ archivos y 400+ pruebas. Si Felipe no está, nadie puede tocar la app. Conviene: documentación técnica mínima por módulo, y que alguien del equipo (o un programador externo por horas) conozca la base.
- **La app creció muy rápido** (decenas de módulos en 6 semanas). La prioridad debería ser **terminar y consolidar** (la regla de «primero terminar los pendientes» de Felipe) más que sumar.
- **Seguridad y respaldos**: hay RLS y respaldos, pero no un plan probado de «qué pasa si se borra la base» ni auditoría completa.

**Qué SÍ conviene no hacer en casa (usar de afuera):**
- **Facturación electrónica y contabilidad:** que siga en **Contabilium** (y el estudio). No vale la pena rehacer AFIP/ARCA.
- **Liquidación de sueldos:** que siga en el estudio o un sistema de nómina. Solo importar el total.
- **Análisis libre de datos (opcional):** si alguna vez un gerente o un analista quiere cruzar datos sin pedirle a nadie, **Power BI Pro (USD 14 por usuario/mes) conectado directo a Supabase (Postgres)** para 2-3 personas es barato y no reemplaza nada de lo hecho. No es urgente.
- **Respuestas de preguntas de ML a escala:** si Brenda no da abasto, Administrado (que ya usan) sigue siendo más rápido que construirlo, mientras ML no nos dé permiso de escritura.

**Qué NO conviene comprar:** SAP, Oracle, Salesforce, Workday, Manhattan, Blue Yonder, Kyriba. Están hechos para empresas 20 a 100 veces más grandes; costarían más que lo que ganan varias personas del equipo y obligarían a cambiar la forma de trabajar.

---

## Fuentes (búsquedas del 5/12/2026)

**BI**
- Aumento de Power BI (Pro USD 10 → 14, PPU 20 → 24, abril 2025): [The Register](https://theregister.com/2025/04/02/microsoft_power_bi_hikes/), [blog oficial de Power BI](https://community.fabric.microsoft.com/t5/Power-BI-Updates-Blog/Important-update-to-Microsoft-Power-BI-pricing/ba-p/5174341), [Bismart](https://blog.bismart.com/en/power-bi-price-increase-2025).
- Tableau, Qlik, Looker, SAC, Anaplan, Adaptive: funciones según conocimiento general del mercado; **precios sin verificar** en esta búsqueda.

**ERP**
- Odoo: [precios oficiales](https://www.odoo.com/pricing), [Capterra](https://capterra.com/p/135618/Odoo/pricing/), [G2](https://www.g2.com/products/odoo-odoo-erp/pricing) (las cifras difieren entre fuentes).
- NetSuite (estimaciones de terceros): [Folio3](https://netsuite.folio3.com/blog/a-complete-guide-on-netsuite-pricing-for-small-businesses-2025/), [Vendr](https://www.vendr.com/buyer-guides/netsuite), [Rand Group](https://www.randgroup.com/insights/oracle-netsuite/understanding-netsuite-pricing-for-small-businesses/).
- Business Central (Essentials 70 → 80, Premium 100 → 110): [Microsoft](https://www.microsoft.com/en-us/dynamics-365/blog/business-leader/2025/05/06/new-microsoft-dynamics-365-business-central-pricing-effective-november-2025/), [Rand Group](https://www.randgroup.com/insights/microsoft/microsoft-announces-new-business-central-pricing/).
- SAP GROW (precio a pedido, Joule base incluido): [SAP Cloud ERP pricing](https://www.sap.com/uk/products/erp/grow/pricing.html), [Joule en S/4HANA Public](https://www.sap.com/hk/products/financial-management/s4hana-cloud-public-edition-joule.html).
- Tango, Colppy, Xubio (cifras de un competidor, sin verificar): [SpomSolutions ERP pymes](https://app.spomsolutions.com/blog/mejor-erp-pymes-argentina), [Xubio vs Colppy](https://app.spomsolutions.com/blog/xubio-vs-colppy-vs-spombridge), [Tiendanube sobre Tango Factura](https://www.tiendanube.com/blog/tango-factura/).

**CRM**
- HubSpot Sales Hub: [precios oficiales](https://www.hubspot.com/pricing/sales), [blog HubSpot](https://blog.hubspot.com/sales/hubspot-sales-hub-pricing).
- Salesforce Agentforce: [precios](https://www.salesforce.com/agentforce/pricing/), [Flex Credits mayo 2025](https://www.salesforce.com/news/press-releases/2025/05/15/agentforce-flexible-pricing-news/).
- Pipedrive: [precios](https://pipedrive.com/pricing), [cambios 2025](https://intercom.help/pipedrive/en/articles/11769539-understanding-pipedrive-s-2025-plan-changes).
- Zoho, Kommo, Dynamics 365 Sales: **sin verificar** en esta búsqueda.

**WMS / TMS / OMS / marketplace**
- Manhattan y Blue Yonder (estimaciones): [ERP Research Manhattan](https://erpresearch.com/erp-add-ons/wms/manhattan-active-wms/pricing), [VendorBenchmark](https://vendorbenchmark.com/vendors/manhattan-associates-pricing), [Locus sobre Blue Yonder](https://locus.sh/blogs/blue-yonder-pricing/).
- ShipStation (picking con escaneo, pick-to-tote): [ShipStation WMS](https://www.shipstation.com/warehouse-management/).
- Nubimetrics y Real Trends no publican precios: [Jaguar Sheet (competidor)](https://jaguarsheet.com/es/comparar/nubimetrics-vs-real-trends), [Academia Nubimetrics](https://academia.nubimetrics.com/cambios-mercado-libre-argentina).

**MES / MRP**
- MRPeasy y Katana: [MRPeasy precios](https://mrpeasy.com/pricing/), [Capterra MRPeasy](https://capterra.com/p/134177/MRPEasy/pricing/), [CostBench](https://www.costbench.com/compare/mrpeasy-vs-katana/), [Rework](https://resources.rework.com/tools/inventory-supply-chain/best-katana-alternatives).
- Siemens, Rockwell, SAP DM, DELMIA, AVEVA: funciones por conocimiento general; **precios sin verificar**.

**RRHH**
- Workday (estimaciones): [Vendr](https://www.vendr.com/buyer-guides/workday), [Redress Compliance](https://redresscompliance.com/workday-pricing-decoded.html), [Outsail](https://outsail.co/post/workday-reviews-pricing-pros-cons-user-reviews).
- Buk/Humand/Factorial en Argentina: [Guía de software](https://www.guiadesoftware.com/blog/mejor-software-rrhh-nomina-argentina), [Buk vs Factorial](https://www.buk.cl/quienes-somos/buk-mejores-softwares-rh/buk-vs-factorial) (sin precios oficiales para Argentina).

**Tesorería y cobranzas**
- Kyriba (13 semanas, IA, backtesting; precio estimado): [hoja de Liquidity Planning](https://kyriba.com/static-assets/resourceDocuments/kyriba-liquidity-planning-fs.pdf), [Cash Management AI](https://kyriba.com/resource/kyriba-cash-management-ai), [Kyriba midsize](https://kyriba.com/solutions/midsize-companies/), [VendorBenchmark](https://vendorbenchmark.com/vendors/kyriba-treasury-pricing).
- Upflow: [precios](https://www.upflow.io/pricing), [Capterra](https://www.capterra.com/p/193097/Upflow/pricing/), [Vendr](https://www.vendr.com/marketplace/upflow).
- HighRadius, Esker, GTreasury, SAP Treasury: **sin verificar** en esta búsqueda.

**IA**
- Odoo 19 con agentes: [Odoo Experience 2025, agentes propios](https://www.odoo.com/event/odoo-experience-2025-6601/track/odoo-ai-build-custom-agents-to-streamline-your-operations-8764), [Ksolves guía Odoo 19](https://www.ksolves.com/guides/odoo-19).
- Agentforce, Breeze, Joule: ver fuentes de CRM y ERP arriba. Copilot para D365: **sin verificar**.

**Lo de Poliplast App:** src/crm-guide.mjs, public/guia/index.html, src/module-access.mjs y CLAUDE.md (notas del 24/10 al 7/12/2026). Las cifras de acierto de la IA (33-48 % correctas) salen de las notas del 3/11 al 10/11 y pueden haber mejorado con el entrenamiento de diciembre.
