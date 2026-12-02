import { useEffect } from "react";

// 02/12: la vista vieja «deposito3d» (enlace o pestaña guardada) pasa a Stock → Depósito 3D.
export function StockRedirect({ onGo }) {
  useEffect(() => { onGo(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
