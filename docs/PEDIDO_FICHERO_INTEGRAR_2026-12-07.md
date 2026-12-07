# Pedido para el chat del fichero: lo necesario para integrarlo en Poliplast App

Decisión de Felipe (7/12): el fichero pasa a ser una pantalla propia de Poliplast App (Depósito → Fichar). **El fichero de hoy sigue funcionando igual** hasta que la versión de la app esté probada. Cada persona se vuelve a registrar en la app con el **mismo nombre y apellido**; no se copian PIN ni rostros de la planilla.

Pegale esto al chat que mantiene `poliplast2026/fichero-berazategui`:

---

Hola. Vamos a llevar el fichero adentro de Poliplast App como pantalla propia. **No cambies nada de lo que anda hoy**: el fichero actual sigue en uso hasta que la versión nueva esté probada. Cada persona se va a registrar de nuevo en la app con el mismo nombre y apellido; **no hace falta pasar PIN ni datos de rostro** (no los mandes).

Necesito que me pases, en texto o como archivos:

1. **El código de la página** (HTML, JS y CSS) y el del Apps Script (`código.gs` o como se llame), completos.
2. **Reconocimiento de cara:** qué librería y versión usan (por ejemplo face-api.js), de dónde se cargan los modelos, qué se guarda de cada rostro (largo del vector), cómo se compara (distancia y el umbral que usan para decir «es la misma persona») y si hay prueba de vida (parpadeo, mover la cabeza).
3. **PIN:** cómo se guarda (tal cual o con hash) y cuántos intentos permite.
4. **Ubicación:** coordenadas de cada depósito (Villa Domínico, Mar del Plata, Berazategui si sigue), el radio permitido, qué pasa si el GPS viene con poca precisión y qué se anota (distancia, precisión).
5. **Fichajes:** las columnas de la hoja «Fichajes» con un ejemplo de fila (sin datos de rostro), cómo se arma el ID de usuario (U001…) y los nombres exactos de los movimientos (Entrada, Salida almuerzo, Vuelta almuerzo, Salida).
6. **Reglas:** si hay controles de orden (no dejar marcar salida sin entrada, por ejemplo), tiempos mínimos entre marcas y qué pasa si alguien marca dos veces seguidas.
7. **Usuarios:** qué campos tiene la hoja «Usuarios» (solo los nombres de las columnas, sin los valores).

Gracias. Cuando la versión de la app esté lista, se prueba una semana en paralelo con la de hoy y recién ahí se apaga la vieja.
