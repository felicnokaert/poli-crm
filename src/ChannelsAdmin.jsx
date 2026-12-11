import { useCallback, useEffect, useState } from "react";
import { Link2 } from "lucide-react";
import { supabase } from "./online";
import { useConfirm } from "./ConfirmDialog";
import { canDeleteChannel, isMissingColumnError, slugifyChannelKey, validateChannelDraft } from "./channel-admin.mjs";
import { ACCOUNT_ID_LABEL, PLATFORMS, accountPlatform, colorOf, companyOf } from "./inbox-sources.mjs";
import { PlatformIcon } from "./PlatformIcon.jsx";

const EMPTY_DRAFT = { label: "", company: "", platform: "whatsapp", displayNumber: "", phoneNumberId: "", membersText: "", color: "" };

// «Cuentas conectadas» (11/12; antes «Canales de WhatsApp»): cada número de WhatsApp, página de Facebook y cuenta de
// Instagram de cada empresa es una fila de whatsapp_channels (phone_number_id = el id que manda Meta). Empresa y color
// se ven en Por revisar. Solo administradores (la base lo exige igual: RLS).
export function ChannelsAdmin() {
  const confirm = useConfirm();
  const [rows, setRows] = useState([]);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [editingKey, setEditingKey] = useState(null);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [myEmail, setMyEmail] = useState("");

  const reload = useCallback(async () => {
    const { data, error } = await supabase.from("whatsapp_channels").select("*").order("channel_key");
    if (error) {
      setIsError(true);
      setMessage("No se pudieron leer las cuentas conectadas. ¿Ya se aplicó la migración de canales en Supabase?");
      return;
    }
    setRows(data || []);
  }, []);

  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        setMyEmail(data?.session?.user?.email || "");
      } catch {
        setMyEmail("");
      }
    })();
  }, []);

  function say(text, error = false) {
    setMessage(text);
    setIsError(error);
  }

  function startEdit(row) {
    setEditingKey(row.channel_key);
    setDraft({
      label: row.label || "",
      company: row.company || "",
      platform: accountPlatform(row),
      displayNumber: row.display_number || "",
      phoneNumberId: row.phone_number_id || "",
      membersText: (row.member_emails || []).join(", "),
      color: row.color || "",
    });
    say("");
  }

  function cancelEdit() {
    setEditingKey(null);
    setDraft(EMPTY_DRAFT);
  }

  async function save(event) {
    event.preventDefault();
    const { errors, members, phoneId, label, color, platform, company } = validateChannelDraft(draft, { existing: rows, editingKey });
    if (errors.length) return say(errors.join(" "), true);
    setBusy(true);
    const values = {
      company: company || null,
      platform,
      label,
      display_number: draft.displayNumber.trim() || null,
      phone_number_id: phoneId || null,
      color: color || null,
      member_emails: members,
      updated_at: new Date().toISOString(),
    };
    const key = editingKey || slugifyChannelKey(label, rows.map((row) => row.channel_key));
    const send = (payload) => editingKey
      ? supabase.from("whatsapp_channels").update(payload).eq("channel_key", editingKey)
      : supabase.from("whatsapp_channels").insert({ channel_key: key, ...payload });
    let { error } = await send(values);
    let withoutColumns = false;
    if (error && isMissingColumnError(error)) {
      // La base todavía no tiene empresa/plataforma: se guarda igual y la pantalla las deduce del nombre.
      const { company: _company, platform: _platform, ...rest } = values;
      ({ error } = await send(rest));
      withoutColumns = !error;
    }
    setBusy(false);
    if (error) return say(`No se pudo guardar: ${error.message}`, true);
    say(`${editingKey ? "Cuenta actualizada" : "Cuenta creada"}. Cada persona la ve la próxima vez que abra la app.${withoutColumns ? " Ojo: la base todavía no guarda empresa ni plataforma (falta aplicar la migración); por ahora se deducen del nombre." : ""}`);
    cancelEdit();
    reload();
  }

  async function remove(row) {
    if (!canDeleteChannel(row.channel_key)) return;
    const ok = await confirm(`¿Eliminar la cuenta "${row.label}"? Los mensajes ya recibidos no se borran, pero nadie los va a ver.`, { confirmLabel: "Eliminar cuenta" });
    if (!ok) return;
    const { error } = await supabase.from("whatsapp_channels").delete().eq("channel_key", row.channel_key);
    if (error) return say(`No se pudo eliminar: ${error.message}`, true);
    say("Cuenta eliminada.");
    reload();
  }

  const platform = PLATFORMS[draft.platform] ? draft.platform : "whatsapp";
  const startNew = (value) => {
    setEditingKey(null);
    setDraft({ ...EMPTY_DRAFT, platform: value, membersText: myEmail });
    say("");
  };
  const previewColor = /^#[0-9a-fA-F]{6}$/.test(draft.color) ? draft.color : colorOf("", { label: draft.label, company: draft.company });

  return (
    <section className="panel connected-accounts">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Administración</span>
          <h2>Cuentas conectadas</h2>
        </div>
        <Link2 size={20} />
      </div>
      <p>
        Cada número de WhatsApp, página de Facebook y cuenta de Instagram de cada empresa. El color y la empresa son los que
        se ven en Por revisar. El ID sale de Meta (WhatsApp Manager para los números; la configuración de la página o de la
        cuenta profesional de Instagram para las otras): sin ID la cuenta queda creada pero todavía no recibe nada. Quien no
        figure en «Quién la ve» no ve sus mensajes.
      </p>
      <div className="account-list">
        {rows.map((row) => {
          const rowPlatform = accountPlatform(row);
          return (
            <div className="account-row" key={row.channel_key}>
              <span className="account-color" style={{ background: colorOf(row.channel_key, row) }} aria-hidden="true" />
              <div className="account-main">
                <strong>{companyOf(row.channel_key, row)}</strong>
                <span className={`source-chip platform-chip platform-${rowPlatform}`}>
                  <PlatformIcon platform={rowPlatform} />
                  {PLATFORMS[rowPlatform].label}
                </span>
                <small>{row.label} ({row.channel_key})</small>
                <p>
                  {row.display_number ? `${row.display_number} · ` : ""}
                  {ACCOUNT_ID_LABEL[rowPlatform]}: {row.phone_number_id || "sin cargar"}
                  <br />
                  Quién la ve: {(row.member_emails || []).join(", ") || "nadie"}
                </p>
              </div>
              <div className="modal-actions">
                <button type="button" className="secondary" onClick={() => startEdit(row)}>Editar</button>
                {canDeleteChannel(row.channel_key) && (
                  <button type="button" className="link-button" onClick={() => remove(row)}>Eliminar</button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {!editingKey && (
        <div className="modal-actions account-add">
          <span className="muted small">Sumar:</span>
          {Object.entries(PLATFORMS).map(([value, entry]) => (
            <button key={value} type="button" className={platform === value ? "primary" : "secondary"} onClick={() => startNew(value)}>
              <PlatformIcon platform={value} /> {entry.label}
            </button>
          ))}
        </div>
      )}
      <form className="form-grid" onSubmit={save}>
        <label>
          Empresa
          <input value={draft.company} onChange={(e) => setDraft({ ...draft, company: e.target.value })} placeholder="Resinplast" />
        </label>
        <label>
          Plataforma
          <select value={platform} onChange={(e) => setDraft({ ...draft, platform: e.target.value })}>
            {Object.entries(PLATFORMS).map(([value, entry]) => <option key={value} value={value}>{entry.label}</option>)}
          </select>
        </label>
        <label>
          Nombre de la cuenta
          <input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder={platform === "whatsapp" ? "WhatsApp RAPYP" : `${PLATFORMS[platform].label} Resinplast`} />
        </label>
        <label>
          {platform === "whatsapp" ? "Número visible" : "Usuario o página (opcional)"}
          <input value={draft.displayNumber} onChange={(e) => setDraft({ ...draft, displayNumber: e.target.value })} placeholder={platform === "whatsapp" ? "+54 9 11 6856-5952" : platform === "instagram" ? "@resinplast1" : "Resinplast"} />
        </label>
        <label>
          {ACCOUNT_ID_LABEL[platform]}
          <input value={draft.phoneNumberId} inputMode="numeric" onChange={(e) => setDraft({ ...draft, phoneNumberId: e.target.value })} placeholder="solo dígitos" />
        </label>
        <label>
          Color
          <span className="color-field">
            <input type="color" aria-label="Elegir color" value={previewColor} onChange={(e) => setDraft({ ...draft, color: e.target.value })} />
            <input value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} placeholder={`${previewColor} (automático)`} />
          </span>
        </label>
        <label className="span-2">
          Quién la ve (correos separados por coma)
          <input value={draft.membersText} onChange={(e) => setDraft({ ...draft, membersText: e.target.value })} placeholder="comercial@grupopoliplast.com.ar" />
        </label>
        <div className="modal-actions span-2">
          {editingKey && <button type="button" className="secondary" onClick={cancelEdit}>Cancelar</button>}
          <button className="primary" type="submit" disabled={busy}>{editingKey ? "Guardar cambios" : "Crear cuenta"}</button>
        </div>
      </form>
      {message && <div className={`system-message${isError ? " error" : ""}`}>{message}</div>}
    </section>
  );
}
