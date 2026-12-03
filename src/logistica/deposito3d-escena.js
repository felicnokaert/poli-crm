// Depósito 3D — escena «lo más realista posible» (02/12, Felipe) sin perder liviandad:
// - piso de hormigón (una sola textura chica, hecha en el momento) con líneas amarillas a los lados de cada pasillo;
// - racks con columnas perforadas (la misma textura chica), largueros naranjas por módulo y nivel, y bastidores con
//   travesaños horizontales y diagonales;
// - pallets de madera con cajas o bidones arriba (bidones para químicos), del color de su familia;
// - carteles colgando para cada zona y cada pasillo;
// - todo con InstancedMesh (una forma por tipo de pieza) y sombras suaves solo en la compu.
// No importa three: lo recibe (se carga recién al entrar a la pantalla).
import { colorFamilia } from './deposito3d.mjs';
import { COLORES_RACK } from './deposito3d-config.mjs';

const QUIMICOS = /poliuret|resina|impermeab|poliurea|isociana|poliol|quim|penosil/i;

/** Una textura chica (64×64) con: arriba hormigón con grano, abajo la chapa perforada de la columna. */
function texturas(THREE) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  // hormigón
  g.fillStyle = '#9a9a9c'; g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 900; i += 1) { const v = 130 + Math.floor(Math.random() * 50); g.fillStyle = `rgb(${v},${v},${v + 2})`; g.fillRect(Math.random() * 64, Math.random() * 64, 1, 1); }
  const hormigon = new THREE.CanvasTexture(c);
  hormigon.wrapS = hormigon.wrapT = THREE.RepeatWrapping;
  const p = document.createElement('canvas');
  p.width = 16; p.height = 64;
  const h = p.getContext('2d');
  h.fillStyle = '#ffffff'; h.fillRect(0, 0, 16, 64);
  h.fillStyle = '#2a2a2a';
  for (let y = 4; y < 64; y += 8) h.fillRect(6, y, 4, 4); // perforaciones (huecos cuadrados cada 8 px)
  const perforada = new THREE.CanvasTexture(p);
  perforada.wrapS = perforada.wrapT = THREE.RepeatWrapping;
  return { hormigon, perforada };
}

/** 02/12: rótulo pintado en el piso (amarillo, letras negras), acostado. */
function rotuloPiso(THREE, texto) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#facc15'; g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#111';
  let size = 84;
  g.font = `900 ${size}px system-ui, sans-serif`;
  while (g.measureText(texto).width > 236 && size > 20) { size -= 4; g.font = `900 ${size}px system-ui, sans-serif`; }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(texto, 128, 68);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.55), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.92 }));
  mesh.rotation.x = -Math.PI / 2;
  const grupo = new THREE.Group();
  grupo.add(mesh);
  grupo.userData.mesh = mesh;
  return grupo;
}

function cartel(THREE, texto, { ancho = 1.6, rojo = false } = {}) {
  const c = document.createElement('canvas');
  const alto = 0.5;
  c.width = 256; c.height = Math.round((256 * alto) / ancho);
  const g = c.getContext('2d');
  g.fillStyle = rojo ? '#ed1c24' : '#fbbf24'; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#111'; g.lineWidth = 6; g.strokeRect(3, 3, c.width - 6, c.height - 6);
  g.fillStyle = rojo ? '#ffffff' : '#111';
  let size = Math.floor(c.height * 0.62);
  g.font = `800 ${size}px system-ui, sans-serif`;
  while (g.measureText(texto).width > c.width - 20 && size > 10) { size -= 2; g.font = `800 ${size}px system-ui, sans-serif`; }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(texto, c.width / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  const grupo = new THREE.Group();
  const placa = new THREE.Mesh(new THREE.PlaneGeometry(ancho, alto), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  grupo.add(placa);
  const cable = new THREE.MeshBasicMaterial({ color: 0x333333 });
  for (const dx of [-ancho * 0.4, ancho * 0.4]) {
    const hilo = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.8, 0.015), cable);
    hilo.position.set(dx, alto / 2 + 0.4, 0);
    grupo.add(hilo);
  }
  return grupo;
}

