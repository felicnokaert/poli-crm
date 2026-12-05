# Qué sigue fuera de Poliplast App (inventario al 07/12)

**Para qué es esto:** Felipe quiere que todo el trabajo de la empresa viva en una sola app y no en cientos de planillas de Drive y 20 grupos de WhatsApp. Acá está lo que encontré afuera, a qué pantalla de la app corresponde y qué conviene pasar primero.

**Cómo se hizo (solo lectura):** se miró el Drive al que llega el conector (la cuenta **info@** y lo que le compartieron), los documentos del repositorio (CLAUDE.md, docs/) y la lista de pantallas de la app (`src/crm-guide.mjs`, `src/poliplast-app-plan.mjs`). No se abrió, movió, compartió ni borró nada. De las planillas solo se leyeron los nombres de las pestañas (nunca sueldos, contraseñas, fichadas ni datos personales).

**Límite importante:** el conector solo ve el Drive de info@ (≈ 35 planillas de Google, 12 Excel, 45 documentos y unas 150 carpetas, casi todas de fotos y videos). Las «800 planillas» están repartidas en las cuentas de cada persona (Karen, Juan, Ezequiel, Yuliani, Diego, administracion@, marketing@, felipe@). Para completar el inventario hay que repetir esto con cada cuenta, o pedirle a cada uno su lista de «las 5 planillas que más uso» (más rápido y más útil).

Clases:
- **(a) Ya está en la app** → se puede archivar después de comprobar que nadie la sigue usando.
- **(b) A medias** → la app cubre una parte; se dice qué falta.
- **(c) No está** → a qué módulo existente se suma.
- **(d) No corresponde** → personal, marketing, archivo viejo o de terceros.

---

## 1. Lo que encontré en Drive

### Administración y finanzas

| Archivo (dueño) | Última vez | Clase | Dónde va en la app / qué falta |
|---|---|---|---|
| DIARIO – Recibos. Ajustes. (Karen) · pestañas Recibos, SERCOB, TC | 04/12 (se usa todos los días) | **b** | Cobros → Por revisar / Pagos / Recibos emitidos. La app ya lee y confirma los cobros; el diario se sigue llenando a mano «por las dudas». Falta: que Karen deje de tipear el diario (la app ya genera «Diario PoliRecibos en vivo»), la pestaña SERCOB como cuenta de terceros con su conciliación y la tabla de tipo de cambio (la app ya usa el dólar BNA). |
| Diario PoliRecibos (en vivo, copia de la app) | 01/12 | **a** | Es una copia que escribe la app. Se puede dejar de usar cuando Karen trabaje en Cobros. |
| PLANILLAS ADM. (administracion@, Excel) | 26/08 | **b** (sin abrir) | Probablemente cajas, cheques y pagos. Cobros → Cajas, Cheques, Salidas, Cierre diario ya existen. Pedirle a Karen que diga qué pestañas usa. |
| Usuarios y contraseñas Grupo Poliplast (Excel) | 25/11 | **d** | No va a la app. **Riesgo:** contraseñas en un Excel compartido. Recomiendo un gestor de contraseñas (Bitwarden gratis o Google Workspace) y borrar el Excel. |
| PLANILLA ALTA DE PROVEEDORES (Excel) | 11/2025 | **b** | Compras → proveedores. La app tiene memoria del proveedor y códigos del proveedor, pero no una **ficha de alta** (CUIT, condición IVA, banco/CBU, contacto, rubro). Sumarla en Compras. |
| Pedido de cotización (Excel) | 07/2025 | **c** | Compras → pestaña nueva «Pedir cotización» (mandar el mismo pedido a 2-3 proveedores y comparar). |

### Ventas, precios y clientes

