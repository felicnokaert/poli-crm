import { useEffect, useRef, useState } from "react";
import { BookOpen, HelpCircle, LogOut, MessageSquareWarning, Moon, Plus, Search, SunMoon, Sun, UserCog } from "lucide-react";
import { onlineConfigured, supabase } from "./online";
import { Spinner } from "./ui-primitives";
import { longToday, profileInitials } from "./app-shared";
import { applyTheme, nextTheme } from "./theme.mjs";
import { LocalInfo } from "./LocalInfo.jsx";
import { focusableIn } from "./use-dialog-focus.js";

// Barra de arriba: fecha, clima, título, estado del guardado, búsqueda (Ctrl+K), avisos y menú del perfil.
// 1/12 (revisión de UX): el tema y «Algo no anda» pasan al menú del perfil (las iniciales); en el celular quedan
// solo búsqueda, campanita y perfil, y la hora/clima/dólar se esconden (los cubre CSS por debajo de 760 px).

const THEME_LABEL = { auto: "Automático", claro: "Claro", oscuro: "Oscuro" };

export function ProfileMenu({ profileLabel, theme, onThemeChange, onOpenShortcuts, onReport = null, onOpenProfile = null, extraItems = [], viewAs = null, online = true }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  const close = (returnFocus = true) => { setOpen(false); if (returnFocus) buttonRef.current?.focus(); };
  useEffect(() => {
    if (!open) return undefined;
    focusableIn(panelRef.current)[0]?.focus();
    const onKey = (event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } };
    const onDown = (event) => { if (!panelRef.current?.contains(event.target) && !buttonRef.current?.contains(event.target)) close(false); };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown);
    return () => { document.removeEventListener("keydown", onKey, true); document.removeEventListener("pointerdown", onDown); };
  }, [open]);
  const run = (action) => () => { close(false); action?.(); };
  const ThemeIcon = theme === "oscuro" ? Moon : theme === "claro" ? Sun : SunMoon;
  return (
    <div className="profile-menu-wrap">
      <button
        ref={buttonRef}
        type="button"
        className="profile-pill"
        data-tour="profile"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`${profileInitials(profileLabel)}: tu cuenta y opciones${profileLabel ? ` (${profileLabel})` : ""}`}
        title={profileLabel}
        onClick={() => setOpen((value) => !value)}
      >
        {profileInitials(profileLabel)}
      </button>
      {open && (
        <div className="profile-menu" ref={panelRef} role="group" aria-label="Tu cuenta y opciones">
          {profileLabel && <p className="profile-menu-name">{profileLabel}</p>}
          {/* 02/12 (Felipe: «no puedo cambiar de perfil»): arriba de todo, así no queda cortado en el celular. */}
          {/* Solo cambia lo que se muestra (menú y pantallas), no los permisos reales. */}
          {viewAs && (
            <label className="profile-menu-viewas">
              <span>Ver la app como</span>
              <select value={viewAs.value} onChange={(event) => { const value = event.target.value; close(false); viewAs.onChange(value); }}>
                {viewAs.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          )}
          {onOpenProfile && <button type="button" onClick={run(onOpenProfile)}><UserCog size={17} aria-hidden="true" /> Mi perfil</button>}
          <button
            type="button"
            onClick={() => { const next = nextTheme(theme); applyTheme(next); onThemeChange(next); }}
            aria-label={`Tema: ${THEME_LABEL[theme] || theme}. Tocá para cambiar`}
          >
            <ThemeIcon size={17} aria-hidden="true" /> Tema: {THEME_LABEL[theme] || theme}
          </button>
          {onReport && <button type="button" onClick={run(onReport)}><MessageSquareWarning size={17} aria-hidden="true" /> Algo no anda: avisar</button>}
          <button type="button" onClick={run(onOpenShortcuts)}><BookOpen size={17} aria-hidden="true" /> Guía de la app y atajos</button>
          {/* 02/12 (informe nocturno): Expedición y Gerencia no ven «Datos y conexiones»: cerrar sesión va acá, para todos. */}
          {onlineConfigured && <button type="button" onClick={run(() => supabase.auth.signOut({ scope: "local" }))}><LogOut size={17} aria-hidden="true" /> Cerrar sesión en este equipo</button>}
          {extraItems.length > 0 && <hr />}
          {extraItems.map(({ id, label, Icon, onClick }) => (
            <button type="button" key={id} onClick={run(onClick)}>{Icon && <Icon size={17} aria-hidden="true" />} {label}</button>
          ))}
          <p className="profile-menu-legal">
            <span>{online ? "Conectado" : "Modo local"}</span>
            <a href="/privacidad.html" target="_blank" rel="noreferrer">Privacidad</a>
            <a href="/terminos.html" target="_blank" rel="noreferrer">Términos</a>
            <a href="/eliminacion-datos.html" target="_blank" rel="noreferrer">Datos</a>
          </p>
        </div>
      )}
    </div>
  );
}

