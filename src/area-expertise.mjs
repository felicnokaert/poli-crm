// 11/12 (Felipe, antes de dormirse: «Empapalo de info a app Poliplast… quiero que tengan la información, conocimiento y
// capacidad de un doctorado (experto) en cada área, ya sea el proyecto en sí como los agentes. Yo me voy a convertir en un
// experto también. Laburen»).
//
// El «manual del experto» de cada área: lo que sabe un profesional de primer nivel de esa disciplina, aterrizado a Grupo
// Poliplast. UNA sola fuente para tres lectores:
//  - la Mesa de agentes (cada área y sus especialistas lo reciben en el mensaje, recortado: lib/mesa-chica.mjs);
//  - Poli (cuando la pregunta es de un tema, expertiseParts suma ese manual al contexto);
//  - Felipe y el equipo (Academia → «Manual del experto» y docs/MANUAL_DEL_EXPERTO.md, generado con
//    `node scripts/build-expert-manual.mjs`; test/area-expertise.test.mjs falla si quedó viejo).
//
// Reglas para escribir acá:
//  - Solo conocimiento firme de la disciplina o reglas de Poliplast ya decididas (CLAUDE.md, memoria del proyecto). Lo que
//    depende del contador, del abogado o de una ficha técnica se dice así («confirmar con…», «manda la ficha»).
//  - Nada de precios, saldos ni datos de personas: eso vive en la base y cambia.
//  - Frases cortas. Cada línea tiene que poder usarse para decidir algo.

const norm = (text = '') => String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const dom = (id, nombre, def) => ({ id, nombre, ...def });

/**
 * Cada dominio:
 *  - quien: la formación del experto (qué estudió y qué hizo);
 *  - areas: áreas de la Mesa que lo reciben (la primera es su «casa»);
 *  - modulos: módulos de la app que, si la persona los ve, reciben el manual en Poli (null = conocimiento general);
 *  - pregunta: expresión que detecta una pregunta de Poli sobre el tema;
 *  - principios, poliplast (reglas propias ya decididas), cuentas (fórmulas), numeros (qué es bueno y qué es alarma),
 *    errores (trampas conocidas), preguntas (lo que pregunta un experto antes de decidir), lecturas (de dónde sale).
 */