| Archivo | Última vez | Clase | Dónde va / qué falta |
|---|---|---|---|
| Presupuesto Imperpur (Ezequiel) · Presupuesto…, Frigorífico 90, Cotización Final Poliurea, Cálculo de IVA | 04/12 (se usa) | **b** | Presupuestos + cálculo Krypton del asistente. Falta: presupuestos de **obra** de Imperpur (m², capas, mano de obra, flete) — hoy Presupuestos solo arma renglones de catálogo. Sumar «Presupuesto de obra» como tipo dentro de Presupuestos. |
| Cotización Carrozados (PDF) | 02/2026 | **c** | Presupuestos → mismo «presupuesto de obra», y el **proceso de Carrozados** (pendiente desde el 5/12, charlarlo con Felipe). |
| Lista de Precios (info@, sin permiso para leerla) · Lista de Precios Mayorista y Consumidor Final (Resinplast) | 07/2025 y 09/2026 | **a** | Cotizador → Precios y condiciones (price_lists, tramos de Resinplast). Archivar. |
| Catalogo_Maestro_Vigente_24ago (v2 y v5) · Codigos SKU (Ezequiel; pestañas sku, explicaciones) | 08/2026 · 11/2025 | **a** | Catálogo del cotizador + Stock → Productos y kits + Productos (por SKU). Archivar; la explicación de cómo se arma un SKU conviene pasarla a Academia. |
| VENTAS (Yuliani) · VENTAS PENOSIL · Ventas Marzo (x2) · Libro2 (4) | 2024-2026 | **a** | Ventas / Gerencia → Ventas (todo sale de Contabilium). Archivar. |
| Análisis 80/20 (agencia externa, 2023) | 2023 | **a** | Gerencia → Ranking. Archivo. |
| PUR · PUR_Comercial_Mejorado (+ .csv) · PUR_Comercial_Nuevos_Candidatos · PUR_Comercial_Baldes_Nuevos · Prospección Nacional · Planilla_Primera_Campaña_Comercial (x2) | 08-11/2026 | **b** | Prospección (cola, importador, Limpieza, Orden de llamada) y Clientes (Reactivar). Falta: las pestañas «Clientes Recuperar POLIPLAST/POLIOCHO» y «Segmentación comercial» ya las calcula la app (Cola del día → Reactivar); confirmar con Felipe que se importó todo y archivar. |
| Tablero Único de Control (Cómo usar, Tablero, Calendario semanal, Automatizaciones) | 08/2026 | **a** | Inicio / Gerencia / Tareas → Automatizaciones. Archivar. |
| ANALISIS ESTRATEGICO 744 publicaciones ML · Auditoria ML Mayo · Auditoria Mayo · Auditoría Borradores Shopify | 05-10/2026 | **a** | Productos → Mejoras, Mercado Libre, Shopify. Archivar. |
| Lista de precios «El Ángel» (externa) | 12/2026 | **d** | De un tercero (parafina, velas). No corresponde. |

### Stock, depósito y producción

| Archivo | Última vez | Clase | Dónde va / qué falta |
|---|---|---|---|
| STOCK DEPOSITOS (Juan, Excel) | 07/2026 | **a** | Stock (conteo VD/MdP + Contabilium) y Conteo. Confirmar con Juan y archivar. |
| Stock Resinplast · Inventario Grupo Poliplast (vacío) | 2025 / 08/2026 | **a** | Stock. Archivar. |
| Dosificado Grupo Poliplast | 11/2026 | **a** | Dosificado (la app la sincroniza sola). No tocar: la escribe el Apps Script. |
| calculadora_media_cana_PUR (Juan) | 09/2025 | **b** | Poli (asistente) ya calcula espuma por volumen y spray por m². Falta el cálculo de **media caña** (aislación de caños): sumarlo como otra calculadora del asistente. |

### RRHH

| Archivo | Última vez | Clase | Dónde va / qué falta |
|---|---|---|---|
| Fichero (reloj de fichadas) | 04/12 | **a** (es la fuente) | RRHH → Fichero lo lee solo. La planilla la escribe el reloj: se queda donde está. |
| Búsqueda laboral (una búsqueda abierta) · 3 CVs de postulantes | 11-12/2026 | **c** | RRHH → pestaña nueva «Búsquedas» (puesto, postulantes, CV adjunto, estado). Hoy no existe. Datos personales: carpeta privada de RRHH. |
| Descripción de puesto ×3 (consultora externa: ADM e-commerce, Operario expedición, Supervisor de depósito) | 2024-2025 | **c** | RRHH → Organigrama: cada puesto con su descripción (hoy el puesto es solo un nombre). |
| CONFORMIDAD Y REGISTRO EPP (Word) | 02/2025 | **a** | RRHH → Indumentaria (constancia de entrega con firma). Archivar. |
| Cartilla de farmacias, resoluciones del sindicato | 2024 | **d** | Informativo. Podría ir a Academia → «Para el equipo», sin urgencia. |

### Conocimiento de producto y comercial

