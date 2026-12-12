// «Qué es esto» de cada pantalla y de cada pestaña (05/12, Felipe: «que vos, los agentes y los que lo usen sepan
// explicar qué hace cada cosa del sistema»). Una explicación corta por módulo y por pestaña con cinco partes:
//   que   = qué es (una línea) · para = para qué sirve · como = cómo se usa (2 a 4 pasos)
//   quien = quién lo ve       · datos = de dónde salen los datos
// Las pestañas heredan «quien» y «datos» del módulo si no dicen otra cosa. Las claves de las pestañas son los rótulos de
// «Qué ve» (SUBMODULES en poliplast-app-plan.mjs) o, si la pestaña no es un permiso, su rótulo en pantalla.
// test/guide-coverage.test.mjs FALLA si un módulo o una pestaña nueva no tiene explicación: al sumar una pantalla o una
// pestaña, escribila acá (y la entrada larga en src/crm-guide.mjs si es un módulo nuevo).
// Lo usan: el botón «?» de la barra de arriba (src/ScreenHelp.jsx), Poli (guideItems en crm-guide.mjs) y la mesa chica
// (systemGuideForArea, solo los módulos de su área).
import { ML_TABS, SALES_TABS, STOCK_TABS } from './screen-tabs.mjs';

const T = (que, para, como, extra = {}) => ({ que, para, como, ...extra });

const ADMINS = 'Los administradores siempre.';
const VENTAS_PERFILES = `Gerencia, Jefe de ventas y Comercial. ${ADMINS}`;
const OFICINA_ADMIN = `Gerencia y Administrativo (además lo controla la base). ${ADMINS}`;