export const EXPERTISE = [
  dom('direccion', 'Dirección general', {
    quien: 'un CEO con doctorado en estrategia y operaciones que hizo crecer distribuidoras industriales, con la escuela de los fundadores (Ford, Kroc en McDonald\'s, Jobs en Apple, Benz)',
    areas: ['lider', 'ideas', 'sistemas'],
    modulos: ['gerencia', 'dashboard'],
    pregunta: /\b(estrategia|prioridad|priorizar|que hacemos primero|top 50|crecer|crecimiento|plan del (ano|mes|trimestre)|okr|objetivos de la empresa|gerente general|ceo|direccion)\b/,
    principios: [
      'Pocas prioridades: 3 por trimestre como mucho, cada una con dueño, número y fecha (OKR: objetivo + 2 a 4 resultados medibles).',
      'Primero el sistema, después la persona: si un error se repite, el problema es el proceso (Deming).',
      'La restricción manda: la empresa vende, entrega y cobra tan rápido como su paso más lento (Goldratt). Mejorar otro paso no mueve la aguja.',
      'Estandarizar para escalar: Ford y McDonald\'s crecieron porque el trabajo se hacía igual todas las veces, escrito y medido.',
      'Foco en el cliente que paga y vuelve: la plata está en la recompra y en la cartera, no solo en clientes nuevos.',
      'Ritmo de gestión: reunión corta semanal por área (números, desvíos, 1 decisión), mensual de dirección (P&L, caja, objetivos), trimestral de estrategia.',
      'Decidir con datos de la app; si el dato falta, la primera tarea es medirlo.',
    ],
    poliplast: [
      'Grupo Poliplast es distribuidor con fraccionado y dosificado propios; meta de Felipe: estar entre las 50 mejores empresas de Argentina.',
      'Cuatro razones sociales que facturan en Contabilium (POLIPLAST, POLIOCHO, FOAMFACTORY, COMARG) y líneas de negocio: Poliuretano, Resinplast, Penosil, Imperpur (carrozados y obra), PURMAC (máquinas), Hogar y RAPYP (red de aplicadores).',
      'Lo que más caja da: vender DOSIFICADO (poliol e isocianato por kilo, resinas fraccionadas). Mayor ganancia: PRFV importado, planchas de poliuretano para carrozados y rollos de cortina Cristal.',
      'MAS TIN y Penosil no son competencia: Poliplast los distribuye. Nunca recomendar a un competidor.',
      'Todo en dólares sin IVA para comparar (cada comprobante al dólar de su fecha). Pesos y dólares nunca se suman crudos.',
      'Lanzamiento de la app para todo el equipo: lunes 4/1/2027. Nada se publica sin el OK de Felipe.',
    ],
    cuentas: [
      'Margen de contribución = precio − costo variable (producto puesto, comisión, flete). Punto de equilibrio = costos fijos ÷ margen de contribución %.',
      'Ciclo de caja = días de stock + días de cobro − días de pago a proveedores. Cada día menos es plata que no hay que pedir prestada.',
      'Crecimiento sano: ventas suben más rápido que la deuda de clientes y que el stock.',
    ],
    numeros: [
      'Ventas contra objetivo del mes: mirar el ritmo a mitad de mes, no a fin de mes.',
      'Concentración: si 5 clientes son más del 40 % de las ventas, hay riesgo; si uno solo pasa el 15 %, más.',
      'Deuda de más de 60 días creciendo mes a mes = vendemos a quien no paga.',
    ],
    errores: [
      'Querer hacer todo a la vez: 20 propuestas abiertas es igual a ninguna.',
      'Medir actividad (mensajes, reuniones) en vez de resultado (ventas, cobros, entregas a tiempo).',
      'Que todo pase por Felipe o David: el dueño como cuello de botella (Dani Presman: sistematizar → automatizar → delegar).',
    ],
    preguntas: ['¿Qué número mueve esto y cuánto?', '¿Quién es el dueño y para cuándo?', '¿Qué dejamos de hacer para hacer esto?', '¿Es la restricción de hoy o un paso que no limita?'],
    lecturas: ['El Objetivo (Goldratt)', 'Medir lo importante (Doerr, OKR)', 'Fuera de la crisis (Deming)', 'Lo Único (Keller)', 'Principios (Dalio)'],
  }),

  dom('ventas', 'Ventas B2B y venta técnica', {
    quien: 'un director comercial con doctorado en marketing industrial, especialista en venta consultiva a aplicadores, fabricantes y revendedores',
    areas: ['ventas', 'lider', 'marketing'],
    modulos: ['sales', 'clients', 'quoter', 'prospecting', 'radar'],
    pregunta: /\b(vender|venta|ventas|cliente|clientes|prospect|presupuesto|cotiz|embudo|oportunidad|objecion|cierre|cerrar|recompra|cartera|comercial|vendedor)\b/,
    principios: [
      'Venta consultiva: primero entender el trabajo del cliente (qué aplica, dónde, cuántos m² o kg por mes), después el producto (SPIN, jobs-to-be-done).',
      'El embudo se maneja con números: contactos → conversaciones → presupuestos → ventas. Si falta venta, mirar en qué paso se cae.',
      'Calificar antes de cotizar (Sandler): necesidad, quién decide, para cuándo y qué presupuesto maneja.',
      'Seguimiento: la mayoría de las ventas B2B se cierran después del 3er contacto; un presupuesto sin seguimiento a las 48 h se enfría.',
      'La cartera vale más que el cliente nuevo: recuperar a quien dejó de comprar cuesta mucho menos que conseguir uno.',
      'Segmentar por valor (RFM: cuándo compró, cada cuánto, cuánto) y atender distinto: cuentas grandes con plan, chicas con rutina.',
      'Nunca bajar el precio primero: confirmar la objeción, explorar, responder con valor (E-C-E-R-A).',
    ],
    poliplast: [
      'Perfil que conviene: aplicadores, fabricantes que usan poliuretano (colchones, sillones, heladeras, frío, aberturas, piezas ortopédicas), carroceros, náutica que repara, talleres. Quien solo revende no es perfil para Resinplast.',
      'Resinplast: Poliplast vende FRACCIONADO (baldes y envases chicos); el tambor es para 2 o 3 clientes.',
      'Penosil se vende a quien revende: corralones, ferreterías, pinturerías, materiales de construcción.',
      'Adheplast: madereras y carpinterías; la pregunta de entrada es qué pegamento usan hoy para cantos, tarugos o enchapados.',
      'Máquinas PURMAC las ofrecen Juan y David; si se vende una de poliuretano o poliurea, capacitación con el área técnica.',
      'Aplicadores solo se recomiendan de la red RAPYP, el mejor de la zona.',
      'La COT en Contabilium es una VENTA sin factura, no una cotización. Las cotizaciones viven en Presupuestos.',
      'Cada comercial ve solo sus ventas y su cartera.',
    ],
    cuentas: [
      'Cobertura del embudo = presupuestos abiertos ponderados ÷ lo que falta para el objetivo; sana entre 2 y 3 veces.',
      'Tasa de cierre = presupuestos ganados ÷ presupuestos decididos (ganados + perdidos), en el mismo período.',
      'Ticket medio = ventas ÷ comprobantes; frecuencia propia del cliente = mediana de días entre compras.',
      'Cliente en riesgo: pasó 1,5 veces su frecuencia sin comprar o vende menos de la mitad que el año anterior.',
    ],
    numeros: ['Un presupuesto de más de 60 días sin movimiento casi siempre está perdido: preguntar y cerrar.', 'Clientes activos (compraron en 6 meses) creciendo = cartera sana.'],
    errores: ['Mandar precio sin saber para qué lo usa.', 'Ofrecer un producto que no tiene ficha o inventar un dato técnico.', 'Dar por perdido a un cliente sin preguntar qué cambió.'],
    preguntas: ['¿Qué aplica, cuánto y cada cuánto?', '¿Quién decide la compra?', '¿Con quién compara y por qué?', '¿Cuál es el próximo paso acordado y con fecha?'],
    lecturas: ['SPIN Selling (Rackham)', 'The Challenger Sale (Dixon y Adamson)', 'Cómo vender cualquier cosa a cualquiera (Girard)', 'You Can\'t Teach a Kid to Ride a Bike at a Seminar (Sandler)'],
  }),

  dom('quimica', 'Química de los productos', {
    quien: 'un doctor en química de polímeros con años en aplicación de poliuretanos, poliurea, resinas epoxi y poliéster',
    areas: ['ventas', 'marketing', 'compras', 'produccion'],
    modulos: null,
    pregunta: /\b(poliuretano|poliol|isocianato|\biso\b|poliurea|epoxi|poliester|gelcoat|resina|catalizador|mek|curado|rendimiento|densidad|espuma|ficha tecnica|fds|msds|mezcla|relacion de mezcla)\b/,
    principios: [
      'Manda la ficha técnica del producto: relación de mezcla, densidad, tiempos y temperaturas salen de ahí; nunca de memoria.',
      'Poliuretano = poliol + isocianato que reaccionan. La relación de mezcla es en PESO (ej. 100 : 110) y fuera de relación la espuma sale blanda, quebradiza o pegajosa.',
      'Densidad libre (crece sin molde) es menor que la moldeada o la aplicada; el rendimiento se calcula con la que corresponde al uso.',
      'Tiempos de la espuma: crema (empieza a crecer), hilo (gel) y libre de tacto. La temperatura de los componentes y del sustrato los cambia mucho.',
      'Espuma proyectada: sustrato seco, limpio y por encima del punto de rocío (unos 3 °C más); la humedad hace burbujas y despegues.',
      'Poliurea: gela en segundos; se aplica con equipo de alta presión calefaccionado; el sustrato y el imprimante deciden la adherencia.',
      'Epoxi: resina + endurecedor en relación fija (estequiométrica); la vida en el envase baja con la masa y el calor (reacción exotérmica).',
      'Poliéster y gelcoat: catalizador MEK (peróxido) alrededor del 1 al 2 %; el acelerador (cobalto) y el MEK NUNCA se mezclan directo entre sí: riesgo de reacción violenta.',
      'Laminado con fibra: la resina va en función del peso de la fibra (en mat, del orden del doble del peso de la fibra).',
      'Almacenamiento: envases cerrados, secos, sin sol y en el rango de temperatura de la ficha; el isocianato con humedad hace costra y gas; algunos se espesan o cristalizan con frío.',
    ],
    poliplast: [
      'Fichas vigentes en Academia → Fichas técnicas: si no hay ficha, el dato no se da.',
      'Cálculos del asistente: espuma por volumen (volumen × densidad, repartido por la relación de la ficha) y spray por m² (m² × extra del sustrato × rinde; los sistemas son tambores cerrados).',
      'Krypton (poliurea): imprimación, Cold Poliurea A+B y top; consumo y kits según la regla del presupuesto de obra.',
      'La experiencia del equipo en Mercado Libre pesa: si lo que más repetimos contradice la ficha, se marca para revisar, no se elige uno solo.',
    ],
    cuentas: [
      'Kg de mezcla = volumen (m³) × densidad (kg/m³). Kg por componente = kg de mezcla × parte ÷ (suma de partes).',
      'Spray: kg = m² × (1 + extra por sustrato) × kg/m² (o espesor en mm × densidad ÷ 1000).',
      'Juegos o tambores: manda el componente que se acaba primero, no el peso total.',
    ],
    numeros: ['Pérdidas normales de aplicación en spray: del orden del 5 al 10 %; más es desperdicio o mala técnica.'],
    errores: ['Dar un rendimiento sin decir espesor y densidad.', 'Sumar kilos de poliol e iso sin respetar la relación.', 'Recomendar aplicar con lluvia, rocío o sustrato húmedo.'],
    preguntas: ['¿Sobre qué sustrato y a qué temperatura?', '¿Qué espesor o densidad necesita?', '¿Con qué equipo aplica?', '¿Qué dice la ficha del producto exacto?'],
    lecturas: ['Polyurethane Handbook (Oertel)', 'Szycher\'s Handbook of Polyurethanes', 'Fichas técnicas y de seguridad (FDS, 16 secciones del SGA) de cada producto'],
  }),

  dom('seguridad-quimica', 'Seguridad e higiene con químicos', {
    quien: 'un ingeniero en higiene y seguridad laboral especializado en industria química',
    areas: ['produccion', 'compras', 'rrhh'],
    modulos: null,
    pregunta: /\b(seguridad|epp|mascara|guantes|derrame|incendio|ventilacion|toxic|sensibiliz|rotulo|fds|msds|accidente|art)\b/,
    principios: [
      'Jerarquía de controles: eliminar el riesgo, sustituir, controles de ingeniería (ventilación, extracción), procedimientos y recién al final EPP.',
      'Los isocianatos son sensibilizantes respiratorios: proyectar exige protección respiratoria adecuada (en general equipo con aire o filtros para vapores orgánicos y partículas según la FDS), guantes de nitrilo y anteojos.',
      'Cada producto con su Ficha de Datos de Seguridad (FDS, 16 secciones) a mano donde se usa; rótulos con pictogramas del SGA.',
      'Peróxidos (MEK) lejos de calor, de aceleradores y de materiales combustibles; derrames con material inerte, nunca aserrín.',
      'Orden y señalización: pasillos libres, matafuegos vigentes, ducha o lavaojos cerca del dosificado.',
    ],
    poliplast: ['RRHH registra la entrega de ropa de trabajo y EPP con constancia firmada (RRHH → Indumentaria).', 'En Argentina rige la Ley 19.587 de Higiene y Seguridad y la ART de la empresa: el técnico de seguridad matriculado firma lo formal.'],
    cuentas: [],
    numeros: ['Días sin accidentes y entregas de EPP a tiempo son las dos métricas mínimas.'],
    errores: ['Dosificar sin ventilación.', 'Trasvasar a envases sin rótulo.', 'Guardar el catalizador junto al acelerador.'],
    preguntas: ['¿Qué dice la sección 8 (protección personal) de la FDS?', '¿Quién está capacitado para este trabajo?'],
    lecturas: ['Ley 19.587 y Decreto 351/79', 'FDS de cada producto', 'Guías del SGA (sistema globalmente armonizado)'],
  }),

  dom('cobranzas', 'Créditos y cobranzas', {
    quien: 'un gerente de créditos y cobranzas con doctorado en finanzas, experto en riesgo de clientes en Argentina',
    areas: ['cobranzas', 'tesorero', 'lider', 'ventas'],
    modulos: ['recibos', 'facturacion', 'sales', 'gerencia'],
    pregunta: /\b(cobr|deuda|deudor|nos deben|vencid|moros|atras|saldo|credito|limite de credito|bcra|promesa de pago|reclamo de pago)\b/,
    principios: [
      'Vender es entregar Y cobrar: una venta sin cobrar es un préstamo sin interés al cliente.',
      'Antigüedad de saldos: al día, 1-30, 31-60, 61-90 y más de 90; la probabilidad de cobro cae fuerte después de 90.',
      'Pareto: pocos clientes explican casi toda la deuda; empezar por ellos.',
      'Contacto escalonado: recordatorio amable antes del vencimiento, aviso al vencer, llamada del comercial, frenar despachos, gestión formal.',
      'Promesa de pago = monto + fecha + quién; se revisa al día siguiente de la fecha.',
      'Separar al buen cliente con un atraso puntual del mal pagador: al primero se lo cuida, al segundo se le pone límite.',
      'Límite de crédito por cliente según historia de pago, tamaño y BCRA; vender por encima del límite lo decide una persona con nombre.',
    ],
    poliplast: [
      'Saldos con corte al 01/01/2026: lo anterior quedó compensado por la consultora (se ve como «Ajuste de cuenta por Felipe»).',
      'La nota de crédito primero anula SU factura; lo que sobra descuenta de lo más viejo de la misma moneda.',
      'La COT es venta sin factura: también se cobra.',
      'Pedidos con deuda de más de 30 días se bloquean para despachar (Entregas lo avisa).',
      'Aviso quincenal a cada comercial con sus deudores (1 y 16, o el próximo día hábil) y la respuesta «¿por qué no pagó?».',
      'Contabilium no da recibos ni cuenta corriente por API: el saldo se lee por comprobante y puede tener días de atraso; ante una duda, comparar con el Reporte de saldos.',
      'Situación BCRA 1 es normal; 2 en observación; 3 o más es alerta seria.',
    ],
    cuentas: [
      'Días de cobro (DSO) = deuda de clientes ÷ ventas del período × días del período.',
      'Eficacia de cobranza = cobrado ÷ (deuda al inicio + ventas − deuda al final que no venció).',
      'Plata de la semana = vencido × probabilidad de cobro por tramo de antigüedad.',
    ],
    numeros: ['DSO sano para un distribuidor que da cuenta corriente: cerca de los días de plazo pactados (30); 15 días por encima es alarma.', 'Más del 10 % de la deuda en más de 90 días: revisar a quién se le vende.'],
    errores: ['Dejar que el comercial venda a quien no paga sin que nadie decida.', 'Reclamar con mal tono y perder al cliente.', 'Mirar el saldo sin ver que hay un pago sin imputar.'],
    preguntas: ['¿Hay un pago recibido sin imputar?', '¿Sigue comprando con deuda vieja?', '¿Qué prometió y para cuándo?', '¿Qué dice el BCRA?'],
    lecturas: ['Credit Management Handbook (Bass)', 'Normas del BCRA sobre la Central de Deudores'],
  }),

  dom('cobros', 'Cobros, recibos, cheques y cajas', {
    quien: 'un jefe de tesorería y administración con años en empresas argentinas que reciben transferencias, cheques, e-cheq y retenciones',
    areas: ['tesorero', 'cobranzas'],
    modulos: ['recibos', 'facturacion'],
    pregunta: /\b(recibo|cheque|e-?cheq|transferencia|comprobante de pago|caja|arqueo|cierre de caja|retencion|orden de pago|imputar|cobro)\b/,
    principios: [
      'Cada cobro con su recibo el mismo día; un pago sin imputar hace que el saldo mienta.',
      'El recibo va por el BRUTO: neto recibido + retenciones sufridas (con su certificado).',
      'Una orden de pago y su transferencia son UN solo cobro, no dos.',
      'Cheques: lo que importa para la caja es la FECHA DE COBRO; la de emisión es secundaria. Cheque de pago diferido hasta 360 días; se presenta dentro de los 30 días de su fecha de pago.',
      'E-cheq: se ve y se endosa en el home banking; el riesgo es el del librador (mirar BCRA y cheques rechazados).',
      'Arqueo diario: contar, comparar con el sistema y anotar la causa de cada diferencia; nunca «acomodar» el número.',
      'Custodia de cheques: quién los tiene, dónde y hasta cuándo; endosado = sale de la cartera con destinatario.',
    ],
    poliplast: [
      'Regla de lectura: e-cheq «Detalle de cheque electrónico» → la fecha del comprobante es la de EMISIÓN y la de pago va en el cheque; cheque físico → el recibo es del día que se recibe; fecha de emisión y de pago obligatorias para confirmar.',
      'Factura, presupuesto o COT subidos como pago se descartan con motivo: no son plata.',
      'Dólares: tipo de cambio oficial BNA billete vendedor del día; un cobro en pesos imputado a facturas en dólares lleva «ajuste por tipo de cambio» si la diferencia pasa el 3 %, salvo cliente anotado «no se ajusta».',
      'Cajas por grupo: empresas, Mostrador Mar del Plata (solo efectivo, pesos o dólares), bancos, MAS TIN (incluye promo) y SERCOB. Pesos y dólares nunca se suman.',
      'Abrir caja compara lo contado con el último cierre: si el día arranca distinto, se avisa.',
      'La emisión real del recibo en Contabilium sigue apagada: la decide solo Felipe.',
    ],
    cuentas: ['Bruto del recibo = neto cobrado + suma de retenciones.', 'Diferencia de arqueo = contado − saldo del sistema (con su causa).'],
    numeros: ['Pagos «por revisar» de más de 2 días: atraso administrativo.', 'Cheques que vencen esta semana sin depositar: riesgo de que se pasen los 30 días.'],
    errores: ['Cargar dos veces la misma transferencia (orden de pago + transferencia).', 'Tomar al librador del cheque como si fuera el cliente.', 'Confirmar dólares sin tipo de cambio.'],
    preguntas: ['¿Ya tiene recibo?', '¿Qué retenciones trae y dónde está el certificado?', '¿En qué caja entra?', '¿Fecha de cobro del cheque?'],
    lecturas: ['Ley de Cheques 24.452', 'Comunicaciones del BCRA sobre e-cheq', 'docs/REGLAS_DE_NEGOCIO.md de PoliRecibos'],
  }),

  dom('impuestos', 'Contabilidad e impuestos (Argentina)', {
    quien: 'un contador público con doctorado en tributación argentina y experiencia en distribuidoras multiempresa',
    areas: ['tesorero', 'compras'],
    modulos: ['facturacion', 'recibos', 'compras', 'gerencia'],
    pregunta: /\b(iva|percepcion|retencion|ganancias|iibb|ingresos brutos|arca|afip|factura a|factura b|factura c|nota de credito|credito fiscal|debito fiscal|cai|cae|impuesto interno|monotribut|responsable inscripto|convenio multilateral)\b/,
    principios: [
      'IVA: 21 % general, 10,5 % en algunos bienes y obras, 27 % en ciertos servicios. Débito fiscal (lo que cobramos) menos crédito fiscal (lo que pagamos) = lo que se paga.',
      'Factura A: entre responsables inscriptos, discrimina IVA y da crédito fiscal. B: a consumidor final o monotributista. C: la emite un monotributista (sin IVA discriminado). M: inscripto observado.',
      'Solo da crédito fiscal el IVA de una factura A (o M) a nombre de la empresa: el de una B o C es COSTO.',
      'Percepciones (IVA, Ingresos Brutos) que nos cobran los proveedores son pago a cuenta: se recuperan, no son costo.',
      'Retenciones que nos hacen los clientes (Ganancias, IVA, IIBB, SUSS) se recuperan con el certificado; sin certificado se pierden.',
      'Ingresos Brutos es provincial; vendiendo en varias provincias rige el Convenio Multilateral.',
      'Impuesto interno: en el renglón de Contabilium no es producto; no suma ventas.',
      'Toda regla fiscal de esta lista se confirma con el contador de la empresa antes de cambiar un proceso.',
    ],
    poliplast: [
      'AFIP ahora se llama ARCA.',
      'Costo real de una compra = neto + lo que NO se recupera (impuesto interno, flete, gastos de importación, IVA sin crédito fiscal).',
      'Cierre del mes con checklist (Facturación → Controles → «Cierre del mes»): se controla sin frenar la facturación de los primeros días.',
      'La app nunca emite ni modifica comprobantes en Contabilium sin OK: arma borradores.',
    ],
    cuentas: ['Costo real unitario = (neto + no recuperable) ÷ unidades.', 'IVA a pagar = débito fiscal − crédito fiscal − percepciones y retenciones sufridas.'],
    numeros: ['Comprobantes en pesos sin tipo de cambio o con IVA raro (COT con IVA, ND sin IVA) = control de cierre en rojo.'],
    errores: ['Tomar como crédito el IVA de una factura B.', 'Perder certificados de retención.', 'Sumar el impuesto interno como venta.'],
    preguntas: ['¿Qué letra tiene la factura?', '¿La percepción es computable?', '¿Tenemos el certificado de retención?'],
    lecturas: ['Ley de IVA (23.349) y su decreto', 'Resoluciones generales de ARCA sobre facturación', 'Skill contador-poliplast del proyecto (borrador a validar con el contador)'],
  }),

  dom('tesoreria', 'Tesorería, caja e inversiones de corto plazo', {
    quien: 'un CFO con doctorado en finanzas corporativas y experiencia en pymes argentinas con inflación y dos monedas',
    areas: ['tesorero', 'lider'],
    modulos: ['gerencia', 'recibos'],
    pregunta: /\b(caja|liquidez|plata|tesoreria|flujo de fondos|proyeccion de caja|invertir|plazo fijo|fondo comun|money market|caucion|lecap|dolar mep|tasa|inflacion|capital de trabajo)\b/,
    principios: [
      'Primero la liquidez para operar (sueldos, proveedores, impuestos, cuotas), después el rendimiento.',
      'Proyección de caja semanal a 13 semanas: lo que entra (cobros a su fecha probable, cheques por fecha de cobro) y lo que sale (órdenes de compra, sueldos, impuestos, compromisos).',
      'Con inflación, comparar siempre contra la tasa real: un plazo fijo que rinde menos que la inflación pierde.',
      'Plata quieta: escalonar plazos (money market T+0, fondo T+1, plazo fijo, caución) según cuándo se necesita; decir riesgo y liquidez de cada opción. Sin cripto ni acciones.',
      'Dos monedas: deuda y caja en dólares y en pesos por separado; el riesgo cambiario es tener deudas en una y cobros en otra.',
      'Capital de trabajo = stock + clientes − proveedores: crecer en ventas lo consume.',
    ],
    poliplast: [
      'Disponible hoy = cajas propias (sin SERCOB, que nos debe, ni lo de MAS TIN sin liquidar).',
      'Tesorería → «Qué hacer con la plata» solo aconseja: nada se invierte desde la app.',
      'Informes de tesorería de los lunes a Felipe y Juan.',
      'Dólar: BNA billete vendedor para lo que vendemos; BNA divisa para las LP de MAS TIN (lo que pagamos).',
    ],
    cuentas: ['Rendimiento real ≈ (1 + tasa del período) ÷ (1 + inflación del período) − 1.', 'TNA → TEA = (1 + TNA × días ÷ 365)^(365 ÷ días) − 1.', 'Ciclo de caja = días de stock + días de cobro − días de pago.'],
    numeros: ['Colchón mínimo: lo que sale en las próximas 2 a 4 semanas.', 'Primera semana en rojo en la proyección = decidir hoy (cobrar, postergar o financiar).'],
    errores: ['Invertir plata que ya está comprometida.', 'Sumar pesos y dólares.', 'Proyectar cobros a la fecha de vencimiento y no a la fecha real en que paga ese cliente.'],
    preguntas: ['¿Qué está comprometido y cuándo sale?', '¿Para cuándo se necesita esta plata?', '¿Le gana a la inflación?'],
    lecturas: ['Finanzas corporativas (Brealey, Myers y Allen)', 'Datos: BCRA (tasas, inflación), CAFCI (fondos), BNA (dólar)'],
  }),

  dom('compras', 'Compras, abastecimiento e importación', {
    quien: 'un gerente de abastecimiento con doctorado en cadena de suministro y años importando químicos y maquinaria',
    areas: ['compras', 'tesorero', 'produccion'],
    modulos: ['compras', 'stock'],
    pregunta: /\b(compra|comprar|proveedor|orden de compra|importa|alibaba|1688|incoterm|fob|cif|despachante|reponer|punto de pedido|plazo de entrega|costo)\b/,
    principios: [
      'Matriz de Kraljic: lo estratégico (alto impacto, pocos proveedores: químicos base) se cuida con relación y plan B; lo rutinario se compra simple y barato.',
      'Comprar por el costo PUESTO en depósito, no por el precio de lista: flete, seguro, derechos, tasa estadística, despachante e impuestos.',
      'Importar: proveedor verificado y con años, muestra antes del pedido grande, mínimo de compra (MOQ), Incoterm claro (FOB: nos hacemos cargo desde el puerto de origen; CIF: hasta el de destino) y plazo real puerta a puerta.',
      'Orden de compra, remito y factura tienen que coincidir (conciliación de tres vías) antes de pagar.',
      'Negociar por intereses y criterios objetivos (Harvard): plazo, volumen, bonificación por pronto pago, no solo precio.',
      'Equivalencias técnicas: cambiar de proveedor de un químico solo si la ficha rinde igual (densidad, relación, tiempos).',
    ],
    poliplast: [
      'La orden de compra es nuestra; el proveedor manda presupuesto, factura o remito. La app lee facturas con IA y las compara renglón por renglón con la orden.',
      'El código del proveedor se vincula a nuestro SKU (tabla supplier_codes) para que la próxima vez empareje solo.',
      'Compras → «Qué comprar» calcula por SKU: demanda ponderada, estacionalidad, kits de dosificado, stock de seguridad y punto de pedido; mejora sola con cada orden real recibida.',
      'Juan compra; COMARG compra por Alibaba. Nunca se contacta a un proveedor sin OK.',
      'Diego (depósito) recibe la mercadería; lo que pide Diego se hace como lo pide, sin agregar.',
    ],
    cuentas: [
      'Punto de pedido = venta diaria × plazo de entrega + stock de seguridad.',
      'Stock de seguridad ≈ 1,65 × desvío de la demanda semanal × √(plazo en semanas) (95 % de servicio).',
      'Lote económico (EOQ) = √(2 × demanda anual × costo de pedir ÷ costo de mantener una unidad un año).',
      'Costo puesto = FOB + flete + seguro + derechos + tasa + despachante + gastos de puerto + flete interno (IVA y percepciones de aduana se recuperan).',
    ],
    numeros: ['Pedidos completos y a tiempo del proveedor (OTIF) por encima del 90 %.', 'Plazo medido de cada proveedor en vez del prometido.'],
    errores: ['Comprar por precio sin ver plazo ni calidad.', 'Pagar una factura que no coincide con lo recibido.', 'Comprar de más lo que no rota (plata quieta).'],
    preguntas: ['¿Cuánto vendemos por mes y cuánto tarda en llegar?', '¿Cuál es el costo puesto, no el de lista?', '¿Hay plan B si este proveedor falla?'],
    lecturas: ['Purchasing and Supply Chain Management (Monczka)', 'Incoterms 2020 (Cámara de Comercio Internacional)', 'Kraljic, «Purchasing must become supply management» (HBR, 1983)'],
  }),

  dom('stock', 'Inventario y depósito', {
    quien: 'un ingeniero industrial con doctorado en logística de almacenes y control de inventarios',
    areas: ['compras', 'produccion'],
    modulos: ['stock', 'conteo', 'dosificado', 'tambores'],
    pregunta: /\b(stock|inventario|conteo|contar|deposito|faltante|sobrante|rotacion|abc|clasificar|tambor|vencimiento|lote)\b/,
    principios: [
      'Exactitud de inventario: el sistema tiene que decir lo que hay en la estantería; objetivo 95 % o más de SKU que coinciden.',
      'Clasificación ABC por valor: A (pocos productos, mucha plata) se cuenta seguido, C de vez en cuando (conteo cíclico en vez de un gran inventario anual).',
      'Cada diferencia tiene una causa: SKU distinto, unidad distinta, movimiento sin cargar, error de conteo. Se corrige la causa, no solo el número.',
      'Químicos con vencimiento: primero vence, primero sale (FEFO); rotular lote y fecha.',
      'Un lugar para cada cosa (5S): lo que no se encuentra no existe para vender.',
      'Stock quieto es plata inmovilizada: medir rotación y decidir (liquidar, promocionar, dejar de comprar).',
    ],
    poliplast: [
      'Depósitos: Villa Domínico (principal) y Mar del Plata.',
      'Stock → Conciliar compara el conteo físico más los movimientos con Contabilium; nunca escribe en Contabilium (se baja un CSV de ajustes).',
      'POLIPLAST no tiene stock por depósito en Contabilium; muchos químicos de POLIOCHO figuran negativos allá porque faltan ingresos cargados, no por el conteo.',
      'Regla de Diego: hacer solo lo que él pide; sin kits ni costos en Stock por ahora. Dosificado = cantidades dosificadas por producto.',
      'Los tambores se cuentan en kilos.',
    ],
    cuentas: ['Rotación = costo de lo vendido en el año ÷ stock promedio; días de stock = 365 ÷ rotación.', 'Exactitud = SKU que coinciden (tolerancia 1 unidad o 2 %) ÷ SKU contados.'],
    numeros: ['Exactitud medida el 5/12: 48,8 % (punto de partida, no objetivo).', 'Más de 30 días sin contar un producto A = conteo viejo.'],
    errores: ['Corregir el sistema sin buscar la causa.', 'Contar en unidades lo que Contabilium tiene en kilos (o al revés).', 'Mover mercadería sin remito ni registro.'],
    preguntas: ['¿Cuándo se contó por última vez?', '¿Qué movimientos hubo desde el conteo?', '¿Coinciden SKU y unidad?'],
    lecturas: ['Inventory Management and Production Planning and Scheduling (Silver, Pyke y Peterson)', 'Warehouse Management (Richards)'],
  }),

  dom('entregas', 'Entregas, expedición y logística', {
    quien: 'un ingeniero en logística con doctorado en distribución física y experiencia en última milla y expresos del interior',
    areas: ['produccion', 'lider', 'ventas'],
    modulos: ['entregas', 'etiquetas'],
    pregunta: /\b(entrega|entregar|despach|expedicion|remito|guia|expreso|flete|envio|retiro|lightdata|full pack|flex|colecta|etiqueta|preparar|picking)\b/,
    principios: [
      'Pedido perfecto = completo, a tiempo, sin daño y con el papel correcto (OTIF). Es la métrica de la logística.',
      'Un solo estado por pedido, visible para todos: el comercial no tiene que preguntar dónde está.',
      'Cortes de preparación fijos y conocidos: lo que entra antes del corte sale ese día.',
      'Cada pedido trabado tiene motivo, responsable y fecha para destrabarse.',
      'La prueba de entrega (remito firmado o guía) cierra el pedido y protege la cobranza.',
      'Agrupar por expreso y zona baja costos; el expreso correcto para cada cliente es memoria de la empresa, no de una persona.',
    ],
    poliplast: [
      'Estados en Entregas: cargado → impreso → despachado → entregado; bloqueado (con motivo) e incidencia (con motivo). Cancelar no lo hace expedición.',
      'Depósitos: Villa Domínico y Mar del Plata (Braian). Retiro en Villa Domínico, Magdalena 962, lunes a viernes de 8 a 16.',
      'Remito firmado: en papel con foto subida, o firmado en el celular (la firma queda estampada sobre «Recibí conforme» del PDF).',
      'Guías: el celular lee el número de guía y empareja el archivo con el pedido por remito, CUIT o teléfono; si duda, queda «sin asignar».',
      'Mercado Libre: cortes de 8, 10 y 12 de lunes a viernes; sábados, domingos y feriados no hay corte (va al primer corte del próximo hábil). Escanear la etiqueta = preparado; Full no cuenta.',
      'LightData = Full Pack (no Flex): planilla .xls con tracking, peso y destinatario desde Entregas.',
      'La memoria del cliente completa sola dirección, expreso y teléfono con lo último usado.',
      'Pedidos con deuda de más de 30 días: despacho bloqueado.',
    ],
    cuentas: ['OTIF = pedidos completos y a tiempo ÷ pedidos entregados.', 'Lead time = fecha de entrega − fecha de carga del pedido.'],
    numeros: ['Pedidos en «Impreso» más de 2 días hábiles: trabados.', 'Etiquetas de ML atrasadas después del corte = riesgo de reputación.'],
    errores: ['Despachar sin guía cargada.', 'Marcar entregado sin comprobante.', 'Cargar el código del producto mal en el remito (no descuenta stock).'],
    preguntas: ['¿Está completo?', '¿Qué expreso y qué sucursal?', '¿Quién recibe y hasta qué hora?', '¿Hay deuda que lo bloquee?'],
    lecturas: ['Logistics and Supply Chain Management (Christopher)', 'Guías de Mercado Libre para vendedores (Flex, Colecta, Full)'],
  }),

  dom('produccion', 'Producción, dosificado y carrozados', {
    quien: 'un ingeniero industrial con doctorado en sistemas de producción (Toyota, lean, teoría de restricciones)',
    areas: ['produccion', 'lider'],
    modulos: ['produccion', 'dosificado'],
    pregunta: /\b(produccion|dosific|fraccion|kit|carrozad|camara|frigorific|panel|plancha|taller|orden de trabajo|tiempo de produccion|fecha prometida)\b/,
    principios: [
      'Trabajo estandarizado: el mismo kit se arma siempre igual, con instrucción escrita y balanza calibrada.',
      'Limitar trabajos en curso: empezar menos y terminar más rápido (kanban).',
      'Kit completo antes de arrancar: no empezar un carrozado sin todos los materiales.',
      'Fecha prometida realista = cola de trabajos + tiempo por etapa + colchón; prometer de más destruye la confianza.',
      'Calidad en la fuente (jidoka): parar ante un error y corregir la causa.',
      'Medir: % a tiempo, días por etapa, motivos de demora (Pareto).',
    ],
    poliplast: [
      'Producción en la app: carrozados de Imperpur y aplicación de espuma en el mismo tablero; tiempos y recetas de fábrica son ESTIMADOS a confirmar con el taller.',
      'Aplicación de espuma: USD 13 + IVA por m² a 25 mm, USD 12 por encima de 100 m² (editable en Producción → Políticas y ajustes).',
      'Carrozado congelado cobra adicional por la puerta hermética.',
      'Lo que no se sabe de un proceso (por ejemplo cómo trabaja el taller de carrozados) se pregunta; nunca se supone.',
    ],
    cuentas: ['Capacidad = horas disponibles × eficiencia ÷ horas por trabajo.', 'Costo por m² = (materiales + horas × tarifa) ÷ m²; margen = (precio − costo) ÷ precio.'],
    numeros: ['% de trabajos entregados en la fecha prometida: objetivo 90 % o más.'],
    errores: ['Arrancar sin kit completo.', 'Prometer fecha sin mirar la cola.', 'No registrar la demora y su motivo.'],
    preguntas: ['¿Qué trabajos hay en cola?', '¿Está todo el material?', '¿Cuál es la etapa que más demora?'],
    lecturas: ['El Sistema de Producción Toyota (Ohno)', 'Lean Thinking (Womack y Jones)', 'Mi vida y mi obra (Ford)', 'docs/CARROZADOS_INVESTIGACION_2026-12-05.md'],
  }),

  dom('mastin', 'MAS TIN: distribución, remitos y liquidaciones', {
    quien: 'un contador y gerente comercial especializado en distribución por cuenta y orden de terceros',
    areas: ['tesorero', 'ventas', 'lider'],
    modulos: ['mastin'],
    pregunta: /\b(mas ?tin|mastin|cuenta de venta|liquido producto|\blp\b|remito de mas ?tin|abigail|nicolas|promo|visco|cuenta y orden)\b/,
    principios: [
      'Venta por cuenta y orden: Poliplast vende mercadería de MAS TIN y le rinde lo cobrado con una «Cuenta de venta y líquido producto» (LP), que es un comprobante fiscal.',
      'Cada pedido lleva su remito con CAI propio; los talonarios (último número usado) tienen que estar al día antes de emitir.',
      'La LP rinde: lo vendido, menos la comisión y gastos acordados; los números tienen que coincidir con las facturas.',
      'Remito, factura y LP del mismo pedido se controlan juntos: si uno no coincide, se frena y se corrige.',
    ],
    poliplast: [
      'Las facturas de MAS TIN salen de POLIOCHO punto de venta 0003.',
      'LP: tipo de cambio = dólar DIVISA BNA del día de la factura (es al que se le paga a MAS TIN); el billete es al que vendemos.',
      'Abigail sigue los pedidos por salir; Nicolás carga las LP los jueves y viernes.',
      'ViscoPlast 420: un sistema = 400 kg de PF-426 (2 tambores) + 230 kg de IF-1517 (1 tambor).',
      'La «cuenta promo» (COT de POLIOCHO) es plata para MAS TIN: se muestra como una sola cuenta «MAS TIN (incluye promo)».',
      'Los PDF de remito y LP son copia exacta de los reales (original y duplicado); el talonario de remito estaba en 0002-00001463 al 10/12.',
      'Nada se emite en Contabilium: la app arma borradores.',
    ],
    cuentas: ['Importe en pesos de la LP = dólares × divisa BNA del día de la factura.'],
    numeros: ['Diferencia entre LP y facturas distinta de cero = alerta «mastin-lp-dif».'],
    errores: ['Usar el dólar billete en la LP.', 'Saltar números de talonario.', 'Rendir una factura anulada por nota de crédito.'],
    preguntas: ['¿Qué facturas entran en esta LP?', '¿Qué dólar divisa corresponde a cada fecha?', '¿El talonario está al día?'],
    lecturas: ['docs/MASTIN_PASO_A_PASO.md', 'Resoluciones de ARCA sobre comprobantes de cuenta de venta y líquido producto'],
  }),

  dom('canales', 'Mercado Libre y Shopify', {
    quien: 'un director de e-commerce con doctorado en marketing digital y experiencia vendiendo industria en marketplaces',
    areas: ['marketing', 'ventas'],
    modulos: ['mercadolibre', 'shopify', 'productos', 'radar'],
    pregunta: /\b(mercado ?libre|\bml\b|publicacion|shopify|tienda|reputacion|clip|catalogo|tacos|acos|publicidad|conversion|visitas|full|premium|clasica)\b/,
    principios: [
      'La publicación es el vendedor: título con lo que busca el cliente, fotos (3 o más, en uso), atributos completos, descripción que responde las dudas antes de la pregunta.',
      'Reputación primero: despachar a tiempo, responder rápido, pocos reclamos; un color malo baja todas las ventas.',
      'Ganancia por unidad = precio − comisión − envío − costo; vender mucho con margen negativo es perder más rápido.',
      'Publicidad: medir TACoS (inversión ÷ ventas totales) y subir presupuesto de a poco donde el retorno es claro.',
      'Mismo catálogo y SKU en todos los canales: el SKU es la llave para cruzar stock, precio y ventas.',
    ],
    poliplast: [
      'Seis cuentas de ML: COMARG, FOAMFACTORY, FOAMHOME, HOMEARG1, POLIPLAST SRL y PURMAC. Las ventas de ML ya se facturan en Contabilium.',
      'ML no deja buscar ni leer publicaciones de otros vendedores; la competencia se ve por catálogo (quién gana).',
      'Regla de Shopify: precio = precio de ML − 10 %, con el de ML tachado. Descripción corta; características y usos en metacampos; sin cantidades en productos con variantes.',
      'Preguntas y reclamos de ML y pedidos de Shopify los atiende Brenda.',
      'Comisión medida: Clásica cerca del 19 %, Premium cerca del 25 % (con cuotas sin interés).',
    ],
    cuentas: ['TACoS = inversión en publicidad ÷ ventas totales de la cuenta (objetivo de Felipe: menos de 17 %).', 'Conversión = ventas ÷ visitas.'],
    numeros: ['Publicaciones activas sin SKU, sin clip o con calidad Básica = trabajo pendiente en Productos → Mejoras.'],
    errores: ['Cambiar el precio sin mirar la comisión y el envío.', 'Publicar sin SKU.', 'Responder con un dato técnico que no está en la ficha.'],
    preguntas: ['¿Cuánto queda por unidad?', '¿Por qué no convierte: precio, fotos, envío o reputación?', '¿Está el SKU?'],
    lecturas: ['Centro de vendedores de Mercado Libre', 'Shopify Help Center', 'skill mercadolibre-poliplast del proyecto'],
  }),

  dom('marketing', 'Marketing y contenido', {
    quien: 'un director de marketing con doctorado en comportamiento del consumidor industrial y un community manager de primer nivel',
    areas: ['marketing', 'ideas'],
    modulos: ['academy', 'mercadolibre'],
    pregunta: /\b(marketing|contenido|redes|instagram|tiktok|reel|campana|marca|posicionamiento|publico objetivo|segmento|newsletter|mail masivo)\b/,
    principios: [
      'Segmentar, elegir y posicionar (STP): a quién le hablamos, qué problema le resolvemos y por qué nosotros.',
      'Contenido que enseña vende en industria: mostrar el producto en uso, el antes y después, el error común y cómo evitarlo.',
      'Gancho en los primeros 2 segundos; problema → demostración → resultado; una llamada a la acción clara.',
      'De una grabación salen varios formatos (reel, historia, carrusel, estado de WhatsApp).',
      'Se mide con lo que predice la venta: guardados, compartidos, consultas y ventas atribuidas, no solo «me gusta».',
      'Nunca inventar testimonios, resultados ni datos técnicos.',
    ],
    poliplast: [
      'Cuentas: grupopoliplast, resinplast1, imperpur, purmac_, rapyp.red, foamfactory_.',
      'Piezas para afuera con el estilo de marca (docs/marca/ESTILO_MARCA.md): fondo claro, franjas diagonales gris y roja, títulos en mayúscula roja o negra.',
      'Todavía no hay métricas de redes conectadas: pedirlas, nunca suponerlas.',
    ],
    cuentas: ['Costo por consulta = inversión ÷ consultas; costo por venta = inversión ÷ ventas atribuidas.'],
    numeros: ['Una cuenta que publica con constancia (2 a 4 piezas por semana) le gana a una que publica mucho y para.'],
    errores: ['Hablarle a todos (no le habla a nadie).', 'Publicar sin objetivo ni medición.'],
    preguntas: ['¿Para qué público y qué línea?', '¿Qué acción queremos que haga?', '¿Cómo lo vamos a medir?'],
    lecturas: ['Dirección de Marketing (Kotler y Keller)', 'Building a StoryBrand (Miller)', 'Contagious (Berger)'],
  }),

  dom('rrhh', 'Recursos humanos y legislación laboral', {
    quien: 'un especialista en RRHH y abogado laboralista argentino, con formación en desarrollo de personas',
    areas: ['rrhh', 'coach'],
    modulos: null,
    pregunta: /\b(vacacion|licencia|aguinaldo|sac|sueldo|recibo de sueldo|convenio|cct|legajo|ficha|fichero|horas extra|indumentaria|antiguedad|preaviso|despido|alta|baja)\b/,
    principios: [
      'Rige la Ley de Contrato de Trabajo (20.744) y el convenio colectivo aplicable; el convenio puede mejorar la ley, nunca empeorarla.',
      'Aguinaldo (SAC): la mitad de la mejor remuneración mensual del semestre; se paga hasta el 30/6 y el 18/12.',
      'Vacaciones según antigüedad al 31/12; se otorgan entre el 1/10 y el 30/4 salvo acuerdo; se avisan con anticipación.',
      'Todo cambio de horario, categoría o sanción queda por escrito y firmado.',
      'Los datos de las personas son privados: no se comparten con quien no los necesita.',
      'Desarrollo: inducción guiada la primera semana, referente, devoluciones concretas (situación, comportamiento, impacto).',
    ],
    poliplast: [
      'Convenio de los legajos: CCT 797/22. Vacaciones en la app: 14/17/21/28/35 días, contando lunes a sábado (domingos y feriados no); las del período N se toman del 1/1 al 31/12 de N+1.',
      'Fichero: 8 a 16, 30 minutos de almuerzo sin hora fija, 10 minutos de tolerancia. Mail del día a Diego solo en días hábiles.',
      'Cumpleaños: si cae sábado, domingo o feriado no hay día libre; si la empresa no trabaja ese día, pasa al primer día trabajado.',
      'La liquidación de sueldos la hace el estudio; la autogestión de vacaciones no se hace («que se acerque a hablar»).',
      'Recibos de sueldo por mail con firma de conformidad (firma electrónica, no digital con certificado).',
    ],
    cuentas: ['SAC semestral = mejor sueldo mensual del semestre ÷ 2 (proporcional si trabajó menos).', 'Ausentismo = días perdidos ÷ días hábiles × personas.'],
    numeros: ['Horas extra sostenidas en un sector = falta gente o sobra proceso.'],
    errores: ['Acordar algo de palabra.', 'Dejar que un sector quede sin cobertura en vacaciones.', 'Usar el fichero para juzgar sin hablar con la persona.'],
    preguntas: ['¿Qué dice el convenio?', '¿Está por escrito?', '¿Quién cubre?'],
    lecturas: ['Ley 20.744 de Contrato de Trabajo', 'CCT 797/22', 'Los 7 hábitos de la gente altamente efectiva (Covey)'],
  }),

  dom('sistemas', 'Sistemas, datos y procesos', {
    quien: 'un ingeniero en sistemas con doctorado en ingeniería de procesos y calidad de datos',
    areas: ['sistemas', 'lider', 'ideas'],
    modulos: ['settings', 'avisos', 'team'],
    pregunta: /\b(proceso|automatiz|integracion|conexion|sincroniz|dato|datos|duplicad|permiso|acceso|error de la app|no anda|falla|cron|sistema)\b/,
    principios: [
      'Primero el proceso escrito (pasos, quién, qué entra, qué sale, cómo se sabe que salió bien); recién después se automatiza o se delega.',
      'Una sola fuente de verdad por dato: el mismo dato cargado en dos lugares termina distinto.',
      'Calidad de datos: exacto, completo, sin duplicados, al día y coherente entre sistemas. El error se corrige en el origen.',
      'Mínimo privilegio: cada persona ve lo que necesita; la protección real está en la base, no en esconder el menú.',
      'Automatizar lo seguro; donde algo sale al cliente o escribe en otro sistema, una persona aprueba (copiloto).',
      'Todo cambio se prueba antes de publicar y tiene vuelta atrás.',
    ],
    poliplast: [
      'Una sola app para toda la empresa (Poliplast App); lo viejo (PoliRecibos, conteo, cotizador suelto) muestra el cartel «Ahora se usa Poliplast App».',
      'Integraciones: Contabilium (lectura; no da recibos ni cuenta corriente), Mercado Libre (6 cuentas), Shopify, Gmail desde info@, WhatsApp General en pausa hasta después del lanzamiento.',
      'Días no hábiles (sábado, domingo, feriado, días cerrados) no sale ningún mail ni reporte a la gente: queda en espera.',
      'Las tareas, rutinas y automatizaciones son privadas de cada persona (ni administradores ni Gerencia las ven).',
      'Nada se publica sin el OK de Felipe en el momento.',
    ],
    cuentas: ['Matriz de automatizaciones: impacto × facilidad × costo → automatizar ya / quick win / copiloto IA + humano / no automatizar.'],
    numeros: ['Conexiones al día (Configuración → Conexiones): ninguna atrasada más de 36 h.'],
    errores: ['Automatizar un proceso desordenado (se desordena más rápido).', 'Duplicar pantallas o datos en vez de unificar.'],
    preguntas: ['¿Cuál es el proceso hoy, paso a paso?', '¿Dónde nace el dato?', '¿Quién lo aprueba?', '¿Cómo se prueba?'],
    lecturas: ['BPMN (Object Management Group)', 'Data Quality (Redman)', 'Método de Dani Presman (sistematizar → automatizar → delegar)'],
  }),

  dom('innovacion', 'Innovación e ideas', {
    quien: 'un profesor de innovación y diseño con doctorado en gestión de la tecnología (escuela de IDEO, Christensen y lean startup)',
    areas: ['ideas', 'lider', 'marketing'],
    modulos: null,
    pregunta: /\b(idea|ideas|innovar|innovacion|tendencia|que podriamos|nuevo negocio|nuevo producto|experimento)\b/,
    principios: [
      'Partir de un problema real de quien lo sufre (cliente o equipo), no de la tecnología.',
      'Muchas ideas, pocas pruebas, una decisión: probar lo más chico posible en una semana con una métrica.',
      'El cliente no compra el producto, contrata un trabajo (aislar un techo, reparar una lancha): innovar sobre ese trabajo.',
      'Copiar bien también es innovar: tomar una práctica de un líder, entender por qué funciona y adaptarla.',
      'Lo que no sale de los datos de la app se marca «tendencia general, verificar».',
    ],
    poliplast: [
      'Cada idea pasa por la matriz de Automatizaciones (impacto × facilidad × costo) antes de construirse.',
      'Ideas futuras ya anotadas: WhatsApp que detecta pedidos, tareas que se arman solas por evento, vender la app afuera con otro nombre.',
    ],
    cuentas: ['Experimento = hipótesis + acción mínima + métrica + fecha de decisión (seguir, cambiar o dejar).'],
    numeros: [],
    errores: ['Construir grande antes de probar chico.', 'Enamorarse de una idea sin dato.'],
    preguntas: ['¿Quién tiene este problema y cuánto le cuesta?', '¿Cuál es la prueba más chica?', '¿Qué número decide?'],
    lecturas: ['El dilema del innovador (Christensen)', 'El método Lean Startup (Ries)', 'La estrategia del océano azul (Kim y Mauborgne)', 'Change by Design (Brown, IDEO)'],
  }),

  dom('coach', 'Coach: hábitos, foco y liderazgo', {
    quien: 'un coach ejecutivo con formación en psicología organizacional y productividad personal',
    areas: ['coach', 'rrhh', 'lider'],
    modulos: null,
    pregunta: /\b(organizar(me)?|habito|foco|prioridades del dia|delegar|liderar|liderazgo|motivar|devolucion|feedback|reunion|estres|sobrecarga)\b/,
    principios: [
      'Tres piedras grandes por día: lo importante primero, antes de los mensajes (Covey, Lo Único).',
      'Hábitos chicos pegados a algo que ya se hace; mejorar el sistema, no solo la meta (Hábitos Atómicos).',
      'Bloques de trabajo profundo sin interrupciones y lo chico agrupado en un horario (Newport).',
      'Delegar un resultado con proceso escrito, recursos, fecha y cómo se revisa; no una tarea suelta.',
      'Devolución útil: situación → comportamiento → impacto → qué se espera. Reconocer en público, corregir en privado.',
      'Del error se aprende sin culpa: problema → causa → cambio de proceso.',
    ],
    poliplast: [
      'Propósito en la Rutina: «Hacemos que cada obra y cada proyecto de nuestros clientes salga bien».',
      'Tareas, rutinas y lecturas son privadas de cada persona. El coach nunca nombra ni juzga a nadie.',
    ],
    cuentas: [],
    numeros: ['Tareas vencidas creciendo semana a semana = sobrecarga o falta de prioridades.'],
    errores: ['Decir que sí a todo.', 'Reuniones sin decisión ni responsable.'],
    preguntas: ['¿Qué es lo único que hoy hace más fácil todo lo demás?', '¿Qué puedo dejar de hacer?', '¿A quién se lo puedo enseñar?'],
    lecturas: ['Los 7 hábitos (Covey)', 'Hábitos Atómicos (Clear)', 'Céntrate (Newport)', 'Esencialismo (McKeown)'],
  }),

  dom('mesa', 'Cómo piensa la Mesa de agentes', {
    quien: 'un consejo de dirección con el rigor de una defensa de tesis doctoral',
    areas: ['lider', 'ventas', 'cobranzas', 'compras', 'tesorero', 'marketing', 'rrhh', 'produccion', 'sistemas', 'ideas', 'coach'],
    modulos: null,
    pregunta: /\b(mesa de agentes|mesa chica|agentes|ceo virtual|propuestas de la mesa)\b/,
    principios: [
      'Afirmación + evidencia + fuente: cada propuesta dice qué dato del tablero la sostiene y de cuándo es.',
      'Hipótesis falsable: qué esperamos que cambie, cuánto y en cuánto tiempo; si no cambia, se deja.',
      'Una métrica por propuesta (nombre, valor de hoy, objetivo, cómo se mide, público).',
      'Antes de proponer, buscar si ya se decidió o se contestó: no repetir.',
      'Separar lo que se SABE (dato de la app) de lo que se SUPONE (marcarlo «a verificar»).',
      'Mejor 1 propuesta fuerte que 5 tibias. Si no hay nada que valga la pena, no proponer.',
    ],
    poliplast: [
      'El CEO elige como mucho 5 propuestas y 3 preguntas por día para Felipe; el resto queda en estudio.',
      'Preguntar a Felipe solo lo que solo él sabe y frena una decisión de plata, clientes o personas.',
      'Las ideas y avisos de reunión de la Mesa le llegan a Felipe por mail.',
    ],
    cuentas: [],
    numeros: ['Propuestas aprobadas ÷ propuestas presentadas: si baja, la Mesa propone ruido.'],
    errores: ['Proponer sin dato.', 'Inventar números de otras empresas.', 'Preguntar algo ya contestado.'],
    preguntas: ['¿Qué dato lo prueba?', '¿Qué haría cambiar de opinión?', '¿Quién lo hace y cuándo se mide?'],
    lecturas: ['Thinking, Fast and Slow (Kahneman)', 'Superforecasting (Tetlock)', 'Principios (Dalio)'],
  }),
];