| Archivo / carpeta | Clase | Dónde va / qué falta |
|---|---|---|
| Carpeta «Fichas técnicas» (Ezequiel; resina epoxi, poliéster, Agluplast, Poliplus 710…) y PDF sueltos (EasyPega TDS, Thermal PU) | **b** | Academia → Fichas técnicas (technical_documents). Falta: comprobar una por una que estén subidas (la app dice que faltan PRFV, gelcoats, pinturas y Adheplast). |
| Biblioteca de Productos (felipe@; 11 familias + 10 de Penosil, con 01_FOTOS, 02_VIDEOS, 03_GUIONES, 05_EXPORTS ML) | **b** | Fotos: catálogo (catalog_product_photos). Guiones de venta por producto: Academia → Productos (hoy no están). |
| Poliplast_Playbook_Ventas · Sistema Comercial · Sistema Operativo de Ventas · Inteligencia Comercial B2B · Manual Comercial del Cotizador Resinplast · Informe de coordinación | **a** | Academia (comercial, E-C-E-R-A, objeciones), Prospección → Respuestas rápidas, guía /guia/. Archivar. |
| Especialista_ML (4 informes) · Oportunidades ML-Shopify · Shopify Ventas-Operación · Prompts de tareas programadas | **a** | Mercado Libre / Productos → Mejoras / RADAR. Archivar. |
| Apunte de resina poliéster (externo) | **b** | Academia → Fichas técnicas como material de estudio. |

### Marketing y archivo (no corresponden)

Carpetas de fotos de productos (≈ 60), Contenido, VERTICAL, Fondos Zoom/Meet, Nuevas firmas Gmail, Firma Grupo Poliplast, logos (Agluplast, PoliPlus 660, LOGO), etiquetas Poliplus 710/740 y Almohadas, RAPYP (manual de marca, fotos, carteles, presentación, aplicadores), Reel Easy Spray (agencia), calendario de contenidos, Flyers de bandas, Press, Plotter Peugeot, 2025 NACIÓN (externo), «Documento sin título» ×4 y «Hoja de cálculo sin título» ×2. **Clase d.** Lo único rescatable para la app: «APLICADORES RAPYP» (ya está el mapa RAPYP en la app, revisar que coincida).

---

## 2. Procesos que todavía dependen de WhatsApp, Trello, planillas o mails

Salen de CLAUDE.md y docs/ (revisiones del 07/12, PLAN_POLIPLAST_APP, MOSTRADOR, RECIBOS).

| Proceso hoy | Dónde se hace | Cómo lo absorbe la app |
|---|---|---|
| Comprobantes de pago de clientes | Grupo de WhatsApp → alguien los pasa al diario | Cobros → «Subir comprobante» ya lee con IA. Falta: reenviar fácil desde el celular (compartir a la app como PWA) o una casilla de mail que la app lea. Y que el diario de Karen se deje. |
| Pedidos al depósito, avisos «ya salió», guías | Grupos de WhatsApp vendedores ↔ expedición | Entregas (pedidos, guías, firma, «avisale al cliente»). Ya está; el uso real es bajo (expedición consulta mucho y marca poco). Es adopción, no código. |
| Plan de trabajo y pendientes | Trello (tablero VENTAS, Plan del día automático) + Tareas de la app | Dos lugares para lo mismo. Proponer: Tareas como único tablero y apagar el Plan del día de Trello cuando Felipe se acostumbre. |
| Facturar | Se copia el texto del Mostrador / presupuesto y se carga a mano en Contabilium | Plan «factura como borrador en Contabilium» (pendiente del 5/12). |
| Saldos de Contabilium | Se baja un Excel y se sube a mano | La API no da saldos ni recibos: seguirá así; está en Facturación → Reporte de saldos. |
| Talles, cumpleaños, adjuntos de legajo (DNI, títulos) | A mano / carpeta de Felipe | RRHH: talles y cumpleaños ya tienen campo; falta el bucket privado de adjuntos. |
| Preguntas de clientes por WhatsApp General, Instagram y Facebook | Celular / WhatsApp Web | Por revisar está en pausa (Meta no entrega desde el 4/11). Depende de Meta, no de la app. |
| Lista de proveedores por producto | Memoria de cada uno / Contabilium | Compras → ficha de proveedor (a medias). |
| Precios dosificados (poliol/iso por kilo) | Charla Felipe–Juan | Cotizador → Precios y condiciones cuando lo definan. |
| Cálculos técnicos (media caña, obras de poliurea) | Planillas de Juan y Ezequiel | Poli (asistente) y Presupuesto de obra. |
| Reporte diario de etiquetas y conteo a Diego | Apps Script de la app de conteo | Ya es automático; se puede mover a Avisos por mail de la app cuando todo esté en una base. |

---

## 3. Plan: las 15 migraciones que más valen (uso × dolor)