export const SCREEN_HELP = {
  dashboard: {
    name: 'Inicio', guide: 'inicio',
    que: 'El resumen de tu día apenas entrás.',
    para: 'Ver de un vistazo lo que tenés que hacer hoy sin abrir cada pantalla.',
    como: ['Mirá «Mi día»: tareas vencidas y de hoy.', 'Tocá una tarjeta para ir directo a la tarea, el cliente o la pantalla.', 'Los administradores ven arriba «Qué atender hoy» (alertas) y la pausa de lo automático.'],
    quien: 'Todos (cada perfil ve sus tarjetas).',
    datos: 'Tus tareas y tu cartera, la facturación de Contabilium, Entregas (pedidos de Shopify y tablero del depósito) y las alertas que la app arma cada mañana.',
  },
  gerencia: {
    name: 'Tablero de gerencia', guide: 'gerencia',
    que: 'Los números de la empresa juntos, en dólares sin IVA.',
    para: 'Que un gerente tenga la respuesta clara y acotada sin buscar en cada módulo.',
    como: ['Elegí la pestaña de arriba (Resumen, Ventas, Administración…).', 'Si la pestaña tiene partes, elegí la parte y el período.', 'Tocá una fila (por ejemplo un vendedor) para ver el detalle.'],
    quien: `Perfil Gerencia (cada pestaña es un permiso que se tilda en Equipo y cuentas → Perfiles). ${ADMINS}`,
    datos: 'Facturación de Contabilium (cada comprobante al dólar de su día), Cobros, Stock, Mercado Libre, Shopify y Gastos. No escribe en ningún lado.',
    tabs: {
      Resumen: T('Cuatro números grandes (ventas contra el objetivo y el período anterior, plata disponible hoy, lo vencido que nos deben y la caja en 13 semanas), las ventas de 12 meses por canal, cada canal con su cambio y quién nos debe vencido.', 'Saber en un minuto cómo viene la empresa.', ['Elegí el período.', 'Tocá una barra del gráfico para ver ese mes por canal.', '«USD sin IVA ⓘ» explica cómo se cuenta.', '«Ver los N» y «Ver la proyección» llevan al detalle.']),
      Ventas: T('Ventas por vendedor y razón social con el % del objetivo, ranking de productos (por páginas) e Histórico MAS TIN.', 'Medir a cada comercial y ver qué se vende.', ['Elegí la parte (Por vendedor, Ranking…).', 'Tocá un vendedor para verlo por unidad y familia.', 'Los objetivos se cargan abajo, en «Objetivos».']),
      'Administración': T('Saldos de clientes por antigüedad, tesorería (plata por caja y moneda, los informes de los lunes —tenencias y cheques por rango de vencimiento, saldos P8 de Poliocho y la cuenta promo, y saldo de MAS TIN de Benosilio y SRL, que también llegan por mail—, qué hacer con la plata y la proyección de caja a 13 semanas con cheques, cobros esperados, compras, compromisos por caja, sueldos y gastos) y MAS TIN (incluye la cuenta promo) y SERCOB.', 'Saber quién debe, cuánta plata hay y dónde.', ['Elegí Saldos, Tesorería o MASTIN · Promo · SERCOB.', 'Filtrá por razón social, unidad o vendedor.', 'En Tesorería mirá qué semana de la proyección queda en rojo (podés verla por caja) y, en «Informes de la semana», elegí Tenencias y cheques, Saldos P8 o MAS TIN y tocá «Copiar para WhatsApp».', '«Descargar reporte» baja un CSV.']),
      'Compras y stock': T('Tabla de tambores, máquinas y repuestos: cuánto hay en Villa Domínico y en Mar del Plata, un renglón por producto (en pantalla se llama «Stock»). Costo y precio están en Compras.', 'Ver de un vistazo cuánto hay de lo grande del depósito y dónde.', ['Filtrá por grupo (tambores, máquinas, repuestos).', 'Buscá por nombre o SKU.']),
      Canales: T('Ventas y ganancia por canal, empresa o familia, la ganancia neta con los gastos del mes, el TACoS de cada cuenta de ML y «Por publicación (ML)».', 'Ver qué canal deja más plata y no solo cuál vende más.', ['Elegí «Ver por» canal, empresa o familia.', 'Abajo, las 5 mejores oportunidades del RADAR.']),
      Explorar: T('Tu propia vista sin código: elegís qué medir (ventas, unidades, clientes, ticket medio, margen, deuda o cobros), por qué abrirlo (mes, semana, trimestre, vendedor, razón social, unidad, familia, rubro, producto, cliente, provincia o canal) y una segunda apertura opcional, con filtros y comparación contra el período anterior o el mismo del año pasado. El gráfico se elige solo (línea si es tiempo, barras si no) y se puede cambiar a tabla.', 'Contestar preguntas que no tienen pantalla propia, como en Power BI, sin pedírselas a nadie.', ['Escribí la pregunta en «Preguntá en palabras» (ej.: «ventas por mes de Resinplast contra el año pasado») o armala con los desplegables.', 'Sumá filtros (razón social, canal, vendedor, unidad, familia).', 'Pasá el mouse por el gráfico para ver los números; abajo está la tabla.', '«Guardar vista», «Descargar CSV», «Copiar link» o «Mandame esto cada lunes» (te llega a tu mail el primer día hábil de la semana).']),
      Equipo: T('Preparadores de expedición: envíos, unidades y reclamos de cada uno.', 'Ver la carga y la calidad del trabajo del depósito.', ['Elegí el período.', 'Tocá un preparador para ver su detalle.']),
      Condiciones: T('Calcular precio, motor de precios, formas de pago, mínimos y cambio de precios por lote.', 'Manejar las reglas de precios y condiciones de venta.', ['Abrí la parte que necesitás.', 'Revisá antes de guardar: cambia precios reales del cotizador.'], { quien: 'Quien tenga además el permiso «Precios y condiciones». Los administradores siempre.' }),
    },
  },
  clients: {
    name: 'Clientes', guide: 'empresas',
    que: 'La cartera: una ficha por empresa con contactos, CUIT, etapa, notas y lo que compró.',
    para: 'Tener todo de cada cliente en un lugar y anotar cada contacto.',
    como: ['Buscá la empresa o filtrá (compras en Contabilium, sin mail ni teléfono, salud del cliente…).', 'Abrí la ficha: arriba la Salud del cliente (verde, amarillo o rojo, con el porqué y qué hacer), contactos, facturación, memoria del cliente, BCRA.', 'Anotá cada llamado o visita en la ficha.'],
    quien: `${VENTAS_PERFILES} También Administrativo.`,
    datos: 'Lo que carga el equipo más las fichas y compras de Contabilium (clientes que compraron se suman solos).',
    tabs: {
      Empresas: T('La lista de empresas con sus personas de contacto adentro (nombre, rol, teléfonos y mails), con filtros y la columna Salud (puntaje 0 a 100 en verde, amarillo o rojo).', 'Encontrar un cliente o a quién llamar sin abrir cada ficha; ver quién está bajando.', ['Buscá por empresa, CUIT, o por el nombre, teléfono o mail de una persona: aparece su empresa con la persona marcada.', 'Tocá «N personas» debajo de la empresa para verlas, sumar una, editarla, hacerla principal o quitarla.', 'Filtro «Salud del cliente»: rojo, amarillo, verde o «Grandes que bajan» (el peor primero).', 'Tocá la empresa para abrir la ficha con el porqué.']),
      'Sin mail': T('Clientes que compraron y no tienen mail cargado, agrupados por vendedor.', 'Completar los mails para poder mandar recibos y avisos.', ['Elegí el vendedor.', 'Copiá el pedido de mail o cargalo en la ficha.']),
      'Diferencias con Contabilium': T('Los datos fiscales de cada cliente que no coinciden entre la app y su ficha de Contabilium, y los teléfonos y mails que faltan cargar allá.', 'Que la ficha del cliente diga lo mismo en la app y en Contabilium.', ['Mirá cada diferencia campo por campo.', 'Elegí «Usar el de Contabilium» o «Dejar el de la app».', 'Copiá o descargá «Para cargar en Contabilium».']),
    },
  },
  map: {
    name: 'Mapa', guide: 'mapa',
    que: 'Clientes, aplicadores y prospectos en el mapa.',
    para: 'Planificar visitas por zona y ver quién queda cerca.',
    como: ['Elegí qué mapa ver arriba.', 'Acercate a la zona y tocá un punto para ver la empresa.'],
    quien: `${VENTAS_PERFILES}`,
    datos: 'La cartera, la red RAPYP y los prospectos de Prospección (con su ubicación).',
    tabs: {
      'Aplicadores (RAPYP)': T('La red de aplicadores RAPYP en el mapa.', 'Recomendar un aplicador de la zona a un cliente.', ['Buscá la zona.', 'Tocá un aplicador para ver sus datos.'], { quien: 'Solo Felipe, Juan y David.' }),
      'Ventas (sin aplicadores)': T('Los clientes (sin aplicadores) en el mapa.', 'Armar recorridos de visita.', ['Filtrá por zona o tipo.', 'Tocá un cliente para abrir su ficha.']),
      Prospectos: T('Los prospectos de Prospección en el mapa.', 'Ver qué empresas nuevas hay cerca de una zona.', ['Filtrá por familia.', 'Tocá un prospecto para verlo.'], { quien: 'Oculto de fábrica: Felipe y a quien se lo tilde.' }),
    },
  },
  quoter: {
    name: 'Presupuestos', guide: 'cotizador',
    que: 'Arma presupuestos para pasarle precio al cliente (no es una venta).',
    para: 'Cotizar rápido con los precios de lista vigentes y mandarlo por WhatsApp o mail.',
    como: ['Elegí cliente, lista (minorista o mayorista), unidad y punto de venta.', 'Sumá productos (también desde las últimas facturas del cliente); en cada producto «📷 Foto» lo muestra o suma una foto y «🔢 Contar» cuenta lo que hay con una foto. Abajo, «Recomendado» propone lo que lleva lo que pusiste (por ejemplo catalizador y acelerador para la resina) con la cantidad ya calculada: cambiala si querés y tocá «Sumar».', 'Copiá para WhatsApp, abrí Gmail o imprimilo.', 'Para Imperpur, «Presupuesto de obra»: espuma proyectada como servicio (m² o m³ × precio, desarrollo, grupo electrógeno y traslado) o como cálculo de material; carrozado con la lista de precios por vehículo y largo (puertas y congelado aparte); poliurea y frigorífico con materiales, mano de obra, margen e IVA por renglón.'],
    quien: VENTAS_PERFILES,
    datos: 'Catálogo y listas de precios del cotizador (precios en Stock → Productos; reglas en Gerencia → Condiciones) y clientes de la cartera y de Contabilium.',
    tabs: {
      'Mis presupuestos': T('El historial de tus presupuestos y los botones «Nuevo presupuesto» y «Presupuesto de obra».', 'Retomar, duplicar o seguir un presupuesto y armar uno nuevo.', ['Tocá «Abrir» o «Duplicar» en un presupuesto.', '«Nuevo presupuesto» para cotizar productos; «Presupuesto de obra» para obras de Imperpur.']),
      'Catálogo para clientes': T('La lista de precios para imprimir o guardar en PDF y pasarle a un cliente: en tabla (SKU, producto, presentación y precio por unidad) o en catálogo con fotos, con el logo de Grupo Poliplast y el de la marca si es una sola.', 'Mandarle a un cliente o revendedor la lista de una familia o marca sin armarla a mano.', ['Filtrá por texto, familia, subfamilia, marca o precio.', 'Elegí lista minorista o mayorista, formato tabla o con fotos, y dólares o pesos (dólar BNA de hoy).', 'Tocá «Imprimir / guardar PDF» y elegí «Guardar como PDF» para mandarlo.'], { datos: 'Las mismas listas vigentes y precios confirmados de Presupuestos (finales con IVA) y las fotos del catálogo. Sin precio dice «Consultar». Nunca muestra costos.' }),
    },
  },
  sales: {
    name: 'Ventas', guide: 'ventas',
    que: 'Tus ventas, tus objetivos y quién te debe.',
    para: 'Saber cuánto vendiste de verdad, cuánto te falta del objetivo y a quién cobrarle.',
    como: ['Abrí «Mis ventas» para ver lo facturado en Contabilium (y registrar a mano lo que falte con «Subir PDF y registrar venta»).', 'En «Deudores» copiá el reclamo para WhatsApp y anotá qué respondió.', 'Los objetivos se cargan en «Objetivos».'],
    quien: `${VENTAS_PERFILES} Cada comercial ve lo suyo; administradores, Gerencia y Jefe de ventas eligen el comercial.`,
    datos: 'Comprobantes de Contabilium (en dólares sin IVA), ventas cargadas a mano y los objetivos que carga cada uno.',
    tabs: {
      'Mis ventas': T('Tu tablero de ventas reales de Contabilium (dólares sin IVA): lo vendido, clientes, ticket y objetivo con el cambio contra el período anterior, el gráfico de los últimos 6 meses y el desglose por razón social y unidad, familia, cliente o producto. Arriba, «Subir PDF y registrar venta» para cargar una venta a mano; abajo, la lista plegada «Ventas cargadas a mano» con la Memoria de precios. Cada venta cargada a mano se vincula sola con su comprobante de Contabilium (mismo número y fecha): ya vinculada, no se cuenta dos veces; si hay uno parecido, queda «Para confirmar».', 'Ver lo vendido sin cargar nada a mano y, si hace falta, registrar una venta que todavía no está en Contabilium.', ['Elegí mes, trimestre o año.', 'En «Ver por» elegí comprobantes, razón social, familia, cliente o producto. En «Comprobantes» tocá uno para ver cliente (con su ficha), renglones, totales, moneda y TC.', '«Subir PDF y registrar venta»: elegí uno o varios PDF, revisalos en la tabla y guardá; «Cargar sin PDF» abre el formulario.', 'Abajo, «Mi comisión» si gerencia la habilitó.']),
      Embudo: T('Cada presupuesto del Cotizador y cada «Coticé hoy» es una oportunidad en dólares sin IVA, en columnas Presupuestado → En conversación → Negociación → Ganada / Perdida, con total y ponderado (monto × probabilidad de la etapa), «Pronóstico del mes» y «Por qué perdemos».', 'Saber qué negocios están abiertos, cuánto puede entrar este mes y por qué se pierden.', ['Mirá las columnas: pasa a Ganada sola cuando aparece en Contabilium la factura o COT del mismo CUIT (60 días, ≥ 70 % del monto).', 'Tocá una oportunidad para cambiar la etapa, la fecha de cierre o el motivo de pérdida.', 'Con más de 60 días sin movimiento te sugiere marcarla perdida.'], { quien: `Cada comercial ve las suyas; administradores, Gerencia y Jefe de ventas ven todas con filtro y la tabla por comercial.`, datos: 'Presupuestos del Cotizador, «Coticé hoy» de la cartera y facturas y COT de Contabilium; los cambios a mano se guardan en la tabla de oportunidades.' }),
      Resumen: T('Gráfico por mes de lo cargado a mano: objetivo contra vendido.', 'Ver la tendencia del año.', ['Tocá un mes para ver sus ventas.']),
      Deudores: T('Los clientes que te deben, por antigüedad, con el reclamo sugerido según el nivel y la salud de cada cliente.', 'Cobrar a tiempo sin olvidarte de nadie.', ['Tocá el cliente.', '«Copiar para WhatsApp y registrar reclamo».', '«Armar mail al cliente»: revisá la vista previa y los mails (van todos tildados) y tocá «Mandar» (sale de info@ con copia al comercial; una vez cada 7 días).', 'Anotá qué respondió o «¿Por qué no pagó?».']),
      Objetivos: T('Objetivos por mes o trimestre, unidades de negocio, piso de comisión y metas semanales.', 'Dejar cargado contra qué se mide cada uno.', ['Elegí el comercial y el período.', 'Cargá el objetivo y guardá.']),
      'Ventas 0003': T('Lo que facturó POLIOCHO en el punto de venta 0003 a nombre de alguien que no es comercial (o sin vendedor), mes por mes, con el comercial sugerido (el de la ficha del cliente o el que más le vendió en 24 meses).', 'Que cada venta cuente para quien la vendió de verdad: lo asignado manda sobre el reparto por la ficha en Mis ventas, Gerencia, Explorar, Deudores y el aviso de deudas.', ['Elegí el mes y si querés ver las sin asignar, las asignadas o todas; buscá por cliente o número.', 'En cada venta tocá «Usar …» (la sugerida) o elegí el comercial en «Vendedor»; «Quitar» la devuelve al reparto por la ficha.', 'Para varias juntas: tildalas y «Usar la sugerida» o «Asignar a las N».'], { quien: 'Administradores, Gerencia, Jefe de ventas y Administrativo (si tiene Ventas). Nunca un comercial.', datos: 'Comprobantes de Contabilium (POLIOCHO 0003, en dólares sin IVA). La asignación queda en la app: no cambia nada en Contabilium.' }),
    },
  },
  mostrador: {
    name: 'Mostrador', guide: 'mostrador',
    que: 'Mostrador de Mar del Plata: pedidos de Resinplast del presupuesto al cobro, y presupuestos y turnos de Imperpur (obras y carrozados).',
    para: 'Armar el pedido, que el depósito lo confirme y cobrarlo en caja; cotizar carrozados y obras y darles turno sin papeles.',
    como: ['Resinplast: buscá el producto, sumalo, mandalo al depósito (Braian responde) y cobralo; con el lápiz cambiás el precio de un renglón (queda marcado).', 'Imperpur: elegí el cliente (aparecen sus trabajos anteriores), el tipo y «Armar el presupuesto»; «Dar turno» lo pasa a Turnos.', 'En «Turnos» ves cada trabajo desde que recibe la camioneta hasta que termina y si va en fecha; Producción marca cómo avanza.', 'Aceptado el pedido queda «Listo para facturar»: la factura o COT se carga a mano en Contabilium.'],
    quien: 'Administradores y a quien se le tilde Mostrador en Equipo y cuentas → Qué ve (de fábrica, Ezequiel); la base mira ese mismo tilde.',
    datos: 'Catálogo y precios del cotizador, reglas de Resinplast, las cajas de Cobros, la lista de precios de obra y los trabajos de Producción (mismos datos). Los trabajos anteriores salen de la facturación de Contabilium. No escribe en Contabilium.',
  },
  tasks: {
    name: 'Tareas', guide: 'tareas',
    que: 'Tus pendientes como un tablero tipo Trello (o en lista), tu rutina y el calendario. Es privado: lo ves solo vos.',
    para: 'Anotar todo (trabajo y cosas personales) y no olvidarte de ningún llamado, seguimiento o posventa.',
    como: ['En «Tablero» anotá en la Bandeja de entrada y arrastrá la tarjeta a «Para hacer», «Hoy», «Esperando» o «Hecho».', 'Tocá una tarjeta para ponerle fecha, etiquetas, checklist, comentarios, cliente o que se repita.', 'Armá tus propios tableros con «+ Tablero»; los personales llevan candado.', '«Lista» es la vista de siempre, con los grupos Vender · Canales y gestión · Después.'],
    quien: 'Todos menos Expedición. Cada uno ve solo lo suyo: ni los administradores, ni la Gerencia ni el asistente leen tus tareas personales.',
    datos: 'Lo que cargás vos, más las tareas que crea la app (seguimientos de Prospección, presupuestos enviados, Poli, posventa de los pedidos entregados en Entregas).',
    tabs: {
      Tareas: T('Tus tareas como tablero tipo Trello (Trabajo, Personal y los que armes) o como lista. Arriba te avisa lo atrasado y lo de hoy.', 'Tener todo anotado en un solo lugar y saber qué hacer primero.', ['Anotá en la Bandeja de entrada.', 'Arrastrá la tarjeta a la lista que corresponde (en el celular, mantené apretado).', 'Tocá una tarjeta para editarla; el círculo la marca hecha.']),
      'Rutina / Cierre del día': T('La Rutina (solo Felipe: propósito, 3 piedras grandes, bloques) o el Cierre del día para el resto.', 'Empezar por lo importante y cerrar el día anotando qué salió y qué queda.', ['A la mañana elegí hasta 3 piedras grandes.', 'A la tarde completá el cierre: salió bien, sin hacer, postergado, mañana.']),
      Calendario: T('Las tareas en un calendario por mes.', 'Ver la semana o el mes de un vistazo.', ['Tocá un día para ver sus tareas.']),
      Automatizaciones: T('La Mesa de agentes y la matriz de ideas para automatizar.', 'Decidir qué automatizar y revisar lo que proponen los agentes.', ['Elegí Mesa de agentes o Ideas.'], { quien: 'Oculto de fábrica: los administradores y a quien se lo tilde (la Mesa además la controla la base).' }),
      'Mesa de agentes': T('Un agente por área que mira sus números, propone y pregunta. Arriba «Para vos hoy»: como mucho 5 cosas que necesitan tu OK; todo lo demás plegado con filtros.', 'Que la app detecte problemas y oportunidades sola y vos decidas solo lo necesario.', ['En «Para vos hoy» tocá Sí, No o Contestar.', 'Si no contestás no pasa nada: nada se ejecuta solo y a los 7 días se archiva.', 'En «Todo lo demás» filtrá por área, tipo y estado; en «Los agentes» → «Ver ficha» anotá lo que tienen que saber.'], { quien: 'Solo administradores (RRHH solo Felipe).', datos: 'Facturación, cobros, stock, Mercado Libre, Shopify, Entregas y lo que la gente aprobó o respondió.' }),
      Ideas: T('Matriz de automatizaciones: impacto, facilidad y costo de cada idea, con veredicto y estado.', 'Elegir qué conviene automatizar primero.', ['Ajustá los puntajes de una idea.', 'Filtrá por estado (Hecho, En curso, Pendiente).']),
    },
  },
  prospecting: {
    name: 'Prospección', guide: 'prospeccion',
    que: 'Buscar clientes nuevos y reactivar los que dejaron de comprar.',
    para: 'Saber a quién contactar hoy, con el mensaje listo, y aprender qué funciona.',
    como: ['Abrí «Para trabajar» → «Lo de hoy», copiá el mensaje y mandalo por tu WhatsApp.', 'Anotá el resultado en un toque (o el motivo del rechazo).', 'Para buscar más empresas: «Buscar empresas» (campañas por zona).'],
    quien: 'Oculto de fábrica: Felipe lo ve y lo tilda a quien le sirva.',
    datos: 'Los prospectos cargados o buscados (Google Maps u OpenStreetMap), la facturación de Contabilium y lo que anota el equipo.',
    tabs: {
      'Para trabajar': T('Una sola vista para trabajar: «Lo de hoy» (clientes en riesgo, sorpresa, se pasaron de frecuencia, reactivar, prospectos nuevos, orden de llamada y qué aprendimos) o «Todos los prospectos» con filtros por familia, estado, zona, tipo de teléfono y sugerencia. Arriba: «Limpiar y actualizar todo» y «No contactar».', 'Saber a quién contactar hoy con el mensaje listo y tener la lista ordenada y al día.', ['Elegí «Lo de hoy» o «Todos los prospectos» y filtrá.', 'Copiá el mensaje y mandalo; marcá el resultado (lo trabajado no vuelve por 14 días).', '«Limpiar y actualizar todo»: junta repetidos, marca clientes y No contactar y anota la sugerencia de cada uno (con vista previa y Deshacer; lo «para bajar» lo confirmás vos).', '«No contactar» de cada prospecto o la lista plegada de arriba.']),
      'Buscar empresas': T('Buscar empresas nuevas por campaña: elegís familia, rubros y zonas (por ejemplo las 20 ciudades más grandes de una provincia) y la app busca en el mapa ciudad por ciudad, con mensajes A y B y el embudo de resultados. Plegado abajo: pedirle la lista a otra IA y pegar la tabla.', 'Contactar cientos de empresas parecidas con el mensaje justo y ver cuál responde más.', ['«Nueva campaña»: familia, rubros y zonas; después «Buscar en las zonas» (se puede detener).', 'En «Autoridad» cargá problema del rubro, caso real, ficha y a quién hablarle; en «Mensajes», A, B y los toques 2 a 5.', 'En «Para hoy»: primer contacto y el toque que le toca a cada uno (caso, ficha, llamada, cierre amable; 5 toques en 3 semanas).', '«Resultados»: cuántos respondieron, con interés y reuniones, A contra B y por ciudad.'], { datos: 'Búsqueda en OpenStreetMap (gratis) o Google Maps si está activo. Nada se envía solo: WhatsApp se abre con el texto y los mails quedan como borrador en la Bandeja de salida.' }),
      'Respuestas rápidas': T('Textos para copiar: abrir la charla, objeciones, seguimiento y respuestas técnicas por producto.', 'Responder rápido y bien por WhatsApp.', ['Elegí el grupo o escribí el producto y el tema.', '«Copiar» y pegalo en WhatsApp.']),
      'Bandeja de salida': T('Mails a prospectos en 3 pasos (primer contacto, recordatorio y cierre) para aprobar y mandar desde tu Gmail.', 'Prospectar por mail sin olvidarte de los recordatorios.', ['Aprobá los borradores.', '«Enviar ahora» o el envío automático con tope por día.', '«Buscar respuestas» frena los recordatorios de los que respondieron.']),
    },
  },
  inbox: {
    name: 'Por revisar', guide: 'revisar',
    que: 'Los mensajes que entran por WhatsApp, Instagram y Facebook (mensajes y comentarios) de todas las empresas, juntos para clasificar y atender.',
    para: 'Atender consultas de todas las cuentas en un solo lugar (con respuesta sugerida por Poli). Cada fila dice la empresa (con su color) y de dónde viene: «WhatsApp», «Instagram · comentario», «Facebook · mensaje»…',
    como: ['Hoy está EN PAUSA: no se ve hasta que WhatsApp vuelva a funcionar.', 'Arriba se filtra por empresa, plataforma y tipo (mensajes o comentarios); se combinan y cada opción dice cuántas hay.', 'Las cuentas (números, páginas y cuentas de Instagram) y sus colores se cargan en Configuración → Datos → Cuentas conectadas.'],
    quien: 'En pausa para todos (cuando vuelva: solo administradores).',
    datos: 'Los mensajes y comentarios que Meta manda a la app (whatsapp_events) y las cuentas de whatsapp_channels.',
  },
  conversations: {
    name: 'Historial', guide: 'historial',
    que: 'Las conversaciones guardadas con cada cliente.',
    para: 'Ver qué se habló con una empresa.',
    como: ['Hoy está EN PAUSA: no se ve hasta que WhatsApp vuelva a funcionar.'],
    quien: 'En pausa para todos (cuando vuelva: solo administradores).',
    datos: 'WhatsApp y lo anotado a mano.',
  },
  radar: {
    name: 'RADAR', guide: 'radar',
    que: 'Una sola lista de oportunidades para vender más en los tres canales.',
    para: 'Saber qué conviene hacer primero, con el porqué y el impacto.',
    como: ['Elegí el canal arriba.', 'Filtrá por impacto o tipo, o buscá un producto o cliente.', 'Tocá «Resolver» para ir a la pantalla donde se hace.'],
    quien: `${VENTAS_PERFILES} Cada canal es un permiso.`,
    datos: 'Mercado Libre (tendencias, catálogo, títulos), Shopify, el cruce de stock y la facturación de Contabilium. Solo propone.',
    tabs: {
      Todos: T('Las oportunidades de todos los canales que ves, juntas.', 'Ver lo más importante sin importar el canal.', ['Ordená por impacto y empezá por arriba.']),
      'Canal Mercado Libre': T('Búsquedas en alza que no cubrimos, títulos para mejorar y catálogos cerca de ganar.', 'Vender más en Mercado Libre.', ['Tocá «Resolver» para ir a la publicación.']),
      'Canal Shopify': T('Lo que falta en la tienda, precios fuera de la regla ML − 10 %, posible sobreventa y reposición.', 'Tener la tienda completa y con precio correcto.', ['Tocá «Resolver» para ir a Shopify o Productos.']),
      'Canal venta directa': T('Clientes que bajan (grandes o recurrentes que compran menos: Salud del cliente), se pasaron de su frecuencia, cotizaron y no compraron, para reactivar y momentos de sorpresa.', 'Recuperar ventas de clientes que ya conocemos.', ['Tocá «Resolver» para ir a la ficha o a Prospección.'], { quien: 'De fábrica Gerencia y Jefe de ventas (usa la facturación de toda la empresa); a un comercial se le tilda.' }),
    },
  },
  productos: {
    name: 'Productos', guide: 'productos',
    que: 'Una ficha por SKU con precios, publicaciones y avisos de todos los canales.',
    para: 'Ver dónde conviene vender cada producto y qué hay que arreglar.',
    como: ['Buscá por SKU o nombre.', 'Usá los filtros (⚠ Precio raro, Perdiendo catálogo, Sin foto…).', 'Cada producto muestra el stock contado: total, Villa Domínico y Mar del Plata (solo la app de conteo).', 'Tocá un producto para ver el detalle por canal y lo de Contabilium (nombre, empresas, stock y vendidas 30/90 días).'],
    quien: VENTAS_PERFILES,
    datos: 'Catálogo del cotizador (con el dólar BNA del día), publicaciones activas de las 6 cuentas de Mercado Libre, la tienda Shopify y Contabilium (productos de cada empresa, stock por depósito y ventas por código). Solo mira.',
    tabs: {
      Productos: T('La lista por SKU con precios lado a lado, foto, combos y avisos.', 'Comparar precios y detectar errores de carga.', ['Filtrá y tocá un producto.', 'Los administradores pueden «Usar la foto de Mercado Libre».', 'Con el filtro «Shopify fuera de ML −10 %» un administrador tilda las variantes y toca «Aplicar cambios»: precio = ML − 10 % y el de ML tachado, con confirmación y registro («Últimos cambios aplicados»). Las de diferencia enorme no se pueden tildar: se revisan a mano.']),
      'Comparativa de SKU': T('Cada SKU con ✓ o — en Cotizador, Mercado Libre, Shopify y Contabilium, el nombre en Contabilium, las empresas, el stock de Contabilium y las vendidas de 30 y 90 días. Filtros: Falta en Contabilium, Solo en Contabilium (vende o tiene stock y no está en ML ni Shopify), Nombre distinto, SKU casi igual (posible error de tipeo, por ej. 0.750 y 750) y Todo coincide, con su contador.', 'Que el SKU sea el mismo en todos lados y encontrar lo que falta cargar.', ['Elegí un filtro (arranca en «Falta en Contabilium» lo que más vende).', 'Buscá por SKU o nombre; tocá «Mostrar más» para seguir.', '«Descargar CSV» para trabajarlo en Excel. Lo que no coincide se corrige en Contabilium, Mercado Libre o Shopify: la app no cambia nada.']),
      Mejoras: T('El Centro de mejoras: qué arreglar en Mercado Libre y Shopify (sin clip, pocas fotos, sin descripción…) con el avance de 7 días.', 'Dejar limpias las publicaciones, de a un problema por vez.', ['Elegí el canal.', 'Tocá «Ver cuáles» para ir a esas publicaciones o productos.']),
    },
  },
  mercadolibre: {
    name: 'Mercado Libre', guide: 'mercadolibre',
    que: 'Las 6 cuentas de Mercado Libre en un tablero.',
    para: 'Ver ventas, publicaciones, competencia y preguntas sin entrar a cada cuenta.',
    como: ['Elegí la sección arriba y la cuenta con los botones de color.', '«Actualizar» trae el dato del momento (la hora está al lado).', 'Solo responde preguntas (cuando la cuenta tiene el permiso): no cambia nada más en Mercado Libre.'],
    quien: VENTAS_PERFILES,
    datos: 'La API de Mercado Libre con el permiso de cada cuenta (se actualiza sola por cron y con los avisos de ML).',
    tabs: {
      Resumen: T('Ventas, visitas, conversión, preguntas sin responder, TACoS y reputación de cada cuenta. Al lado, «Análisis»: cómo se reparte lo vendido en 30 días (por categoría, envío gratis, logística Full/Colecta/Flex, Clásica o Premium y la regla 80/20) y la tabla de publicaciones con ventas, unidades, precio, envío y tipo, para exportar.', 'Ver cómo viene cada cuenta y qué publicaciones hacen las ventas.', ['Elegí la cuenta y el período.', 'En «Análisis», tocá «Exportar» para bajar la tabla.']),
      'Preguntas (responder)': T('Las preguntas sin responder de todas las cuentas, con «Sugerir respuesta» y «Responder» (en pantalla: «Preguntas»). Las que se respondieron afuera (Mercado Libre o Administrado) desaparecen solas: la lista se relee al abrir, cada 2 h y con los avisos de Mercado Libre; las de más de 24 h se revisan una por una.', 'Contestar rápido desde un solo lugar.', ['Tocá «Sugerir respuesta» y revisala.', '«Responder» la manda a Mercado Libre (si la cuenta está en solo lectura, arriba aparecen los pasos para habilitarlo).'], { quien: 'De fábrica administradores y Comercial; a otros se les tilda.' }),
      Reclamos: T('Reclamos de Mercado Libre y quejas por mensajes de las 6 cuentas, con quién preparó el envío y la causa probable. Arriba, las publicaciones con más casos (un toque filtra) y los filtros por causa y por «de quién fue».', 'Ver qué falla, en qué publicaciones y corregirlo.', ['Elegí el mes o una publicación.', 'Tocá «Revisar» para anotar la causa real y el estado.', '«Cargar un problema» suma un caso sin reclamo con el número de envío.'], { quien: 'Con el permiso Etiquetas → Reclamos (de fábrica Gerencia y administradores; el Jefe de depósito lo ve en Etiquetas). Nunca Expedición.' }),
      'Publicaciones (todas, lo que preguntan, Full y SKU)': T('Todas las publicaciones con estado, visitas, stock y clip; «Lo que preguntan»; Full y el orden de los SKU (en pantalla: «Publicaciones» y «SKU»).', 'Encontrar publicaciones con problemas y ordenar los SKU.', ['Filtrá por estado o problema.', 'En SKU descargá la hoja para corregir en ML.']),
      'Mercado (competencia y tendencias)': T('Catálogo: quién gana cada producto y Tendencias de búsqueda de nuestras categorías (en pantalla: «Mercado»).', 'Saber contra quién competimos y qué busca la gente.', ['En Catálogo tocá «Comparar» para ver las ofertas.', 'En Tendencias, lo naranja es lo que no cubrimos.']),
      Publicidad: T('Campañas de Product Ads, inversión de 30 días y TACoS (en pantalla: «Publicidad»).', 'Saber si la publicidad rinde.', ['«Actualizar inversión (TACoS)».', 'Mirá las campañas contra su objetivo.'], { quien: 'Oculto de fábrica: Felipe y a quien se lo tilde.' }),
    },
  },
  shopify: {
    name: 'Shopify', guide: 'shopify',
    que: 'La tienda online (Shopify) vista desde la app.',
    para: 'Ver ventas y pedidos, qué falta en la tienda y cómo ordenar el catálogo.',
    como: ['Elegí la pestaña.', '«Actualizar» trae el dato del momento.', 'Lo que hay que arreglar está en Productos → Mejoras.'],
    quien: VENTAS_PERFILES,
    datos: 'Copia de la tienda (productos, variantes, pedidos sin datos del comprador). Solo crea borradores cuando se pide.',
    tabs: {
      Resumen: T('Productos, variantes, pedidos y facturado contra el período anterior.', 'Ver cómo viene la tienda.', ['Elegí el período.']),
      'Faltan en Shopify': T('Productos que se venden en Mercado Libre y no están en la tienda, con propuesta de precio, texto y agrupación.', 'Completar la tienda.', ['Abrí «Ver propuesta».', 'Marcá «Ya existe», «No lo vamos a subir» o «Más tarde».', '«Crear en Shopify como borrador» (Felipe).']),
      'Operación': T('Envíos pagos sin despachar y retiros sin retirar.', 'Que ningún pedido quede olvidado (lo atiende Brenda).', ['Revisá los atrasados primero.']),
      'Ordenar catálogo': T('Propuesta para juntar productos repetidos como variantes (tamaño, color, pack).', 'Tener una tienda más prolija.', ['Revisá cada grupo y sus avisos.', '«Crear este producto unificado como borrador» (no toca los originales).']),
    },
  },
  entregas: {
    name: 'Entregas', guide: 'entregas',
    que: 'Los pedidos que salen del depósito: del remito a la entrega.',
    para: 'Que comerciales y expedición sigan cada pedido y el cliente sepa cuándo le llega.',
    como: ['Cargar remito: subí el PDF y elegí expreso y depósito de salida.', 'Seguí el estado: Cargado → Impreso → Despachado → Entregado.', 'Cuando sale, «Avisale al cliente» con la guía.', 'Guardá el remito firmado (foto o firma en el celular).'],
    quien: 'Todos los perfiles (Expedición con su depósito).',
    datos: 'Los remitos que sube cada comercial, lo que marca expedición y los pedidos de Shopify.',
    tabs: {
      Pedidos: T('Todos los pedidos con su estado y chips «Guía lista» y «Firmado».', 'Encontrar un pedido y ver cómo va.', ['Buscá por cliente o remito.', 'Tocá el pedido para ver el detalle y los archivos.']),
      'Expedición hoy': T('Lo que hay que preparar y despachar hoy.', 'Que el depósito sepa qué sale hoy.', ['Marcá impreso y despachado con guía y bultos.', '«Planilla para LightData (no Flex)»: elegí los pedidos de Full Pack, completá lo que está en rojo (peso, código postal, teléfono) y descargá el .xls para subirlo en la web de LightData.']),
      Calendario: T('Los pedidos por día, con colores por expreso y feriados.', 'Planificar la semana del depósito.', ['Tocá un día para ver el resumen.']),
      'Entregas parciales': T('Lo que el cliente pagó (factura) contra lo que se llevó (remito).', 'Saber qué mercadería sigue pendiente de retirar.', ['Revisá lo sugerido.', 'Confirmá o corregí la compensación.'], { quien: 'Oculto de fábrica: Felipe lo habilita (Expedición la ve en solo lectura).', datos: 'Renglones de facturas de Contabilium y remitos de Entregas.' }),
    },
  },
  etiquetas: {
    name: 'Etiquetas', guide: 'etiquetas',
    que: 'El control de las etiquetas de envío de Mercado Libre en el depósito.',
    para: 'Que cada paquete se prepare a tiempo para el corte y no se mande nada dos veces.',
    como: ['Elegí quién sos y el depósito arriba.', 'Escaneá la etiqueta: queda «preparado» con tu nombre y hora.', 'Mirá en Pendientes qué falta antes del próximo corte.'],
    quien: `Expedición, Jefe de depósito y Gerencia. ${ADMINS}`,
    datos: 'Mercado Libre (envíos de las 6 cuentas, por la app) y los escaneos del depósito.',
    tabs: {
      Escanear: T('La cámara para leer el código de barras o QR de la etiqueta.', 'Marcar un paquete como preparado.', ['Apuntá a la etiqueta.', 'Si avisa doble escaneo o cancelado, seguí lo que dice.']),
      Pendientes: T('Lo que falta preparar, por corte, con «Qué falta preparar» por ubicación.', 'Llegar a cada corte con todo listo.', ['Empezá por el corte más cercano.']),
      Hecho: T('Lo escaneado hoy y en la semana, con buscador.', 'Encontrar quién preparó un envío y cuándo.', ['Buscá por número, preparador o SKU.']),
      Devoluciones: T('Paquetes que vuelven, con su estado en Mercado Libre.', 'Registrar y revisar las devoluciones.', ['Escaneá o escribí el número.', 'Cargá lo que vino.']),
      Reclamos: T('Pedidos con problemas: casos y publicaciones con más casos. Quien ve Mercado Libre los tiene en Mercado Libre → Reclamos; acá quedan para el Jefe de depósito (errores de preparación).', 'Ver qué falla y quién lo preparó.', ['Elegí el mes o una publicación.', 'Cargá un problema a mano con el número de envío.'], { quien: 'Jefe de depósito (quien no ve Mercado Libre); nunca Expedición.' }),
      Cortes: T('Los cortes del día (8, 10 y 12) con colores y la productividad del equipo.', 'Ver si se llega a cada corte.', ['Mirá el color de cada corte.']),
      'Histórico': T('Los cortes de días anteriores, como la planilla de Diego.', 'Comparar días y semanas.', ['Elegí el rango de fechas.'], { quien: 'Jefe de depósito, Gerencia y administradores.' }),
    },
  },
  stock: {
    name: 'Stock', guide: 'stock',
    que: 'El stock de cada producto con lo contado, Contabilium, ventas y precios.',
    para: 'Saber qué hay, qué se termina y corregir lo que no cierra.',
    como: ['Buscá el producto o SKU y filtrá por empresa, familia o estado.', 'Con «Mostrar» elegí Stock, Clasificación, Diferencias con Contabilium u Ocultos.', 'Tocá una fila para ver el detalle por depósito (con los remitos), ventas, precio y costo.', 'Las fotos y «Contar con foto» están en Contar, Dosificar y Presupuestos.'],
    quien: `Gerencia, Administrativo y Jefe de depósito (Expedición no). ${ADMINS}`,
    datos: 'El último conteo de cada depósito, el stock de Contabilium, los remitos despachados de Entregas y los costos de compras.',
    tabs: {
      Productos: T('Una sola lista de productos (llegan solos de Contabilium y del catálogo) con filtros por empresa, familia, estado y búsqueda. «Mostrar» elige qué ver: Stock (lo contado, Contabilium, ventas y precios), Clasificación (familia, subfamilia, zona, pasillo, preparador, tildes, mínimo y demora, editables en la fila), Diferencias con Contabilium (Conciliar y Revisar) y Ocultos (lo que no usamos, con «Mostrar de nuevo» o el tachito para eliminar). De a 50 por página.', 'Ver y ordenar todo el stock en un solo lugar, sin saltar de pestaña.', ['Buscá o filtrá; en «Estado» también están «Sin clasificar», «Con diferencia contra Contabilium» y «Ocultos».', 'El ojo tachado oculta un producto que no usamos (en Clasificación, marcá varios y «Ocultar los N»).', 'Tocá la fila para ver el detalle y editar precio o costo (con permiso).']),
      Clasificar: T('Es «Mostrar: Clasificación» dentro de Productos: unidad, presentación, familia y subfamilia, preparador, zona y pasillo, medidas y tildes (Tambores, Conteo, Dosificado) de cada SKU.', 'Ordenar cómo se cuenta y dónde está cada producto.', ['Marcá varios y aplicá lo mismo a todos, u ocultalos.'], { quien: 'Jefe de depósito y administradores (además lo controla la base).' }),
      'Conciliar / Revisar': T('Es «Mostrar: Diferencias con Contabilium» dentro de Productos. Conciliar: por SKU y depósito, stock de la app (último conteo físico + compras recibidas − remitos − etiquetas de ML + devoluciones) contra Contabilium, con la diferencia en unidades y en USD al costo, la causa probable y la exactitud de inventario de la semana. Además Revisar (los eliminados están en «Ocultos»).', 'Que la app y Contabilium coincidan, empezando por lo que más plata pone en juego.', ['Filtrá por depósito o causa; lo de más USD va arriba.', 'Tocá «Ver y decidir»: «Pedir reconteo» le deja la tarea a Diego, o elegí «Es correcto el de la app» / «Es correcto Contabilium» con una nota.', 'Bajá «Ajustes para cargar en Contabilium» (CSV) y cargalos a mano: la app no escribe en Contabilium.'], { quien: 'Lo ven quienes tienen el permiso; deciden Diego, Juan, David y los administradores; el USD en juego solo lo ven los administradores.' }),
      'Depósito 3D': T('Maqueta 3D del depósito con lo contado en cada pasillo.', 'Ver dónde está cada cosa.', ['Girá y tocá un pasillo.']),
      FULL: T('Stock en Full de Mercado Libre por SKU con días de cobertura.', 'Saber qué mandar a Full antes de quedarse sin stock.', ['Mirá los de pocos días de cobertura.'], { quien: 'Oculto de fábrica: se habilita a mano.' }),
      'Productos y kits': T('Alta y edición de productos de Conteo y kits.', 'Administrar el catálogo de Logística.', ['Buscá el producto o tocá «Nuevo».'], { quien: 'Oculto de fábrica: los administradores y a quien se lo tilde.' }),
    },
  },
  conteo: {
    name: 'Conteo', guide: 'conteo',
    que: 'El conteo físico del stock en cada depósito (pestaña «Contar» de Stock).',
    para: 'Saber lo que hay de verdad en el depósito.',
    como: ['Elegí quién sos y el depósito.', 'Buscá el producto y cargá lo contado (bultos cerrados, tambores o tiras).', 'Para piezas chicas iguales tocá «Contar con foto»: la IA cuenta y «Usar este número» lo pasa al teclado; si contó mal, «¿Contó mal? Corregir» guarda el número bueno y la IA aprende.', 'Guardá: queda con tu nombre y hora.'],
    quien: `Expedición y Jefe de depósito. ${ADMINS}`,
    datos: 'Lo que cargan los operarios (base de la app de conteo).',
    tabs: {
      Contar: T('La planilla para contar producto por producto.', 'Cargar el conteo del día.', ['Buscá el producto.', 'Escribí la cantidad.']),
      'Administración': T('Productos, unidades y presentaciones que se cuentan.', 'Mantener la lista de lo que se cuenta.', ['Editá o sumá productos.'], { quien: 'Solo administradores (lo da el perfil de la app).' }),
    },
  },
  dosificado: {
    name: 'Dosificado', guide: 'dosificado',
    que: 'Registro de los kits químicos que se dosifican (solo cantidades).',
    para: 'Saber qué se dosificó, cuándo y quién, y cuántos kits hay.',
    como: ['Elegí quién sos y el depósito.', 'En «Cargar» sumá cada kit dosificado.', '«🔢 Contar» en cada renglón cuenta con una foto y pasa el número a la cantidad (si contó mal, corregilo y la IA aprende).', 'Revisá Registros y Resumen.'],
    quien: `Expedición y Jefe de depósito. ${ADMINS}`,
    datos: 'Lo que cargan los operarios (base de la app de conteo) y, para Stock de kits, las ventas.',
    tabs: {
      Cargar: T('La planilla del dosificado en curso.', 'Anotar lo dosificado mientras se hace.', ['Elegí el kit y la cantidad.', 'Se guarda en vivo.']),
      Kits: T('Los kits y sus recetas.', 'Tener cada kit con lo que lleva.', ['Tocá un kit para ver o editar su receta.']),
      Registros: T('Las planillas de cada día con su operario.', 'Ver qué se dosificó y quién.', ['Elegí la fecha.']),
      Resumen: T('Resumen de logística por producto y período, con ajustes.', 'Ver cuánto se dosificó por producto.', ['Elegí depósito y período.']),
      'Qué se dosifica': T('De cada producto, en qué cantidades se dosifica (por ejemplo R29: 500 cm3, 1 kg y 2 kg).', 'Que Diego tenga a mano qué presentaciones se arman de cada producto.', ['Buscá el producto y sumá cada cantidad.', 'La × saca una cantidad.'], { quien: 'Lo carga Diego (administrador de Logística); Expedición no lo ve.' }),
      'Stock de kits': T('Lo dosificado menos lo vendido: qué preparar y qué sobra.', 'No quedarse sin kits armados.', ['Filtrá por estado.'], { quien: 'Oculto de fábrica: Felipe lo habilita.' }),
    },
  },
  tambores: {
    name: 'Tambores y máquinas', guide: 'tambores',
    que: 'Tambores, máquinas y repuestos con lo último contado en cada depósito.',
    para: 'Ver de un vistazo cuánto hay de lo grande del depósito y en qué depósito.',
    como: ['Filtrá por Tambores, Máquinas o Repuestos.', 'Buscá con la lupa.', 'Debajo de cada número dice quién lo contó y cuándo.'],
    quien: `Expedición (su depósito), Jefe de depósito y Gerencia. ${ADMINS}`,
    datos: 'El conteo del depósito y la clasificación de Stock → Clasificar. Sin costos ni precios.',
  },
  fichar: {
    name: 'Fichar', guide: 'stock',
    que: 'El fichero del equipo, propio de la app: entrada, salida a almorzar, vuelta y salida, con PIN, cara y ubicación.',
    para: 'Que el depósito fiche sin salir a otra app, en una compu o tablet compartida.',
    como: ['Elegí tu nombre de la lista (la primera vez: «Es mi primera vez: registrarme»).', 'Escribí tu PIN y mirá a la cámara.', 'Tocá el botón rojo: es el movimiento que te toca ahora.', 'Al terminar vuelve a la lista para el próximo.'],
    quien: `La cuenta de Expedición. ${ADMINS} A otra persona se le tilda en «Qué ve».`,
    datos: 'Las fichadas van a RRHH → Fichero junto con las del fichero anterior. La cara se guarda como números (nunca fotos) y nadie la puede ver.',
  },
  expresos: {
    name: 'Expresos', guide: 'expresos',
    que: 'La ficha de cada expreso (sucursales con dirección y horario, contacto, teléfono, mail, web y notas) en dos grupos: los expresos de la empresa (los que usamos para despachar) y los expresos de clientes (los que usan nuestros clientes, cada uno una sola vez con los clientes que lo usan).',
    para: 'Tener a mano a quién llamar y dónde queda cada sucursal al despachar, sin entrar a Entregas.',
    como: ['Buscá por expreso, sucursal, localidad o teléfono, y filtrá por zona.', 'Tocá el teléfono para llamar, WhatsApp si es celular o la dirección para abrir el mapa.', 'Con permiso, «Editar ficha» para cargar o corregir datos y «+ Agregar expreso» para sumar uno al grupo que estás viendo.', 'En «Expresos de clientes» ves qué clientes usan cada expreso y lo particular de cada uno (sucursal, horario, nota); eso se carga en la ficha del cliente → Memoria.'],
    quien: `Expedición (solo mira), Jefe de depósito, Administrativo y Gerencia. Editan la ficha todos menos Expedición. ${ADMINS}`,
    datos: 'La misma ficha y lista de expresos de Entregas (lo que se edita acá se ve allá); lo despachado sale de los pedidos de Entregas. La zona se lee de las direcciones de las sucursales.',
  },
  deposito3d: {
    name: 'Depósito 3D', guide: 'deposito3d',
    que: 'Maqueta 3D de Villa Domínico y Mar del Plata con racks y pasillos.',
    para: 'Ver dónde está cada producto y cuánto hay en cada pasillo.',
    como: ['Elegí el depósito.', 'Girá con un dedo y acercá con dos.', 'Tocá un pasillo para ver qué hay.'],
    quien: `Jefe de depósito. ${ADMINS}`,
    datos: 'Lo último contado y las zonas y pasillos de Stock → Clasificar. Solo mira.',
  },
  recibos: {
    name: 'Cobros', guide: 'recibos',
    que: 'Todos los cobros dentro de la app: comprobantes, cobranzas, recibos, cheques y cajas.',
    para: 'Que cada pago llegue a Contabilium con su recibo y la plata esté en la caja correcta.',
    como: ['Subí el comprobante en «Por revisar»: se lee solo.', 'Asigná el cliente y confirmá que llegó.', 'En «Cobranzas» armá el borrador, cargalo en Contabilium y anotá el número de recibo.'],
    quien: OFICINA_ADMIN,
    datos: 'Los comprobantes que sube el equipo (leídos con IA), las facturas abiertas de Contabilium y el dólar BNA. No escribe en Contabilium.',
    tabs: {
      Hoy: T('Lo urgente del día de cobros.', 'Saber por dónde empezar.', ['Tocá cada aviso para ir a resolverlo.']),
      'Por revisar': T('Comprobantes subidos que falta revisar, asignar y confirmar.', 'Convertir una foto o PDF en un pago confirmado.', ['«Subir comprobante», o arrastrá la foto o el PDF y soltalo encima (desde WhatsApp Web o una carpeta).', 'Revisá lo leído y asigná el cliente.', 'Confirmá o descartá.']),
      Cobranzas: T('El borrador de cobranza para Contabilium con las facturas a imputar.', 'Cargar el recibo en Contabilium sin errores.', ['«Armar cobranza».', '«Copiar para Contabilium» y cargalo allá.', 'Anotá el número de recibo («Usar el que sigue» propone el mayor usado en esa empresa + 1; si hiciste uno a mano, escribí su número). Las facturas elegidas quedan unidas al recibo.']),
      'Recibos y diario': T('Todos los recibos en un solo lugar (antes eran tres pestañas: Recibos emitidos, Historial de cobranzas y Cruce con el diario). Cada recibo dice en qué empresa se hizo, el cliente, las facturas que cancela (tipo y número, por ejemplo FCA 0006-00011425) y cada pago con su forma, su Nº y si está en el diario (fila y recibo anotado).', 'Encontrar un recibo, ver qué cancela y si está en el diario, y mandárselo al cliente sin saltar de pestaña.', ['Filtrá por cliente o CUIT, Nº de recibo, empresa, estado (emitidos, sin PDF, anulados) y fechas.', 'Subí el PDF y tocá «Enviar al cliente» (mail desde info@) o copiá el texto para WhatsApp.', '«Editar número» corrige el número (por ejemplo si se hizo un recibo a mano): propone el que sigue en esa empresa y avisa si choca con otro. «Anular» devuelve los pagos a Cobranzas.', 'Abajo, plegados: «Historial de cobros y puntaje de cada cliente» (buscar un cliente, importe o Nº como en el diario, con su puntaje del 1 al 100) y «Diario contra la app por fechas» (qué está en un lado y no en el otro, con el tipo de comprobante y su Nº).'], { datos: 'Los recibos, pagos y cheques de Cobros, las facturas copiadas de Contabilium, el diario de PoliRecibos y el DIARIO real (solo se leen, con la cuenta de info@).' }),
      Cheques: T('La cartera de cheques y e-cheqs con vencimientos.', 'Depositar, endosar o acreditar a tiempo.', ['Elegí el cheque y la acción.']),
      Cajas: T('Cada caja con su saldo y movimientos. Cada caja tiene un grupo (mostrador, caja chica, administración, gerencia o banco) y se ven solo las que te tocan: Administración ve las suyas, las chicas, las de mostrador, las de gerencia y los bancos; Gerencia ve todas; el resto, las que le asignaron en Equipo y cuentas.', 'Saber cuánta plata hay en cada caja.', ['Arranca con tu caja predeterminada abierta («Tu caja»).', 'Las cajas de efectivo se ven en una tarjeta con sus dos monedas (pesos y dólares por separado; nunca se suman). Arriba, la suma de todas tus cajas.', 'Tocá una caja para ver los movimientos; «Movimientos internos» pasa plata de una caja a otra. Las que dicen «solo ver» no se pueden mover.', 'Un administrador asigna cajas en Configuración → Datos → Equipo y cuentas → Qué ve → Cajas (ver, puede mover y predeterminada).'], { quien: 'Cobros completo (administradores, administrativo, gerencia y habilitados) y quien tenga cajas asignadas: esa persona ve en el menú «Cajas» (solo Cajas, Salidas, Cierre y Planilla), sin los cobros de clientes.', datos: 'Las cajas y sus movimientos del esquema de cobros; la base decide quién ve y mueve cada caja (acceso por caja). Pesos y dólares son cajas separadas y nunca se suman.' }),
      'Salidas de caja': T('Pagos y gastos que salen de una caja, con «Pagos a proveedores».', 'Registrar lo que sale con su comprobante.', ['Cargá la salida y adjuntá el comprobante.']),
      'Cierre de caja': T('El arqueo de cada caja: lo contado contra el sistema.', 'Cerrar el día sin diferencias.', ['En las cajas de efectivo tocá «Contar billetes» y cargá cuántos hay de cada uno ($ 20.000, 10.000, 2.000, 1.000; los chicos y las monedas en «Otros»; en dólares de US$ 100 a 1).', 'El total se completa solo en «Lo que contaste» y se compara con el sistema.', 'Al cerrar, el detalle de billetes queda guardado con el cierre. En las cajas del Mostrador MdP, con todo cerrado (o a las 17:30) sale sola por mail la «Rendición de caja» a Juan, David y Karen (se cambia en Avisos por mail).']),
      'Planilla de cajas': T('La rendición de caja del Mostrador Mar del Plata (la del mail) en una sola planilla: una fila por día hábil.', 'Ver de un vistazo cómo cerró cada día y bajar el mes en un Excel, sin un archivo por día.', ['Elegí el mes o un rango de fechas (máximo 31 días).', 'Mirá total físico, Resinplast, Imperpur, sistema, diferencia (en rojo si no da cero) y si el día está cerrado.', 'Tocá un día para ver los billetes; «Descargar Excel» baja el período en una hoja.'], { quien: 'Quienes ya ven las cajas de Cobros.', datos: 'Los cierres guardados en Cierre de caja y el saldo del sistema de cada día; pesos y dólares no se suman.' }),
      'MAS TIN (incluye promo) y SERCOB': T('Orden de pago de MAS TIN, con la cuenta promo (COT de POLIOCHO) adentro, y lo que SERCOB trae de las COT. Cada cobro dice si está en el diario.', 'Seguir las cuentas de terceros.', ['Elegí MAS TIN o SERCOB.', 'Tocá «Incluye la cuenta promo» para ver su saldo.', 'La columna «Diario» dice en qué fila del diario está cada cobro (y con qué recibo) o si falta.']),
      'Diferencia de cambio': T('Notas de débito o crédito por diferencia de cambio (perdona hasta USD 3).', 'Ajustar lo cobrado en pesos contra facturas en dólares.', ['Revisá la propuesta y copiala para Contabilium.']),
      Resumen: T('Cobros del mes por empresa y forma de pago.', 'Ver el mes de un vistazo.', ['Elegí el mes.']),
      'Conciliación': T('Cruce del extracto del banco con los cobros.', 'Encontrar lo que falta cargar.', ['Subí el extracto (Excel o CSV).', 'Revisá las filas sin pareja.']),
      Cuentas: T('Las cuentas bancarias de cada empresa, con su Nº de banco en Contabilium.', 'Saber a qué empresa va cada transferencia y poder emitir el recibo (sin el Nº de banco no se emite).', ['Editá o sumá una cuenta.', '«Número de banco en Contabilium» → «Buscar los números»: la app lo averigua con el DIARIO y los recibos ya hechos; revisá y tocá «Usar este número».']),
      Pagos: T('Todos los pagos confirmados.', 'Buscar un pago y, si hace falta, volverlo a revisar.', ['Buscá por cliente o importe.']),
      Entrenamiento: T('Correcciones de lectura y reglas que aprende el lector.', 'Que el lector se equivoque menos.', ['Revisá las correcciones y lo que escribe el equipo.']),
      'Diagnóstico': T('Contabilium en vivo para un cliente.', 'Ver qué tiene Contabilium cuando algo no cierra.', ['Buscá el cliente.']),
    },
  },
  facturacion: {
    name: 'Facturación', guide: 'facturacion',
    que: 'Comprobantes, saldos y controles de Contabilium.',
    para: 'Saber quién debe, controlar errores de facturación y responder dudas de administración.',
    como: ['Elegí la pestaña.', 'Filtrá por empresa, período, moneda o punto de venta.', 'Usá «Copiar para Contabilium» para corregir allá.'],
    quien: OFICINA_ADMIN,
    datos: 'La copia de Contabilium (comprobantes y clientes) y los reportes que se suben. Nunca escribe en Contabilium.',
    tabs: {
      'Comprobantes (Contabilium)': T('Facturas y notas de crédito juntas, con filtros.', 'Encontrar cualquier comprobante.', ['Filtrá por empresa, tipo, punto de venta y período.']),
      Saldos: T('Cuánto debe cada cliente, en dólares, con el corte al 01/01/2026, BCRA y reclamos.', 'Cobrar con la cuenta clara.', ['Buscá por nombre o CUIT.', 'Tocá el cliente para ver el desglose.']),
      'Reporte de saldos': T('Compara el Excel de saldos de Contabilium con la app y dice por qué no coinciden.', 'Que los saldos cierren con Contabilium.', ['Bajá el reporte de Contabilium.', '«Subir reporte de Contabilium».', 'Revisá la causa de cada diferencia.']),
      Controles: T('Errores probables: tipo de cambio, importes que no cierran, punto de venta inesperado.', 'Corregir antes del cierre de mes.', ['Elegí el control.', '«Copiar para Contabilium» y corregilo allá.']),
      Preguntas: T('Dudas para administración con su respuesta.', 'Dejar por escrito cómo se resuelve cada caso.', ['Escribí la respuesta y tocá «Responder».']),
      'Respuestas de comerciales': T('Por qué no pagó cada cliente, según su comercial (aviso quincenal).', 'Que administración sepa qué pasa con cada deuda.', ['Revisá las respuestas.', 'Asigná comercial a los «sin comercial».']),
    },
  },
  compras: {
    name: 'Compras', guide: 'compras',
    que: 'Órdenes de compra (lo que pedimos), compras (lo que factura el proveedor, de las 4 empresas, con o sin stock), proveedores con su puntaje y qué comprar (también la importación).',
    para: 'Comprar bien: saber qué llega, cuánto tarda cada proveedor, si factura lo pedido y si nos conviene.',
    como: ['Pedí presupuesto, elegí proveedor y cargá la orden de compra; cuando el proveedor confirma, «El proveedor confirmó (Aceptado)».', 'Cuando llega la factura, en «Compras (comprobantes)» → «Subir comprobante de compra»: la IA la compara con la orden (también si está en pesos y la orden en dólares, con el tipo de cambio) y al confirmar suma stock.', 'Si es un gasto sin orden (nafta, comida…) la misma foto lo guarda en Gastos.', 'Para controlar lo que llegó, «Órdenes de compra» → «Recepción (provisoria)».'],
    quien: `${OFICINA_ADMIN} También a quien se le tilde (Diego).`,
    datos: 'Las órdenes que carga Compras, comprobantes leídos con IA, la memoria de códigos de cada proveedor y la lista de proveedores de Contabilium (solo lectura).',
    tabs: {
      'Órdenes de compra': T('Lo que pedimos nosotros a cada proveedor, con el estado igual que en Contabilium (Pendiente, Aceptado, Pagado, Conciliado) y aparte la llegada (en camino, recibida en parte, recibida). Filtros por empresa, local o importación y estado. Adentro está «Recepción (provisoria)»: lo que llegó, renglón por renglón, desde el celular.', 'Seguir lo que estamos por recibir y pagar, con los mismos estados que Contabilium.', ['«Nueva orden»: proveedor, empresa, moneda, productos y cantidades.', 'Cuando el proveedor confirma, abrí la orden y tocá «El proveedor confirmó (Aceptado)».', '«Recepción (provisoria)»: elegí la orden y cargá lo que llegó (+ / − o «Llegó todo»).', '«Practicar» crea una orden de prueba.']),
      'Compras (comprobantes)': T('Lo que nos factura el proveedor (factura, ticket, remito) de las 4 empresas: con stock (mercadería vinculada a su orden) o sin stock (gastos y servicios, que van a Gastos). Arriba, «Subir comprobante de compra»; abajo, «Traer todo de Contabilium» (y «Probar Contabilium» para ver qué rutas da por API).', 'Tener todas las facturas de compra en un lugar y que cada una quede vinculada a su orden.', ['«Subir comprobante de compra»: foto o PDF; la IA dice si es mercadería, gasto o servicio.', 'Si es mercadería, elegí la orden (la que nombra la factura aparece primero), revisá la comparación (cantidades, precios pasados a la moneda de la orden, códigos del proveedor) y tocá «Es este» donde haga falta.', 'Filtrá por empresa, con o sin stock, o por origen (app o Contabilium).']),
      Proveedores: T('Todos los proveedores (los de las órdenes y los de Contabilium de las 4 empresas, filtrables por empresa), con el puntaje (baja si tarda en confirmar o entregar, entrega incompleto o factura con diferencias), el ranking por cantidad de compras, «¿Nos conviene?», condiciones, sus códigos vinculados a nuestros SKU y la memoria. Adentro: «Comparar precios» (un SKU con todos sus proveedores y el último costo) y «Buscar nuevos» (mapa o Poli).', 'Elegir con quién trabajar, premiar a los que cumplen y comparar precios.', ['«Traer todo de Contabilium» trae los proveedores (y las órdenes y compras, si Contabilium las da) de las 4 empresas, por tandas; si lo cortás, al volver a tocarlo retoma lo que faltaba. Después se actualiza solo de noche.', 'En «Mostrar» elegí Todos, Solo proveedores, Solo prospectos o Descartados; filtrá por empresa, período o condiciones y abrí la ficha.', 'En la ficha, «Cómo le pagamos» propone la forma y el plazo de pago con los pagos cargados, las facturas leídas y Contabilium: «Confirmar» lo guarda, «Corregir» abre la ficha. Nada se cambia sin confirmar; «Editar ficha y condiciones» para mínimo, flete y lo demás.', '«Comparar precios» o «Buscar nuevos» arriba.']),
      'Qué comprar': T('Qué pedir, cuánto y a quién (pronóstico con las ventas reales, Producción, kits, stock y lo ya pedido, con el plazo real de cada proveedor) y, en la parte «Importación», la lista de lo que queremos traer (antes la planilla de Juan), que se completa sola y se vincula a su orden.', 'Pedir a tiempo y sin sobrestock, lo local y lo importado en el mismo circuito.', ['Mirá «Se acaba antes de que llegue» primero.', '«Armar orden de compra borrador» la deja en Órdenes de compra.', 'En «Importación» escribí el SKU, el nombre o el link de Mercado Libre y tocá «Sumar».']),
    },
  },
  gastos: {
    name: 'Pagos', guide: 'gastos',
    que: 'Lo que sale: cada gasto de la empresa con su ticket o factura y los pagos a proveedores (órdenes de pago) con su caja, cheque y comprobante, que marcan «Pagado» las órdenes de compra.',
    para: 'Saber en qué se gasta de verdad (costo real contra crédito fiscal), calcular la ganancia neta y proyectar la caja.',
    como: ['«+ Cargar gasto» y subí la foto o PDF (la IA completa los datos).', 'Elegí el IVA y la caja; si es ticket o factura B/C destildá «El IVA es crédito fiscal» y cargá percepciones o impuesto interno.', 'Revisá y guardá. Un gasto mal cargado se anula, no se borra.'],
    quien: OFICINA_ADMIN,
    datos: 'Lo que carga el equipo con su comprobante.',
    tabs: {
      Gastos: T('La lista de gastos; los sin comprobante en rojo.', 'Cargar y revisar gastos.', ['Filtrá por categoría, empresa o mes.']),
      'Pagos a proveedores': T('El pago a un proveedor (orden de pago): caja de la que sale, forma (transferencia, cheque o e-cheq propio en su fecha de cobro), retenciones, comprobante adjunto y las órdenes de compra que cancela, que quedan «Pagado».', 'Que el pago viva en un solo lugar y la orden de compra sepa si está paga.', ['Elegí el proveedor y las órdenes que pagás.', 'Elegí la caja y la forma de pago; adjuntá el comprobante (también arrastrándolo).', 'Guardá: la orden queda «Pagado» en Compras.']),
      Tablero: T('Gastos por categoría, empresa y depósito en USD sin IVA contra el mes anterior.', 'Ver dónde subió el gasto.', ['Elegí el mes.']),
      'Categorías': T('Las categorías de gasto.', 'Ordenar cómo se clasifica.', ['Editá o sumá una categoría.'], { quien: 'Oculto de fábrica: los administradores y a quien se lo tilde.' }),
    },
  },
  mastin: {
    name: 'MAS TIN', guide: 'mastin',
    que: 'Los sistemas de Poliocho que despacha MAS TIN: el pedido del comercial, la factura 0003, el remito de cada pedido con su día de salida, la LP semanal y un calendario con todo. Arriba, el dólar divisa BNA de hoy (el de las LP) y, chico, el billete.',
    para: 'Que el pedido no vaya por el grupo, que la venta quede a nombre de quien la hizo (Juan, David o Felipe), que MAS TIN nos diga cuándo sale y que el remito y la LP salgan sin copiar la factura a mano.',
    como: ['El comercial carga el pedido en «Pedidos»: sistemas (poliol + iso) o tambores sueltos, descuento, destino, expreso y mail (salen solos del cliente). 770 IR (rápida) y 770 IM (media) son productos distintos.', 'Nicolás factura en Contabilium con el punto de venta 0003: en unos minutos la app une la factura al pedido sola («Facturado automáticamente») y avisa si algo no coincide.', 'En «Remitos y MAS TIN» se arma un remito por pedido y se imprime sobre el talonario; Abigail marca desde su link cuándo sale.', 'Una vez por semana, en «Liquidación (LP)», se arma la cuenta de venta y líquido producto con el control OK/DIF contra la factura.'],
    quien: `Gerencia y Administrativo (al resto se lo tildan en «Qué ve»). ${ADMINS}`,
    datos: 'Los pedidos que cargan los comerciales, las facturas 0003 de Contabilium (copia de cada pocos minutos), los datos de los talonarios impresos y lo que marca Abigail en su link. Nada se escribe en Contabilium.',
    tabs: {
      Pedidos: T('Los pedidos de sistemas: para facturar, devueltos para editar, facturados (con la factura unida sola) y cancelados.', 'Que Nicolás facture con todo armado y nadie pregunte el expreso ni el mail.', ['«Nuevo pedido»: elegí quién vendió y el cliente. Tocá un sistema sugerido y ajustá los tambores con − y +; elegí bien 770 IR (rápida) o 770 IM (media).', 'Expreso: arriba están los que usó el cliente; tocá uno y ves su ficha (teléfono, horario, sucursales). El mail sale de Clientes. Los dos quedan en la memoria del cliente. Si sabés para cuándo lo necesita, ponelo (aparece en el Calendario).', 'Para cambiar un pedido que ya mandaste: «Pedirle a Nicolás que lo devuelva»; cuando lo devuelve, «Editar y reenviar».', 'Los administradores cambian los productos (kilos por tambor, poliol o iso, rendición a MAS TIN) en «Productos de MAS TIN».']),
      'Facturas 0003': T('Las facturas del punto de venta 0003 de los últimos 45 días con quién hizo la venta.', 'Que Contabilium no las deje todas a nombre de administración: así cada venta cuenta en Ventas y comisiones del comercial.', ['Por defecto se ven las que no tienen vendedor.', 'Elegí «¿Quién la vendió?»: Juan, David o Felipe.', 'Las que salen de un pedido de la app se asignan solas.']),
      'Remitos y MAS TIN': T('El remito de cada pedido (el que acompaña el despacho) y cuándo sale cada uno.', 'Que el remito no se copie a mano de la factura y que MAS TIN nos diga el estado y el día de salida sin entrar a la app.', ['En «Armar remito» aparece cada pedido sin remito (y las facturas 0003 que no salieron de un pedido). Tocá «Armar remito»: el número sigue solo y, si ya está la factura, los kilos y el VPS salen de ella.', 'El PDF sale igual al remito real (logo, CAI, código de barras y pie de la imprenta), con una hoja ORIGINAL y otra DUPLICADO. «Solo los datos» queda por si vuelve un talonario impreso.', '«Guardar remito y descargar PDF»: le aparece a Abigail, que marca Pendiente / En preparación / Sale el día / Salió desde su link. Con «Mandarlo también por mail a MAS TIN» sale desde info@ con el PDF completo («Mandarme una prueba» te llega solo a vos).', '«Talonarios y CAI»: CAI, vencimiento, números y último usado (si falta poco para que se termine o venza, avisa arriba) y «A quién se le manda»: los mails de MAS TIN para el remito y la LP (los cambia un administrador). «Remitos hechos»: del más reciente al más viejo, con filtros de estado, mes y cliente o número. Si uno se hizo mal, «Anular remito» con el motivo: el PDF queda con «ANULADO» en grande, el número queda usado (no se vuelve a usar), el pedido o la factura vuelve a «sin remito» y Abigail lo ve anulado. Si se había mandado por mail, se puede mandar el aviso. Un número que se anuló en papel se registra con «Anular un remito hecho a mano».'], { quien: 'Los mismos del módulo (talonarios y link de Abigail: solo administradores).', datos: 'Los pedidos, las facturas 0003, los talonarios cargados y lo que marca Abigail en su link (sin usuario ni acceso a la app).' }),
      'Liquidación (LP)': T('La cuenta de venta y líquido producto que se le rinde a MAS TIN, con el control OK/DIF contra cada factura como la planilla.', 'Que Nicolás no copie la factura a la planilla una vez por semana y que se vea al instante si el precio de rendición o el dólar no coinciden.', ['Tildá las facturas 0003 que todavía no están en una LP (de 1 a 5 clientes) y tocá «Armar LP».', 'El T.C. de cada factura es el dólar DIVISA vendedor del Banco Nación del día de la factura (al que le pagamos a MAS TIN), no el billete de Contabilium (al que vendemos); abajo dice de dónde salió («Divisa BNA del 03/12») y, si ese día no está guardado, usa el anterior y lo avisa. Se puede escribir a mano.', 'Revisá el control: OK o DIF por producto (descripción, cantidad, precio, importe, P.U. Liq., neto y T.C. contra el dólar divisa del día). El P.U. Liq. y el dólar se pueden corregir ahí mismo.', '«Guardar LP y descargar PDF» (sobre el talonario o hoja completa). Con «Mandarla también por mail a MAS TIN» sale desde info@ con la hoja completa. Nicolás puede hacer lo mismo desde su link. Si se guarda con DIF, queda marcada y administración lo ve en «Qué atender hoy».']),
      Calendario: T('Arriba el seguimiento (atrasado, para hacer hoy y próximos 7 días) y abajo un mes con lo que pasó y lo que viene: pedidos, para cuándo los necesitan, facturas 0003, remitos, LP y despachos.', 'Ver de un vistazo qué sale cada día y qué falta.', ['Atrasado: pedidos sin facturar hace más de 2 días, remitos sin fecha de salida hace más de 3, salidas que pasaron sin «Salió», lo que el cliente necesitaba y no salió, y facturas sin LP hace más de una semana.', 'Tocá un día para ver la lista.', 'Usá los botones de arriba para mostrar u ocultar cada tipo.', '‹ y › cambian de mes; «Hoy» vuelve.']),
    },
  },
  produccion: {
    name: 'Producción', guide: 'produccion',
    que: 'Carrozados de Imperpur y aplicación de espuma en un tablero por etapas, con tope de trabajos en curso.',
    para: 'Que cada trabajo salga en la fecha prometida: no arrancar sin kit completo, ver qué se atrasa y por qué.',
    como: ['En el Tablero tocá «Nuevo trabajo» y cargalo mirando antes la fecha realista.', 'Tocá la tarjeta del trabajo: tildá el kit, «Arrancar producción» y «Pasar a…» la siguiente etapa.', 'Si se pasa del tiempo estándar, anotá el motivo de la demora.', '«Mensaje para el cliente» arma el aviso con el estado y la fecha (se copia, no se envía).'],
    quien: `Gerencia (al resto se lo tildan en «Qué ve»). ${ADMINS}`,
    datos: 'Los trabajos y movimientos que carga el taller; costos por SKU de Stock/Compras y el dólar BNA. Sin la tabla funciona en modo prueba con trabajos de ejemplo.',
    tabs: {
      Calendario: T('Los mismos trabajos en un calendario (mes, semana o lista): desde que recibe la camioneta o arranca la aplicación hasta que termina, en verde, ámbar o rojo según la fecha. Ezequiel los carga desde Mostrador → Turnos.', 'Ver qué entra y qué sale cada día y qué se atrasa, con los turnos que da el vendedor.', ['Tocá un día para ver sus trabajos.', '«Cambiar fechas» corre el turno (queda en el historial).', '«Ver en el tablero» abre el trabajo para arrancarlo o pasarlo de etapa.']),
      Tablero: T('Los trabajos en curso por etapa (Recepción → Medición → Corte → … → Entrega), con la fecha prometida en verde, ámbar o rojo y los días en la etapa. Arriba, «Nuevo trabajo» abre el alta de un carrozado o una aplicación de espuma (m², planchas, receta, costo por m², horas, margen y fecha realista).', 'Ver de un vistazo qué está trabado y qué se atrasa, y cargar trabajos nuevos desde el mismo lugar.', ['«Nuevo trabajo»: elegí el tipo y el vehículo o las medidas, revisá la receta y la fecha realista y tocá «Cargar trabajo» (vuelve al tablero).', 'Tocá una tarjeta para ver el detalle.', 'Tildá el kit completo y «Arrancar producción» (respeta el tope).', '«Pasar a…» la siguiente etapa; si se pasó del tiempo, elegí el motivo.']),
      Plan: T('La fecha realista de cada trabajo con la carga de hoy, la sugerida con colchón y a quién atrasa un urgente.', 'Prometer fechas que se cumplen y decidir urgentes con datos.', ['Mirá la fila del trabajo.', 'Simulá un urgente para ver a quién atrasa; lo aprueba Gerencia.']),
      'Políticas y ajustes': T('«Si pasa X, hacemos Y», tiempos por etapa y tamaño, tope de trabajos en curso, receta, vehículos y los precios de los presupuestos de obra (lista de carrozados por vehículo y largo, puertas (en congelado, la puerta hermética), espuma por m² o m³ y grupo electrógeno).', 'Que las reglas del taller estén escritas y la app calcule con ellas.', ['Editá la política o el tiempo.', '«Guardar cambios» (solo administradores o Gerencia).']),
      'Números': T('% de trabajos a tiempo, días de entrada a salida, días por etapa y Pareto de motivos de demora.', 'Saber dónde se pierde tiempo y qué atacar primero.', ['Elegí el período.', 'Mirá el motivo de demora más repetido.']),
    },
  },
  pdf: {
    name: 'Editor de PDF', guide: 'pdf',
    que: 'Un editor de PDF como Nitro, que corre en el navegador.',
    para: 'Unir, ordenar, firmar, tapar o completar PDF sin subirlos a ningún lado.',
    como: ['Abrí uno o varios PDF o fotos.', 'Usá la cinta de arriba (Editar, Firmar, Páginas, Convertir).', 'Para cambiar un texto: Editar → «Seleccionar texto», tocá la palabra (abajo y a la derecha ves su fuente y tamaño), escribí el nuevo y «Reemplazar»: sale en el mismo renglón, con la misma letra o la más parecida.', 'Guardá como PDF, PNG o JPG.'],
    quien: 'Toda la oficina (Expedición no).',
    datos: 'Tus archivos, solo en tu equipo.',
  },
  rrhh: {
    name: 'RRHH', guide: 'rrhh',
    que: 'Legajos, organigrama, vacaciones, licencias, ropa de trabajo y fichero.',
    para: 'Tener el orden del personal en un lugar y calcular vacaciones según la ley y el convenio.',
    como: ['Tocá una persona para abrir su legajo.', 'En Vacaciones cargá el pedido y RRHH lo aprueba.', 'En Indumentaria registrá la entrega con firma.'],
    quien: 'Solo Felipe y los lectores de RRHH (Karen y Diego); lo decide la base.',
    datos: 'Lo que carga RRHH; el Fichero sale de la planilla del reloj.',
    tabs: {
      Personas: T('Un legajo por persona: puesto, sector, ingreso, convenio, talles y estado.', 'Tener los datos de cada uno al día.', ['Abrí el legajo y editá.', '«Dar de baja» o «Reincorporar» arriba.']),
      Organigrama: T('Quién reporta a quién, armado desde «reporta a».', 'Ver la estructura de la empresa.', ['Arrastrá para cambiar.', 'Descargalo como imagen o PDF.']),
      Vacaciones: T('Saldo, pedidos y calendario de vacaciones (LCT y CCT 797/22).', 'Que nadie se pise y se tomen a tiempo.', ['«Cargar pedido».', 'RRHH aprueba o rechaza.']),
      Licencias: T('Licencias con los días que sugiere la LCT.', 'Registrarlas y verlas en el calendario.', ['Elegí el tipo y las fechas.']),
      Indumentaria: T('Ropa de trabajo: entregas con firma, pedido al proveedor y próxima entrega.', 'Saber qué se entregó y qué pedir.', ['Registrá la entrega y la constancia.']),
      'Sueldos y horas': T('Sueldos estimados según la escala del CCT 797/22 por categoría (remunerativo y no remunerativo), las paritarias, las cargas del empleador y la antigüedad; costo empresa por persona y total por empresa.', 'Saber cuánto cuesta la nómina y que Tesorería proyecte los sueldos sin ver el de cada persona.', ['Abajo cargá la escala, las paritarias (desde qué mes rigen) y las cargas.', 'Tocá el nombre de cada persona para elegir su categoría (o lo que cobra si está fuera de convenio) y anotar su último recibo.', 'Arriba ves el próximo pago (primer día hábil del mes) y el total por empresa; horas extras y recibos vienen después.'], { datos: 'Lo que carga RRHH (escala, paritarias, categoría y último recibo de cada uno) y los legajos. A Tesorería solo le llega el total por empresa y el aguinaldo.' }),
      Fichero: T('Entradas y salidas del reloj: hoy, calendario del mes y horarios.', 'Controlar llegadas tarde, almuerzos y horas extra.', ['Elegí Hoy o el mes.'], { quien: 'Oculto de fábrica: Felipe y a quien se lo tilde (Diego).' }),
    },
  },
  academy: {
    name: 'Academia', guide: 'academia',
    que: 'Para estudiar productos, aprender a vender y practicar.',
    para: 'Que todo el equipo sepa de producto y responda bien.',
    como: ['Elegí la pestaña.', 'Para una duda concreta, «Preguntale a Poli».', 'Para entrenar, Práctica → Practicar con un cliente.'],
    quien: `${VENTAS_PERFILES} También Jefe de depósito.`,
    datos: 'Guías de producto, fichas técnicas validadas, lo que respondemos en Mercado Libre y lo que carga el equipo.',
    tabs: {
      Productos: T('Guías de producto por familia.', 'Aprender rendimientos, tiempos y usos.', ['Elegí la familia y el producto.']),
      'Cómo vender': T('Método E-C-E-R-A, objeciones y perfiles de cliente.', 'Vender con un método.', ['Leé cada parte y practicá.']),
      Competencia: T('Fichas de competidores por familia (venta directa).', 'Saber contra quién competimos y qué no recomendar.', ['Elegí la familia.']),
      Equipo: T('Cada vendedor se describe a sí mismo.', 'Conocernos y saber a quién derivar.', ['Completá tu ficha.']),
      'Práctica': T('Ensayo con la IA haciendo de cliente, con nota de 1 a 10.', 'Practicar objeciones sin riesgo.', ['Elegí tipo de cliente, objeción y producto.', 'Respondé y «Pedir evaluación».']),
      'Mercado Libre': T('Escuela propia de Mercado Libre: 8 lecciones de 5 minutos (auditoría de la cuenta, embudo de visitas a ventas, calidad y clips, catálogo, rentabilidad por publicación, preguntas y reputación, Full/Flex/colecta y publicidad con TACoS).', 'Que todo el equipo entienda cómo se gana plata en Mercado Libre sin pagar consultoras, practicando sobre nuestras publicaciones.', ['Abrí una lección y leé qué es y por qué importa en plata.', 'Tocá el botón para ver la pantalla real de la app.', 'Hacé la práctica, marcá «La hice» y respondé las 3 preguntas (hacen falta 2 bien).'], { datos: 'Textos propios; lo que es regla de Mercado Libre lleva el link oficial para verificar. Tu progreso se guarda en tu espacio de trabajo.' }),
      'Métricas del negocio': T('Glosario de las métricas de cada área (qué es, cómo se calcula, valor de hoy, dónde verla y qué hacer si baja) y el público objetivo de cada línea de negocio.', 'Que todos decidan y propongan con números: qué métrica mueve, cuánto da hoy y a qué público apunta.', ['Elegí el área arriba.', 'Mirá el valor de hoy y «Si baja».', 'Abajo, quién nos compra en cada línea.'], { datos: 'Foto diaria calculada en el servidor con Contabilium, Mercado Libre, Shopify, Compras, Entregas y Producción (RRHH solo definiciones).' }),
      'Manual del experto': T('Lo que sabe un profesional de primer nivel de cada área (dirección, ventas, química, cobranzas, cobros, impuestos, tesorería, compras, stock, entregas, producción, MAS TIN, canales online, marketing, RRHH, sistemas, innovación y coach), con las reglas propias de Poliplast, las cuentas, qué número mirar, los errores comunes y qué leer para profundizar.', 'Que todos (personas, Poli y la Mesa de agentes) piensen y decidan con criterio de experto y con las mismas reglas.', ['Elegí el área arriba.', 'Leé «Lo que sabe un experto» y «Reglas de Poliplast».', 'Usá «Preguntas antes de decidir» antes de cerrar algo importante.'], { datos: 'Escrito en la app (src/area-expertise.mjs); es el mismo texto que reciben Poli y la Mesa de agentes. Lo fiscal y legal se confirma con el contador o el abogado.' }),
      'Fichas técnicas': T('Fichas técnicas y documentos de producto (antes «Base técnica»).', 'Tener la información oficial a mano.', ['Buscá la ficha.', 'Subí fichas nuevas desde «Subir fichas y documentos».']),
    },
  },
  profile: {
    name: 'Perfil', guide: 'perfil',
    que: 'Tus datos, tu contraseña y «Mi menú» (qué pantallas y pestañas ves).',
    para: 'Tener tu cuenta en orden y un menú con solo lo que usás.',
    como: ['Revisá tus datos.', 'Cambiá la contraseña (mínimo 8 caracteres).', 'En «Mi menú» → «Personalizar menú» ocultá lo que no usás (es solo tu vista; «Mostrar todo» lo vuelve a poner).'],
    quien: 'Todos.',
    datos: 'Tu cuenta.',
  },
  settings: {
    name: 'Datos y conexiones', guide: 'datos',
    que: 'Respaldo de lo tuyo y, para administradores, las conexiones con otros sistemas.',
    para: 'Bajar un respaldo y, si sos administrador, ver que todo se actualice bien.',
    como: ['Elegí la sección arriba.', 'En Respaldo, descargá tu copia.', 'En Conexiones mirá si algo está atrasado o con error.'],
    quien: 'Todos menos Expedición (Respaldo y WhatsApp); el resto solo administradores.',
    datos: 'Tu espacio de trabajo y el estado de cada conexión (Mercado Libre, Contabilium, Shopify, WhatsApp, Gmail, asistente).',
    tabs: {
      Respaldo: T('Descarga de todo tu espacio en un archivo.', 'Tener copia de lo tuyo.', ['«Descargar respaldo».']),
      WhatsApp: T('Las líneas de WhatsApp, diagnóstico y respuesta automática.', 'Ver si cada línea recibe mensajes.', ['Mirá el diagnóstico de la línea.']),
      'Equipo y cuentas': T('Cuentas del equipo, perfiles y qué ve cada persona.', 'Dar o quitar acceso.', ['Elegí el perfil de la persona.', '«Qué ve» para tildar módulos y pestañas.']),
      Conexiones: T('Estado de cada actualización automática y de los datos, avisos por mail y pausa.', 'Saber si algo dejó de actualizarse.', ['Mirá las que están atrasadas o con error.']),
      'Mercado Libre': T('Cuentas conectadas y actualizaciones de Mercado Libre.', 'Conectar cuentas y forzar una actualización.', ['«Actualizar todo».']),
      Contabilium: T('Conexión con Contabilium, comprobantes, fichas y saldos.', 'Traer datos y probar la conexión.', ['«Traer comprobantes» o «Actualizar saldos ahora».']),
      Asistente: T('Entrenamiento de Poli: respuestas sugeridas, evaluación y entrenamiento intensivo.', 'Que Poli responda mejor.', ['Aprobá respuestas o corré una evaluación.']),
      'Errores y pruebas': T('Errores registrados y pruebas de la app.', 'Ver si algo falló.', ['Revisá el último error.']),
    },
  },
  team: {
    name: 'Equipo y cuentas', guide: 'equipo',
    que: 'Cuentas del equipo, perfiles y qué ve cada persona.',
    para: 'Dar de alta, cambiar el perfil o quitar acceso a módulos y pestañas.',
    como: ['Elegí la persona.', 'Cambiá su perfil.', '«Qué ve» para tildar o destildar módulos y pestañas.'],
    quien: 'Solo administradores.',
    datos: 'Las cuentas de la app, sus perfiles y los permisos guardados.',
  },
  avisos: {
    name: 'Avisos del equipo', guide: 'avisos',
    que: 'Lo que el equipo avisa con «Algo no anda» (⚠ de la barra de arriba).',
    para: 'Enterarse de errores e ideas y resolverlos.',
    como: ['Revisá cada aviso con su pantalla y gravedad.', 'Marcalo resuelto.'],
    quien: 'Solo administradores.',
    datos: 'Los avisos que manda el equipo desde la app.',
  },
  plan: {
    name: 'Cómo queda la app', guide: 'plan',
    que: 'Vista previa del menú según el perfil.',
    para: 'Ver qué le aparece a cada perfil antes de cambiar permisos.',
    como: ['Elegí el perfil.', 'Recorré el menú que vería esa persona.'],
    quien: 'Solo administradores.',
    datos: 'Los perfiles y permisos de la app.',
  },
};

