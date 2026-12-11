// 11/12: página pública para que el cliente vea su pedido. El link es /seguimiento/#<número>-<firma>.
(function () {
  var caja = document.getElementById('estado');
  var token = decodeURIComponent((location.hash || '').replace(/^#/, ''));
  function el(tag, attrs, hijos) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === 'text') n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]); });
    (hijos || []).forEach(function (h) { if (h) n.appendChild(h); });
    return n;
  }
  function fecha(iso) {
    if (!iso) return '';
    var d = String(iso).slice(0, 10).split('-');
    return d.length === 3 ? d[2] + '/' + d[1] + '/' + d[0] : '';
  }
  function error(texto) {
    caja.innerHTML = '';
    caja.appendChild(el('h1', { text: 'No pudimos mostrar el pedido' }));
    caja.appendChild(el('p', { class: 'error', text: texto }));
  }
  function mostrar(d) {
    caja.innerHTML = '';
    caja.appendChild(el('p', { class: 'muted', text: 'Pedido ' + d.pedido + (d.cliente ? ' · ' + d.cliente : '') }));
    caja.appendChild(el('h1', { text: d.titulo }));
    if (d.detalle) caja.appendChild(el('p', { text: d.detalle }));
    if (!d.cancelado) {
      var actual = -1;
      d.pasos.forEach(function (p, i) { if (p.hecho) actual = i; });
      var lista = el('ol', { class: 'pasos', 'aria-label': 'Estado del pedido' });
      d.pasos.forEach(function (p, i) {
        var clase = (p.hecho ? 'hecho' : '') + (i === actual ? ' actual' : '');
        var li = el('li', { class: clase.trim() }, [el('span', { class: 'punto', 'aria-hidden': 'true', text: p.hecho ? '✓' : '' }), el('span', { class: 'texto', text: p.texto + (p.hecho ? '' : ' (pendiente)') })]);
        if (i === actual) li.setAttribute('aria-current', 'step');
        lista.appendChild(li);
      });
      caja.appendChild(lista);
    }
    var filas = [];
    if (d.remito) filas.push(['Remito', d.remito + (d.fecha_remito ? ' del ' + fecha(d.fecha_remito) : '')]);
    if (d.expreso) filas.push(['Expreso', d.expreso]);
    if (d.guia) filas.push(['Número de guía', d.guia]);
    if (d.bultos) filas.push(['Bultos', String(d.bultos)]);
    if (d.fecha_despacho && !d.retiro) filas.push(['Salió el', fecha(d.fecha_despacho)]);
    if (d.retiro && d.deposito) filas.push(['Se retira en', d.deposito]);
    if (d.fecha_entrega) filas.push([d.retiro ? 'Retirado el' : 'Entregado el', fecha(d.fecha_entrega)]);
    if (filas.length) {
      var dl = el('dl', { class: 'datos' });
      filas.forEach(function (f) { dl.appendChild(el('dt', { text: f[0] })); dl.appendChild(el('dd', { text: f[1] })); });
      caja.appendChild(dl);
    }
    if (d.link_expreso) caja.appendChild(el('a', { class: 'boton', href: d.link_expreso, target: '_blank', rel: 'noopener noreferrer', text: 'Seguir el envío en la página del expreso' }));
  }
  function cargar() {
    if (!/^\d+-[A-Za-z0-9_-]{16}$/.test(token)) return error('El link está incompleto. Pedile uno nuevo a quien te atendió.');
    fetch('/api/seguimiento/ver?t=' + encodeURIComponent(token), { cache: 'no-store' })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'Respuesta inesperada.' }; }); })
      .then(function (d) { if (d && d.ok) mostrar(d); else error((d && d.error) || 'Probá de nuevo en un rato.'); })
      .catch(function () { error('Sin conexión. Probá de nuevo en un rato.'); });
  }
  cargar();
  setInterval(function () { if (!document.hidden) cargar(); }, 5 * 60 * 1000);
})();
