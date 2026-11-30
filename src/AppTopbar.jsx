import { HelpCircle, MessageSquareWarning, Plus, Search } from "lucide-react";
import { Spinner } from "./ui-primitives";
import { longToday, profileInitials } from "./app-shared";
import { applyTheme, nextTheme } from "./theme.mjs";
import { LocalInfo } from "./LocalInfo.jsx";

// Barra de arriba: fecha, clima, título, canal, estado del guardado, tema, búsqueda (Ctrl+K) y atajos.
// Salió de App.jsx (QA 16/10), sin cambios de comportamiento.

export function AppTopbar({ title, myChannels, primaryChannel, readiness, syncStatus, onRetrySave, theme, onThemeChange, onOpenPalette, onOpenShortcuts, onReport = null, notifications = null, profileLabel, onLogConversation, compact = false }) {
  return (
    <header className={`topbar${compact ? " is-compact" : ""}`}>
      <div>
        <span className="eyebrow">{longToday()}</span>
        <LocalInfo />
        <h1>{title}</h1>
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
          className="icon-button theme-toggle"
          aria-label={`Tema: ${theme}. Tocá para cambiar`}
          title={`Tema: ${theme} (automático, claro u oscuro)`}
          onClick={() => { const next = nextTheme(theme); applyTheme(next); onThemeChange(next); }}
        >
          {theme === "oscuro" ? "🌙" : theme === "claro" ? "☀️" : "🌓"}
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Buscar en toda la app"
          title="Buscar en toda la app (Ctrl+K)"
          onClick={onOpenPalette}
        >
          <Search size={18} />
        </button>
        {notifications}
        {onReport && (
          <button type="button" className="icon-button report-button" aria-label="Algo no anda: avisar" title="Algo no anda: avisar" onClick={onReport}>
            <MessageSquareWarning size={18} />
          </button>
        )}
        <button
          type="button"
          className="icon-button"
          aria-label="Ayuda: guía de la app y atajos"
          title="Ayuda: guía de la app y atajos"
          onClick={onOpenShortcuts}
        >
          <HelpCircle size={18} />
        </button>
        <div
          className="profile-pill"
          title={profileLabel}
        >
          {profileInitials(profileLabel)}
        </div>
        {onLogConversation && (
          <button className="primary" onClick={onLogConversation}>
            <Plus size={18} /> Registrar conversación
          </button>
        )}
      </div>
    </header>
  );
}
