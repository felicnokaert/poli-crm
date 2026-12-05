// 5/12 (lanzamiento): la lista de Conteo de la app filtra con los tildes «Conteo» de Stock → Clasificar (decisión de Diego
// del 2/12); la app vieja de Netlify no los lee. Para que no parezca que «falta» un producto, la pantalla dice cuáles no
// aparecen y por qué. Pura: recibe todos los productos del depósito y el filtro de tildes.
export function ocultosPorClasificar(todos = [], filtro = null) {
  if (typeof filtro !== "function") return [];
  return todos.filter((item) => item && !filtro(item.sku));
}

export function textoOcultos(ocultos = [], max = 5) {
  if (!ocultos.length) return "";
  const uno = ocultos.length === 1;
  const nombres = ocultos.slice(0, max).map((item) => (item.nombre ? `${item.sku} (${item.nombre})` : item.sku));
  const resto = ocultos.length > max ? ` y ${ocultos.length - max} más` : "";
  return `${uno ? "No aparece" : `No aparecen ${ocultos.length} productos`} para contar: ${nombres.join(", ")}${resto}. `
    + `${uno ? "Está destildado" : "Están destildados"} en Stock → Clasificar → Conteo. Si hay que contar${uno ? "lo" : "los"}, que Diego lo vuelva a tildar.`;
}
