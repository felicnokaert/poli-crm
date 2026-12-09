// Link de Nicolás (factura POLIOCHO 0003): ve los pedidos de MAS TIN que cargan los comerciales. Solo lectura.
// La clave va en el # de la dirección y se manda en el encabezado X-Mastin-Key (lib/mastin-remitos.mjs, ruta 'pedidos').
(function () {
  var clave = (new URLSearchParams(location.hash.replace(/^#/, '')).get('k')) || '';
  var $ = function (id) { return document.getElementById(id); };
  var para = $('para'), lista = $('lista'), filtros = $('filtros');
  var pedidos = [], filtro = 'para-facturar';

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') node.textContent = attrs[k];
      else if (k === 'class') node.className = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return node;
  }
  function fechaAR(iso) { if (!iso) return ''; var d = new Date(new Date(iso).getTime() - 3 * 3600000).toISOString().slice(0, 10).split('-'); return d[2] + '/' + d[1]; }
  function kg(n) { return Number(n || 0).toLocaleString('es-AR') + ' kg'; }
  function cuit(c) { var d = String(c || '').replace(/\D/g, ''); return d.length === 11 ? d.slice(0, 2) + '-' + d.slice(2, 10) + '-' + d.slice(10) : c; }

  function copiar(texto, boton) {
    var ok = function () { var t = boton.textContent; boton.textContent = 'Copiado'; setTimeout(function () { boton.textContent = t; }, 1200); };
    if (navigator.clipboard) navigator.clipboard.writeText(texto).then(ok).catch(function () {});
  }

  function tarjeta(p) {
    var datos = [];
    if (p.cuit) {
      var b = el('button', { type: 'button', class: 'copiar', text: 'Copiar' });
      b.addEventListener('click', function () { copiar(String(p.cuit).replace(/\D/g, ''), b); });
      datos.push(el('span', {}, ['CUIT: ', el('b', { text: cuit(p.cuit) }), ' ', b]));
    }
    datos.push(el('span', {}, [(datos.length ? ' · ' : '') + 'Vendedor: ', el('b', { text: p.vendedor || '—' })]));
    var renglones = el('ul', { class: 'renglones' }, (p.renglones || []).map(function (r) {
      return el('li', {}, [el('b', { text: kg(r.kg) }), ' ' + r.nombre + (r.codigo ? ' (' + r.codigo + ')' : '') + (r.tambores ? ' · ' + r.tambores + ' tambor' + (r.tambores === 1 ? '' : 'es') : '')]);
    }));
    var extra = [];
    if (p.descuento) extra.push(el('p', { class: 'datos' }, ['Descuento: ', el('b', { text: p.descuento + ' %' })]));
    extra.push(el('p', { class: 'datos' }, ['Entrega: ', el('b', { text: p.entrega }), ' · Destino: ', el('b', { text: p.destino })]));
    if (p.mail) extra.push(el('p', { class: 'datos' }, ['Mail del cliente: ', el('b', { text: p.mail })]));
    if (p.nota) extra.push(el('p', { class: 'datos' }, ['Nota: ', el('b', { text: p.nota })]));
    if (p.estado === 'facturado') extra.push(el('p', { class: 'msg ok', text: 'Facturado' + (p.factura ? ': ' + p.factura : '') }));
    return el('li', { class: 'remito' }, [
      el('h2', {}, [el('span', { text: p.cliente || 'Sin cliente' }), el('small', { text: 'Pedido #' + (p.numero || '') + (p.fecha ? ' · ' + fechaAR(p.fecha) : '') })]),
      el('p', { class: 'datos' }, datos),
      renglones,
    ].concat(extra));
  }

  function dibujar() {
    lista.textContent = '';
    var ver = pedidos.filter(function (p) { return p.estado === filtro; });
    if (!ver.length) lista.appendChild(el('li', { class: 'muted', text: filtro === 'facturado' ? 'No hay pedidos facturados en los últimos 14 días.' : 'No hay pedidos para facturar.' }));
    ver.forEach(function (p) { lista.appendChild(tarjeta(p)); });
  }

  filtros.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-f]');
    if (!b) return;
    filtro = b.getAttribute('data-f');
    Array.prototype.forEach.call(filtros.querySelectorAll('button'), function (x) { x.setAttribute('aria-selected', String(x === b)); });
    dibujar();
  });

  function cargar() {
    return fetch('/api/mastin/pedidos', { headers: { 'X-Mastin-Key': clave } })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'No se pudo leer la respuesta.' }; }); })
      .then(function (b) {
        if (!b || !b.ok) { para.textContent = (b && b.error) || 'Este link no es válido o fue cortado.'; return; }
        pedidos = b.pedidos || [];
        var abiertos = pedidos.filter(function (p) { return p.estado === 'para-facturar'; }).length;
        para.textContent = abiertos ? 'Hay ' + abiertos + ' pedido' + (abiertos === 1 ? '' : 's') + ' para facturar.' : 'No hay pedidos pendientes.';
        filtros.hidden = false;
        dibujar();
      }).catch(function () { para.textContent = 'No hay conexión. Probá de nuevo en un rato.'; });
  }

  if (!/^[A-Za-z0-9_-]{32,80}$/.test(clave)) { para.textContent = 'Este link no es válido. Pedile uno nuevo a Poliplast.'; return; }
  cargar();
  // Se actualiza sola al volver a la pestaña (no cada X minutos, para no gastar).
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') cargar(); });
})();