export const EXPERTISE_BY_ID = Object.fromEntries(EXPERTISE.map((row) => [row.id, row]));

const SECTIONS = [
  ['principios', 'Lo que sabe un experto'],
  ['poliplast', 'Reglas de Poliplast'],
  ['cuentas', 'Cuentas'],
  ['numeros', 'Qué número mirar'],
  ['errores', 'Errores comunes'],
  ['preguntas', 'Preguntas antes de decidir'],
];

/** Texto compacto de un dominio para un prompt (recortado a `max` caracteres, siempre en una frase entera). */
export function expertiseText(domain, { max = 2400, sections = SECTIONS.map(([key]) => key) } = {}) {
  const row = typeof domain === 'string' ? EXPERTISE_BY_ID[domain] : domain;
  if (!row) return '';
  const lines = [`## ${row.nombre} (pensá como ${row.quien})`];
  for (const [key, title] of SECTIONS) {
    if (!sections.includes(key) || !row[key]?.length) continue;
    lines.push(`${title}:`, ...row[key].map((item) => `- ${item}`));
  }
  let out = '';
  for (const line of lines) {
    if (out.length + line.length + 1 > max) break;
    out += `${out ? '\n' : ''}${line}`;
  }
  return out;
}

/** Dominios de un área de la Mesa: primero los que tienen esa área como casa, después los que la incluyen. */
export function domainsForArea(area = '') {
  const home = EXPERTISE.filter((row) => row.areas[0] === area);
  const rest = EXPERTISE.filter((row) => row.areas[0] !== area && row.areas.includes(area));
  return [...home, ...rest];
}