import { helpModuleFor } from './screen-help-alias.mjs';
export { helpModuleFor };

const norm = (text = '') => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Rótulos que se ven en pantalla y no son la clave (la clave es el rótulo de «Qué ve»).
const SCREEN_LABELS = {
  sales: Object.fromEntries(SALES_TABS.filter((tab) => tab.que && tab.que !== tab.label).map((tab) => [tab.label, tab.que])),
  mercadolibre: { ...Object.fromEntries(ML_TABS.filter((tab) => tab.que && tab.que !== tab.label).map((tab) => [tab.label, tab.que])), SKU: 'Publicaciones (todas, lo que preguntan, Full y SKU)' },
  stock: Object.fromEntries(STOCK_TABS.filter((tab) => tab.que && tab.que !== tab.label).map((tab) => [tab.label, tab.que])),
  radar: { 'Mercado Libre': 'Canal Mercado Libre', Shopify: 'Canal Shopify', 'Venta directa': 'Canal venta directa' },
  tasks: { Rutina: 'Rutina / Cierre del día', 'Cierre del día': 'Rutina / Cierre del día' },
  gerencia: { Stock: 'Compras y stock' },
};

/** La pestaña de un módulo a partir del texto de un botón de pestaña (puede traer números: «Pendientes 3»). */
export function tabKeyFor(module, text = '') {
  const tabs = SCREEN_HELP[module]?.tabs;
  if (!tabs) return null;
  const said = norm(text);
  if (!said) return null;
  const candidates = [...Object.keys(tabs).map((key) => [key, key]), ...Object.entries(SCREEN_LABELS[module] || {})];
  let best = null;
  for (const [label, key] of candidates) {
    const want = norm(label);
    if (said === want || said.startsWith(`${want} `)) {
      if (!best || want.length > best[1]) best = [key, want.length];
    }
  }
  return best ? best[0] : null;
}

