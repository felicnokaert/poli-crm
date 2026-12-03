// Gerencia → Reclamos (02/12): el reporte «Por publicación» de Logística (ReclamosPorPublicacion, lo mantiene la sesión
// de Logística), con «De quién fue» y las causas. Acá solo se monta: no se copia ni se cambia nada. Para trabajar cada
// caso (motivo real, nota, estado) sigue Etiquetas → Reclamos.
import { ReclamosPorPublicacion } from "./logistica/ReclamosPorPublicacion.jsx";
// 03/12 (QA): el modo oscuro de Logística se cargaba solo al abrir Logística; entrando directo a Gerencia → Reclamos el
// selector de mes quedaba con letra negra sobre fondo oscuro y las tarjetas en gris claro.
import "./logistica/theme-dark.css";

export function GerenciaReclamos() {
  return (
    <section className="panel logi-dosif logi-etq gerencia-reclamos">
      <div className="panel-head"><div><span className="eyebrow">Mercado Libre · 6 cuentas</span><h2>Reclamos por publicación</h2></div></div>
      <ReclamosPorPublicacion />
    </section>
  );
}
