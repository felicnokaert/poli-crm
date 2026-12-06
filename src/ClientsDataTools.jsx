import { useState } from "react";
import { Download, Upload } from "lucide-react";
import { SharedDirectory } from "./SharedDirectory.jsx";
import { ContabiliumClientsPanel } from "./ContabiliumClientsPanel.jsx";
import { clientsToCsv, mergeClientsCsv } from "./client-csv.mjs";
import { readFileSmart } from "./text-decode.mjs";
import { today } from "./app-shared";

// Empresas → «Directorio e importar» (27/11, Felipe: el directorio y la importación de clientes van en su módulo, no en
// Datos). Mismo directorio compartido (shared_companies) y mismo importador/exportador CSV que antes estaban en Datos.
export function ClientsDataTools({ data, setData, supabase, session, online, clientesCompras = null, viewClients = null, isAdmin = false }) {
  const [exportFamily, setExportFamily] = useState("Todas");
  const [pending, setPending] = useState(null);
  const [message, setMessage] = useState({ text: "", error: false });
  const clients = data.clients || [];
  const families = ["Todas", ...new Set(clients.map((client) => client.family || "Sin definir"))];

  function exportClients() {
    const list = exportFamily === "Todas" ? clients : clients.filter((client) => (client.family || "Sin definir") === exportFamily);
    const url = URL.createObjectURL(new Blob([clientsToCsv(list)], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `clientes-${exportFamily === "Todas" ? "todos" : exportFamily.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}-${today()}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    setMessage({ text: `CSV exportado: ${list.length} fichas${exportFamily === "Todas" ? "" : ` de ${exportFamily}`}.`, error: false });
  }

  async function importClients(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const result = mergeClientsCsv(clients, await readFileSmart(file));
      setPending({ ...result, fileName: file.name });
      setMessage({ text: `Vista previa lista: ${result.added} empresas nuevas, ${result.updated} actualizadas y ${result.skipped} filas omitidas. Todavía no se guardó nada.`, error: false });
    } catch (error) {
      setMessage({ text: error.message || "No se pudo importar el CSV.", error: true });
    } finally {
      event.target.value = "";
    }
  }

  function confirmImport() {
    if (!pending) return;
    setData((current) => ({ ...current, clients: pending.clients }));
    const dup = pending.duplicatePhones?.length ? ` ${pending.duplicatePhones.length} teléfonos compartidos quedaron señalados para revisión, sin fusionarse.` : "";
    setMessage({ text: `CSV incorporado: ${pending.added} empresas nuevas, ${pending.updated} actualizadas y ${pending.skipped} filas omitidas.${dup}`, error: false });
    setPending(null);
  }

  // 06/12 (Felipe): «Directorio e importar» se sacó (era el CSV de antes de vincular con Contabilium). Queda solo la
  // comparación con las fichas de Contabilium, en la pestaña «Diferencias con Contabilium».
  if (!online) return <div className="empty-state">Las diferencias con Contabilium se ven con la cuenta en línea.</div>;
  return <ContabiliumClientsPanel data={data} setData={setData} source={clientesCompras} viewClients={viewClients || data.clients || []} isAdmin={isAdmin} />;
}