/** Explicación de una pantalla (y de su pestaña, si se sabe). Las pestañas heredan «quien» y «datos». */
export function screenHelp(view, tabKey = null) {
  const module = helpModuleFor(view);
  const entry = SCREEN_HELP[module];
  if (!entry) return null;
  const tab = tabKey && entry.tabs?.[tabKey] ? { name: tabKey, ...entry.tabs[tabKey], quien: entry.tabs[tabKey].quien || entry.quien, datos: entry.tabs[tabKey].datos || entry.datos } : null;
  return { module, ...entry, tab };
}

const line = (entry) => `${entry.que} Para qué: ${entry.para} Cómo: ${entry.como.join(' ')}`;

/** Ítems de ayuda para el buscador de Poli: uno por pestaña (los módulos ya están en crm-guide.mjs). */
export function screenHelpItems() {
  return Object.entries(SCREEN_HELP).flatMap(([module, entry]) => Object.entries(entry.tabs || {}).map(([key, tab]) => ({
    type: 'ayuda', id: `pestana-${module}-${norm(key).replace(/ /g, '-')}`,
    title: `${entry.name} → ${key}`, subtitle: `Menú → ${entry.name} → pestaña ${key}`,
    text: `${entry.name} ${key} ${line(tab)} Quién lo ve: ${tab.quien || entry.quien} Datos: ${tab.datos || entry.datos}`,
    snippet: `${line(tab)} Quién lo ve: ${tab.quien || entry.quien}`,
  })));
}