/**
 * Arma la escena. plano = maqueta(...) (racks con sus cajas en metros). Devuelve lo que hace falta para tocar, marcar y
 * recorrer los pasillos.
 */
export function construirEscena(THREE, scene, plano, { oscuro = false, sombras = true, colores = {} } = {}) {
  const { hormigon, perforada } = texturas(THREE);
  const recursos = [hormigon, perforada];
  // Piso de hormigón
  const ed = plano.edificio || null;
  const pisoAncho = ed ? ed.ancho : plano.ancho + 8;
  const pisoLargo = ed ? ed.largo : plano.largo + 9;
  hormigon.repeat.set(pisoAncho / 2, pisoLargo / 2);
  const piso = new THREE.Mesh(new THREE.PlaneGeometry(pisoAncho, pisoLargo), new THREE.MeshStandardMaterial({ map: hormigon, color: oscuro ? 0x8a8a8e : 0xcfcfd2, roughness: 0.95, metalness: 0 }));
  piso.rotation.x = -Math.PI / 2;
  piso.position.set(ed ? ed.ancho / 2 : plano.ancho / 2, 0, ed ? ed.largo / 2 : plano.largo / 2 + 1.5);
  piso.receiveShadow = sombras;
  scene.add(piso);

  // Contar piezas para las instancias
  let nPiso = 0; let nCol = 0; let nLar = 0; let nTrav = 0; let nPallet = 0; let nCaja = 0; let nBidon = 0; let nLinea = 0;
  for (const r of plano.racks) {
    // 02/12: con carga real se cuentan los tambores y cajas de verdad; sin carga, los 4 de siempre
    const contar = (b) => { nPallet += 1; if (b.carga) { for (const it of b.carga) { if (it.forma === 'tambor') nBidon += 1; else nCaja += 1; } } else if (QUIMICOS.test(b.familia)) nBidon += 4; else nCaja += 4; };
    if (r.tipo === 'piso') { for (const b of r.cajas) contar(b); continue; }
    const cols = (r.modulos + 1) * 2;
    nCol += cols;
    nLar += r.modulos * r.niveles * 2;
    nTrav += (r.modulos + 1) * Math.max(1, Math.round(r.alto / 1)) * 2; // horizontal + diagonal por tramo de 1 m
    nLinea += r.vacio && !r.tocable ? 0 : 2;
    if (colores[r.zona]) nPiso += 1;
    for (const b of r.cajas) contar(b);
  }
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  // 02/12 (editor del plano): un rack puede estar girado 90°; todo lo suyo gira alrededor de su centro (cx, cz).
  let giro = null;
  const qy = new THREE.Quaternion();
  const yUp = new THREE.Vector3(0, 1, 0);
  const girar = (x, z) => {
    if (!giro) return [x, z];
    const dx = x - giro.cx; const dz = z - giro.cz;
    return [giro.cx + dx * giro.cos + dz * giro.sin, giro.cz - dx * giro.sin + dz * giro.cos];
  };
  const pon = (mesh, i, x, y, z, sx, sy, sz, rot = null) => {
    const [gx, gz] = girar(x, z);
    p.set(gx, y, gz); s.set(sx, sy, sz);
    if (rot) q.setFromEuler(rot); else q.identity();
    if (giro) q.premultiply(qy);
    m4.compose(p, q, s); mesh.setMatrixAt(i, m4);
  };
  const caja = new THREE.BoxGeometry(1, 1, 1);
  const cilindro = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
  recursos.push(caja, cilindro);
  const inst = (geo, mat, n) => { const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, n)); mesh.count = 0; mesh.castShadow = sombras; mesh.receiveShadow = sombras; recursos.push(mat); scene.add(mesh); return mesh; };
  const columnas = inst(caja, new THREE.MeshStandardMaterial({ color: COLORES_RACK.columna, map: perforada, roughness: 0.6, metalness: 0.3 }), nCol);
  const largueros = inst(caja, new THREE.MeshStandardMaterial({ color: COLORES_RACK.larguero, roughness: 0.5, metalness: 0.3 }), nLar);
  const travesanos = inst(caja, new THREE.MeshStandardMaterial({ color: COLORES_RACK.columna, roughness: 0.6, metalness: 0.3 }), nTrav);
  const madera = inst(caja, new THREE.MeshStandardMaterial({ color: 0xb08250, roughness: 0.9 }), nPallet * 4);
  const cajas = inst(caja, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), nCaja);
  const bidones = inst(cilindro, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }), nBidon);
  const lineas = inst(caja, new THREE.MeshBasicMaterial({ color: 0xfacc15 }), nLinea);
  lineas.castShadow = false;
  // 03/12 (Diego): cada zona pintada en el piso con su color («Zonas del depósito»)
  const pisoZona = inst(caja, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: oscuro ? 0.45 : 0.35, depthWrite: false }), nPiso);
  pisoZona.castShadow = false; pisoZona.receiveShadow = false;
  const color = new THREE.Color();
  const carton = new THREE.Color(0xc8a272);

  const tocables = [];
  const marcos = new Map();
  const pasillos = []; // puntos para «caminar»: entrada y fondo de cada pasillo
  const pick = new THREE.MeshBasicMaterial({ visible: false });
  recursos.push(pick);
  for (const r of plano.racks) {
    const ang = ((r.rot || 0) * Math.PI) / 180;
    giro = ang ? { cx: r.cx, cz: r.cz, cos: Math.cos(ang), sin: Math.sin(ang), ang } : null;
    if (giro) qy.setFromAxisAngle(yUp, ang);
    const c = r.columna;
    const z0 = r.z0 || 0; // 02/12: en el galpón real cada tramo empieza donde le toca (antes todos en 0)
    const y0 = r.y0 || 0; // y arriba de la losa, a la altura de la losa
    const conEstructura = r.tipo !== 'piso';
    // Columnas perforadas (adelante y atrás) en cada separación de módulo
    for (let i = 0; conEstructura && i <= r.modulos; i += 1) {
      const z = z0 + i * r.paso + c / 2;
      for (const x of [r.x + c / 2, r.x + r.ancho - c / 2]) pon(columnas, columnas.count++, x, y0 + r.alto / 2, z, c, r.alto, c * 0.8);
      // Bastidor: travesaños horizontales y diagonales entre la columna de adelante y la de atrás, cada 1 m
      const tramos = Math.max(1, Math.round(r.alto / 1));
      const alto = r.alto / tramos;
      const diag = Math.hypot(r.ancho - c, alto);
      const ang = Math.atan2(alto, r.ancho - c);
      for (let t = 0; t < tramos; t += 1) {
        pon(travesanos, travesanos.count++, r.x + r.ancho / 2, y0 + t * alto + 0.1, z, r.ancho - c, 0.035, 0.035);
        pon(travesanos, travesanos.count++, r.x + r.ancho / 2, y0 + t * alto + alto / 2, z, diag, 0.03, 0.03, new THREE.Euler(0, 0, t % 2 ? ang : -ang));
      }
    }
    // Largueros por módulo y nivel (adelante y atrás), a la altura de cada nivel
    for (let mod = 0; conEstructura && mod < r.modulos; mod += 1) {
      const z = z0 + mod * r.paso + c + r.paso / 2 - c / 2;
      for (let n = 0; n < r.niveles; n += 1) {
        const y = y0 + (n === 0 ? 0.12 : (r.pisos?.[n] ?? n * r.altoNivel)); // 02/12: cada nivel con su altura
        for (const x of [r.x + c / 2, r.x + r.ancho - c / 2]) pon(largueros, largueros.count++, x, y, z, 0.05, 0.12, r.paso - c);
      }
    }
    // Pallets de madera con cajas o bidones del color de la familia
    for (const b of r.cajas) {
      const baseY = b.y - b.h / 2; // arriba del larguero
      const w = b.w; const d = b.d;
      // tacos (3) + tablas de arriba (1 plancha)
      for (const dz of [-d / 2 + 0.06, 0, d / 2 - 0.06]) pon(madera, madera.count++, b.x, baseY + 0.05, b.z + dz, w, 0.1, 0.1);
      pon(madera, madera.count++, b.x, baseY + 0.125, b.z, w, 0.03, d);
      const encima = baseY + 0.14;
      const altoCarga = Math.max(0.2, b.h - 0.16);
      color.set(b.color).lerp(carton, 0.35);
      // 02/12: carga real (tambores y cajas a escala); si no la hay, 4 bultos de relleno como antes
      if (b.carga) {
        const tinte = new THREE.Color();
        for (const it of b.carga) {
          if (it.forma === 'tambor') {
            const i = bidones.count++;
            pon(bidones, i, b.x + it.x, encima + it.y + it.h / 2, b.z + it.z, it.w, it.h, it.d);
            bidones.setColorAt(i, tinte.set(it.color));
          } else {
            const i = cajas.count++;
            pon(cajas, i, b.x + it.x, encima + it.y + it.h / 2, b.z + it.z, it.w, it.h, it.d);
            cajas.setColorAt(i, tinte.set(it.color).lerp(carton, 0.3));
          }
        }
        continue;
      }
      const quimico = QUIMICOS.test(b.familia);
      for (const [ox, oz] of [[-w / 4, -d / 4], [w / 4, -d / 4], [-w / 4, d / 4], [w / 4, d / 4]]) {
        if (quimico) {
          const i = bidones.count++;
          pon(bidones, i, b.x + ox, encima + altoCarga / 2, b.z + oz, Math.min(w, d) / 2.3, altoCarga, Math.min(w, d) / 2.3);
          bidones.setColorAt(i, color.clone().set(b.color));
        } else {
          const i = cajas.count++;
          pon(cajas, i, b.x + ox, encima + altoCarga / 2, b.z + oz, w / 2 - 0.03, altoCarga, d / 2 - 0.03);
          cajas.setColorAt(i, color);
        }
      }
    }
    // Líneas amarillas de pasillo a los dos lados del rack
    if (conEstructura && (r.tocable || !r.vacio)) {
      for (const x of [r.x - 0.12, r.x + r.ancho + 0.12]) pon(lineas, lineas.count++, x, y0 + 0.006, z0 + r.largo / 2, 0.08, 0.01, r.largo + 0.4);
    }
    if (colores[r.zona] && r.tipo !== 'piso') {
      const i = pisoZona.count++;
      pon(pisoZona, i, r.x + r.ancho / 2, y0 + 0.004, z0 + r.largo / 2, r.ancho + 0.5, 0.008, r.largo + 0.5);
      pisoZona.setColorAt(i, color.set(colores[r.zona]));
    } else if (colores[r.zona]) {
      const xs = r.cajas.map((b) => b.x); const zs = r.cajas.map((b) => b.z);
      const i = pisoZona.count++;
      const x0 = xs.length ? Math.min(...xs) - 0.7 : r.x; const x1 = xs.length ? Math.max(...xs) + 0.7 : r.x + r.ancho;
      const zA = zs.length ? Math.min(...zs) - 0.8 : z0; const zB = zs.length ? Math.max(...zs) + 0.8 : z0 + r.largo;
      pon(pisoZona, i, (x0 + x1) / 2, y0 + 0.004, (zA + zB) / 2, x1 - x0, 0.008, zB - zA);
      pisoZona.setColorAt(i, color.set(colores[r.zona]));
    }
    // Caja invisible para tocar el rack entero
    const zona = new THREE.Mesh(caja, pick);
    const anchoToque = r.tipo === 'piso' ? Math.max(...r.cajas.map((b) => b.x)) - r.x + 0.6 : r.ancho + 0.2;
    zona.scale.set(anchoToque, r.alto, r.largo);
    { const [gx, gz] = girar(r.x + anchoToque / 2, z0 + r.largo / 2); zona.position.set(gx, y0 + r.alto / 2, gz); }
    if (giro) zona.rotation.y = giro.ang;
    zona.userData.id = r.id;
    scene.add(zona);
    if (r.tocable) tocables.push(zona);
    const marco = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(anchoToque + 0.1, r.alto + 0.3, r.largo + 0.3)), new THREE.LineBasicMaterial({ color: 0xed1c24 }));
    marco.position.copy(zona.position);
    marco.rotation.y = zona.rotation.y;
    marco.visible = false;
    scene.add(marco);
    marcos.set(r.id, marco);
    // Cartel colgando del pasillo (al frente del rack, arriba)
    if (r.etiqueta) {
      const cart = cartel(THREE, `${r.zona === 'Sin ubicar' ? '' : r.zona + '-'}${r.etiqueta}`, { ancho: 1.1 });
      { const [gx, gz] = girar(r.x + r.ancho / 2, z0 + r.largo + 0.3); cart.position.set(gx, y0 + r.alto + 0.9, gz); }
      if (giro) cart.rotation.y = giro.ang;
      scene.add(cart);
    }
    // 02/12: el número del pasillo pintado en el piso, en la boca del pasillo (para ubicarse al contar o preparar)
    if (r.etiqueta && r.tocable && r.tipo !== 'piso' && !y0) {
      const medio = Math.min(1.2, (plano.pasillo || 1.5) / 2);
      const rot = rotuloPiso(THREE, `${r.zona}-${r.etiqueta}`);
      const xr = (r.pasilloLado || 1) < 0 ? r.x - medio : r.x + r.ancho + medio;
      { const [gx, gz] = girar(xr, z0 + r.largo - 0.8); rot.position.set(gx, 0.012, gz); }
      if (giro) rot.rotation.y = giro.ang;
      scene.add(rot);
      const m = rot.userData.mesh;
      recursos.push(m.geometry, m.material, m.material.map);
    }
    // Pasillo para caminar: el espacio a la derecha del rack
    // (en el galpón, del lado donde está el pasillo; arriba de la losa no se camina: se mira desde el borde)
    if (r.tocable && r.tipo !== 'piso' && !y0) {
      const medio = Math.min(1.5, (plano.pasillo || 1.5) / 2);
      pasillos.push({ id: r.id, titulo: r.etiqueta ? `${r.zona}-${r.etiqueta}` : r.zona, x: (r.pasilloLado || 1) < 0 ? r.x - medio : r.x + r.ancho + medio, largo: z0 + r.largo });
    }
    giro = null;
  }
  for (const mesh of [columnas, largueros, travesanos, madera, cajas, bidones, lineas, pisoZona]) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; mesh.computeBoundingSphere(); }
  // Carteles de zona colgando, más grandes y rojos
  for (const e of plano.etiquetas) {
    const cart = cartel(THREE, e.texto, { ancho: 2.6, rojo: true });
    cart.position.set(e.x, e.y ?? (plano.alto || 4) + 1.9, e.z);
    scene.add(cart);
  }
  giro = null;
  if (ed) edificio(THREE, scene, ed, { oscuro, sombras, recursos });
  return { tocables, marcos, pasillos, recursos, piso };
}

