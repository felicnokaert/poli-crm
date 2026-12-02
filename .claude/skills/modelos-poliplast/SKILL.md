---
name: modelos-poliplast
description: Qué modelo de Claude conviene usar para cada tarea en el proyecto Poliplast (Fable, Opus, Sonnet o Haiku) y cómo repartir el uso del plan de Felipe entre el límite común y el límite aparte de Fable. Usala SIEMPRE antes de lanzar un agente o una sesión nueva, al planificar trabajo pesado (revisiones de seguridad, cambios grandes, migraciones, auditorías), cuando el uso semanal esté alto o cuando Felipe pregunte por límites, costos o «qué modelo usar».
---

# Qué modelo usar en Poliplast

El plan Max de Felipe tiene dos límites semanales: «Todos los modelos» y «Solo Fable», que es aparte. Los dos se renuevan los miércoles a las 11:00. Además hay restablecimientos gratis: uno completo y dos de Fable. La idea es que el trabajo pesado no se coma el límite común, que es el que se usa en el día a día.

## Elegir modelo

| Tarea | Modelo | Por qué |
|---|---|---|
| Revisiones de seguridad (RLS, permisos, claves), migraciones de base, auditorías completas, rediseños grandes y decisiones de arquitectura | **Fable** | El más capaz. Un error acá cuesta caro, y tiene su límite aparte. |
| Programar funciones nuevas, arreglos con varias partes, revisar PRs y orquestar chats | **Opus** | Muy bueno y rápido para el trabajo diario. |
| Cambios chicos y mecánicos: textos, estilos, mezclar PRs, sincronizar ramas, mover tarjetas de la hoja de ruta, resúmenes | **Sonnet** | Alcanza y gasta menos. |
| Búsquedas simples y clasificaciones, y la IA DENTRO de la app (asistente, juez, borradores) | **Haiku** | Lo más barato. La app paga con crédito de la API, no con el plan. |

Dentro de la app no se cambia de modelo sin el OK de Felipe: él decidió entrenar el asistente con datos en vez de pagar un modelo más caro.

## Cómo pedir el modelo
- **Agente dentro de la sesión:** herramienta Agent con `model: "fable"`, `"opus"`, `"sonnet"` o `"haiku"`.
- **Sesión nueva en la nube:** `create_session` con `model` (por ejemplo `claude-fable-5-2`). Usalo para tareas largas que no tienen que frenar al chat principal.
- **No cambies** el modelo de la sesión en la que estás hablando con Felipe; mandá la tarea pesada a un agente o a una sesión aparte.

## Cuidar los límites
- Antes de lanzar trabajo pesado, preguntá o mirá cómo viene el uso. Si «Todos los modelos» pasa el 80 % y falta para el miércoles, lo pesado va a Fable.
- Todavía no está confirmado si el uso de Fable descuenta también de «Todos los modelos». Medilo una vez (anotá el % antes y después de una tarea con Fable) y dejá el resultado en el CLAUDE.md del proyecto.
- Si un límite llega al 100 %, el trabajo en marcha se frena hasta la renovación. Avisale a Felipe y que él decida si usa un restablecimiento.
- No lances varios agentes pesados a la vez sin necesidad. Juntá las tareas y explicá en el informe cuánto se usó.
