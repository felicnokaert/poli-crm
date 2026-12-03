import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { cleanCode, mfaErrorEs, mfaNeeded, pendingTotp, verifiedTotp } from "./mfa.mjs";

// Perfil → Seguridad → «Verificación en dos pasos». Activar: se escanea el QR con Google Authenticator (o similar)
// y se escribe el primer código. Desactivar pide estar dentro con el código.
export function MfaPanel({ supabase }) {
  const [factors, setFactors] = useState(null);
  const [enrolling, setEnrolling] = useState(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    if (!supabase?.auth?.mfa) return;
    try {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw error;
      setFactors(data || { all: [], totp: [] });
    } catch (error) {
      setMessage(mfaErrorEs(error));
    }
  }, [supabase]);

  useEffect(() => { load(); }, [load]);

  if (!supabase?.auth?.mfa) return null;
  const active = verifiedTotp(factors);

  async function start() {
    setBusy(true); setMessage("");
    try {
      // Si quedó una activación a medias, se borra y se empieza de nuevo.
      for (const factor of pendingTotp(factors)) await supabase.auth.mfa.unenroll({ factorId: factor.id });
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Poliplast App ${new Date().toISOString().slice(0, 10)}` });
      if (error) throw error;
      setEnrolling(data);
      setCode("");
    } catch (error) {
      setMessage(mfaErrorEs(error));
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event) {
    event.preventDefault();
    if (!enrolling || cleanCode(code).length !== 6) { setMessage("Escribí los 6 números que muestra la app."); return; }
    setBusy(true); setMessage("");
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: enrolling.id, code: cleanCode(code) });
      if (error) throw error;
      setEnrolling(null); setCode("");
      setMessage("Listo: desde ahora, al entrar te va a pedir el código de 6 números.");
      await load();
    } catch (error) {
      setMessage(mfaErrorEs(error));
    } finally {
      setBusy(false);
    }
  }

  async function remove(factorId) {
    if (!window.confirm("¿Desactivar la verificación en dos pasos? La cuenta queda protegida solo con la contraseña.")) return;
    setBusy(true); setMessage("");
    try {
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (mfaNeeded(aal) || aal?.currentLevel !== "aal2") throw Object.assign(new Error("aal2"), { code: "insufficient_aal" });
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) throw error;
      setMessage("Verificación en dos pasos desactivada.");
      await load();
    } catch (error) {
      setMessage(mfaErrorEs(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Seguridad</span>
          <h2>Verificación en dos pasos</h2>
        </div>
        <ShieldCheck size={22} />
      </div>
      <p className="muted">Además de la contraseña, al entrar te pide un código de 6 números que cambia cada 30 segundos (app Google Authenticator, Microsoft Authenticator o similar). Si alguien consigue tu contraseña, igual no puede entrar. Recomendado para administradores.</p>
      {factors === null ? <p className="muted small">Revisando…</p> : active.length ? (
        <div className="form-grid">
          <p className="span-2"><strong>Activada</strong> desde {String(active[0].created_at || "").slice(0, 10) || "—"}.</p>
          <div className="modal-actions span-2">
            <button type="button" className="secondary" disabled={busy} onClick={() => remove(active[0].id)}>Desactivar</button>
          </div>
        </div>
      ) : enrolling ? (
        <form className="form-grid" onSubmit={confirm}>
          <ol className="span-2 small">
            <li>Abrí la app de códigos en el celular y tocá «+» → «Escanear código QR».</li>
            <li>Escaneá este código (o cargá la clave a mano).</li>
            <li>Escribí acá el número de 6 cifras que aparece.</li>
          </ol>
          {enrolling.totp?.qr_code && <img className="span-2" src={enrolling.totp.qr_code} alt="Código QR para la app de códigos" width="180" height="180" style={{ background: "#fff", padding: 8, borderRadius: 8 }} />}
          {enrolling.totp?.secret && <p className="span-2 small">Clave para cargar a mano: <code style={{ userSelect: "all", wordBreak: "break-all" }}>{enrolling.totp.secret}</code></p>}
          <label>
            Código de 6 números
            <input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(cleanCode(event.target.value))} placeholder="123456" maxLength={6} />
          </label>
          <div className="modal-actions span-2">
            <button type="button" className="secondary" disabled={busy} onClick={() => { setEnrolling(null); setCode(""); }}>Cancelar</button>
            <button type="submit" className="primary" disabled={busy}>{busy ? "Verificando…" : "Activar"}</button>
          </div>
        </form>
      ) : (
        <div className="modal-actions">
          <button type="button" className="primary" disabled={busy} onClick={start}>Activar verificación en dos pasos</button>
        </div>
      )}
      {message && <div className="system-message" role="status">{message}</div>}
    </section>
  );
}

// Pantalla del segundo paso: aparece después de la contraseña si la persona tiene el código activado.
export function MfaChallenge({ supabase, email, onDone }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event) {
    event.preventDefault();
    if (cleanCode(code).length !== 6) { setMessage("Escribí los 6 números que muestra la app."); return; }
    setBusy(true); setMessage("");
    try {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw error;
      const factor = verifiedTotp(data)[0];
      if (!factor) { onDone?.(); return; }
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: cleanCode(code) });
      if (verifyError) throw verifyError;
      onDone?.();
    } catch (error) {
      setMessage(mfaErrorEs(error));
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-shell login-app">
      <section className="login-card">
        <img className="login-logo" src="/poliplast-logo.png" alt="Grupo Poliplast" />
        <h1>Código de 6 números</h1>
        <p>Abrí la app de códigos del celular y escribí el número de Poliplast App{email ? ` (${email})` : ""}.</p>
        <form onSubmit={submit}>
          <label>
            Código
            <input autoFocus inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(cleanCode(event.target.value))} placeholder="123456" maxLength={6} />
          </label>
          <button className="primary" type="submit" disabled={busy}>{busy ? "Verificando…" : "Entrar"}</button>
        </form>
        {message && <div className="system-message" role="status">{message}</div>}
        <div className="login-switch">
          <button type="button" className="link-button" onClick={() => supabase.auth.signOut({ scope: "local" })}>Salir y entrar con otra cuenta</button>
        </div>
      </section>
    </div>
  );
}

// ¿La sesión actual necesita el segundo paso? Se vuelve a mirar cuando cambia el token.
export function useMfaGate(supabase, session) {
  const [needed, setNeeded] = useState(false);
  const token = session?.access_token || "";
  const check = useCallback(async () => {
    if (!supabase?.auth?.mfa || !token) { setNeeded(false); return; }
    try {
      const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      setNeeded(mfaNeeded(data));
    } catch {
      setNeeded(false);
    }
  }, [supabase, token]);
  useEffect(() => { check(); }, [check]);
  return { needed, recheck: check };
}
