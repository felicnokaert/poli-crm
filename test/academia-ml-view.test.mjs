// 06/12 Academia → Mercado Libre: lección abierta, botón a la pantalla real, corrección al instante y progreso guardado.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import React, { useState } from "react";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { loadJsxModule } from "./helpers/load-jsx.mjs";
import { ML_LESSONS } from "../src/academia-ml.mjs";

afterEach(cleanup);

test("Academia ML: abre la pantalla, corrige al instante y guarda en data.academiaMl", async () => {
  const { AcademiaMl } = await loadJsxModule("src/AcademiaMl.jsx");
  const opened = [];
  let latest = null;
  function Host() {
    const [data, setData] = useState({});
    latest = data;
    return React.createElement(AcademiaMl, { data, setData, onOpen: (go) => opened.push(go), canOpen: (go) => go.view !== "gerencia" });
  }
  const view = render(React.createElement(Host));
  const lesson = ML_LESSONS[0];
  assert.ok(view.container.textContent.includes(lesson.title));
  assert.ok(view.container.textContent.includes("0 de 8"));
  const openButton = [...view.container.querySelectorAll("button.secondary")].find((b) => b.textContent === lesson.abrir[0].label);
  fireEvent.click(openButton);
  assert.equal(opened[0].view, "mercadolibre");
  // Respuesta mal: marca el error y muestra la correcta.
  const wrong = (lesson.quiz[0].answer + 1) % lesson.quiz[0].options.length;
  const options = () => [...view.container.querySelectorAll(".academia-ml-quiz > li")[0].querySelectorAll(".academia-ml-option")];
  fireEvent.click(options()[wrong]);
  assert.ok(options()[wrong].classList.contains("is-wrong"));
  assert.ok(options()[lesson.quiz[0].answer].classList.contains("is-answer"));
  assert.ok(view.container.textContent.includes("No es esa."));
  assert.equal(latest.academiaMl.lessons[lesson.id].answers[0], wrong);
  // La lección de rentabilidad tiene un botón a Gerencia que esta persona no ve: apagado.
  fireEvent.click([...view.container.querySelectorAll(".academia-ml-toggle")][4]);
  const gerencia = [...view.container.querySelectorAll("button.secondary")].find((b) => b.textContent.includes("Gerencia"));
  assert.ok(gerencia.disabled);
});
