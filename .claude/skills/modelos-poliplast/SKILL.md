---
name: modelos-poliplast
description: Qué modelo de Claude conviene usar para cada tarea en el proyecto Poliplast (Fable, Opus, Sonnet o Haiku) y cómo repartir el uso del plan de Felipe entre la sesión de 5 horas, el límite semanal y los restablecimientos (Fable usa hasta la mitad del semanal). Usala SIEMPRE antes de lanzar un agente o una sesión nueva, al planificar trabajo pesado (revisiones de seguridad, cambios grandes, migraciones, auditorías), cuando el uso semanal esté alto o cuando Felipe pregunte por límites, restablecimientos, costos o «qué modelo usar».
---

# Qué modelo usar en Poliplast

El plan Max de Felipe tiene un límite de sesión (5 horas) y uno semanal. Fable puede usar hasta la mitad del semanal (ver abajo). La idea: usar Fable para lo pesado sin dejar al día a día sin límite.

## Elegir modelo

| Tarea | Modelo | Por qué |
|---|---|---|
| Revisiones de seguridad (RLS, permisos, claves), migraciones de base, auditorías completas, rediseños grandes y decisiones de arquitectura | **Fable** | El más capaz. Un error acá cuesta caro. |
| Programar funciones nuevas, arreglos con varias partes, revisar PRs y orquestar chats | **Opus** | Muy bueno y rápido para el trabajo diario. |
| Cambios chicos y mecánicos: textos, estilos, mezclar PRs, sincronizar ramas, mover tarjetas de la hoja de ruta, resúmenes | **Sonnet** | Alcanza y gasta menos. |
| Búsquedas simples y clasificaciones, y la IA DENTRO de la app (asistente, juez, borradores) | **Haiku** | Lo más barato. La app paga con crédito de la API, no con el plan. |

Dentro de la app no se cambia de modelo sin el OK de Felipe: él decidió entrenar el asistente con datos en vez de pagar un modelo más caro.

## Cómo pedir el modelo
- **Agente dentro de la sesión:** herramienta Agent con `model: "fable"`, `"opus"`, `"sonnet"` o `"haiku"`.
- **Sesión nueva en la nube:** `create_session` con `model` (por ejemplo `claude-fable-5-2`). Usalo para tareas largas que no tienen que frenar al chat principal.
- **No cambies** el modelo de la sesión en la que estás hablando con Felipe; mandá la tarea pesada a un agente o a una sesión aparte.

## Cómo funcionan los límites (pantalla «Tu uso» de Felipe, 2/12)
- **Sesión actual:** límite de 5 horas. Se renueva solo a la hora que indica.
- **Esta semana:** el límite semanal de TODOS los modelos. Se renueva el miércoles a las 11:00.
- **Fable:** NO es un límite aparte. Es parte del semanal: Fable puede usar **hasta el 50 %** del límite semanal.
  - Lo que gasta Fable también gasta del semanal.
  - Por eso, **si el semanal llega al 100 %, Fable tampoco anda**, aunque su barra no esté llena. Eso le pasó a Felipe.
- **Restablecimientos:**
  - **Completo:** vuelve todo a cero (la sesión y la semana). Hay uno, con vencimiento. Usarlo solo si el semanal está trabado y falta mucho para el miércoles.
  - **De Fable:** recarga las 5 horas y la cuota de Fable, y **devuelve al semanal lo que había gastado Fable**. No borra lo de los otros modelos. Vencen el 9/3/2027.
- Cuándo conviene cada uno:
  - Trabajo pesado → Fable.
  - Si se traba solo la sesión de 5 horas → esperar o usar un restablecimiento de Fable.
  - Si se traba la semana por lo que gastó Fable → restablecimiento de Fable.
  - Si se traba la semana por todo → restablecimiento completo, antes de que venza.
- Los restablecimientos los aprieta Felipe en su pantalla de uso. Claude no puede usarlos: le avisa cuál conviene.

## Cuidar los límites
- Antes de lanzar trabajo pesado, mirá cómo viene el semanal. Si pasa el 80 % y falta para el miércoles, avisale a Felipe antes de seguir con Fable.
- Si un agente se corta por límite («weekly limit» o «session limit»), lo hecho queda guardado: se retoma con un mensaje cuando se renueva, o se sigue con Opus para no frenar.
- No lances varios agentes pesados a la vez sin necesidad. Juntá las tareas y decí en el informe cuánto se usó.
