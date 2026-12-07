// 7/12: cámara, cara y ubicación para Depósito → Fichar. La librería de caras (@vladmandic/face-api) y sus modelos
// (public/face-models, ~7 MB) se bajan recién al abrir Fichar. Solo se manda al servidor el promedio de 3 lecturas de la
// cara (128 números); nunca una foto.
import { guiaCara } from "./fichar.mjs";

let cargando = null;

export function cargarCaras() {
  if (!cargando) {
    cargando = (async () => {
      const faceapi = await import("@vladmandic/face-api");
      await faceapi.tf?.ready?.();
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri("/face-models"),
        faceapi.nets.faceLandmark68Net.loadFromUri("/face-models"),
        faceapi.nets.faceRecognitionNet.loadFromUri("/face-models"),
      ]);
      return faceapi;
    })().catch((error) => { cargando = null; throw error; });
  }
  return cargando;
}

export async function abrirCamara(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Este navegador no deja usar la cámara.");
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
  video.srcObject = stream;
  video.setAttribute("playsinline", "");
  video.muted = true;
  await video.play().catch(() => {});
  return () => stream.getTracks().forEach((track) => track.stop());
}

const espera = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Una lectura: la cara MÁS GRANDE del cuadro (si hay alguien atrás, no cuenta). null si no hay cara. */
export async function mirarCara(video, { conDescriptor = true } = {}) {
  const faceapi = await cargarCaras();
  if (!video?.videoWidth) return null;
  const opciones = new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.5 });
  const caras = conDescriptor
    ? await faceapi.detectAllFaces(video, opciones).withFaceLandmarks().withFaceDescriptors()
    : (await faceapi.detectAllFaces(video, opciones)).map((detection) => ({ detection }));
  if (!caras.length) return null;
  const area = (c) => c.detection.box.width * c.detection.box.height;
  const mayor = caras.sort((a, b) => area(b) - area(a))[0];
  const { x, y, width, height } = mayor.detection.box;
  return { box: { x, y, width, height }, ancho: video.videoWidth, alto: video.videoHeight, descriptor: mayor.descriptor ? Array.from(mayor.descriptor) : null };
}

/** Promedio de `veces` lecturas de la cara centrada. Tira un error con texto claro si no la ve bien. */
export async function leerCara(video, { veces = 3, intentos = 14 } = {}) {
  const lecturas = [];
  let ultimoAviso = "";
  for (let i = 0; i < intentos && lecturas.length < veces; i += 1) {
    const cara = await mirarCara(video);
    const aviso = guiaCara(cara);
    if (aviso.ok && cara.descriptor) lecturas.push(cara.descriptor);
    else ultimoAviso = aviso.texto;
    await espera(160);
  }
  if (lecturas.length < veces) throw new Error(ultimoAviso && ultimoAviso !== "Listo, quedate quieto" ? `${ultimoAviso} y probá de nuevo.` : "No veo bien tu cara. Mirá de frente a la cámara, con buena luz.");
  return lecturas[0].map((_, i) => lecturas.reduce((sum, l) => sum + l[i], 0) / lecturas.length);
}
/** Ubicación precisa: hasta 3 lecturas, se queda con la de menor margen. */
export async function leerUbicacion({ intentos = 3, alcanza = 30 } = {}) {
  if (!navigator.geolocation) throw new Error("Este navegador no deja leer la ubicación.");
  let mejor = null;
  for (let i = 0; i < intentos; i += 1) {
    const pos = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 })).catch((error) => {
      if (error?.code === 1) throw new Error("La ubicación está bloqueada. Permitila en el navegador (el candado o los 3 puntitos de arriba → Permisos → Ubicación) para poder fichar.");
      return null;
    });
    if (pos && (!mejor || pos.coords.accuracy < mejor.precision)) mejor = { lat: pos.coords.latitude, lon: pos.coords.longitude, precision: pos.coords.accuracy };
    if (mejor && mejor.precision <= alcanza) break;
  }
  if (!mejor) throw new Error("No se pudo leer la ubicación. Activala y probá de nuevo.");
  return mejor;
}
