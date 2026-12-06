// Achicar fotos en el navegador antes de subirlas (una foto de celular pesa 4-8 MB). Lo usan Compras, Gastos, Cobros y,
// desde el 6/12, Stock (foto del producto y «Contar con foto»). Máximo 2000 px por lado, JPEG 0,85.

export const SHRINK_MAX_SIDE = 2000;
export const SHRINK_QUALITY = 0.85;

/** Medidas finales para que el lado más largo no pase de `max` (nunca agranda). */
export function fitSize(width, height, max = SHRINK_MAX_SIDE) {
  const w = Math.max(1, Number(width) || 1);
  const h = Math.max(1, Number(height) || 1);
  const scale = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

export function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Fotos: se achican a 2000 px JPEG. Si no es imagen o el navegador no puede, devuelve el archivo tal cual. */
export async function shrinkImage(file, { max = SHRINK_MAX_SIDE, quality = SHRINK_QUALITY } = {}) {
  if (!/^image\//.test(file?.type || "") || typeof createImageBitmap !== "function") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const size = fitSize(bitmap.width, bitmap.height, max);
    const canvas = document.createElement("canvas");
    canvas.width = size.width; canvas.height = size.height;
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    return blob ? new File([blob], String(file.name || "foto").replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch { return file; }
}
