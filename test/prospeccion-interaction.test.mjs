import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { loadJsxModule } from "./helpers/load-jsx.mjs";

afterEach(cleanup);

// 11/12: buscar empresas es un solo lugar (las campañas); pedirle la lista a otra IA quedó plegado ahí abajo.
const openSearchTab = () => { fireEvent.click(screen.getByRole("tab", { name: "Prospectos" })); fireEvent.click(screen.getByRole("tab", { name: "Buscar empresas" })); const fold = screen.getByText("Otra forma: pedirle la lista a otra IA y pegar la tabla").closest("details"); fold.open = true; };

describe("Prospeccion.jsx - interacción real", () => {
  const PROVINCES = { "14": "Córdoba", "30": "Entre Ríos" };
  const pickZone = (provinceCode, cityId) => {
    fireEvent.change(screen.getByLabelText("Provincia"), { target: { value: provinceCode } });
    fireEvent.change(screen.getByLabelText("Ciudad"), { target: { value: cityId } });
  };
  const paragraph = (pattern) => screen.getByText((_, node) => node.tagName === "P" && pattern.test(node.textContent.replace(/\s+/g, " ")));
  async function mount(initial, extra = {}) {
    const mod = await loadJsxModule("src/Prospeccion.jsx");
    const snapshots = [];
    function Wrapper() {
      const [state, setState] = React.useState(initial);
      const setData = (next) => setState((previous) => {
        const value = typeof next === "function" ? next(previous) : next;
        snapshots.push(value);
        return value;
      });
      return React.createElement(mod.Prospeccion, { provinces: PROVINCES, data: state, setData, userEmail: "marketing@grupopoliplast.com.ar", onOpenClient: () => {}, ...extra });
    }
    render(React.createElement(Wrapper));
    return snapshots;
  }

  test("una cuenta nueva arranca vacía y puede cargar un prospecto a mano", async () => {
    const snapshots = await mount({ clients: [], prospects: [] });
    fireEvent.change(screen.getByLabelText("Ver la lista como"), { target: { value: "planilla" } });
    assert.ok(screen.getByText("Todavía no cargaste prospectos."));
    fireEvent.click(screen.getByText("Cargar prospecto"));
    fireEvent.change(screen.getByLabelText("Empresa"), { target: { value: "Corralón Norte" } });
    fireEvent.click(screen.getByText("Guardar prospecto"));
    await waitFor(() => screen.getByText("Corralón Norte"));
    assert.equal(snapshots.at(-1).prospects.length, 1);
    assert.equal(snapshots.at(-1).prospects[0].state, "No contactado");
  });

  test("pegar una lista etiqueta como 'Ya en el CRM' al que ya es cliente", async () => {
    await mount({ clients: [{ id: "c1", company: "PIERANDREI S.A.", city: "Paraná" }], prospects: [] });
    fireEvent.click(screen.getByText(/Importar o pegar una lista de prospectos/));
    fireEvent.change(screen.getByLabelText("Lista de prospectos"), { target: { value: "Empresa;Localidad\nPierandrei;Parana\nFerretería Sur;Colón" } });
    fireEvent.click(screen.getByText("Revisar lista pegada"));
    await waitFor(() => paragraph(/2 filas: 1 nuevas, 1 ya existen \(1 en Empresas\), 0 posibles duplicados/));
    fireEvent.click(screen.getByText("Confirmar importación (1)"));
    await waitFor(() => screen.getByText("Ferretería Sur"));
    assert.equal(screen.queryByText(/^Pierandrei$/), null, "la que ya es cliente no se carga como prospecto");
  });

  test("marcar Contactado pasa el prospecto a Empresas y no se duplica al repetir", async () => {
    const snapshots = await mount({ clients: [], prospects: [{ id: "p1", company: "Ferretería Sur", family: "Penosil", state: "No contactado", source: "Carga manual", city: "Colón" }] });
    fireEvent.change(screen.getByLabelText("Ver la lista como"), { target: { value: "tarjetas" } });
    fireEvent.click(screen.getAllByText("Contactado").find((node) => node.tagName === "BUTTON"));
    await waitFor(() => assert.equal(snapshots.at(-1).clients.length, 1));
    assert.equal(snapshots.at(-1).clients[0].family, "Penosil");
    assert.equal(snapshots.at(-1).prospects[0].linkedClientId, snapshots.at(-1).clients[0].id);
    fireEvent.click(screen.getAllByText("Con interés").find((node) => node.tagName === "BUTTON"));
    await waitFor(() => assert.equal(snapshots.at(-1).prospects[0].state, "Con interés"));
    assert.equal(snapshots.at(-1).clients.length, 1);
  });

  test("la lista del día excluye competidores y duplicados", async () => {
    await mount({
      clients: [{ id: "c1", company: "Ya Cliente S.A.", city: "Paraná" }],
      prospects: [
        { id: "a", company: "Nuevo Uno", family: "Penosil", state: "No contactado", source: "x", phone: "1" },
        { id: "b", company: "Ya Cliente", family: "Penosil", state: "No contactado", source: "x", city: "Paraná" },
        { id: "c", company: "Argenpur Sur", family: "Penosil", state: "No contactado", source: "x", competitor: true },
        { id: "d", company: "Alm Pausada", family: "Almohadas", state: "No contactado", source: "x" },
      ],
    });
    fireEvent.change(screen.getByLabelText("Ver la lista como"), { target: { value: "planilla" } });
    fireEvent.click(screen.getByText("Generar mi lista del día"));
    await waitFor(() => screen.getByText(/Lista del día: 2 prospectos/));
    assert.ok(screen.getByText("Nuevo Uno"));
    assert.equal(screen.queryByText("Argenpur Sur"), null);
    assert.ok(screen.getByText("Alm Pausada"), "todas las familias están disponibles");
  });

  const CITIES = [
    { id: "1", nombre: "Córdoba", prov: "14", pob: 1505250, lat: -31.41, lon: -64.18 },
    { id: "2", nombre: "Paraná", prov: "30", pob: 250000, lat: -31.73, lon: -60.52 },
  ];

  const RELEVAMIENTO = [
    "Nombre empresa;Familia;Subfamilia;provincia;ciudad;Maquina;Proveedor;telefono;email;Estado;Comercial;Contacto;observaciones;Fecha de seguimiento;Tipo entidad;Producto / propuesta;Estado comercial;Valor potencial;Próxima acción;Fecha próxima acción",
    "Optimall;Planchas de PUR;Aislantes;Buenos Aires;Mar del Plata;Pegadora;Argenpur;+54 223 4000000;ventas@optimall.com;Relevado;Felipe;Marcos;Compra por pallet;2026-10-20;Fabricante;Plancha 1000x1100;Prospecto;USD 5000;Llamar;2026-10-21",
    "Astori Estructuras;PRFV;;Santa Fe;Rosario;;;;;;;;;;;;;;;",
  ].join("\n");

  test("la importación muestra la vista previa con las columnas de RELEVAMIENTO y recién al confirmar carga los prospectos", async () => {
    const snapshots = await mount({ clients: [], prospects: [] }, { cities: CITIES });
    fireEvent.click(screen.getByText(/Importar o pegar una lista de prospectos/));
    fireEvent.change(screen.getByLabelText("Lista de prospectos"), { target: { value: RELEVAMIENTO } });
    fireEvent.click(screen.getByText("Revisar lista pegada"));
    await waitFor(() => paragraph(/2 filas: 2 nuevas, 0 ya existen \(0 en Empresas\), 0 posibles duplicados/));
    assert.equal(snapshots.length, 0, "todavía no se guardó nada");
    fireEvent.click(screen.getByText("Confirmar importación (2)"));
    await waitFor(() => assert.equal(snapshots.at(-1).prospects.length, 2));
    const [optimall, astori] = snapshots.at(-1).prospects;
    assert.deepEqual([optimall.state, optimall.source, optimall.family], ["No contactado", "importado", "Planchas"]);
    assert.equal(astori.family, "Resinplast", "PRFV se prospecta bajo Resinplast");
    assert.equal(optimall.contact, "Marcos");
    assert.equal(optimall.currentSupplier, "Argenpur");
    assert.equal(optimall.imported.proposal, "Plancha 1000x1100");
    assert.equal(optimall.competitor, false);
  });

  test("la importación detecta repetidas dentro del archivo, posibles duplicadas y ya cargadas", async () => {
    await mount({
      clients: [{ id: "c1", company: "Silvacom S.R.L.", city: "" }],
      prospects: [{ id: "p0", company: "Corralón Norte", family: "Penosil", city: "Colón", state: "No contactado", source: "x" }],
    }, { cities: CITIES });
    fireEvent.click(screen.getByText(/Importar o pegar una lista de prospectos/));
    fireEvent.change(screen.getByLabelText("Lista de prospectos"), {
      target: { value: "Empresa;Ciudad\nSILVACOM;Concordia\nCorralón Norte S.A.;Colón\nFerretería Sur;Paraná\nFerretería Sur S.R.L.;Paraná" },
    });
    fireEvent.click(screen.getByText("Revisar lista pegada"));
    // Regla 7.3: la repetida del archivo y la ya cargada "ya existen"; SILVACOM (sin localidad en Empresas)
    // es posible duplicado y no entra salvo que se elija.
    await waitFor(() => paragraph(/4 filas: 1 nuevas, 2 ya existen \(0 en Empresas\), 1 posibles duplicados/));
    fireEvent.click(screen.getByText("Confirmar importación (1)"));
    await waitFor(() => screen.getByText(/Se importaron 1 prospectos como "No contactado"\. Se omitieron 3/));
  });

  test("también se puede subir un archivo CSV y ver la misma vista previa", async () => {
    await mount({ clients: [], prospects: [] }, { cities: CITIES });
    fireEvent.click(screen.getByText(/Importar o pegar una lista de prospectos/));
    const file = new File(["Nombre empresa;Familia;ciudad\r\nFerretería Uno;Penosil;Paraná\r\nCorralón Dos;Penosil;Colón"], "relevamiento.csv", { type: "text/csv" });
    fireEvent.change(screen.getByLabelText("Archivo de prospectos"), { target: { files: [file] } });
    await waitFor(() => paragraph(/2 filas: 2 nuevas/));
    assert.ok(screen.getByText("Confirmar importación (2)"));
    fireEvent.click(screen.getByText("Cancelar"));
    assert.equal(screen.queryByText("Confirmar importación (2)"), null);
  });
});

