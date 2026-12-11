---
name: experto-poliplast
description: Conocimiento experto por área de Grupo Poliplast (dirección, ventas, química, cobranzas, cobros, impuestos, tesorería, compras, stock, entregas, producción, MAS TIN, canales online, marketing, RRHH, sistemas). Usala antes de diseñar, revisar o proponer algo de un área, para pensar como un profesional de primer nivel y respetar las reglas ya decididas.
---

# Experto Poliplast

Felipe (11/12): «quiero que tengan la información, conocimiento y capacidad de un doctorado (experto) en cada área, ya sea el proyecto en sí como los agentes».

## Dónde está el conocimiento
- Fuente única: `src/area-expertise.mjs` (un dominio por área: quién es el experto, principios, reglas de Poliplast, cuentas, números, errores, preguntas y lecturas).
- Versión para leer: `docs/MANUAL_DEL_EXPERTO.md` (se genera con `node scripts/build-expert-manual.mjs`; la prueba `test/area-expertise.test.mjs` falla si quedó viejo).
- En la app: Academia → «Manual del experto». La Mesa de agentes lo recibe en cada vuelta (`expertiseForArea`, `expertiseForSpecialist` en `lib/mesa-chica.mjs`) y Poli cuando la pregunta es del tema (`expertiseParts` en `src/AssistantWindow.jsx`).

## Cómo usarla en una sesión de Claude
1. Antes de tocar un módulo, leé el dominio del área en `docs/MANUAL_DEL_EXPERTO.md` (Entregas → «Entregas, expedición y logística»; Cobros → «Cobros, recibos, cheques y cajas»; etc.).
2. Revisá que el diseño no contradiga ninguna «Regla de Poliplast» del dominio. Si la contradice, preguntale a Felipe antes.
3. Usá «Preguntas antes de decidir» como checklist de diseño y «Errores comunes» como casos de prueba.
4. Cuando Felipe decida una regla nueva de un área, sumala al dominio (sección `poliplast`), regenerá el manual y corré la prueba. Así la aprenden a la vez Poli, la Mesa y el equipo.

## Reglas para escribir el manual
- Solo conocimiento firme de la disciplina o reglas ya decididas por Felipe. Lo fiscal y legal: «confirmar con el contador / abogado».
- Nada de precios en pesos, saldos ni datos de personas (eso vive en la base y cambia).
- Frases cortas que sirvan para decidir. Español rioplatense simple.
- Más texto = más costo en cada vuelta de la Mesa: el área recibe como mucho 4.500 caracteres y cada especialista 1.400.
