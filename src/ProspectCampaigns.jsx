import { useMemo, useRef, useState } from 'react';
import { Award, Copy, Mail, MessageCircle, Phone, Plus, Square, Target } from 'lucide-react';
import { PROSPECT_FAMILIES, REJECTION_REASONS, familyConfig } from './prospect-model.mjs';
import { normalizePhoneAR } from './prospect-contact.mjs';
import { arToday } from './ar-date.mjs';
import {
  FOLLOW_UP_OUTCOME, MAX_ZONES, PLACEHOLDERS, blankCampaign, campaignFunnel, campaignMatches, campaignMessage, campaignProspects,
  defaultMessages, dueToday, markZoneSearched, pickZones, touchMessage, whatsappFor, zonesLeft,
} from './prospect-campaigns.mjs';
import { DECISORS, MIN_PROOF, TOUCHES, authorityDefaults, authorityOf, defaultTouchTexts, proofCount, proofFor, touchTemplates, warmUpLinks } from './prospect-pacs.mjs';

// Prospección → Campañas (10/12): prospección masiva por segmento (familia + rubros + zonas), mensaje A/B por segmento,
// «Para hoy» (primer contacto, insistir, cerrar) y embudo. Nada se envía solo. Lógica en src/prospect-campaigns.mjs.
const pct = (value) => `${String(value).replace('.', ',')} %`;
const fmt = (value) => Number(value || 0).toLocaleString('es-AR');
const PAUSE_MS = 1500; // entre zona y zona, para no cargar el servidor público del mapa

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export function ProspectCampaigns({ campaigns = [], prospects = [], clients = [], cities = [], provinces = {}, blockList = [], senderName = '', sources = ['OpenStreetMap'], online = true, onSave, onDelete, searchZone, onMark, onBlock, onArmMails }) {
  const [openId, setOpenId] = useState(null);
  const [creating, setCreating] = useState(false);
  const active = campaigns.filter((item) => !item.archived);
  const open = campaigns.find((item) => item.id === openId) || null;
  if (open) return <CampaignDetail campaign={open} prospects={prospects} clients={clients} blockList={blockList} senderName={senderName} online={online} onBack={() => setOpenId(null)} onSave={onSave} onDelete={(id) => { onDelete(id); setOpenId(null); }} searchZone={searchZone} onMark={onMark} onBlock={onBlock} onArmMails={onArmMails} provinces={provinces} />;
  return (
    <section className="panel campaigns" aria-label="Campañas de prospección">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Prospección masiva por segmento</span>
          <h2><Target size={18} aria-hidden="true" /> Campañas</h2>
          <p className="muted small">Método PACS: <b>P</b>rospección en un nicho (familia, rubros y zonas), <b>A</b>utoridad (caso real, ficha técnica y prueba con números propios), <b>C</b>omunicación (mensajes que arrancan por el problema del cliente, versión A y B) y <b>S</b>eguimiento en 5 toques. Nada se manda solo.</p>
        </div>
        {!creating && <button type="button" className="primary" onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" /> Nueva campaña</button>}
      </div>
      {creating && <NewCampaign cities={cities} provinces={provinces} sources={sources} onCancel={() => setCreating(false)} onCreate={(campaign) => { onSave(campaign); setCreating(false); setOpenId(campaign.id); }} />}
      {!active.length && !creating && <p className="muted">Todavía no hay campañas. Empezá por un rubro que ya sabés que compra (por ejemplo colchonerías o cámaras de frío) en las ciudades más grandes de una provincia.</p>}
      <div className="campaign-cards">
        {active.map((campaign) => {
          const funnel = campaignFunnel(campaign, prospects).total;
          const left = zonesLeft(campaign).length;
          return (
            <button key={campaign.id} type="button" className="campaign-card" onClick={() => setOpenId(campaign.id)}>
              <strong>{campaign.name || campaign.family}</strong>
              <span className="muted small">{campaign.family} · {campaign.zones.length} zonas{left ? ` (faltan buscar ${left})` : ''}</span>
              <span className="campaign-mini">
                <span><b>{fmt(funnel.found)}</b> encontrados</span>
                <span><b>{fmt(funnel.contacted)}</b> contactados</span>
                <span><b>{fmt(funnel.answered)}</b> respondieron</span>
                <span><b>{fmt(funnel.meetings)}</b> reuniones</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function NewCampaign({ cities, provinces, sources, onCancel, onCreate }) {
  const families = PROSPECT_FAMILIES.filter((item) => item.rubros.length);
  const [family, setFamily] = useState(families[0]?.key || '');
  const [name, setName] = useState('');
  const [rubros, setRubros] = useState((familyConfig(families[0]?.key)?.rubros || []).join(', '));
  const [prov, setProv] = useState('');
  const [top, setTop] = useState(10);
  const [minPop, setMinPop] = useState(20000);
  const [source, setSource] = useState('OpenStreetMap');
  const [removed, setRemoved] = useState([]);
  const zones = useMemo(() => pickZones(cities, { prov, top, minPop }).filter((zone) => !removed.includes(zone.id)), [cities, prov, top, minPop, removed]);
  const provinceList = Object.entries(provinces).sort((a, b) => a[1].localeCompare(b[1], 'es'));
  function changeFamily(value) { setFamily(value); setRubros((familyConfig(value)?.rubros || []).join(', ')); }
  function create() {
    const list = rubros.split(',').map((item) => item.trim()).filter(Boolean);
    if (!list.length || !zones.length) return;
    const where = prov ? provinces[prov] : 'todo el país';
    onCreate(blankCampaign({ name: name.trim() || `${family} · ${list[0]} · ${where}`, family, rubros: list, zones, source }, { id: crypto.randomUUID() }));
  }
  return (
    <div className="campaign-new">
      <div className="campaign-grid">
        <label>Familia<select value={family} onChange={(event) => changeFamily(event.target.value)}>{families.map((item) => <option key={item.key} value={item.key}>{item.key}</option>)}</select></label>
        <label>Nombre (opcional)<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Ej.: Colchonerías de Córdoba" /></label>
        <label className="wide">Rubros a buscar (separados por coma)<input value={rubros} onChange={(event) => setRubros(event.target.value)} /></label>
        <label>Provincia<select value={prov} onChange={(event) => { setProv(event.target.value); setRemoved([]); }}><option value="">Todo el país</option>{provinceList.map(([cod, nombre]) => <option key={cod} value={cod}>{nombre}</option>)}</select></label>
        <label>Cuántas ciudades<input type="number" min="1" max={MAX_ZONES} value={top} onChange={(event) => setTop(event.target.value)} /></label>
        <label>Con al menos (habitantes)<input type="number" min="0" step="5000" value={minPop} onChange={(event) => setMinPop(event.target.value)} /></label>
        {sources.length > 1 && <label>Dónde buscar<select value={source} onChange={(event) => setSource(event.target.value)}>{sources.map((item) => <option key={item} value={item}>{item}{item === 'Google Maps' ? ' (tiene tope diario)' : ' (gratis)'}</option>)}</select></label>}
      </div>
      <p className="small muted">Zonas ({zones.length}, máximo {MAX_ZONES}). Tocá una para sacarla:</p>
      <div className="campaign-chips reason-chips">
        {zones.map((zone) => <button key={zone.id} type="button" className="chip" onClick={() => setRemoved([...removed, zone.id])} title="Sacar esta zona">{zone.nombre} · {fmt(zone.pob)} ✕</button>)}
        {!zones.length && <span className="muted small">No hay ciudades con esos filtros.</span>}
      </div>
      <div className="campaign-actions">
        <button type="button" className="primary" disabled={!zones.length || !rubros.trim()} onClick={create}>Crear campaña</button>
        <button type="button" className="secondary" onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  );
}

const VIEWS = [['hoy', 'Para hoy'], ['lista', 'Prospectos'], ['autoridad', 'Autoridad'], ['mensajes', 'Mensajes'], ['resultados', 'Resultados']];

function CampaignDetail({ campaign, prospects, clients, blockList, senderName, online, onBack, onSave, onDelete, searchZone, onMark, onBlock, onArmMails, provinces }) {
  const [view, setView] = useState('hoy');
  const [run, setRun] = useState(null); // { done, total, found, current, log }
  const [note, setNote] = useState('');
  const stopRef = useRef(false);
  const latest = useRef(campaign);
  latest.current = campaign;
  const today = arToday();
  const funnel = useMemo(() => campaignFunnel(campaign, prospects), [campaign, prospects]);
  const left = zonesLeft(campaign);

  async function searchAll() {
    const zones = zonesLeft(latest.current);
    if (!zones.length) return;
    stopRef.current = false;
    let found = 0;
    const log = [];
    setRun({ done: 0, total: zones.length, found: 0, current: zones[0].nombre, log });
    for (let index = 0; index < zones.length; index += 1) {
      if (stopRef.current) break;
      const zone = zones[index];
      setRun({ done: index, total: zones.length, found, current: zone.nombre, log: [...log] });
      // eslint-disable-next-line no-await-in-loop
      const result = await searchZone({ zone, family: campaign.family, rubros: campaign.rubros, source: campaign.source, campaignId: campaign.id });
      found += result.found || 0;
      log.push(result.ok ? `${zone.nombre}: ${result.found} nuevos` : `${zone.nombre}: ${result.error}`);
      latest.current = markZoneSearched(latest.current, zone.id, result);
      onSave(latest.current);
      // eslint-disable-next-line no-await-in-loop
      if (index < zones.length - 1 && !stopRef.current) await new Promise((resolve) => { setTimeout(resolve, PAUSE_MS); });
    }
    setRun(null);
    setNote(`${stopRef.current ? 'Detenida. ' : ''}Búsqueda terminada: ${found} prospectos nuevos. ${log.filter((line) => !/nuevos$/.test(line)).slice(0, 3).join(' · ')}`.trim());
  }

  return (
    <section className="panel campaigns" aria-label={`Campaña ${campaign.name}`}>
      <div className="panel-head">
        <div>
          <button type="button" className="ghost small" onClick={onBack}>← Campañas</button>
          <h2><Target size={18} aria-hidden="true" /> {campaign.name}</h2>
          <p className="muted small">{campaign.family} · {campaign.rubros.join(', ')} · {campaign.zones.length} zonas ({campaign.zones.slice(0, 6).map((zone) => zone.nombre).join(', ')}{campaign.zones.length > 6 ? '…' : ''}) · {campaign.source}</p>
        </div>
        <div className="campaign-actions">
          {run ? (
            <button type="button" className="secondary" onClick={() => { stopRef.current = true; }}><Square size={14} aria-hidden="true" /> Detener</button>
          ) : left.length ? (
            <button type="button" className="primary" disabled={!online} onClick={searchAll} title={online ? '' : 'Necesita estar en línea'}>Buscar en {left.length === campaign.zones.length ? `las ${left.length} zonas` : `las ${left.length} zonas que faltan`}</button>
          ) : <span className="muted small">Ya se buscó en todas las zonas.</span>}
        </div>
      </div>
      {run && (
        <div className="campaign-progress" role="status">
          <progress max={run.total} value={run.done} /> Buscando en <strong>{run.current}</strong> ({run.done + 1} de {run.total}) · {run.found} nuevos hasta ahora
        </div>
      )}
      {note && <p className="small" role="status">{note}</p>}

      <div className="campaign-funnel" aria-label="Embudo de la campaña">
        {[['Encontrados', funnel.total.found], ['Contactados', funnel.total.contacted], ['Respondieron', funnel.total.answered, funnel.total.answerRate], ['Con interés', funnel.total.interested, funnel.total.interestRate], ['Reunión o cotización', funnel.total.meetings, funnel.total.meetingRate]].map(([label, value, rate]) => (
          <div key={label} className="funnel-step"><span className="small muted">{label}</span><strong>{fmt(value)}</strong>{rate !== undefined && <span className="small muted">{pct(rate)} de contactados</span>}</div>
        ))}
      </div>

      <div className="segmented campaign-views" role="tablist" aria-label="Vista de la campaña">
        {VIEWS.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={view === key} className={view === key ? 'selected' : ''} onClick={() => setView(key)}>{label}</button>)}
      </div>

      {view === 'hoy' && <TodayView campaign={campaign} prospects={prospects} clients={clients} blockList={blockList} senderName={senderName} today={today} onMark={onMark} onBlock={onBlock} onArmMails={onArmMails} setNote={setNote} />}
      {view === 'lista' && <ListView campaign={campaign} prospects={prospects} senderName={senderName} />}
      {view === 'autoridad' && <AuthorityView campaign={campaign} clients={clients} onSave={onSave} />}
      {view === 'mensajes' && <MessagesView campaign={campaign} clients={clients} onSave={onSave} senderName={senderName} />}
      {view === 'resultados' && <ResultsView funnel={funnel} campaign={campaign} provinces={provinces} onDelete={onDelete} onArchive={() => onSave({ ...campaign, archived: true, updatedAt: new Date().toISOString() })} />}
    </section>
  );
}

function ContactRow({ prospect, message, kind, decisor, onMark, onBlock }) {
  const [reason, setReason] = useState('');
  const [copied, setCopied] = useState(false);
  const phone = normalizePhoneAR(prospect.phone);
  const touch = kind === 'insist' ? prospect.touch || TOUCHES[1] : TOUCHES[0];
  const isCall = touch.key === 'llamada';
  const text = touchMessage(message, touch);
  const wa = isCall ? '' : whatsappFor(prospect.phone, text);
  const contactOutcome = kind === 'insist' ? FOLLOW_UP_OUTCOME : '';
  const warm = kind === 'first' ? warmUpLinks(prospect) : [];
  return (
    <article className="call-row campaign-row">
      <div className="call-main">
        <strong>{prospect.company}</strong>
        <span className="muted small">{[prospect.rubro, prospect.city].filter(Boolean).join(' · ')} · versión {message.variant}{kind !== 'close' && <> · <b>toque {touch.n} de {TOUCHES.length}: {touch.label}</b></>}</span>
        <span className="small">
          {phone.valid ? <a href={`tel:${phone.e164}`}><Phone size={12} aria-hidden="true" /> {prospect.phone}</a> : prospect.phone || 'Sin teléfono'}
          {prospect.email && <> · {prospect.email}</>}
        </span>
        {warm.length > 0 && <span className="small muted">Antes de escribir, mirá: {warm.map((link, index) => <span key={link.url}>{index ? ' · ' : ''}<a href={link.url} target="_blank" rel="noreferrer">{link.label}</a></span>)} · hablale a: {decisor}</span>}
      </div>
      <div className="call-actions">
        {kind !== 'close' && isCall && phone.valid && <a className="primary" href={`tel:${phone.e164}`}><Phone size={14} aria-hidden="true" /> Llamar</a>}
        {kind !== 'close' && (wa
          ? <a className="primary" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden="true" /> WhatsApp con mensaje</a>
          : <button type="button" className="secondary" onClick={async () => setCopied(await copy(text))}><Copy size={14} aria-hidden="true" /> {copied ? 'Copiado' : isCall ? 'Copiar guion' : 'Copiar mensaje'}</button>)}
        {kind !== 'close' && <button type="button" className="secondary" onClick={() => onMark(prospect.id, 'Contactado', contactOutcome)}>{kind === 'first' ? 'Ya lo contacté' : isCall ? 'Llamé' : `Mandé el toque ${touch.n}`}</button>}
        <button type="button" className="secondary" onClick={() => onMark(prospect.id, 'Con interés', '')}>Respondió con interés</button>
        <button type="button" className="secondary" onClick={() => onMark(prospect.id, 'Con interés', 'Reunión agendada')}>Reunión agendada</button>
        {kind === 'close'
          ? <button type="button" className="secondary" onClick={() => onMark(prospect.id, 'Sin interés', 'No respondió')}>Cerrar: no respondió</button>
          : (
            <select aria-label="Motivo si no le interesa" value={reason} onChange={(event) => { const value = event.target.value; setReason(''); if (value) onMark(prospect.id, 'Sin interés', value); }}>
              <option value="">No le interesa…</option>
              {REJECTION_REASONS.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          )}
        <button type="button" className="ghost small" onClick={() => onBlock(prospect)}>No contactar nunca</button>
      </div>
      {kind !== 'close' && <details className="small campaign-text"><summary>{isCall ? 'Guion de la llamada' : 'Ver el mensaje'}</summary><p>{text}</p></details>}
    </article>
  );
}

function TodayView({ campaign, prospects, clients, blockList, senderName, today, onMark, onBlock, onArmMails, setNote }) {
  const due = useMemo(() => dueToday(campaign, prospects, { today, blocked: blockList }), [campaign, prospects, today, blockList]);
  const withMail = due.first.filter((item) => String(item.email || '').includes('@'));
  const decisor = String(authorityOf(campaign).decisor || 'Dueño').toLocaleLowerCase('es-AR');
  const groups = [
    ['first', 'Primer contacto', 'Los que tienen celular primero (WhatsApp con el mensaje ya escrito); los fijos, a llamar.', due.first, due.totals.first],
    ['insist', 'Siguiente toque', `Cada toque lleva algo nuevo: caso o prueba (día 3), ficha técnica y a quién hablarle (día 7), llamada (día 12) y cierre amable (día 18). Si responde, marcalo y sale de la secuencia.`, due.insist, due.totals.insist],
    ['close', 'Cerrar (5 toques sin respuesta)', 'Marcalos «No respondió» para que cuenten en los resultados y no vuelvan a aparecer.', due.close, due.totals.close],
  ];
  if (!campaignProspects(campaign, prospects).length) return <p className="muted">Todavía no hay prospectos en esta campaña: tocá «Buscar en las zonas».</p>;
  return (
    <div className="campaign-today">
      {withMail.length > 0 && (
        <p className="small">
          <button type="button" className="secondary" onClick={() => setNote(onArmMails(campaign, withMail))}><Mail size={14} aria-hidden="true" /> Armar mails de los {withMail.length} con mail</button>{' '}
          <span className="muted">Quedan como borrador en Mensajes → Bandeja de salida (primer contacto con el texto de la campaña, recordatorio y cierre). Nada se envía sin aprobar.</span>
        </p>
      )}
      {groups.map(([kind, title, help, items, total]) => (
        <details key={kind} className="call-zone" open={kind === 'first' || items.length > 0}>
          <summary><strong>{title}</strong> <span className="muted small">· {total}{total > items.length ? ` (se muestran ${items.length})` : ''}</span></summary>
          <p className="muted small">{help}</p>
          {!items.length && <p className="muted small">Nada para hoy.</p>}
          {items.map((prospect) => <ContactRow key={prospect.id} prospect={prospect} kind={kind} decisor={decisor} message={campaignMessage(campaign, prospect, senderName, clients)} onMark={onMark} onBlock={onBlock} />)}
        </details>
      ))}
    </div>
  );
}

const LIST_FILTERS = [['todos', 'Todos'], ['sin', 'Sin contactar'], ['contactado', 'Contactados'], ['interes', 'Con interés'], ['sininteres', 'Sin interés']];
function ListView({ campaign, prospects }) {
  const [filter, setFilter] = useState('todos');
  const [text, setText] = useState('');
  const [city, setCity] = useState('');
  const all = campaignProspects(campaign, prospects);
  const cities = [...new Set(all.map((item) => item.city).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  const stateOf = { sin: 'No contactado', contactado: 'Contactado', interes: 'Con interés', sininteres: 'Sin interés' };
  const rows = all.filter((item) => (filter === 'todos' || item.state === stateOf[filter]) && (!city || item.city === city) && campaignMatches(item, text));
  return (
    <div>
      <div className="list-toolbar">
        <select aria-label="Estado" value={filter} onChange={(event) => setFilter(event.target.value)}>{LIST_FILTERS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
        <select aria-label="Ciudad" value={city} onChange={(event) => setCity(event.target.value)}><option value="">Todas las ciudades</option>{cities.map((item) => <option key={item} value={item}>{item}</option>)}</select>
        <input type="search" aria-label="Buscar" placeholder="Buscar empresa, rubro o teléfono" value={text} onChange={(event) => setText(event.target.value)} />
        <span className="muted small">{rows.length} de {all.length}</span>
      </div>
      <div className="table-scroll">
        <table className="sales-history-table">
          <thead><tr><th scope="col">Empresa</th><th scope="col">Rubro</th><th scope="col">Ciudad</th><th scope="col">Contacto</th><th scope="col">Estado</th></tr></thead>
          <tbody>
            {rows.slice(0, 300).map((item) => (
              <tr key={item.id}>
                <td data-label="Empresa">{item.company}{item.competitor && <span className="badge"> competencia</span>}</td>
                <td data-label="Rubro">{item.rubro}</td>
                <td data-label="Ciudad">{item.city}</td>
                <td data-label="Contacto">{[item.phone, item.email].filter(Boolean).join(' · ') || '—'}</td>
                <td data-label="Estado">{item.state}{item.outcome ? ` · ${item.outcome}` : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 300 && <p className="muted small">Se muestran 300; usá los filtros para ver el resto.</p>}
    </div>
  );
}

function MessagesView({ campaign, clients, onSave, senderName }) {
  const base = defaultMessages(campaign.family);
  const [draft, setDraft] = useState(() => ({ A: { ...base.A, ...(campaign.messages?.A || {}) }, B: { ...base.B, ...(campaign.messages?.B || {}) } }));
  const [touches, setTouches] = useState(() => touchTemplates(campaign, clients));
  const [saved, setSaved] = useState(false);
  const sample = { id: 'ejemplo', company: 'Colchones del Sur', city: campaign.zones[0]?.nombre || 'Rosario', rubro: campaign.rubros[0] || '' };
  const set = (variant, key, value) => { setDraft({ ...draft, [variant]: { ...draft[variant], [key]: value } }); setSaved(false); };
  const preview = (variant) => campaignMessage({ ...campaign, messages: draft, touches }, { ...sample, variant }, senderName, clients);
  const defaultsNow = () => { const auth = authorityOf(campaign); return defaultTouchTexts({ caso: auth.caso.trim(), ficha: auth.ficha.trim(), proof: proofFor(campaign, clients).count }); };
  return (
    <div className="campaign-messages">
      <p className="small muted">Huecos que se completan solos: {PLACEHOLDERS.join(', ')}. La mitad de los prospectos recibe la A y la otra mitad la B; en Resultados se ve cuál responde más. Conviene que la A y la B cambien UNA cosa (el gancho o la pregunta), no todo.</p>
      <div className="campaign-ab">
        {['A', 'B'].map((variant) => (
          <fieldset key={variant} className="campaign-variant">
            <legend>Versión {variant}</legend>
            <label>WhatsApp (primer mensaje)<textarea rows={5} value={draft[variant].whatsapp} onChange={(event) => set(variant, 'whatsapp', event.target.value)} /></label>
            <label>Recordatorio corto (si no hay caso ni prueba)<textarea rows={3} value={draft[variant].followUp} onChange={(event) => set(variant, 'followUp', event.target.value)} /></label>
            <label>Asunto del mail<input value={draft[variant].subject} onChange={(event) => set(variant, 'subject', event.target.value)} /></label>
            <label>Mail (primer contacto)<textarea rows={7} value={draft[variant].body} onChange={(event) => set(variant, 'body', event.target.value)} /></label>
            <p className="small muted">Así queda: «{preview(variant).whatsapp}»</p>
          </fieldset>
        ))}
      </div>
      <h3>Seguimiento: toques 2 a 5 (iguales para A y B)</h3>
      <p className="small muted">Huecos extra: {'{caso}'}, {'{ficha}'}, {'{fichaUrl}'}, {'{prueba}'}, {'{linea}'}, {'{decisor}'}. Salen de la pestaña Autoridad.</p>
      <div className="campaign-ab">
        {TOUCHES.slice(1).map((touch) => (
          <label key={touch.key}>Toque {touch.n} · día {touch.day} · {touch.label} ({touch.channel})
            <textarea rows={4} value={touches[touch.key]} onChange={(event) => { setTouches({ ...touches, [touch.key]: event.target.value }); setSaved(false); }} />
            <span className="small muted">Así queda: «{preview('A').touches[touch.key]}»</span>
          </label>
        ))}
      </div>
      <div className="campaign-actions">
        <button type="button" className="primary" onClick={() => { const defaults = defaultsNow(); const own = Object.fromEntries(Object.entries(touches).filter(([key, text]) => text.trim() && text !== defaults[key])); onSave({ ...campaign, messages: draft, touches: own, updatedAt: new Date().toISOString() }); setSaved(true); }}>Guardar mensajes</button>
        <button type="button" className="secondary" onClick={() => { setDraft(base); setTouches(defaultsNow()); setSaved(false); }}>Volver a los de fábrica</button>
        {saved && <span className="small" role="status">Guardado.</span>}
      </div>
    </div>
  );
}

function ResultsView({ funnel, campaign, onDelete, onArchive }) {
  const { variants, byCity, reasons, winner } = funnel;
  return (
    <div className="campaign-results">
      <h3>A contra B</h3>
      <div className="table-scroll">
        <table className="sales-history-table">
          <thead><tr><th scope="col">Versión</th><th scope="col">Contactados</th><th scope="col">Respondieron</th><th scope="col">Con interés</th><th scope="col">Reuniones</th></tr></thead>
          <tbody>
            {['A', 'B'].map((key) => (
              <tr key={key}>
                <td data-label="Versión"><strong>{key}</strong>{winner === key && ' ★'}</td>
                <td data-label="Contactados">{fmt(variants[key].contacted)}</td>
                <td data-label="Respondieron">{fmt(variants[key].answered)} ({pct(variants[key].answerRate)})</td>
                <td data-label="Con interés">{fmt(variants[key].interested)} ({pct(variants[key].interestRate)})</td>
                <td data-label="Reuniones">{fmt(variants[key].meetings)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">{winner ? `La versión ${winner} responde más. Probá dejar esa y cambiar la otra.` : 'Hacen falta al menos 10 contactados de cada versión para decir cuál funciona mejor.'}</p>
      <h3>En qué toque respondieron</h3>
      <p className="small">{TOUCHES.map((touch, index) => `Toque ${touch.n} (${touch.label.toLocaleLowerCase('es-AR')}): ${fmt(funnel.total.byTouch?.[index] || 0)}`).join(' · ')}</p>
      <p className="small muted">Si casi todos responden en el toque 1, la secuencia sobra; si responden en el 2 o el 3, el caso y la ficha están funcionando.</p>
      <h3>Por ciudad</h3>
      <div className="table-scroll">
        <table className="sales-history-table">
          <thead><tr><th scope="col">Ciudad</th><th scope="col">Encontrados</th><th scope="col">Con WhatsApp</th><th scope="col">Contactados</th><th scope="col">Respondieron</th><th scope="col">Reuniones</th></tr></thead>
          <tbody>
            {byCity.slice(0, 40).map((row) => (
              <tr key={row.city}>
                <td data-label="Ciudad">{row.city}</td>
                <td data-label="Encontrados">{fmt(row.found)}</td>
                <td data-label="Con WhatsApp">{fmt(row.withWhatsapp)}</td>
                <td data-label="Contactados">{fmt(row.contacted)}</td>
                <td data-label="Respondieron">{fmt(row.answered)}</td>
                <td data-label="Reuniones">{fmt(row.meetings)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>Por qué no</h3>
      {reasons.length ? <ul className="small">{reasons.map(([reason, count]) => <li key={reason}>{reason}: {count}</li>)}</ul> : <p className="muted small">Todavía no hay rechazos anotados.</p>}
      <div className="campaign-actions">
        <button type="button" className="secondary" onClick={onArchive}>Archivar campaña</button>
        <button type="button" className="ghost small" onClick={() => { if (window.confirm(`¿Borrar la campaña «${campaign.name}»? Los prospectos quedan en la Lista.`)) onDelete(campaign.id); }}>Borrar campaña</button>
      </div>
    </div>
  );
}

// A de PACS: lo que hace que el cliente nos vea como expertos antes de hablar. Todo real: el caso lo escribe una persona,
// la prueba sale de Empresas o se carga a mano. Se usa en los toques 2 y 3 y en el guion de la llamada.
function AuthorityView({ campaign, clients, onSave }) {
  const [form, setForm] = useState(() => authorityOf(campaign));
  const [saved, setSaved] = useState(false);
  const auto = proofCount(campaign, clients);
  const proof = proofFor({ ...campaign, authority: form }, clients);
  const set = (key, value) => { setForm({ ...form, [key]: value }); setSaved(false); };
  return (
    <div className="campaign-authority">
      <p className="small muted"><Award size={14} aria-hidden="true" /> Autoridad = que te vean como alguien que conoce su rubro antes de que les vendas. Escribí solo cosas reales: un caso que pasó, una ficha que existe. Si un campo queda vacío, el mensaje no lo usa.</p>
      <div className="campaign-grid">
        <label className="wide">Problema del rubro (una pregunta, la del primer toque y la llamada)<input value={form.problema} onChange={(event) => set('problema', event.target.value)} /></label>
        <label className="wide">Caso real (qué le pasaba a un cliente parecido y qué cambió; sin nombrarlo si no dio permiso)<textarea rows={3} value={form.caso} placeholder="Ej.: una fábrica de paneles de Rosario tenía demoras con el isocianato y pasó a recibirlo dosificado cada 15 días" onChange={(event) => set('caso', event.target.value)} /></label>
        <label>Ficha técnica (nombre)<input value={form.ficha} placeholder="Ej.: Sistema 770-IR" onChange={(event) => set('ficha', event.target.value)} /></label>
        <label>Link de la ficha<input value={form.fichaUrl} placeholder="https://…" onChange={(event) => set('fichaUrl', event.target.value)} /></label>
        <label>Contenido para mostrar (video, Instagram)<input value={form.contenidoUrl} placeholder="https://…" onChange={(event) => set('contenidoUrl', event.target.value)} /></label>
        <label>A quién hablarle<select value={form.decisor} onChange={(event) => set('decisor', event.target.value)}>{[...new Set([form.decisor, ...DECISORS])].filter(Boolean).map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
        <label>Qué les ofrecemos (para el cierre)<input value={form.linea} onChange={(event) => set('linea', event.target.value)} /></label>
        <label>Prueba a mano (cuántos clientes de este rubro tenemos)<input inputMode="numeric" value={form.pruebaManual} placeholder={auto ? String(auto) : ''} onChange={(event) => set('pruebaManual', event.target.value.replace(/\D/g, ''))} /></label>
      </div>
      <p className="small">
        {proof.count
          ? <>Prueba en los mensajes: «trabajamos con <b>{proof.count}</b> empresas de {campaign.rubros[0] || 'su rubro'}» ({proof.source === 'manual' ? 'número cargado a mano' : 'contado en Empresas: clientes de estos rubros que ya compraron'}).</>
          : <>Sin prueba en los mensajes: en Empresas hay {auto} cliente{auto === 1 ? '' : 's'} de estos rubros con compras (hacen falta {MIN_PROOF}). Podés cargar el número a mano si sabés que son más.</>}
      </p>
      {form.contenidoUrl && <p className="small muted">El contenido no se manda solo: copialo en el toque que quieras (por ejemplo, junto al caso).</p>}
      <div className="campaign-actions">
        <button type="button" className="primary" onClick={() => { onSave({ ...campaign, authority: form, updatedAt: new Date().toISOString() }); setSaved(true); }}>Guardar autoridad</button>
        <button type="button" className="secondary" onClick={() => { setForm(authorityDefaults(campaign.family)); setSaved(false); }}>Volver a lo de fábrica</button>
        {saved && <span className="small" role="status">Guardado.</span>}
      </div>
    </div>
  );
}
