// Link de Abigail (MAS TIN): ve los pedidos YA REMITIDOS (cada remito que arma Poliplast) con el cliente, la localidad,
// qué lleva, si retira o con qué expreso va y el remito en PDF. Marca «Sale» (con día), «No sale» o «Ya salió», con nota.
// Sin usuario: la clave va en el # de la dirección y viaja en el encabezado X-Mastin-Key. No ve precios, facturas ni LP.
(function () {
  var clave = (new URLSearchParams(location.hash.replace(/^#/, '')).get('k')) || '';
  var $ = function (id) { return document.getElementById(id); };
  var para = $('para'), lista = $('lista'), filtros = $('filtros');
  var ESTADOS = [['sale', 'Sale'], ['no-sale', 'No sale'], ['salio', 'Ya salió']];
  var pedidos = [], filtro = 'abiertos';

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
  function fechaAR(iso) { if (!iso) return ''; var p = String(iso).slice(0, 10).split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
  function hoy() { var d = new Date(Date.now() - 3 * 3600000); return d.toISOString().slice(0, 10); }
  function estadoTexto(p) {
    if (p.estado === 'sale') return 'Sale el ' + fechaAR(p.fecha_estimada);
    if (p.estado === 'no-sale') return 'No sale';
    if (p.estado === 'salio') return 'Salió' + (p.fecha_estimada ? ' el ' + fechaAR(p.fecha_estimada) : '');
    return 'Sin confirmar';
  }

  function api(ruta, opts) {
    opts = opts || {};
    var headers = { 'X-Mastin-Key': clave };
    if (opts.body) headers['Content-Type'] = 'application/json';
    return fetch('/api/mastin/' + ruta, { method: opts.method || 'GET', headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'No se pudo leer la respuesta.' }; }); });
  }

  // 11/12: remito ANULADO por Poliplast: se muestra con la leyenda grande y sin botones (no se despacha).
  function tarjetaAnulada(p) {
    var datos = [];
    if (p.localidad) datos.push(el('span', {}, ['Iba a: ', el('b', { text: p.localidad })]));
    if (p.pdf) datos.push(el('span', {}, [datos.length ? ' · ' : '', el('a', { class: 'pdf', href: p.pdf, target: '_blank', rel: 'noopener noreferrer', text: 'Ver remito anulado' })]));
    var a = p.anulado || {};
    return el('li', { class: 'remito remito-anulado' }, [
      el('h2', {}, [el('span', { text: p.cliente || 'Sin cliente' }), el('small', { text: 'Remito ' + (p.numero || 's/n') + (p.fecha ? ' · ' + fechaAR(p.fecha) : '') })]),
      el('p', { class: 'sello-anulado', text: 'ANULADO' }),
      el('p', { class: 'datos', text: 'Poliplast anuló este remito' + (a.at ? ' el ' + fechaAR(a.at) : '') + (a.motivo ? ': ' + a.motivo : '') + '. No lo despachen con este número.' }),
      datos.length ? el('p', { class: 'datos' }, datos) : null,
      p.sistemas ? el('p', { class: 'sistemas', text: p.sistemas }) : null,
    ]);
  }

  function tarjeta(p) {
    if (p.estado === 'anulado') return tarjetaAnulada(p);
    var elegido = p.estado === 'pendiente' ? '' : p.estado;
    var fecha = el('input', { type: 'date', min: hoy(), 'aria-label': 'Día en que sale' });
    fecha.value = p.estado === 'sale' ? (p.fecha_estimada || '') : '';
    var campoFecha = el('label', {}, ['Día en que sale', fecha]);
    var nota = el('input', { type: 'text', maxlength: '300', placeholder: 'Ej. falta el isocianato, sale el jueves', 'aria-label': 'Nota para Poliplast' });
    nota.value = p.nota || '';
    var guardar = el('button', { type: 'button', class: 'guardar', text: 'Guardar' });
    var msg = el('p', { class: 'msg', role: 'status' });
    var chip = el('span', { class: 'chip chip-' + p.estado, text: estadoTexto(p) });
    function mostrarFecha() { campoFecha.hidden = elegido !== 'sale'; }
    var botones = ESTADOS.map(function (e) {
      var b = el('button', { type: 'button', 'aria-pressed': String(e[0] === elegido), text: e[1] });
      b.addEventListener('click', function () {
        elegido = e[0];
        botones.forEach(function (x, i) { x.setAttribute('aria-pressed', String(ESTADOS[i][0] === elegido)); });
        mostrarFecha();
        if (elegido === 'sale' && !fecha.value) fecha.focus();
      });
      return b;
    });
    mostrarFecha();
    guardar.addEventListener('click', function () {
      if (!elegido) { msg.className = 'msg error'; msg.textContent = 'Elegí si sale, no sale o ya salió.'; return; }
      if (elegido === 'sale' && !fecha.value) { msg.className = 'msg error'; msg.textContent = 'Poné el día en que sale.'; fecha.focus(); return; }
      guardar.disabled = true; msg.className = 'msg'; msg.textContent = 'Guardando…';
      api('estado', { method: 'POST', body: { id: p.id, estado: elegido, fecha_estimada: elegido === 'sale' ? fecha.value : null, nota: nota.value } }).then(function (b) {
        guardar.disabled = false;
        if (!b || !b.ok) { msg.className = 'msg error'; msg.textContent = (b && b.error) || 'No se pudo guardar.'; return; }
        p.estado = b.remito.estado; p.fecha_estimada = b.remito.fecha_estimada; p.nota = b.remito.nota;
        chip.className = 'chip chip-' + p.estado; chip.textContent = estadoTexto(p);
        msg.className = 'msg ok'; msg.textContent = 'Listo, guardado. Gracias.';
        if ((p.estado === 'salio') !== (filtro === 'salieron')) setTimeout(dibujar, 900);
      }).catch(function () { guardar.disabled = false; msg.className = 'msg error'; msg.textContent = 'Sin conexión. Probá de nuevo.'; });
    });
    var entrega = p.entrega || {};
    var datos = [];
    if (p.localidad) datos.push(el('span', {}, ['Va a: ', el('b', { text: p.localidad })]));
    if (p.pdf) datos.push(el('span', {}, [datos.length ? ' · ' : '', el('a', { class: 'pdf', href: p.pdf, target: '_blank', rel: 'noopener noreferrer', text: 'Ver remito' })]));
    return el('li', { class: 'remito' }, [
      el('h2', {}, [el('span', { text: p.cliente || 'Sin cliente' }), el('small', { text: 'Remito ' + (p.numero || 's/n') + (p.fecha ? ' · ' + fechaAR(p.fecha) : '') })]),
      el('p', { class: 'entrega entrega-' + (entrega.tipo || 'confirmar'), text: entrega.texto || 'A confirmar: ¿retira o expreso?' }),
      datos.length ? el('p', { class: 'datos' }, datos) : null,
      p.sistemas ? el('p', { class: 'sistemas', text: p.sistemas }) : null,
      el('p', { class: 'datos' }, ['Estado: ', chip]),
      el('div', { class: 'estados', role: 'group', 'aria-label': '¿Sale?' }, botones),
      el('div', { class: 'fila' }, [campoFecha, el('label', { class: 'nota' }, ['Nota (opcional)', nota]), guardar]),
      msg,
    ]);
  }

  function dibujar() {
    lista.textContent = '';
    var ver = pedidos.filter(function (p) { return filtro === 'salieron' ? p.estado === 'salio' : p.estado !== 'salio'; });
    if (!ver.length) lista.appendChild(el('li', { class: 'muted', text: filtro === 'salieron' ? 'No salió ninguno en los últimos días.' : 'No hay pedidos por salir.' }));
    ver.forEach(function (p) { lista.appendChild(tarjeta(p)); });
  }

  filtros.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-f]');
    if (!b) return;
    filtro = b.getAttribute('data-f');
    Array.prototype.forEach.call(filtros.querySelectorAll('button'), function (x) { x.setAttribute('aria-selected', String(x === b)); });
    dibujar();
  });

  if (!/^[A-Za-z0-9_-]{32,80}$/.test(clave)) { para.textContent = 'Este link no es válido. Pedile uno nuevo a Poliplast.'; return; }
  api('lista').then(function (b) {
    if (!b || !b.ok) { para.textContent = (b && b.error) || 'Este link no es válido o fue cortado.'; return; }
    pedidos = b.remitos || [];
    para.textContent = pedidos.length ? 'Pedidos que Poliplast ya remitió (últimos 90 días).' : 'Todavía no hay pedidos remitidos.';
    filtros.hidden = false;
    dibujar();
  }).catch(function () { para.textContent = 'No hay conexión. Probá de nuevo en un rato.'; });
})();