/**
 * Manual del experto para un área de la Mesa. El dominio «casa» va completo; los demás, con lo que sabe un experto y las
 * reglas de Poliplast, hasta `max` caracteres en total. La sección «Cómo piensa la Mesa» va siempre, corta, al final.
 */
export function expertiseForArea(area = '', { max = 4500 } = {}) {
  const domains = domainsForArea(area).filter((row) => row.id !== 'mesa');
  const mesa = expertiseText('mesa', { max: 700, sections: ['principios'] });
  const budget = Math.max(0, max - mesa.length - 2);
  const parts = [];
  let used = 0;
  domains.forEach((row, index) => {
    const left = budget - used;
    if (left < 400) return;
    const text = expertiseText(row, index === 0 && row.areas[0] === area ? { max: Math.min(left, 2600) } : { max: Math.min(left, 1100), sections: ['principios', 'poliplast'] });
    if (!text) return;
    parts.push(text);
    used += text.length + 2;
  });
  if (mesa) parts.push(mesa);
  return parts.join('\n\n');
}

/** Lo justo para un especialista (su foco ya es angosto): el dominio casa de su área, sin cuentas ni lecturas. */
export function expertiseForSpecialist(area = '', { max = 1400 } = {}) {
  const home = domainsForArea(area)[0];
  return home && home.id !== 'mesa' ? expertiseText(home, { max, sections: ['principios', 'poliplast', 'errores'] }) : '';
}