/** 02/12: el galpón (Villa Domínico): paredes bajas (para ver adentro), la losa con sus columnas y baranda, y la escalera. */
function edificio(THREE, scene, ed, { oscuro, sombras, recursos }) {
  const caja = new THREE.BoxGeometry(1, 1, 1);
  const pared = new THREE.MeshStandardMaterial({ color: oscuro ? 0x55565c : 0xe9e9ec, roughness: 0.95, transparent: true, opacity: 0.55 });
  const zocalo = new THREE.MeshStandardMaterial({ color: 0x8e9196, roughness: 0.9 });
  const hormigon = new THREE.MeshStandardMaterial({ color: oscuro ? 0xbdbdc2 : 0xf4f4f5, roughness: 0.9 });
  const gris = new THREE.MeshStandardMaterial({ color: 0x6b6f76, roughness: 0.6, metalness: 0.4 });
  recursos.push(caja, pared, zocalo, hormigon, gris);
  const bloque = (mat, x, y, z, sx, sy, sz, sombra = true) => { const b = new THREE.Mesh(caja, mat); b.position.set(x, y, z); b.scale.set(sx, sy, sz); b.castShadow = sombras && sombra; b.receiveShadow = sombras; scene.add(b); return b; };
  // Paredes: fondo e izquierda/derecha bajas y semitransparentes, con zócalo gris (como en el galpón)
  const altoPared = 2.2;
  bloque(pared, ed.ancho / 2, altoPared / 2, -0.1, ed.ancho, altoPared, 0.2, false);
  bloque(pared, -0.1, altoPared / 2, ed.largo / 2, 0.2, altoPared, ed.largo, false);
  bloque(pared, ed.ancho + 0.1, altoPared / 2, ed.largo / 2, 0.2, altoPared, ed.largo, false);
  bloque(zocalo, ed.ancho / 2, 0.5, -0.08, ed.ancho, 1, 0.22, false);
  bloque(zocalo, -0.08, 0.5, ed.largo / 2, 0.22, 1, ed.largo, false);
  bloque(zocalo, ed.ancho + 0.08, 0.5, ed.largo / 2, 0.22, 1, ed.largo, false);
  // Losa: placa de hormigón sobre columnas, con baranda en los dos bordes libres
  const L = ed.losa;
  if (!L) return escaleraDe(THREE, scene, ed, bloque, gris);
  const ancho = L.x1 - L.x0; const largo = L.z1 - L.z0;
  bloque(hormigon, L.x0 + ancho / 2, L.alto + L.espesor / 2, L.z0 + largo / 2, ancho, L.espesor, largo);
  const nCols = Math.max(2, Math.round(largo / 3.5) + 1);
  for (let i = 0; i < nCols; i += 1) { const z = L.z0 + 0.15 + (i * (largo - 0.3)) / (nCols - 1); bloque(hormigon, L.x0 + 0.15, L.alto / 2, z, 0.3, L.alto, 0.3); }
  const yBar = L.alto + L.espesor;
  bloque(gris, L.x0 + 0.03, yBar + 1.0, L.z0 + largo / 2, 0.05, 0.05, largo); // pasamanos del lado del depósito
  bloque(gris, L.x0 + 0.03, yBar + 0.5, L.z0 + largo / 2, 0.04, 0.04, largo);
  for (let z = L.z0; z <= L.z1 + 0.01; z += 1.5) bloque(gris, L.x0 + 0.03, yBar + 0.5, z, 0.05, 1.0, 0.05);
  bloque(gris, L.x0 + ancho / 2, yBar + 1.0, L.z0 + 0.03, ancho, 0.05, 0.05); // del lado del fondo
  escaleraDe(THREE, scene, ed, bloque, gris);
}

