// 5/12 (Felipe): «todo lo que imprimamos, que no nos mande a una pestaña nueva». Imprime un HTML completo desde un
// iframe escondido dentro de la misma página: se abre directo el cuadro de imprimir / guardar como PDF del navegador.
export function printHtml(html, { doc = typeof document !== 'undefined' ? document : null, delay = 350 } = {}) {
  if (!doc?.body) return false;
  const frame = doc.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('tabindex', '-1');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none';
  doc.body.appendChild(frame);
  const w = frame.contentWindow;
  const quitar = () => setTimeout(() => frame.remove(), 1000);
  w.document.open(); w.document.write(html); w.document.close();
  const imprimir = () => { try { w.focus(); w.print(); } finally { w.addEventListener?.('afterprint', quitar); setTimeout(() => frame.remove(), 60000); } };
  // Espera las imágenes (logo, firma) antes de imprimir.
  const imgs = [...w.document.images];
  const listas = imgs.map((img) => (img.complete ? Promise.resolve() : new Promise((r) => { img.onload = r; img.onerror = r; })));
  Promise.all(listas).then(() => setTimeout(imprimir, delay));
  return true;
}