describe("Prospeccion.jsx - enriquecimiento", () => {
  test("el botón lee el sitio y completa Instagram sin pisar lo cargado", async () => {
    const mod = await loadJsxModule("src/Prospeccion.jsx");
    const original = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
      if (String(url) === "/api/prospeccion") {
        assert.equal(JSON.parse(options.body).action, "enrich");
        return new Response(JSON.stringify({ ok: true, facebook: "", instagram: "https://www.instagram.com/norte", emails: ["x@y.com"], whatsapp: null }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    };
    try {
      const snapshots = [];
      function Wrapper() {
        const [state, setState] = React.useState({ clients: [], prospects: [{ id: "p1", company: "Norte", family: "Penosil", state: "No contactado", source: "OpenStreetMap", website: "norte.com.ar", email: "mio@norte.com.ar" }] });
        const setData = (next) => setState((previous) => { const value = typeof next === "function" ? next(previous) : next; snapshots.push(value); return value; });
        return React.createElement(mod.Prospeccion, { data: state, setData, userEmail: "a@b.com", session: { access_token: "t" }, onOpenClient: () => {} });
      }
      render(React.createElement(Wrapper));
      fireEvent.change(screen.getByLabelText("Ver la lista como"), { target: { value: "tarjetas" } });
      fireEvent.click(screen.getByText("Buscar redes y contacto en su sitio"));
      await waitFor(() => screen.getByText(/Agregado desde su sitio: Instagram\./));
      const saved = snapshots.at(-1).prospects[0];
      assert.equal(saved.instagram, "https://www.instagram.com/norte");
      assert.equal(saved.email, "mio@norte.com.ar");
    } finally { globalThis.fetch = original; }
  });
});

describe("Prospeccion.jsx - investigación profunda", () => {
  test("prepara el pedido con las empresas ya cargadas excluidas y guarda el trabajo", async () => {
    const mod = await loadJsxModule("src/Prospeccion.jsx");
    const snapshots = [];
    function Wrapper() {
      const [state, setState] = React.useState({ clients: [{ id: "c1", company: "Cliente Ya Cargado SA" }], prospects: [], researchJobs: [] });
      const setData = (next) => setState((previous) => { const value = typeof next === "function" ? next(previous) : next; snapshots.push(value); return value; });
      return React.createElement(mod.Prospeccion, { data: state, setData, userEmail: "a@b.com", onOpenClient: () => {}, cities: [], provinces: {} });
    }
    render(React.createElement(Wrapper));
    openSearchTab();
    fireEvent.change(screen.getByLabelText("Familia a investigar"), { target: { value: "Química" } });
    fireEvent.change(screen.getByLabelText("Alcance de la investigación"), { target: { value: "Santa Fe y Córdoba" } });
    fireEvent.click(screen.getByText("Preparar pedido para otra IA"));
    await waitFor(() => assert.equal(snapshots.at(-1).researchJobs.length, 1));
    const job = snapshots.at(-1).researchJobs[0];
    assert.equal(job.family, "Química");
    assert.equal(job.status, "Preparada");
    assert.match(job.prompt, /Cliente Ya Cargado SA/);
    assert.match(job.prompt, /Santa Fe y Córdoba/);
    assert.ok(screen.getByText("Copiar pedido"));
  });

  test("pegar la tabla de una IA, revisar e importar marca el trabajo como importado", async () => {
    const mod = await loadJsxModule("src/Prospeccion.jsx");
    const snapshots = [];
    const job = { id: "j1", family: "Penosil", scope: "Entre Ríos", count: 20, status: "En curso", createdAt: "2026-10-14T00:00:00.000Z", prompt: "pedido" };
    function Wrapper() {
      const [state, setState] = React.useState({ clients: [], prospects: [], researchJobs: [job] });
      const setData = (next) => setState((previous) => { const value = typeof next === "function" ? next(previous) : next; snapshots.push(value); return value; });
      return React.createElement(mod.Prospeccion, { data: state, setData, userEmail: "a@b.com", onOpenClient: () => {}, cities: [], provinces: {} });
    }
    render(React.createElement(Wrapper));
    openSearchTab();
    fireEvent.change(screen.getByLabelText("Resultado de Penosil"), { target: { value: "| Empresa | Ubicación | Evidencia |\n|---|---|---|\n| Ferrenet | Paraná, Entre Ríos | Fischer aerosol |" } });
    fireEvent.click(screen.getByText("Revisar resultado"));
    await waitFor(() => screen.getByText(/Confirmar importación \(1\)/));
    fireEvent.click(screen.getByText(/Confirmar importación \(1\)/));
    await waitFor(() => assert.equal(snapshots.at(-1).researchJobs[0].status, "Importada"));
    const saved = snapshots.at(-1).prospects[0];
    assert.equal(saved.company, "Ferrenet");
    assert.equal(saved.family, "Penosil");
    assert.equal(saved.researchJobId, "j1");
    assert.equal(saved.city, "Paraná");
    assert.equal(saved.source, "Investigación IA");
  });
});

describe("Prospeccion.jsx - historial borrable", () => {
  test("borrar una búsqueda con sus no contactados deja registro de lo borrado y conserva los contactados", async () => {
    const mod = await loadJsxModule("src/Prospeccion.jsx");
    const snapshots = [];
    const search = { id: "s1", family: "Penosil", zoneId: "1", zoneName: "Paraná", date: "2026-10-14", createdAt: "2026-10-14T10:00:00Z", status: "ok", returned: 2, fresh: 2 };
    const prospects = [
      { id: "p1", company: "Uno", family: "Penosil", state: "No contactado", source: "OpenStreetMap", searchId: "s1" },
      { id: "p2", company: "Dos", family: "Penosil", state: "Contactado", source: "OpenStreetMap", searchId: "s1", linkedClientId: "c9" },
    ];
    function Wrapper() {
      const [state, setState] = React.useState({ clients: [], prospects, prospectSearches: [search], researchJobs: [] });
      const setData = (next) => setState((previous) => { const value = typeof next === "function" ? next(previous) : next; snapshots.push(value); return value; });
      return React.createElement(mod.Prospeccion, { data: state, setData, userEmail: "a@b.com", onOpenClient: () => {}, cities: [], provinces: {} });
    }
    render(React.createElement(Wrapper));
    fireEvent.click(screen.getByLabelText("Borrar búsqueda de Paraná"));
    fireEvent.click(screen.getByText("Borrar también sus no contactados"));
    await waitFor(() => assert.equal(snapshots.at(-1).prospectSearches.length, 0));
    const last = snapshots.at(-1);
    assert.deepEqual(last.prospects.map((item) => item.id), ["p2"]);
    assert.ok(last.deletedRecordIds.prospectSearches.includes("s1"));
    assert.ok(last.deletedRecordIds.prospects.includes("p1"));
  });
});

describe("Prospeccion.jsx - cola de trabajo y ficha", () => {
  async function mountWith(prospects) {
    const mod = await loadJsxModule("src/Prospeccion.jsx");
    const snapshots = [];
    function Wrapper() {
      const [state, setState] = React.useState({ clients: [], prospects, prospectSearches: [], researchJobs: [] });
      const setData = (next) => setState((previous) => { const value = typeof next === "function" ? next(previous) : next; snapshots.push(value); return value; });
      return React.createElement(mod.Prospeccion, { data: state, setData, userEmail: "a@b.com", onOpenClient: () => {}, cities: [], provinces: {} });
    }
    render(React.createElement(Wrapper));
    return snapshots;
  }
  const rows = [
    { id: "a", company: "Sin datos SA", family: "Penosil", state: "No contactado", source: "x", createdAt: "2026-10-01T00:00:00Z" },
    { id: "b", company: "Completo SRL", family: "Penosil", state: "No contactado", source: "x", createdAt: "2026-10-02T00:00:00Z", phone: "3515550000", website: "b.com", email: "x@b.com" },
  ];

  test("la cola muestra primero el más completo, avanza al marcar y se puede saltar", async () => {
    const snapshots = await mountWith(rows);
    fireEvent.change(screen.getByLabelText("Ver la lista como"), { target: { value: "cola" } });
    assert.ok(screen.getByRole("heading", { name: "Completo SRL" }));
    fireEvent.click(screen.getByText("Saltar por hoy"));
    await waitFor(() => screen.getByRole("heading", { name: "Sin datos SA" }));
    fireEvent.click(screen.getByText("Con interés", { selector: "button" }));
    await waitFor(() => assert.equal(snapshots.at(-1).prospects.find((item) => item.id === "a").state, "Con interés"));
    await waitFor(() => screen.getByText(/No quedan prospectos pendientes/));
  });

  test("la ficha se abre desde la planilla, edita datos y los guarda", async () => {
    const snapshots = await mountWith(rows);
    fireEvent.change(screen.getByLabelText("Ver la lista como"), { target: { value: "planilla" } });
    fireEvent.click(screen.getByText("Sin datos SA"));
    assert.ok(screen.getByRole("dialog", { name: "Ficha de Sin datos SA" }));
    fireEvent.change(screen.getByLabelText("Teléfono"), { target: { value: "351 555 9999" } });
    fireEvent.click(screen.getByText("Guardar cambios"));
    await waitFor(() => assert.equal(snapshots.at(-1).prospects.find((item) => item.id === "a").phone, "351 555 9999"));
  });
});

describe("Prospeccion.jsx - pedidos viejos a Claude", () => {
  test("ya no se ofrece «Pedir a Claude», pero un pedido viejo que estaba esperando igual trae su resultado", async () => {
    const mod = await loadJsxModule("src/Prospeccion.jsx");
    const old = { id: "r1", family: "Penosil", scope: "todo el país", count: 20, status: "Pedida: esperando a Claude", remote: true, createdAt: "2026-11-01T00:00:00.000Z", prompt: "pedido" };
    const requests = { create: async () => {}, fetch: async () => [{ id: "r1", status: "lista", result_markdown: "| Empresa | Rubro |\\n|---|---|\\n| Corralón Uno | corralón |" }] };
    const snapshots = [];
    function Wrapper() {
      const [state, setState] = React.useState({ clients: [], prospects: [], prospectSearches: [], researchJobs: [old] });
      const setData = (next) => setState((previous) => { const value = typeof next === "function" ? next(previous) : next; snapshots.push(value); return value; });
      return React.createElement(mod.Prospeccion, { data: state, setData, userEmail: "a@b.com", onOpenClient: () => {}, cities: [], provinces: {}, requests });
    }
    render(React.createElement(Wrapper));
    openSearchTab();
    assert.equal(screen.queryByText(/Pedir a Claude/), null);
    await waitFor(() => assert.equal(snapshots.at(-1)?.researchJobs[0].status, "Resultado listo"));
  });
});

describe("Prospeccion.jsx - control de contacto", () => {
  test("la cola avisa si el teléfono tiene un problema de formato y ofrece WhatsApp si es celular", async () => {
    const mod = await loadJsxModule("src/Prospeccion.jsx");
    const prospects = [{ id: "z", company: "Corralón Z", family: "Penosil", state: "No contactado", source: "x", createdAt: "2026-10-01T00:00:00Z", phone: "0351 15 555 1234", email: "info@corralonz.com.ar" }];
    function Wrapper() {
      const [state, setState] = React.useState({ clients: [], prospects, prospectSearches: [], researchJobs: [] });
      return React.createElement(mod.Prospeccion, { data: state, setData: setState, userEmail: "a@b.com", onOpenClient: () => {}, cities: [], provinces: {} });
    }
    render(React.createElement(Wrapper));
    assert.ok(screen.getByText(/Teléfono: celular/));
    assert.ok(screen.getByText(/formato válido/));
    assert.ok(screen.getByText("WhatsApp (posible)"));
  });
});

describe("Prospección - deshacer y páginas", () => {
  async function mountWith(initial) {
    const mod = await loadJsxModule("src/Prospeccion.jsx");
    const snapshots = [];
    function Wrapper() {
      const [state, setState] = React.useState(initial);
      const setData = (next) => setState((previous) => { const value = typeof next === "function" ? next(previous) : next; snapshots.push(value); return value; });
      return React.createElement(mod.Prospeccion, { provinces: {}, cities: [], data: state, setData, userEmail: "f@x", onOpenClient: () => {} });
    }
    render(React.createElement(Wrapper));
    return snapshots;
  }

  test("Deshacer después de Contactado vuelve el prospecto a la cola y saca la empresa creada", async () => {
    const snapshots = await mountWith({ clients: [], prospects: [{ id: "p1", company: "Ferretería Sur", family: "Penosil", state: "No contactado", source: "Carga manual" }] });
    fireEvent.click(screen.getAllByText("Contactado").find((node) => node.tagName === "BUTTON"));
    await waitFor(() => screen.getByText(/Ferretería Sur: Contactado\. Pasó a Empresas\./));
    assert.equal(snapshots.at(-1).clients.length, 1);
    fireEvent.click(screen.getByText("Deshacer"));
    await waitFor(() => assert.equal(snapshots.at(-1).clients.length, 0));
    const last = snapshots.at(-1);
    assert.equal(last.prospects[0].state, "No contactado");
    assert.ok(last.deletedRecordIds.clients.length === 1);
    assert.ok(screen.getByText("Ferretería Sur"));
  });

  test("Deshacer después de eliminar lo trae de vuelta", async () => {
    const snapshots = await mountWith({ clients: [], prospects: [{ id: "p1", company: "Ferretería Sur", state: "No contactado", source: "x" }] });
    fireEvent.change(screen.getByLabelText("Ver la lista como"), { target: { value: "tarjetas" } });
    fireEvent.click(screen.getByLabelText("Eliminar prospecto"));
    await waitFor(() => screen.getByText("Se eliminó Ferretería Sur."));
    fireEvent.click(screen.getByText("Deshacer"));
    await waitFor(() => assert.equal(snapshots.at(-1).prospects.length, 1));
    assert.deepEqual(snapshots.at(-1).deletedRecordIds.prospects, []);
  });

  test("la planilla va por páginas de 25 (sin «ver más»)", async () => {
    const prospects = Array.from({ length: 130 }, (_, i) => ({ id: `p${i}`, company: `Empresa ${i}`, state: "No contactado", source: "x" }));
    await mountWith({ clients: [], prospects });
    fireEvent.change(screen.getByLabelText("Ver la lista como"), { target: { value: "planilla" } });
    assert.ok(screen.getByText("Mostrando 1–25 de 130 prospectos"));
    assert.equal(screen.queryByText(/más$/), null);
    fireEvent.click(screen.getByRole("button", { name: "6" }));
    assert.ok(screen.getByText("Mostrando 126–130 de 130 prospectos"));
  });
});
