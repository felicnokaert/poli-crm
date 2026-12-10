// Link de Nicolás (factura POLIOCHO 0003): ve los pedidos de MAS TIN que cargan los comerciales. Antes de facturar
// puede devolverlo al comercial o editarlo (expreso, mail, descuento, nota y tambores). Nada más.
// La clave va en el # de la dirección y se manda en el encabezado X-Mastin-Key (lib/mastin-remitos.mjs, ruta 'pedidos').
(function () {
  var clave = (new URLSearchParams(location.hash.replace(/^#/, '')).get('k')) || '';
  var $ = function (id) { return document.getElementById(id); };
  var para = $('para'), lista = $('lista'), filtros = $('filtros'), lpCaja = $('lp');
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
    if (p.estado === 'facturado') extra.push(el('p', { class: 'msg ok', text: (p.automatico ? 'Facturado automáticamente con ' : 'Facturado con ') + (p.factura || 'la factura 0003') + (p.factura_fecha ? ' del ' + fechaAR(p.factura_fecha + 'T12:00:00Z') : '') + (p.automatico ? '. No tenés que marcar nada.' : '.') }));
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
    var borrador = el('button', { type: 'button', class: 'guardar', text: 'Generar borrador en Contabilium' });
    var cajaB = el('div', { class: 'editar', hidden: '' });
    borrador.addEventListener('click', function () {
      if (!cajaB.hasAttribute('hidden')) { cajaB.setAttribute('hidden', ''); return; }
      vistaBorrador(p, cajaB, {});
    });
    return el('div', {}, [el('div', { class: 'acciones' }, [borrador, devolver, editar]), cajaB, caja, msg]);
  }

  // Borrador de factura POLIOCHO 0003 (cuenta corriente, en dólares). La app NUNCA emite: Nicolás revisa y emite.
  function pedirBorrador(body) {
    return fetch('/api/mastin/pedido-borrador', { method: 'POST', headers: { 'X-Mastin-Key': clave, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'No se pudo leer la respuesta.' }; }); });
  }
  function usd2(n) { return n == null ? '—' : 'US$ ' + Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function vistaBorrador(p, caja, precios) {
    caja.textContent = 'Armando el borrador…';
    caja.removeAttribute('hidden');
    pedirBorrador({ numero: p.numero, precios: precios }).then(function (b) {
      caja.textContent = '';
      var v = b.vista;
      if (!v) { caja.appendChild(el('p', { class: 'msg error', text: b.error || 'No se pudo armar.' })); return; }
      if (v.previo) {
        caja.appendChild(el('p', { class: 'msg ok', text: 'Ya se creó el borrador de este pedido' + (v.previo.id ? ' (id ' + v.previo.id + ')' : '') + (v.previo.at ? ' el ' + fechaAR(v.previo.at) : '') + '. Buscalo en Contabilium entre los borradores, revisalo y emitilo.' }));
        return;
      }
      caja.appendChild(el('p', { class: 'datos' }, ['Poliocho 0003 · ', el('b', { text: v.tipoFc }), ' · Cliente: ', el('b', { text: v.cliente ? v.cliente.nombre : '—' }), ' · Cuenta corriente · Dólar BNA ', el('b', { text: v.tc ? '$ ' + Number(v.tc).toLocaleString('es-AR') : '—' })]));
      var inputs = {};
      (v.renglones || []).forEach(function (r) {
        var inp = el('input', { type: 'text', inputmode: 'decimal', value: r.precio == null ? '' : String(r.precio).replace('.', ','), 'aria-label': 'Precio por kilo de ' + r.codigo });
        inputs[r.codigo] = inp;
        caja.appendChild(el('label', {}, [r.kg.toLocaleString('es-AR') + ' kg ' + r.codigo + ' · US$/kg sin IVA (' + (r.origen === 'lista' ? 'precio de lista' : r.origen === 'corregido' ? 'corregido' : 'falta') + ')', inp]));
      });
      if (v.descuento) caja.appendChild(el('p', { class: 'datos' }, ['Bonificación: ', el('b', { text: v.descuento + ' %' })]));
      caja.appendChild(el('p', { class: 'datos' }, ['Neto ', el('b', { text: usd2(v.neto) }), ' · Con IVA 21 % ', el('b', { text: usd2(v.total) })]));
      (v.avisos || []).forEach(function (a) { caja.appendChild(el('p', { class: 'aviso', text: a })); });
      (v.errores || []).forEach(function (a) { caja.appendChild(el('p', { class: 'msg error', text: a })); });
      var leerPrecios = function () { var out = {}; Object.keys(inputs).forEach(function (k) { if (inputs[k].value.trim()) out[k] = inputs[k].value.trim(); }); return out; };
      var recalcular = el('button', { type: 'button', class: 'guardar secundario', text: 'Recalcular con estos precios' });
      recalcular.addEventListener('click', function () { vistaBorrador(p, caja, leerPrecios()); });
      var crear = el('button', { type: 'button', class: 'guardar', text: 'Crear el borrador' });
      var msg = el('p', { class: 'msg', role: 'status' });
      crear.addEventListener('click', function () {
        if (!confirm('¿Crear el borrador del pedido #' + p.numero + ' en Contabilium? Queda sin emitir: lo emitís vos.')) return;
        crear.disabled = true; msg.className = 'msg'; msg.textContent = 'Creando…';
        pedirBorrador({ numero: p.numero, precios: leerPrecios(), confirmar: true }).then(function (r) {
          crear.disabled = false;
          if (!r.ok) { msg.className = 'msg error'; msg.textContent = r.error || 'No se pudo crear.'; return; }
          var c = r.creado || {};
          if (c.aviso) { msg.className = 'msg error'; msg.textContent = c.aviso; return; }
          msg.className = 'msg ok';
          msg.textContent = (c.yaCreado ? 'Ya estaba creado' : 'Listo: borrador creado') + (c.id ? ' (id ' + c.id + ')' : '') + '. Revisalo en Contabilium y emitilo. Cuando sale la factura, el pedido pasa solo a «facturado».';
          crear.disabled = true;
        }).catch(function () { crear.disabled = false; msg.className = 'msg error'; msg.textContent = 'Sin conexión. Probá de nuevo.'; });
      });
      if ((v.errores || []).length) crear.disabled = true;
      caja.appendChild(el('div', { class: 'acciones' }, [recalcular, crear]));
      caja.appendChild(msg);
    }).catch(function () { caja.textContent = 'Sin conexión. Probá de nuevo.'; });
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
    var esLp = filtro === 'lp';
    lista.hidden = esLp; lpCaja.hidden = !esLp;
    if (esLp) cargarLp(); else dibujar();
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

  // ── LP: cuenta de venta y líquido producto (9/12). El servidor arma la LP, el control OK/DIF y el PDF.
  var lp = { facturas: [], elegidas: {}, tcs: {}, pu: {}, numero: '', fecha: '', modo: 'completo', armado: null, lps: [], talonario: null };
  function usd(n) { return n == null ? '—' : 'US$ ' + Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function pesos(n) { return n == null ? '—' : '$ ' + Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function hoy() { return new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); }
  function post(ruta, body) {
    return fetch('/api/mastin/' + ruta, { method: 'POST', headers: { 'X-Mastin-Key': clave, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }
  function cuerpoLp(extra) {
    var ids = Object.keys(lp.elegidas).filter(function (k) { return lp.elegidas[k]; });
    var b = { facturas: ids, numero: lp.numero, fecha: lp.fecha, tcs: lp.tcs, pu: lp.pu, modo: lp.modo };
    Object.keys(extra || {}).forEach(function (k) { b[k] = extra[k]; });
    return b;
  }
  function cargarLp() {
    lpCaja.textContent = 'Cargando facturas…';
    return fetch('/api/mastin/lp-facturas', { headers: { 'X-Mastin-Key': clave } })
      .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
      .then(function (b) {
        if (!b || !b.ok) { lpCaja.textContent = (b && b.error) || 'No se pudo leer.'; return; }
        lp.facturas = b.facturas || []; lp.elegidas = {}; lp.armado = null; lp.tcs = {}; lp.pu = {};
        lp.numero = b.siguiente || ''; lp.fecha = hoy(); lp.lps = b.lps || []; lp.talonario = b.talonario || null;
        dibujarLp();
      }).catch(function () { lpCaja.textContent = 'No hay conexión. Probá de nuevo.'; });
  }
  function clientesElegidos() {
    var set = {};
    lp.facturas.forEach(function (f) { if (lp.elegidas[f.id]) set[f.cliente] = 1; });
    return Object.keys(set).length;
  }
  function dibujarLp() {
    lpCaja.textContent = '';
    if (lp.talonario && lp.talonario.texto) lpCaja.appendChild(el('p', { class: 'aviso', text: lp.talonario.texto }));
    lpCaja.appendChild(el('p', { class: 'muted', text: 'Elegí las facturas 0003 que todavía no están en una LP (de 1 a 5 clientes) y tocá «Armar LP».' }));
    if (!lp.facturas.length) lpCaja.appendChild(el('p', { class: 'muted', text: 'Todas las facturas 0003 de los últimos 45 días ya están en una LP.' }));
    lp.facturas.forEach(function (f) {
      var box = el('input', { type: 'checkbox' }); box.checked = !!lp.elegidas[f.id];
      box.addEventListener('change', function () { lp.elegidas[f.id] = box.checked; lp.armado = null; dibujarLp(); });
      lpCaja.appendChild(el('label', { class: 'elegir' }, [box, el('span', {}, [el('b', { text: f.cliente }), el('small', { class: 'muted', text: f.numero + ' · ' + fechaAR(f.fecha + 'T12:00:00Z') + ' · ' + f.productos })])]));
    });
    var n = clientesElegidos();
    var numero = el('input', { type: 'text', 'aria-label': 'Número de LP' }); numero.value = lp.numero;
    numero.addEventListener('change', function () { lp.numero = numero.value.trim(); });
    var fecha = el('input', { type: 'date', 'aria-label': 'Fecha' }); fecha.value = lp.fecha;
    fecha.addEventListener('change', function () { lp.fecha = fecha.value; });
    lpCaja.appendChild(el('div', { class: 'dos' }, [el('label', {}, ['Número de LP', numero]), el('label', {}, ['Fecha', fecha])]));
    var armar = el('button', { type: 'button', class: 'guardar', text: n ? 'Armar LP (' + n + ' cliente' + (n === 1 ? '' : 's') + ')' : 'Armar LP' });
    armar.disabled = !n || n > 5;
    var msg = el('p', { class: 'msg', role: 'status' });
    armar.addEventListener('click', function () { armarLp(msg, armar); });
    lpCaja.appendChild(el('div', { class: 'acciones' }, [armar]));
    if (n > 5) lpCaja.appendChild(el('p', { class: 'aviso', text: 'Una LP lleva hasta 5 clientes.' }));
    lpCaja.appendChild(msg);
    if (lp.armado) lpCaja.appendChild(vistaLp(lp.armado));
    if (lp.lps.length) lpCaja.appendChild(el('p', { class: 'muted chico', text: 'Últimas LP: ' + lp.lps.slice(0, 5).map(function (l) { return l.numero + ' (' + l.clientes.join(', ') + ')'; }).join(' · ') }));
  }
  function armarLp(msg, boton) {
    boton.disabled = true; msg.className = 'msg'; msg.textContent = 'Armando…';
    return post('lp-armar', cuerpoLp()).then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
      .then(function (b) {
        boton.disabled = false;
        if (!b || !b.ok) { msg.className = 'msg error'; msg.textContent = (b && b.error) || 'No se pudo armar.'; return; }
        lp.armado = b; msg.textContent = ''; dibujarLp();
      }).catch(function () { boton.disabled = false; msg.className = 'msg error'; msg.textContent = 'Sin conexión.'; });
  }
  // 9/12: el T.C. de la LP es el dólar DIVISA BNA del día de la factura (el de Contabilium es billete y no se usa).
  function fuenteTc(blq) {
    var fuente = blq.tcFuente === 'manual' ? 'Escrito a mano' + (blq.tcDivisa ? ' · ' + blq.tcDivisaTexto + ': ' + pesos(blq.tcDivisa) : '')
      : blq.tcFuente === 'divisa' ? blq.tcDivisaTexto : 'Sin dólar divisa guardado del ' + blq.fecha + ': escribilo a mano';
    return fuente + ' · Billete en Contabilium ' + (blq.tcFactura ? pesos(blq.tcFactura) : 'sin dato') + ' (no se usa)';
  }
  var COLS = [['descrip', 'Descrip'], ['cant', 'Cant.'], ['precio', 'Precio vta'], ['importe', 'Importe vta'], ['pu', 'P.U. Liq.'], ['neto', 'Imp. neto'], ['tc', 'T.C.']];
  function vistaLp(b) {
    var d = b.doc;
    var caja = el('div', { class: 'lp' });
    d.bloques.forEach(function (blq, i) {
      var ctrl = (b.control.bloques[i] || { filas: [] }).filas;
      var tc = el('input', { type: 'number', step: '0.01', inputmode: 'decimal', 'aria-label': 'Dólar de ' + blq.factura }); tc.value = lp.tcs[blq.factura] != null ? String(lp.tcs[blq.factura]) : String(blq.tc || ''); tc.placeholder = 'Escribilo a mano';
      tc.addEventListener('change', function () { lp.tcs[blq.factura] = tc.value; });
      var filas = blq.filas.map(function (f) {
        var pu = el('input', { type: 'number', step: '0.01', inputmode: 'decimal', 'aria-label': 'P.U. Liq. ' + f.codigo }); pu.value = f.rendicion == null ? '' : String(f.rendicion);
        pu.addEventListener('change', function () { lp.pu[blq.factura + '|' + f.codigo] = pu.value; });
        return el('div', { class: 'fila-lp' }, [el('span', {}, [el('b', { text: f.descripcion }), ' · ' + kg(f.cantidad) + ' · venta ' + usd(f.precio) + '/kg · comisión ' + usd(f.comision) + ' · neto ' + usd(f.neto)]), el('label', {}, ['P.U. Liq. (lista ' + (b.lista[f.codigo] != null ? usd(b.lista[f.codigo]) : 'sin precio') + ')', pu])]);
      });
      var tabla = el('table', { class: 'control' }, [
        el('thead', {}, [el('tr', {}, [el('th', { text: 'Producto' })].concat(COLS.map(function (c) { return el('th', { text: c[1] }); })))]),
        el('tbody', {}, ctrl.map(function (x) { return el('tr', {}, [el('th', { text: x.codigo })].concat(COLS.map(function (c) { return el('td', { class: x[c[0]] === 'OK' ? 'ok' : 'dif', text: x[c[0]] }); }))); })),
      ]);
      caja.appendChild(el('div', { class: 'bloque' }, [
        el('b', { text: blq.cliente + ' · CUIT ' + (blq.cuit || '—') + ' · ' + blq.factura }),
        el('label', {}, ['Dólar divisa (t.c.)', tc, el('small', { class: 'muted', text: fuenteTc(blq) })]),
      ].concat(filas).concat([el('div', { class: 'scroll' }, [tabla])])));
    });
    var T = d.totales;
    caja.appendChild(el('div', { class: 'totales' }, [
      el('div', {}, [el('span', { text: 'Total de ventas (sin IVA)' }), el('b', { text: usd(T.venta.usd.sub) })]),
      el('div', {}, [el('span', { text: 'Comisión (sin IVA)' }), el('b', { text: usd(T.comision.usd.sub) })]),
      el('div', {}, [el('span', { text: 'Ventas netas a MAS-TIN con IVA' }), el('b', { text: usd(T.neto.usd.total) + ' · ' + pesos(T.neto.ars.total) })]),
    ]));
    var avisos = (b.avisos || []).concat(b.control.difs || []);
    if (avisos.length) caja.appendChild(el('p', { class: 'aviso', text: (b.control.ok ? '' : 'Hay diferencias (DIF): ') + avisos.join(' · ') }));
    caja.appendChild(el('div', { class: 'radios', role: 'radiogroup', 'aria-label': 'Tipo de PDF' }, [['completo', 'Igual a la LP real (original y duplicado)'], ['preimpreso', 'Solo los datos, para un talonario ya impreso']].map(function (o) {
      var r = el('input', { type: 'radio', name: 'lp-modo' }); r.checked = lp.modo === o[0];
      r.addEventListener('change', function () { lp.modo = o[0]; });
      return el('label', {}, [r, o[1]]);
    })));
    var msg = el('p', { class: 'msg', role: 'status' });
    var recalcular = el('button', { type: 'button', class: 'guardar secundario', text: 'Recalcular con los cambios' });
    recalcular.addEventListener('click', function () { armarLp(msg, recalcular); });
    var ver = el('button', { type: 'button', class: 'guardar secundario', text: 'Solo ver el PDF' });
    ver.addEventListener('click', function () { bajarPdf(false, msg, ver); });
    var guardar = el('button', { type: 'button', class: 'guardar', text: 'Guardar LP y descargar PDF' });
    guardar.addEventListener('click', function () {
      if (!b.control.ok && !confirm('El control tiene diferencias (DIF). ¿Guardar igual?')) return;
      bajarPdf(true, msg, guardar);
    });
    caja.appendChild(el('div', { class: 'acciones' }, [guardar, ver, recalcular]));
    caja.appendChild(msg);
    return caja;
  }
  function bajarPdf(guardar, msg, boton) {
    boton.disabled = true; msg.className = 'msg'; msg.textContent = guardar ? 'Guardando…' : 'Armando el PDF…';
    return post('lp-pdf', cuerpoLp({ guardar: guardar })).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (b) { throw new Error((b && b.error) || 'No se pudo.'); });
      return r.blob();
    }).then(function (blob) {
      boton.disabled = false;
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a'); a.href = url; a.download = 'LP ' + (lp.numero || 'sin-numero') + '.pdf'; a.click();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      msg.className = 'msg ok'; msg.textContent = guardar ? 'LP ' + lp.numero + ' guardada.' : 'PDF descargado (no se guardó).';
      if (guardar) setTimeout(cargarLp, 1200);
    }).catch(function (e) { boton.disabled = false; msg.className = 'msg error'; msg.textContent = e.message || 'Sin conexión.'; });
  }

  if (!/^[A-Za-z0-9_-]{32,80}$/.test(clave)) { para.textContent = 'Este link no es válido. Pedile uno nuevo a Poliplast.'; return; }
  cargar();
  // Se actualiza sola al volver a la pestaña (no cada X minutos, para no gastar).
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') cargar(); });
})();