export function AppTopbar({ viewAs = null, online = true, title, syncStatus, onRetrySave, theme, onThemeChange, onOpenPalette, onOpenShortcuts, onReport = null, notifications = null, profileLabel, onLogConversation, onOpenProfile = null, profileItems = [], compact = false, hideLocalInfo = false, onExplain = null }) {
  return (
    <header className={`topbar${compact ? " is-compact" : ""}`}>
      <div>
        <span className="eyebrow topbar-date">{longToday()}</span>
        {/* 4/12 (QA depósito/expedición): el clima y el dólar no le sirven a quien prepara pedidos; ocupaban una fila. */}
        {!hideLocalInfo && <LocalInfo />}
        {/* 05/12 (Felipe): «?» al lado del título: qué es esta pantalla y la pestaña abierta (src/ScreenHelp.jsx). */}
        <div className="topbar-title">
          <h1>{title}</h1>
          {onExplain && title && (
            <button type="button" className="screen-help-btn" aria-label={`Qué es ${title}`} title="Qué es esto y cómo se usa" onClick={onExplain}>?</button>
          )}
        </div>
      </div>
      <div className="top-actions">
        {/* 30/11 (Felipe): sin «Conectado» de WhatsApp (en pausa hasta que funcione) y la sincronización como un puntito. */}
        <span
          className={`sync-pill ${syncStatus === "Sincronizado" ? "ok sync-dot-only" : ""} ${syncStatus === "Error de sincronización" ? "error" : ""}`}
          role="status"
          aria-live="polite"
          title={syncStatus}
        >
          {(syncStatus === "Guardando…" || syncStatus === "Sincronizando…" || syncStatus === "Conectando…") && (
            <Spinner size={11} />
          )}
          {syncStatus === "Sincronizado" ? <><i className="sync-dot" aria-hidden="true" /><span className="visually-hidden">Sincronizado</span></> : syncStatus}
          {syncStatus === "Error de sincronización" && (
            <button
              type="button"
              className="sync-retry"
              onClick={onRetrySave}
            >
              Reintentar
            </button>
          )}
        </span>
        <button
          type="button"
          className="icon-button"
          aria-label="Buscar en toda la app"
          title="Buscar en toda la app (Ctrl+K)"
          onClick={onOpenPalette}
        >
          <Search size={18} aria-hidden="true" />
        </button>
        {notifications}
        <button
          type="button"
          className="icon-button topbar-help"
          data-tour="help"
          aria-label="Ayuda: guía de la app y atajos"
          title="Ayuda: guía de la app y atajos"
          onClick={onOpenShortcuts}
        >
          <HelpCircle size={18} aria-hidden="true" />
        </button>
        <ProfileMenu
          profileLabel={profileLabel}
          theme={theme}
          onThemeChange={onThemeChange}
          onOpenShortcuts={onOpenShortcuts}
          onReport={onReport}
          onOpenProfile={onOpenProfile}
          extraItems={profileItems}
          viewAs={viewAs}
          online={online}
        />
        {onLogConversation && (
          <button type="button" className="primary" onClick={onLogConversation}>
            <Plus size={18} aria-hidden="true" /> Registrar conversación
          </button>
        )}
      </div>
    </header>
  );
}
