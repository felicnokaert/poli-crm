# Carrozados (Imperpur): cómo lo hacen otros y cómo cumplir las fechas

Investigación del 05/12/2026 para charlar con Felipe ANTES de diseñar nada en la app.
Lo marcado **(sin verificar)** sale de una sola fuente, de publicidad del fabricante, de foros o de una fuente vieja. Lo marcado **(estimado)** son números míos para arrancar: hay que medirlos en el taller.

Límite de la investigación: desde la sesión no se pudieron abrir argentina.gob.ar ni whatvan.co.uk (bloqueados por la red); lo de SENASA sale de resúmenes del buscador. Casi ningún carrocero argentino publica plazos.

---

## 1. Cómo arman cajas térmicas los demás

### 1.1 Los cinco métodos

| Método | Cómo es | A favor | En contra |
|---|---|---|---|
| **Revestimiento "a mano" (wet-lay)** — lo que hace hoy Imperpur | Estructura + planchas de PU pegadas + PRFV laminado en el lugar | Se adapta a cualquier vehículo, poca inversión | Lento, depende del oficio de cada uno, aislación más pareja difícil, mucho tiempo de secado |
| **Kit de paneles por modelo** (paneles sándwich PRFV + PU cortados de antemano) | Para cada modelo (Kangoo, Partner, Sprinter…) hay un "juego" de paneles ya hechos que se pegan/atornillan | Muy rápido de montar (días), calidad pareja, se fabrica sin el vehículo | Hay que hacer un molde/plano por modelo; sirve si se repiten modelos |
| **Revestimiento premoldeado de una pieza** (GRP moldeado por modelo) | Piezas de fibra hechas en molde que copian la forma del furgón; se rellenan o respaldan con PU | Terminación lindísima, rápido en serie | El molde cuesta; solo para modelos que se venden mucho |
| **Paneles con PU inyectado en matriz** | Se inyecta poliuretano entre dos pieles dentro de una prensa/matriz | Aislación muy pareja y alta densidad; paneles desmontables | Necesita matriz y prensa |
| **Caja aparte sobre chasis** (pick-up o camión) | Caja de paneles sándwich que se arma fuera del vehículo y se monta al final | El vehículo no ocupa lugar durante la fabricación | No sirve para furgones cerrados |

