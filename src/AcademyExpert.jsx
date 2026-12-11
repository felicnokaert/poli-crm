import { useState } from "react";
import { EXPERTISE } from "./area-expertise.mjs";

// Academia → «Manual del experto» (11/12, Felipe: «que tengan el conocimiento de un doctorado en cada área… yo me voy a
// convertir en un experto también»). Mismo texto que reciben Poli y la Mesa de agentes (src/area-expertise.mjs).
const SECTIONS = [
  ["principios", "Lo que sabe un experto"],
  ["poliplast", "Reglas de Poliplast"],
  ["cuentas", "Cuentas"],
  ["numeros", "Qué número mirar"],
  ["errores", "Errores comunes"],
  ["preguntas", "Preguntas antes de decidir"],
  ["lecturas", "Para profundizar"],
];

export function AcademyExpert() {
  const [id, setId] = useState(EXPERTISE[0].id);
  const area = EXPERTISE.find((row) => row.id === id) || EXPERTISE[0];
  return (
    <div className="content-stack">
      <section className="panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Manual del experto</span>
            <h2>{area.nombre}</h2>
            <p className="muted small">Pensá como {area.quien}. Lo fiscal y legal se confirma con el contador o el abogado de la empresa.</p>
          </div>
        </div>
        <div className="segmented expert-areas" role="tablist" aria-label="Áreas del manual">
          {EXPERTISE.map((row) => (
            <button key={row.id} type="button" role="tab" aria-selected={row.id === area.id} className={row.id === area.id ? "selected" : ""} onClick={() => setId(row.id)}>{row.nombre}</button>
          ))}
        </div>
        <div className="expert-sections">
          {SECTIONS.filter(([key]) => area[key]?.length).map(([key, title]) => (
            <section key={key} className="expert-section">
              <h3>{title}</h3>
              <ul>
                {area[key].map((item) => <li key={item}>{item}</li>)}
              </ul>
            </section>
          ))}
        </div>
      </section>
    </div>
  );
}