| # | Qué | Pantalla destino | Esfuerzo | Por qué primero |
|---|---|---|---|---|
| 1 | Que administración deje el **DIARIO de recibos** y trabaje solo en Cobros (con la pestaña SERCOB y TC) | Cobros | **medio** (casi todo existe; falta SERCOB y la costumbre) | Se usa a diario y hoy se escribe dos veces. |
| 2 | **Comprobantes del grupo de WhatsApp** → «Compartir a Poliplast App» desde el celular (o casilla de mail leída por la app) | Cobros → Por revisar | **medio** | Es la entrada número uno de trabajo manual en administración. |
| 3 | **Presupuesto de obra** (Imperpur, poliurea, carrozados: m², capas, mano de obra, flete, IVA) | Presupuestos (tipo nuevo, no módulo nuevo) | **medio** | La planilla de Ezequiel se usa esta semana; los PDF de carrozados se hacen a mano. |
| 4 | **Entregas como único canal** con expedición (sin el grupo de WhatsApp) | Entregas | **bajo** (es capacitación + 1 regla: «si no está en Entregas, no sale») | Ya está hecho; el problema es que conviven. |
| 5 | **Tareas en vez de Trello** (y apagar el Plan del día de Trello) | Tareas / Inicio | **bajo** | Dos tableros para lo mismo = cosas que se pierden. |
| 6 | **Ficha de alta de proveedor** (CUIT, IVA, banco, contacto, rubro, qué le compramos) | Compras → Proveedores | **medio** | Reemplaza el Excel de alta y la lista mental de «a quién le compro qué». |
| 7 | **Factura como borrador en Contabilium** desde Mostrador/Presupuestos | Ventas / Mostrador | **alto** (hay que probar la API) | Elimina el copiar y pegar en Contabilium. |
| 8 | **Planillas de administración** (PLANILLAS ADM.): ver con Karen qué pestañas usa y pasarlas a Cajas/Cheques/Salidas | Cobros | **medio** | Probablemente cajas y cheques, que la app ya tiene. |
| 9 | **Fichas técnicas**: subir las que faltan (PRFV, gelcoats, pinturas, Adheplast) y marcar la carpeta de Drive como «vieja» | Academia → Fichas técnicas | **bajo** | El asistente y los comerciales responden mejor; la carpeta queda solo de respaldo. |
| 10 | **Guiones de venta por producto** (Biblioteca de Productos) como pestaña de cada producto | Academia → Productos | **bajo** | Ya están escritos; solo hay que traerlos. |
| 11 | **Búsquedas laborales** (puesto, postulantes, CV, estado) | RRHH → pestaña «Búsquedas» | **medio** | Hoy hay una búsqueda abierta en una planilla y CVs sueltos. |
| 12 | **Descripción de puesto** en cada puesto del organigrama | RRHH → Organigrama | **bajo** | Ya hay 3 hechas por una consultora. |
| 13 | **Adjuntos de legajo** (DNI, títulos, constancias) en carpeta privada de RRHH | RRHH → Personas | **medio** | Pendiente que Felipe pidió el 5/12. |
| 14 | **Pedido de cotización a proveedores** (mismo pedido a varios, comparar) | Compras | **medio** | Es la «comparación de precios» que hoy se hace en Excel. |
| 15 | **Calculadora de media caña** en el asistente | Poli (asistente) | **bajo** | Juan la tiene en un Excel; el resto de los cálculos ya están. |

Y una tarea de limpieza que no es migración pero conviene hacer ya: **sacar «Usuarios y contraseñas» del Excel compartido** a un gestor de contraseñas.

### Cómo archivar sin romper nada
1. Para cada archivo de clase **a**: preguntarle al dueño «¿lo abriste este mes?». Si no, moverlo a una carpeta «Archivo 2026 (ya está en la app)» — lo hace el dueño, no el conector.
2. Nunca archivar: Fichero (lo escribe el reloj), Dosificado (lo escribe el Apps Script) ni el Diario hasta que Karen confirme que trabaja en Cobros.
3. Repetir este inventario con las cuentas de Karen, Juan, Ezequiel, Yuliani, Diego, administracion@, marketing@ y felipe@ (con su permiso), o pedirle a cada uno sus 5 planillas más usadas.

---

## Conteo

Sobre ≈ 70 archivos o grupos de archivos revisados en el Drive de info@ (sin contar fotos y videos sueltos):

- **(a) Ya está en la app:** 24
- **(b) A medias:** 11
- **(c) No está:** 6
- **(d) No corresponde:** ≈ 30 (marketing, logos, fotos, archivos de terceros, vacíos)

Procesos fuera de la app detectados en los documentos del repositorio: 11.