function escaleraDe(THREE, scene, ed, bloque, gris) {
  // Escalera: sube a lo ancho, de la punta (x0) hacia la pared, pegada al borde de la losa que da al frente
  const E = ed.escalera;
  if (!E) return;
  const escalones = 14;
  const run = (E.x1 - E.x0) / escalones;
  for (let i = 0; i < escalones; i += 1) bloque(gris, E.x0 + run * (i + 0.5), (E.alto * (i + 1)) / escalones - 0.04, E.z0 + (E.z1 - E.z0) / 2, run * 1.02, 0.08, E.z1 - E.z0 - 0.1);
  const largoEsc = Math.hypot(E.x1 - E.x0, E.alto);
  const ang = Math.atan2(E.alto, E.x1 - E.x0);
  for (const z of [E.z0 + 0.05, E.z1 - 0.05]) {
    const zanca = bloque(gris, E.x0 + (E.x1 - E.x0) / 2, E.alto / 2, z, largoEsc, 0.18, 0.06);
    zanca.rotation.z = ang;
  }
  const baranda = bloque(gris, E.x0 + (E.x1 - E.x0) / 2, E.alto / 2 + 0.95, E.z1 - 0.03, largoEsc, 0.05, 0.05);
  baranda.rotation.z = ang;
}
