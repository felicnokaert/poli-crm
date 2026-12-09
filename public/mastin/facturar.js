// Link de Nicolás (factura POLIOCHO 0003): ve los pedidos de MAS TIN que cargan los comerciales. Antes de facturar
// puede devolverlo al comercial o editarlo (expreso, mail, descuento, nota y tambores). Nada más.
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
    if (p.estado === 'para-facturar') {
      if (p.devolver) extra.push(el('p', { class: 'aviso', text: p.vendedor + ' te pide que se lo devuelvas' + (p.devolver.motivo ? ': ' + p.devolver.motivo : '') + '. Si todavía no lo facturaste, tocá «Devolver».' }));
      extra.push(acciones(p));
    }
    return el('li', { class: 'remito' }, [
      el('h2', {}, [el('span', { text: p.cliente || 'Sin cliente' }), el('small', { text: 'Pedido #' + (p.numero || '') + (p.fecha ? ' · ' + fechaAR(p.fecha) : '') })]),
      el('p', { class: 'datos' }, datos),
      renglones,
    ].concat(extra));
  }

  function cambiar(body, msg, boton) {
    boton.disabled = true; msg.className = 'msg'; msg.textContent = 'Guardando…';
    return fetch('/api/mastin/pedido-cambio', { method: 'POST', headers: { 'X-Mastin-Key': clave, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'No se pudo leer la respuesta.' }; }); })
      .then(function (b) {
        boton.disabled = false;
        if (!b || !b.ok) { msg.className = 'msg error'; msg.textContent = (b && b.error) || 'No se pudo guardar.'; return; }
        msg.className = 'msg ok'; msg.textContent = body.accion === 'devolver' ? 'Devuelto: el comercial lo edita y te lo vuelve a mandar.' : 'Guardado.';
        setTimeout(cargar, 900);
      }).catch(function () { boton.disabled = false; msg.className = 'msg error'; msg.textContent = 'Sin conexión. Probá de nuevo.'; });
  }

  function acciones(p) {
    var msg = el('p', { class: 'msg', role: 'status' });
    var devolver = el('button', { type: 'button', class: 'guardar secundario', text: 'Devolver al comercial' });
    var editar = el('button', { type: 'button', class: 'guardar secundario', text: 'Editar' });
    var caja = el('div', { class: 'editar', hidden: '' });
    devolver.addEventListener('click', function () {
      if (!confirm('¿Devolver el pedido #' + p.numero + ' a ' + p.vendedor + '? Hacelo solo si todavía no lo facturaste.')) return;
      cambiar({ numero: p.numero, accion: 'devolver' }, msg, devolver);
    });
    editar.addEventListener('click', function () {
      if (!caja.hasAttribute('hidden')) { caja.setAttribute('hidden', ''); return; }
      caja.textContent = '';
      var cant = {};
      var filas = (p.renglones || []).filter(function (r) { return r.tambores > 0; }).map(function (r) {
        cant[r.codigo] = r.tambores;
        var n = el('b', { text: String(r.tambores) });
        var kgTxt = el('span', { class: 'muted', text: ' tambores · ' + kg(r.kg) });
        var porTambor = r.kg / r.tambores;
        var mover = function (d) { cant[r.codigo] = Math.max(0, cant[r.codigo] + d); n.textContent = String(cant[r.codigo]); kgTxt.textContent = ' tambores · ' + kg(cant[r.codigo] * porTambor); };
        var menos = el('button', { type: 'button', class: 'mas-menos', 'aria-label': 'Restar ' + r.nombre, text: '−' }); menos.addEventListener('click', function () { mover(-1); });
        var mas = el('button', { type: 'button', class: 'mas-menos', 'aria-label': 'Sumar ' + r.nombre, text: '+' }); mas.addEventListener('click', function () { mover(1); });
        return el('div', { class: 'tambor' }, [el('span', { text: r.nombre }), el('span', { class: 'cuenta' }, [menos, n, kgTxt, mas])]);
      });
      var expreso = el('input', { type: 'text', maxlength: '120', 'aria-label': 'Expreso' }); expreso.value = p.expreso || '';
      var mail = el('input', { type: 'email', maxlength: '160', 'aria-label': 'Mail' }); mail.value = p.mail || '';
      var desc = el('input', { type: 'number', min: '0', max: '50', step: '0.5', 'aria-label': 'Descuento' }); desc.value = String(p.descuento || 0);
      var nota = el('input', { type: 'text', maxlength: '300', 'aria-label': 'Nota' }); nota.value = p.nota || '';
      var guardar = el('button', { type: 'button', class: 'guardar', text: 'Guardar cambios' });
      guardar.addEventListener('click', function () {
        cambiar({ numero: p.numero, accion: 'editar', expreso: expreso.value, mail: mail.value, descuento: desc.value, nota: nota.value, tambores: Object.keys(cant).map(function (c) { return { codigo: c, tambores: cant[c] }; }) }, msg, guardar);
      });
      filas.forEach(function (f) { caja.appendChild(f); });
      [['Expreso', expreso], ['Mail', mail], ['Descuento %', desc], ['Nota', nota]].forEach(function (x) { caja.appendChild(el('label', {}, [x[0], x[1]])); });
      caja.appendChild(guardar);
      caja.removeAttribute('hidden');
    });
    return el('div', {}, [el('div', { class: 'acciones' }, [devolver, editar]), caja, msg]);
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
