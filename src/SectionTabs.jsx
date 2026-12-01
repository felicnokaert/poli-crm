// Pestañas de sección (1/12, revisión de UX): Conteo y Dosificado ya no tienen entrada propia en el menú; se entra
// por Stock y arriba se ve «Stock hoy · Contar · Dosificar». Mismo estilo que el resto de las pestañas (.segmented).
export function SectionTabs({ tabs = [], value = "", onChange }) {
  if (tabs.length < 2) return null;
  return (
    // div (no nav): los estilos del menú lateral alcanzan a cualquier «nav button».
    <div className="segmented section-tabs" role="navigation" aria-label="Secciones">
      {tabs.map(([id, label]) => (
        <button
          key={id}
          type="button"
          className={value === id ? "selected" : ""}
          aria-current={value === id ? "page" : undefined}
          onClick={() => onChange?.(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
