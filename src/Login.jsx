import { useState } from "react";
import { Eye, EyeOff, Mail } from "lucide-react";
import { supabase } from "./online";
import { MIN_PASSWORD, authErrorEs, passwordProblem } from "./password-policy.mjs";

const SIGNUP_DOMAIN = "@grupopoliplast.com.ar";

// 06/12 (Felipe: «está muy bueno pero quizás podemos hacerlo mejor»): misma marca (rojo Poliplast, logo, la P de
// fondo) con el formulario más grande y legible: campos de 48 px, letra de 16 px, una acción principal clara y el resto
// (enlace por correo, contraseña olvidada, crear cuenta) a la vista pero sin competir. En el celular, una columna con la
// marca arriba compacta.
const COPY = {
  signin: { title: "Ingresar", lead: "Con tu correo y tu contraseña." },
  signup: { title: "Crear cuenta", lead: `Con tu correo ${SIGNUP_DOMAIN}. Cada persona tiene su propio espacio de trabajo.` },
  magic: { title: "Ingresar sin contraseña", lead: "Te mandamos un enlace al correo y entrás con un toque." },
  reset: { title: "Elegir contraseña nueva", lead: "Te mandamos un enlace al correo para elegir una contraseña nueva." },
};

function EmailField({ value, onChange, placeholder = `nombre${SIGNUP_DOMAIN}` }) {
  return (
    <label className="login-field">
      <span>Correo</span>
      <input type="email" required inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
    </label>
  );
}

