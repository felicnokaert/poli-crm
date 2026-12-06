import { useState } from "react";
import { CheckCircle2, ExternalLink } from "lucide-react";
import { ML_LESSONS, PASS_SCORE, answerQuestion, lessonState, normalizeProgress, progressSummary, resetQuiz, togglePractice } from "./academia-ml.mjs";

// 06/12: Academia → Mercado Libre. 8 lecciones cortas propias (lógica y textos en src/academia-ml.mjs). El progreso de
// cada persona va en su espacio de trabajo (data.academiaMl). onOpen(go) abre la pantalla real; canOpen(go) dice si la
// persona la puede ver (si no, el botón queda apagado con el motivo).
const STATUS_LABEL = { nueva: "Sin empezar", empezada: "En curso", hecha: "Hecha" };

export function AcademiaMl({ data, setData, onOpen = null, canOpen = null }) {
  const progress = normalizeProgress(data?.academiaMl);
  const summary = progressSummary(progress);
  const [openId, setOpenId] = useState(() => summary.next?.id || ML_LESSONS[0].id);
  const save = (fn) => setData?.((current) => ({ ...current, academiaMl: fn(current?.academiaMl) }));

  return (
    <div className="content-stack academia-ml">
      <section className="panel academia-ml-head">
        <div>
          <span className="eyebrow">Escuela propia · 8 lecciones de 5 minutos</span>
          <h2>Mercado Libre, de punta a punta</h2>
          <p className="muted">Cada lección explica una parte del negocio en Mercado Libre, cuánta plata mueve y dónde se ve en NUESTRA app, con una práctica sobre nuestras publicaciones y 3 preguntas. Lo que es regla de Mercado Libre y puede cambiar dice «verificar» con el link oficial.</p>
        </div>
        <div className="academia-ml-progress" aria-label={`Hechas ${summary.done} de ${summary.total}`}>
          <strong>{summary.done} de {summary.total}</strong>
          <span className="academia-ml-bar"><i style={{ width: `${summary.percent}%` }} /></span>
          <small className="muted">{summary.next ? `Sigue: ${summary.next.title}` : "¡Terminaste todas!"}</small>
        </div>
      </section>
      <ol className="academia-ml-list">
        {ML_LESSONS.map((lesson, index) => {
          const state = lessonState(progress, lesson.id);
          const open = openId === lesson.id;
          return (
            <li key={lesson.id} className={`panel academia-ml-lesson is-${state.status}`}>
              <button type="button" className="academia-ml-toggle" aria-expanded={open} onClick={() => setOpenId(open ? "" : lesson.id)}>
                <span className="academia-ml-num">{state.status === "hecha" ? <CheckCircle2 size={18} aria-hidden="true" /> : index + 1}</span>
                <span className="academia-ml-title"><strong>{lesson.title}</strong><small className="muted">{lesson.minutes} min · {STATUS_LABEL[state.status]}{state.best ? ` · mejor nota ${state.best}/3` : ""}</small></span>
              </button>
              {open && <Lesson lesson={lesson} progress={progress} state={state} save={save} onOpen={onOpen} canOpen={canOpen} />}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Lesson({ lesson, progress, state, save, onOpen, canOpen }) {
  const answers = progress.lessons[lesson.id]?.answers || {};
  const complete = Object.keys(answers).length === lesson.quiz.length;
  return (
    <div className="academia-ml-body">
      <h3>Qué es</h3>
      <p>{lesson.que}</p>
      <h3>Por qué importa en plata</h3>
      <p>{lesson.plata}</p>
      <h3>Cómo se ve en nuestra app</h3>
      <ol className="academia-ml-steps">{lesson.pasos.map((step) => <li key={step}>{step}</li>)}</ol>
      <div className="academia-ml-actions">
        {lesson.abrir.map((link) => {
          const allowed = onOpen && (!canOpen || canOpen(link.go));
          return <button key={link.label} type="button" className="secondary" disabled={!allowed} title={allowed ? "" : "Esa pantalla no está habilitada para tu usuario"} onClick={() => allowed && onOpen(link.go)}>{link.label}</button>;
        })}
      </div>
      <h3>Práctica</h3>
      <p>{lesson.practica}</p>
      <label className="academia-ml-check">
        <input type="checkbox" checked={state.practice} onChange={(event) => save((current) => togglePractice(current, lesson.id, event.target.checked))} />
        La hice
      </label>
      <p className="academia-ml-verify muted">
        {lesson.verificar.texto}{" "}
        <a href={lesson.verificar.url} target="_blank" rel="noreferrer">Ver fuente oficial <ExternalLink size={12} aria-hidden="true" /></a>
      </p>
      <h3>Preguntas</h3>
      <ol className="academia-ml-quiz">
        {lesson.quiz.map((item, qIndex) => {
          const picked = answers[qIndex];
          const answered = picked !== undefined;
          return (
            <li key={item.q}>
              <p><strong>{item.q}</strong></p>
              <div className="academia-ml-options" role="radiogroup" aria-label={item.q}>
                {item.options.map((option, oIndex) => {
                  const chosen = picked === oIndex;
                  const tone = answered && chosen ? (oIndex === item.answer ? "is-right" : "is-wrong") : answered && oIndex === item.answer ? "is-answer" : "";
                  return (
                    <button key={option} type="button" role="radio" aria-checked={chosen} className={`academia-ml-option ${tone}`} onClick={() => save((current) => answerQuestion(current, lesson.id, qIndex, oIndex))}>{option}</button>
                  );
                })}
              </div>
              {answered && <p className={`academia-ml-feedback ${picked === item.answer ? "is-right" : "is-wrong"}`} role="status">{picked === item.answer ? "¡Bien! " : "No es esa. "}{item.why}</p>}
            </li>
          );
        })}
      </ol>
      {complete && (
        <div className="academia-ml-result">
          <p><strong>Sacaste {state.score} de {lesson.quiz.length}.</strong> {state.score >= PASS_SCORE ? (state.practice ? "Lección hecha." : "Para darla por hecha, marcá la práctica.") : `Necesitás ${PASS_SCORE} de ${lesson.quiz.length}: releé la lección y probá de nuevo.`}</p>
          <button type="button" className="secondary" onClick={() => save((current) => resetQuiz(current, lesson.id))}>Volver a responder</button>
        </div>
      )}
    </div>
  );
}
