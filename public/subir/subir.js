// Carga pública de comprobantes por enlace (Cobros → Enlaces de carga). Sin usuario: el enlace (?t=) habilita subir.
(function () {
  var token = new URLSearchParams(location.search).get('t') || '';
  var $ = function (id) { return document.getElementById(id); };
  var form = $('form'), para = $('para'), archivos = $('archivos'), enviar = $('enviar'), lista = $('lista'), quien = $('quien');
  try { quien.value = localStorage.getItem('poliplast-subir-quien') || ''; } catch (e) { /* sin almacenamiento */ }

  function mostrarError(texto) { para.textContent = texto; para.className = 'muted'; form.hidden = true; }

  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) { mostrarError('Este enlace no es válido. Pedile uno nuevo a Poliplast.'); return; }
  fetch('/api/cobros-carga?t=' + encodeURIComponent(token)).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (b) {
    if (!b || !b.ok) return mostrarError((b && b.aviso) || 'Este enlace no es válido o fue desactivado.');
    para.textContent = 'Enlace de ' + b.nombre + '. Subí la foto o el PDF y listo: lo revisa administración.';
    form.hidden = false;
  }).catch(function () { mostrarError('No hay conexión. Probá de nuevo en un rato.'); });

  archivos.addEventListener('change', function () { enviar.disabled = !archivos.files.length; });

  function achicar(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 900000) return Promise.resolve(file);
    return new Promise(function (resolve) {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        var escala = Math.min(1, 2000 / Math.max(img.width, img.height));
        var c = document.createElement('canvas');
        c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (blob) { resolve(blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }
  function base64(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result).split(',')[1] || ''); };
      fr.onerror = reject;
      fr.readAsDataURL(file);
    });
  }
  function fila(nombre) { var li = document.createElement('li'); li.innerHTML = '<b></b><span>Enviando…</span>'; li.firstChild.textContent = nombre; lista.prepend(li); return li; }
  function estado(li, ok, texto) { li.className = ok ? 'ok' : 'error'; li.lastChild.textContent = texto; }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var files = Array.prototype.slice.call(archivos.files);
    if (!files.length) return;
    try { localStorage.setItem('poliplast-subir-quien', quien.value.trim()); } catch (e) { /* sin almacenamiento */ }
    enviar.disabled = true; archivos.disabled = true;
    var cadena = Promise.resolve();
    files.forEach(function (original) {
      var li = fila(original.name);
      cadena = cadena.then(function () {
        return achicar(original).then(function (file) {
          if (file.size > 3 * 1024 * 1024) { estado(li, false, 'Pesa más de 3 MB: sacale una foto o mandá un PDF más liviano.'); return; }
          return base64(file).then(function (data) {
            return fetch('/api/cobros-carga', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: token, quien: quien.value.trim(), name: file.name, mime: file.type, file: data }) });
          }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (b) {
            if (!b || !b.ok) return estado(li, false, (b && b.aviso) || 'No se pudo enviar. Probá de nuevo.');
            estado(li, true, b.repetido ? 'Ya lo teníamos (este archivo ya se había enviado).' : 'Recibido. ¡Gracias!');
          });
        }).catch(function () { estado(li, false, 'No se pudo enviar (sin conexión). Probá de nuevo.'); });
      });
    });
    cadena.then(function () { archivos.value = ''; archivos.disabled = false; enviar.disabled = true; });
  });
})();