export function LoginScreen() {
  const [mode, setMode] = useState("signin"); // 'signin' | 'signup' | 'magic' | 'reset'
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // 10/12 (Felipe): al crear la cuenta se escribe dos veces, así un error de tipeo se ve antes y no después.
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [fullName, setFullName] = useState("");
  const [message, setMessageText] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);
  // Los errores se ven en rojo (antes todo salía en verde y parecía que había andado).
  const setMessage = (text, isError = false) => { setMessageText(text); setMessageIsError(isError); };
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const go = (next) => { setMode(next); setMessage(""); setShowPassword(false); setPasswordConfirm(""); };

  async function submitPassword(event) {
    event.preventDefault();
    if (mode === "signup" && !email.trim().toLocaleLowerCase().endsWith(SIGNUP_DOMAIN)) {
      setMessage(`Las cuentas nuevas se crean con un correo ${SIGNUP_DOMAIN}.`, true);
      return;
    }
    if (mode === "signup" && passwordProblem(password, passwordConfirm)) {
      setMessage(passwordProblem(password, passwordConfirm), true);
      return;
    }
    setBusy(true);
    setMessage(mode === "signup" ? "Creando tu cuenta…" : "Ingresando…");
    const { error, data } =
      mode === "signup"
        ? await supabase.auth.signUp({
            email: email.trim(),
            password,
            options: { emailRedirectTo: window.location.origin, data: { full_name: fullName.trim() } },
          })
        : await supabase.auth.signInWithPassword({
            email: email.trim(),
            password,
          });
    setBusy(false);
    if (error) {
      setMessage(authErrorEs(error), true);
      return;
    }
    setMessage(
      mode === "signup" && !data.session
        ? "Cuenta creada. Revisá tu correo para confirmarla y después ingresá."
        : "",
    );
  }

  async function submitReset(event) {
    event.preventDefault();
    setBusy(true);
    setMessage("Enviando enlace…");
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: window.location.origin,
    });
    setBusy(false);
    if (error) setMessage(authErrorEs(error), true);
    else setMessage("Si ese correo tiene una cuenta, te llegó un enlace para elegir una contraseña nueva.");
  }

  async function submitMagicLink(event) {
    event.preventDefault();
    setBusy(true);
    setMessage("Enviando acceso…");
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin, shouldCreateUser: false },
    });
    setBusy(false);
    if (error) setMessage(authErrorEs(error), true);
    else setMessage("Revisá tu correo y abrí el enlace de acceso.");
  }

  const copy = COPY[mode] || COPY.signin;
  const usesPassword = mode === "signin" || mode === "signup";
  const onSubmit = mode === "reset" ? submitReset : mode === "magic" ? submitMagicLink : submitPassword;
  const submitLabel = mode === "signup" ? "Crear cuenta" : mode === "magic" ? "Enviar enlace de acceso" : mode === "reset" ? "Enviar enlace" : "Ingresar";

  return (
    <div className="login-shell login-app">
      <aside className="login-brand">
        <p className="login-brand-name"><img src="/poliplast-logo-blanco.png" alt="Grupo Poliplast" /><span>App</span></p>
        <div className="login-brand-copy">
          {/* 10/12 (Felipe): la portada no es solo lo que hacemos: «Brindamos soluciones». */}
          <p className="login-brand-line">Brindamos soluciones.</p>
        </div>
      </aside>
      <main className="login-card" aria-labelledby="login-title">
        <img className="login-logo" src="/poliplast-logo.png" alt="Grupo Poliplast" />
        <h1 id="login-title">{copy.title}</h1>
        <p className="login-lead">{copy.lead}</p>
        <form className="login-form" onSubmit={onSubmit}>
          {mode === "signup" && (
            <label className="login-field">
              <span>Nombre y apellido</span>
              <input type="text" required value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Ej.: Brenda Pérez" autoComplete="name" />
            </label>
          )}
          <EmailField value={email} onChange={setEmail} />
          {usesPassword && (
            <div className="login-field">
              <span className="login-field-row">
                <label htmlFor="login-password">Contraseña</label>
                {mode === "signin" && <button type="button" className="login-inline-link" onClick={() => go("reset")}>Olvidé mi contraseña</button>}
              </span>
              <div className="login-password">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={mode === "signup" ? MIN_PASSWORD : undefined}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={mode === "signup" ? `Mínimo ${MIN_PASSWORD} caracteres` : "Tu contraseña"}
                />
                <button type="button" className="login-eye" onClick={() => setShowPassword((value) => !value)} aria-pressed={showPassword} aria-label={showPassword ? "Ocultar la contraseña" : "Mostrar la contraseña"}>
                  {showPassword ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
                </button>
              </div>
            </div>
          )}
          {mode === "signup" && (
            <div className="login-field">
              <label htmlFor="login-password-confirm">Repetí la contraseña</label>
              <input
                id="login-password-confirm"
                type={showPassword ? "text" : "password"}
                required
                minLength={MIN_PASSWORD}
                autoComplete="new-password"
                value={passwordConfirm}
                onChange={(event) => setPasswordConfirm(event.target.value)}
                placeholder="La misma de arriba"
                aria-invalid={Boolean(passwordConfirm) && passwordConfirm !== password}
              />
              {Boolean(passwordConfirm) && passwordConfirm !== password && <p className="form-error" role="alert">No coinciden: revisá las dos.</p>}
            </div>
          )}
          <button className="primary login-submit" type="submit" disabled={busy}>{submitLabel}</button>
        </form>
        {message && <div className={`system-message login-message${messageIsError ? " error" : ""}`} role={messageIsError ? "alert" : "status"}>{message}</div>}
        <div className="login-alt">
          {mode === "signin" && (
            <>
              <span className="login-or" aria-hidden="true">o</span>
              <button type="button" className="secondary login-secondary" onClick={() => go("magic")}><Mail size={18} aria-hidden="true" /> Ingresar con un enlace por correo</button>
            </>
          )}
          {(mode === "magic" || mode === "reset") && (
            <button type="button" className="login-text-link" onClick={() => go("signin")}>Volver a ingresar con contraseña</button>
          )}
          {mode !== "signup" ? (
            <p className="login-foot">¿Primera vez? <button type="button" className="login-text-link" onClick={() => go("signup")}>Crear cuenta</button></p>
          ) : (
            <p className="login-foot">¿Ya tenés cuenta? <button type="button" className="login-text-link" onClick={() => go("signin")}>Ingresar</button></p>
          )}
        </div>
        <nav className="login-legal" aria-label="Información legal">
          <a href="/privacidad.html">Privacidad</a>
          <a href="/terminos.html">Términos</a>
          <a href="/eliminacion-datos.html">Eliminación de datos</a>
        </nav>
      </main>
    </div>
  );
}