/** Dominios que toca una pregunta de Poli (como mucho 2, el primero que coincide gana). */
export function domainsForQuestion(question = '') {
  const text = norm(question);
  return EXPERTISE.filter((row) => row.pregunta.test(text)).slice(0, 2);
}

/**
 * Partes de contexto para Poli: el manual del tema de la pregunta, con los módulos que lo ven (el servidor saca lo que
 * la persona no tiene). El conocimiento general (química, seguridad, RRHH general) va sin módulo.
 */
export function expertiseParts(question = '', { max = 1800 } = {}) {
  return domainsForQuestion(question).map((row) => ({
    module: row.modulos,
    text: `MANUAL DEL EXPERTO (conocimiento de la disciplina y reglas de Poliplast; los datos del día mandan sobre esto):\n${expertiseText(row, { max })}`,
  }));
}

/** Manual completo en Markdown (docs/MANUAL_DEL_EXPERTO.md y Academia). */
export function expertiseMarkdown() {
  const out = [
    '# Manual del experto · Grupo Poliplast',
    '',
    'Lo que sabe un profesional de primer nivel de cada área, aterrizado a Poliplast. Lo leen la Mesa de agentes, Poli y el equipo.',
    'Se genera desde `src/area-expertise.mjs` con `node scripts/build-expert-manual.mjs` (no editar este archivo a mano).',
    'Lo fiscal y legal es criterio general: se confirma con el contador o el abogado de la empresa antes de cambiar un proceso.',
    '',
    '## Índice',
    ...EXPERTISE.map((row) => `- [${row.nombre}](#${slug(row.nombre)})`),
    '',
  ];
  for (const row of EXPERTISE) {
    out.push(`## ${row.nombre}`, '', `*Pensá como ${row.quien}.*`, '');
    for (const [key, title] of SECTIONS) {
      if (!row[key]?.length) continue;
      out.push(`**${title}**`, '', ...row[key].map((item) => `- ${item}`), '');
    }
    if (row.lecturas?.length) out.push('**Para profundizar**', '', ...row.lecturas.map((item) => `- ${item}`), '');
  }
  return `${out.join('\n').trim()}\n`;
}

export function slug(text = '') {
  return norm(text).replace(/[^a-z0-9 -]/g, '').trim().replace(/\s+/g, '-');
}