// Qué módulos le tocan a cada área de la mesa chica (para que sepan explicar «cómo se usa» lo suyo).
export const AREA_MODULES = {
  lider: ['gerencia', 'radar', 'tasks'],
  ventas: ['sales', 'clients', 'quoter', 'prospecting', 'radar', 'mostrador'],
  cobranzas: ['recibos', 'facturacion', 'sales'],
  compras: ['compras', 'stock'],
  tesorero: ['recibos', 'facturacion', 'gastos', 'gerencia'],
  marketing: ['mercadolibre', 'shopify', 'productos', 'radar'],
  rrhh: ['rrhh'],
  produccion: ['produccion', 'stock', 'conteo', 'dosificado', 'etiquetas', 'entregas', 'expresos'],
  sistemas: Object.keys(SCREEN_HELP),
  ideas: ['radar', 'tasks'],
  coach: ['tasks', 'academy'],
};

/** Guía compacta del sistema para un área de la mesa chica (solo sus módulos; pestañas en una línea). */
export function systemGuideForArea(area, limit = 1800) {
  const ids = AREA_MODULES[area] || [];
  const text = ids.filter((id) => SCREEN_HELP[id]).map((id) => {
    const entry = SCREEN_HELP[id];
    const tabs = Object.entries(entry.tabs || {}).map(([key, tab]) => `${key}: ${tab.que}`).join(' · ');
    return `- ${entry.name}: ${entry.que} Quién: ${entry.quien}${tabs && area !== 'sistemas' ? ` Pestañas: ${tabs}` : ''}`;
  }).join('\n');
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

// Sección de la guía del equipo (public/guia/index.html) para cada módulo.
const GUIA_ANCHORS = {
  dashboard: 'inicio', recibos: 'cobros', tasks: 'tareas', sales: 'ventas', quoter: 'cotizador', prospecting: 'prospeccion',
  clients: 'empresas', map: 'mapa', academy: 'academia', conteo: 'stock', dosificado: 'stock', tambores: 'stock', expresos: 'entregas', deposito3d: 'stock',
  profile: 'perfil', settings: 'perfil', team: 'perfil', avisos: 'perfil', plan: 'perfil', inbox: 'inicio', conversations: 'inicio',
};
export const guiaAnchorFor = (module = '') => GUIA_ANCHORS[module] || module;