Datos encontrados:
- **Tecno-Ref (Argentina)** hace equipos para Kangoo, Partner, Fiorino y Berlingo de +10 °C a −25 °C, con **paneles desmontables de poliuretano inyectado en matrices de alta presión** que se pueden pasar a otra camioneta igual. [tecno-ref.com.ar](https://tecno-ref.com.ar/case_study/equipo-de-frio-para-utilitarios-pequenos/) (página de ~3 años).
- **Renault Pro+ (Argentina)** ofrece la Kangoo isotérmica a través de carroceros acreditados (por ejemplo **Vallé, Córdoba**), hasta −5 °C. [16valvulas.com.ar](https://www.16valvulas.com.ar/?p=153791) · [folleto Pro+](https://cdn.group.renault.com/ren/ar/empresas/renault-pro-plus/RENAULT-Folleto-Pro-plus-def.pdf.asset.pdf/de4262ee98.pdf)
- Otros fabricantes argentinos de furgones térmicos que aparecen: **Termax Argentina** (supercongelados, refrigerados, utilitarios) [termax.com.ar](https://termax.com.ar/); **Bonano** (Mar del Plata, muchos avisos de cajas para congelados/frescos); **Poliplacas S.A.**, Bocar, Vigna (directorio) [miguiaargentina](https://miguiaargentina.com.ar/furgones-termicos/empresas-guia.html). Ninguno publica plazo **(sin verificar si siguen activos)**.
- Reino Unido: **CoolKit** (revestimiento liviano con paneles GRP de alto impacto, kit por modelo, conversiones oficiales para VW y Toyota) [VW](https://www.volkswagen-vans.co.uk/en/buy-a-van/conversions/find-a-converter/cool-kit.html) · [Toyota Proace](https://toyota.co.uk/content/dam/toyota/nmsc/united-kingdom/fleet-and-business-akqa/lcv-conversion/Proace-Fridge-and-Freezer-Van-Coolkit-Toyota-Website-Version.pdf); **Glacier Vehicles** (Kangoo, Berlingo, Trafic… con equipos GAH, Thermo King, Carrier) [glaciervehicles.com](https://www.glaciervehicles.com/?p=61939); **Gruau** (Francia) [groupegruau.com](https://www.groupegruau.com/en/?p=6366). Kiravan, Lamberet y Hultsteins existen pero no encontré datos de su proceso.
- Una nota técnica vieja (1999) comparaba: revestimiento a mano ≈ **K 0,7**; kit modular ≈ **K 0,3 o menos**, pero el kit costaba hasta el doble porque cada modelo necesita su propio juego; y un modelo de caja de GRP Group prometía entrega en **2 a 3 semanas**. [Commercial Motor 1999](https://archive.commercialmotor.com/article/10th-june-1999/40/ch-lung-own) **(viejo: sirve como idea, no como precio)**.
- Un manual de CESVIMAP (España) distingue "carrocería adaptada" (aislación pegada a las paredes del furgón, como Imperpur) de "caja específica", y en reparaciones repone la aislación con espuma de PU. [Fundación Mapfre](https://documentacion.fundacionmapfre.org/documentacion/en/media/group/1100830.do)
- Ejemplo europeo: Sprinter con carrocería sándwich aislada para −20 °C y 3.550 L útiles. [motor16](https://www.motor16.com/las-ultimas-noticias/mercedes-sprinter-transformada-carroceria-sandwich/)

### 1.2 Espesores y aislación (fresco vs congelado)

- Medida de cuánto calor pasa: **K** (W/m²·K). Cuanto más bajo, mejor.
- Norma internacional **ATP** (ONU): **IN = aislación normal, K ≤ 0,70**; **IR = aislación reforzada, K ≤ 0,40**. Los equipos que trabajan a −20 °C (congelado, clases C/F) exigen **IR (K ≤ 0,40)**. [UNECE ATP 2022](https://unece.org/sites/default/files/2022-05/2201321E_pdf_web%20with%20corrections_protected.pdf) · [ATP 2024](https://unece.org/sites/default/files/2024-04/ATP%202024_E_pdf_web_protected.pdf) · [resumen atpcompliance](https://www.atpcompliance.com/post/atp-equipment-classification-insulation-thermal-appliance-performance)
- La ATP también define clases por temperatura (A: 0 a +12 °C; C: hasta −20 °C, etc.) y se inspecciona al equipar y de nuevo a los 6 años (manual CESVIMAP).
- Espesores habituales en furgones (UK): **~50 mm para refrigerado (fresco)** y **75 a 100 mm para congelado (−18 °C o menos)**. [Glacier wiki 50 mm](https://www.glaciervehicles.com/wiki/50mm-styrofoam-van-insulation) · [calculadora de espesor](https://www.glaciervehicles.com/wiki/insulation-thickness-calculator-for-vans) **(sin verificar: es un fabricante)**. Laminado de PRFV típico: 2 a 10 mm, el piso más grueso. [Glacier fibra](https://www.glaciervehicles.com/wiki/fibreglass-sheeting-for-fridge-vans)
- Regla práctica: el punto débil casi nunca es la plancha, son **las juntas, las puertas, los pasarruedas, los bulones que atraviesan y el piso** (puentes térmicos). Por eso un kit hecho en molde da mejor K que el revestimiento a mano.
- **A confirmar en Imperpur:** qué espesor usa hoy en fresco y congelado, con qué densidad de plancha, y si alguna vez midió el K o la caída de temperatura de una unidad terminada.

### 1.3 Argentina: SENASA y otros papeles

- El Código Alimentario (art. 154 bis) distingue vehículos **isotermos**, **frigoríficos** (isotermo + equipo de frío) y **caloríficos**, con rangos 4 a −2 °C (refrigerado), −2 a −18 °C (congelado) y −18 °C o menos (supercongelado). [Córdoba, art. 154 bis](https://guiadetramites.cordoba.gob.ar/documentos/643/requerimientos/Art%C3%ADculo%20154%20bis.pdf)
- Para productos de origen animal (fiambres, carnes, lácteos) el vehículo necesita la **habilitación de SENASA** (tarjeta de habilitación de transporte): cédula/título, descripción de carrocería y caja, 5 fotos (frente, atrás, laterales y adentro), CUIT, inspección y arancel; la leyenda de habilitación va atrás y a los costados. [argentina.gob.ar trámite](https://www.argentina.gob.ar/habilitar-transporte-de-sustancias-alimenticias) · [papelea](https://papelea.com/ar/ministerio-de-economia/transportes-habilitacionrehabilitacion-de-transportes-de-productos-de-origen-animal-y-alimenticios) (no se pudo abrir la página oficial desde la sesión). El Decreto 4238/68 (punto 28.3) habla de "isotérmico con equipo mecánico de frío".
- **No encontré** en Argentina una certificación tipo ATP con medición de K obligatoria para utilitarios **(a confirmar con SENASA o un gestor)**.
- Idea para Imperpur: entregar cada unidad con una **"carpeta SENASA"** (fotos interiores, descripción de la caja, espesores, materiales aptos para contacto con alimentos, prueba de temperatura) para que el cliente tramite sin vueltas. Es un diferencial barato.

### 1.4 Plazos que publican otros y cómo son rápidos

- UK: hay convertidores que dicen tener **la mayoría listas en 1 semana**, porque trabajan con kit por modelo y stock de vehículos; el plazo depende del equipo de frío y de lo especial. [Glacier: convertir tu furgón](https://www.google.co.uk/amp/s/www.glaciervehicles.com/vans/refrigerated/convert-van-refrigerated-van/amp/) **(sin verificar: publicidad)**.
- EE. UU.: Mercedes tiene un programa de carroceros aprobados ("ship-thru": la Sprinter pasa por el carrocero antes de llegar al concesionario) con planos e inspecciones. [Mercedes upfitter](https://www.mbvans.com/en/upfitting) · [Automotive Fleet](https://www.automotive-fleet.com/news/mercedes-benz-expands-van-offerings-adds-ship-thru)
- Qué hacen los rápidos (patrón común):
  1. **Kit por modelo**: plano y lista de corte guardados para cada vehículo (Kangoo vieja/nueva, Partner, Berlingo, Fiorino, Sprinter corta/media/larga…). Se corta con CNC **antes** de que llegue el vehículo.
  2. **Corte con aprovechamiento (nesting)**: el CNC acomoda varias piezas en la plancha; menos desperdicio y siempre igual.
  3. **Paneles hechos afuera del vehículo** (planchas + PRFV en mesa, en paralelo), y el vehículo solo entra para montar.
  4. **Línea por estaciones**: cada etapa en un lugar, con su gente y su tiempo, y el vehículo "avanza" (aunque sea un taller chico).
  5. **Secados planificados**: mientras una unidad seca, el equipo trabaja en otra (nunca esperando).

---

## 2. Cómo manejar un taller "a pedido" para cumplir las fechas (5 a 10 personas)

El problema típico de Imperpur (10 días que se vuelven 1 a 2 meses) casi siempre viene de lo mismo: **se empiezan demasiados trabajos a la vez, se arrancan sin tener todo, y la fecha se promete sin mirar la carga del taller.** Las herramientas que siguen están probadas en talleres de este tipo:

1. **"Kit completo" antes de arrancar (Goldratt, full kit).** Un carrozado NO entra al taller si falta algo: vehículo recibido y revisado, medidas/escaneo, plano aprobado, planchas cortadas o con turno de CNC, PRFV, resina, gelcoat, fenólico, puerta (hermética si es congelado), herrajes y equipo de frío (si va). Arrancar sin kit = parar a la mitad = trabajo abierto que tapa a los demás. [Umbrex CCPM](https://umbrex.com/resources/frameworks/project-management-frameworks/critical-chain-project-management-ccpm/)
2. **Tope de trabajos abiertos (WIP).** Ejemplo para arrancar: **como máximo 3 carrozados dentro del taller a la vez** (uno montando, uno en piso/laminado, uno terminando). El cuarto espera afuera con kit listo. Menos trabajos a la vez = cada uno sale antes. [CONWIP (UConn)](https://msl.engr.uconn.edu/paper/xiaohui/IEEE/CONWIP00.pdf) · [CONWIP framework](https://umbrex.com/resources/frameworks/manufacturing-industrial-equipment-frameworks/constant-work-in-process-conwip/)
3. **Prometer fecha según la capacidad real**, no "10 días" siempre: fecha = cola que hay adelante + tiempo estándar del trabajo + colchón. Si se promete corto se incumple; si se promete largo se pierde la venta: se necesita el número. [Fabricator: lead time](https://www.thefabricator.com/thefabricator/article/shopmanagement/finite-capacity-scheduling-evolves-for-the-job-shop) · [Lancaster: promesa de fechas en talleres](https://eprints.lancs.ac.uk/76871/1/Full_Paper_1_.pdf) · [Berkeley](https://kaminsky.ieor.berkeley.edu/Reprints/NSF06b.pdf)
4. **Trabajo estándar y tiempos estándar** por etapa y por tamaño de vehículo (chico, mediano, grande): cómo se hace, en qué orden, con qué materiales, cuántas horas. Se escriben con fotos, cortito.
5. **Pizarra visual (kanban)**: una columna por etapa, una tarjeta por vehículo con patente, cliente, fecha prometida y color de urgencia.
6. **Reunión de 10 minutos cada mañana** de pie frente a la pizarra: ¿qué está trabado?, ¿qué falta para el próximo kit?, ¿quién hace qué hoy? Nada más.
7. **Colchón y semáforo (buffer, CCPM / tambor-colchón-cuerda).** A la suma de tiempos se le agrega un colchón común (por ejemplo 30–50 % del tiempo). Cada día se mira cuánto colchón se gastó vs cuánto avanzó: **verde** bien, **amarillo** prestar atención, **rojo** acción ya (horas extra, prioridad, avisar al cliente). El "tambor" es la etapa más cargada (probablemente laminado/piso por los secados): se programa todo alrededor de ella. [Fabricator: programar por la restricción](https://www.thefabricator.com/thefabricator/article/shopmanagement/scheduling-by-constraint-in-metal-fabrication) · [PMI DBR vs CC](https://www.pmi.org/learning/library/drum-buffer-rope-critical-chain-buffering-8526) · [Wikipedia CCPM](https://en.wikipedia.org/wiki/Critical_chain_project_management)
   - Ojo: la evidencia académica sobre CCPM es mixta ([PMI](https://www.pmi.org/learning/library/critical-chain-project-management-investigation-6380)); lo que más funciona en la práctica es lo simple: kit completo + tope de trabajos + semáforo.
8. **Cada atraso con su motivo (código)**: falta material, retrabajo, cliente trajo tarde el vehículo, falta de gente, máquina rota, cambio del cliente, urgencia que se metió, clima/secado. Cada mes, un gráfico de Pareto: el motivo #1 se ataca primero.
9. **Medir pocas cosas**: % entregados en fecha, días de entrada a salida (lead time), cuántos en taller a la vez, horas reales vs estándar, retrabajos.
10. **Avisar al cliente con ritmo fijo**: al recibir, al empezar, a mitad, 2 días antes, al terminar; y **si el semáforo pasa a rojo, avisar ese mismo día con fecha nueva** (no excusas los viernes).

---

## 3. Proceso recomendado para Imperpur

### 3.1 Etapas (tiempos ESTIMADOS para una Kangoo/Partner; multiplicar por ~1,5 mediana y ~2 Sprinter larga — a medir)

| # | Etapa | Días (estimado) | Qué tiene que estar para pasar |
|---|---|---|---|
| 0 | Pedido y seña | — | Vehículo, modelo exacto, fresco/congelado, puertas, equipo de frío, seña cobrada, fecha prometida con la regla de capacidad |
| 1 | Medición / escaneo + plano | 0,5 | Plano o kit del modelo elegido; si es modelo nuevo, se crea el kit y se guarda |
| 2 | Kit completo | (antes de entrar) | Planchas cortadas (CNC), PRFV, resina, gelcoat, fenólico, puerta, herrajes, equipo de frío confirmado |
| 3 | Recepción del vehículo | 0,5 | Fotos de cómo llegó (rayones, golpes), km, llaves, checklist firmado por el cliente |
| 4 | Estructura de madera | 1 | Medidas controladas contra el plano |
| 5 | Paneles (plancha + PRFV) — se puede hacer EN PARALELO desde el paso 2, fuera del vehículo | 1–2 | Paneles curados, numerados por posición |
| 6 | Montaje de paneles ("heladera") | 1–1,5 | Juntas selladas, sin huecos, pasarruedas cubiertos |
| 7 | Piso: fenólico + fibra + resina + gelcoat | 1 + secado | Curado completo antes de pisar |
| 8 | Puertas (hermética en congelado / plancha+PRFV en fresco) | 1 | Cierre y burlete probados |
| 9 | Equipo de frío (si va) | 1 | Prueba de temperatura |
| 10 | Terminación y control final | 0,5 | Checklist de calidad + fotos + prueba de temperatura (bajar a la temperatura objetivo y medir cuánto aguanta) |
| 11 | Entrega | — | Carpeta SENASA, garantía, cuidados, saldo cobrado |

Total con el vehículo adentro: **~7 a 10 días hábiles** si el kit está completo (estimado, coincide con lo que dice Felipe).

### 3.2 Checklist por etapa (ejemplo para copiar a la app)
- **Recepción:** fotos 4 lados + interior, km, combustible, accesorios, daños previos marcados, firma del cliente.
- **Kit:** ✓ plano · ✓ planchas cortadas (cantidad/espesor) · ✓ PRFV · ✓ resina/gelcoat · ✓ fenólico · ✓ puerta · ✓ herrajes · ✓ equipo de frío.
- **Montaje:** ✓ sin luz entre paneles · ✓ sellador en juntas · ✓ pasarruedas y bulones aislados.
- **Piso:** ✓ curado · ✓ sin burbujas · ✓ gelcoat parejo.
- **Control final:** ✓ puertas cierran parejo · ✓ prueba de temperatura anotada · ✓ limpieza · ✓ fotos finales.

### 3.3 Qué medir
Entregados en fecha (%), días totales por unidad (y por etapa), unidades abiertas a la vez, horas reales vs estándar por tamaño, motivos de atraso (Pareto), retrabajos y reclamos de garantía, resultado de la prueba de temperatura.

### 3.4 Las 10 políticas ("si pasa X, hacemos Y") — PROPUESTA para charlar con Felipe
1. **Falta un material del kit →** el vehículo no entra al taller; se avisa al cliente la fecha nueva el mismo día.
2. **Falta material con el vehículo adentro (imprevisto) →** se pasa a otra unidad; nadie espera parado; Compras tiene 24 h para resolver o se reprograma.
3. **El cliente trae el vehículo tarde →** la fecha de entrega se corre lo mismo que se atrasó (o más, si se perdió el turno); se le dice al tomar el pedido.
4. **Pedido urgente →** solo entra si hay lugar en el tope de trabajos o con un recargo "express"; nunca saca de turno a otro sin avisarle a ese cliente.
5. **Hay que rehacer algo (retrabajo) →** se anota con su motivo y va primero en la cola de la etapa; se revisa en la reunión semanal.
6. **El cliente pide un cambio después de aprobar el plano →** se cotiza aparte y se da fecha nueva por escrito antes de hacerlo.
7. **Semáforo en rojo (se comió más de 2/3 del colchón) →** prioridad absoluta, horas extra si hace falta, y aviso al cliente ese día.
8. **Se llenó el tope de trabajos →** las fechas nuevas se prometen desde el primer lugar libre, no desde hoy.
9. **Falta gente (enfermedad, vacaciones) →** se recalculan las fechas de toda la cola ese día y se avisa a los afectados.
10. **Modelo de vehículo que nunca se hizo →** se cobra/agenda un día extra de medición y armado del kit, y queda guardado para la próxima.

Bonus: el vehículo terminado que el cliente no retira en 3 días hábiles ocupa lugar → se acuerda dónde se guarda (o un cargo por estadía).

### 3.5 Qué debería hacer el módulo en la app (idea, sin diseñar todavía)
- **Ficha por carrozado**: cliente, vehículo (modelo, patente), fresco/congelado, equipo de frío, fecha prometida, seña.
- **Biblioteca de kits por modelo**: plano, lista de corte del CNC, materiales y horas estándar; se reutiliza.
- **Checklist de kit completo** que bloquea "Entrar al taller" hasta que está todo.
- **Tablero por etapas** (como la pizarra) con tope de trabajos abiertos y semáforo automático por colchón consumido.
- **Fecha sugerida al cotizar** según la cola real y los tiempos estándar (que el vendedor no prometa "a ojo").
- **Motivo obligatorio** al mover una fecha o frenar una unidad → Pareto mensual.
- **Avisos al cliente** listos para copiar en cada hito (y el de "rojo").
- **Fotos** de recepción y entrega (protege ante reclamos).
- **Materiales**: reservar del stock al armar el kit; avisar a Compras lo que falta.
- **Números**: % en fecha, días por etapa, horas reales vs estándar.
- Bonus: generar la carpeta para SENASA.

---

## 4. Segunda línea: aplicación de espuma proyectada

- **Cotizar**: m² × espesor = volumen; con la densidad da los kg; se suma el % de pérdida según superficie (chapa curva, viento, frío). El CRM ya tiene este cálculo (asistente de spray, 17/11).
- **Rendimiento de referencia (EE. UU.)**: una cuadrilla apunta a **1 a 1,5 "sets" por día** (un set ≈ 450 kg de poliol + iso, o sea ≈ 450 a 680 kg por día) **(sin verificar: foros y presentación de la asociación ICAA)**; el rendimiento real baja con frío, humedad y sustrato. [ICAA](https://insulate.org/ICAA23%20GS8%20Achieve%20Operational%20Excellence%20with%20SPF.pdf) · [estimar un trabajo](https://sprayfoamsys.com/spray-knowledge/how-to-estimate-a-spray-foam-job-step-by-step-a-new-contractors-guide/) · [BASF guía rápida](https://spf-assets.basf.com/assets/files/quick-reference-guides/BASF_QRG_CCF_WALLTITE_081324.pdf)
- **Costo de la máquina**: repartir amortización y mantenimiento por día de trabajo (ej.: gasto anual ÷ días de proyección).
- **Agenda**: un calendario por **máquina + cuadrilla** (no por persona suelta); cada trabajo bloquea días según m², espesor y distancia; día de lluvia/viento = política de reprogramación automática con aviso al cliente.
- **Kit completo también acá**: material en el vehículo (con margen), visita técnica hecha, superficie preparada por el cliente, acceso y energía confirmados.
- **Medir**: kg reales vs teóricos por obra (desperdicio), m² por día por cuadrilla, días perdidos por clima, reclamos.
- No mezclar la cuadrilla de proyección con la de carrozados en el mismo día salvo política explícita: es la causa típica de que "todo colapse".

---

## Fuentes consultadas
Ver los enlaces en cada punto. No se pudieron abrir desde la sesión: argentina.gob.ar y whatvan.co.uk (bloqueados por la red).
