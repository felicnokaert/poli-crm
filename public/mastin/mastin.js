// Link de Abigail (MAS TIN): ve los remitos que carga Poliplast y marca estado y día estimado de salida.
// Sin usuario: la clave va en el # de la dirección (no viaja al servidor en la dirección ni en el Referer); se manda
// en el encabezado X-Mastin-Key. Solo puede ver estos remitos y cambiar estado / fecha / nota.
(function () {
  var clave = (new URLSearchParams(location.hash.replace(/^#/, '')).get('k')) || '';
  var $ = function (id) { return document.getElementById(id); };
  var para = $('para'), lista = $('lista'), filtros = $('filtros');
  var ESTADOS = [['pendiente', 'Pendiente'], ['preparacion', 'En preparación'], ['sale', 'Sale el día'], ['salio', 'Salió']];
  var remitos = [], filtro = 'abiertos';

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

  function api(ruta, opts) {
    opts = opts || {};
    var headers = { 'X-Mastin-Key': clave };
    if (opts.body) headers['Content-Type'] = 'application/json';
    return fetch('/api/mastin/' + ruta, { method: opts.method || 'GET', headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'No se pudo leer la respuesta.' }; }); });
  }

  function tarjeta(r) {
    var elegido = r.estado;
    var fecha = el('input', { type: 'date', min: hoy(), 'aria-label': 'Día estimado de salida' });
    fecha.value = r.fecha_estimada || '';
    var nota = el('input', { type: 'text', maxlength: '300', placeholder: 'Ej. falta el isocianato, sale con TNG', 'aria-label': 'Nota para Poliplast' });
    nota.value = r.nota || '';
    var guardar = el('button', { type: 'button', class: 'guardar', text: 'Guardar' });
    var msg = el('p', { class: 'msg', role: 'status' });
    var botones = ESTADOS.map(function (e) {
      var b = el('button', { type: 'button', 'aria-pressed': String(e[0] === elegido), text: e[1] });
      b.addEventListener('click', function () {
        elegido = e[0];
        botones.forEach(function (x, i) { x.setAttribute('aria-pressed', String(ESTADOS[i][0] === elegido)); });
        if (elegido === 'sale' && !fecha.value) fecha.focus();
      });
      return b;
    });
    guardar.addEventListener('click', function () {
      if (elegido === 'sale' && !fecha.value) { msg.className = 'msg error'; msg.textContent = 'Poné el día en que sale.'; fecha.focus(); return; }
      guardar.disabled = true; msg.className = 'msg'; msg.textContent = 'Guardando…';
      api('estado', { method: 'POST', body: { id: r.id, estado: elegido, fecha_estimada: fecha.value || null, nota: nota.value } }).then(function (b) {
        guardar.disabled = false;
        if (!b || !b.ok) { msg.className = 'msg error'; msg.textContent = (b && b.error) || 'No se pudo guardar.'; return; }
        Object.assign(r, b.remito);
        msg.className = 'msg ok'; msg.textContent = 'Listo, guardado. Gracias.';
        if ((r.estado === 'salio') !== (filtro === 'salieron')) setTimeout(dibujar, 900);
      }).catch(function () { guardar.disabled = false; msg.className = 'msg error'; msg.textContent = 'Sin conexión. Probá de nuevo.'; });
    });
    var datos = [];
    if (r.localidad) datos.push(el('span', {}, ['Destino: ', el('b', { text: r.localidad })]));
    if (r.transporte) datos.push(el('span', {}, [' · Transporte: ', el('b', { text: r.transporte })]));
    if (r.pdf) datos.push(el('span', {}, [' · ', el('a', { class: 'pdf', href: r.pdf, target: '_blank', rel: 'noopener noreferrer', text: 'Ver remito' })]));
    return el('li', { class: 'remito' }, [
      el('h2', {}, [el('span', { text: r.cliente || 'Sin cliente' }), el('small', { text: 'Remito ' + (r.numero || 's/n') + (r.fecha ? ' · ' + fechaAR(r.fecha) : '') })]),
      el('p', { class: 'datos' }, datos),
      r.sistemas ? el('p', { class: 'sistemas', text: r.sistemas }) : null,
      el('div', { class: 'estados', role: 'group', 'aria-label': 'Estado' }, botones),
      el('div', { class: 'fila' }, [el('label', {}, ['Día estimado de salida', fecha]), el('label', { class: 'nota' }, ['Nota (opcional)', nota]), guardar]),
      msg,
    ]);
  }

  function dibujar() {
    lista.textContent = '';
    var ver = remitos.filter(function (r) { return filtro === 'salieron' ? r.estado === 'salio' : r.estado !== 'salio'; });
    if (!ver.length) lista.appendChild(el('li', { class: 'muted', text: filtro === 'salieron' ? 'Todavía no salió ninguno.' : 'No hay remitos por salir.' }));
    ver.forEach(function (r) { lista.appendChild(tarjeta(r)); });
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
    remitos = b.remitos || [];
    para.textContent = remitos.length ? 'Estos son los remitos de los últimos 90 días.' : 'Todavía no hay remitos cargados.';
    filtros.hidden = false;
    dibujar();
  }).catch(function () { para.textContent = 'No hay conexión. Probá de nuevo en un rato.'; });
})();
