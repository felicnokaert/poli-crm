// Tests de interacción real (Testing Library, no smoke) para DataSettings.jsx.
//
// DataSettings es grande y con muchas operaciones async (import CSV,
// backup, WhatsApp, cartera maestra vía Supabase, fichas técnicas). Se
// prioriza acá la importación de clientes por CSV: es la única operación
// completa (analizar -> vista previa -> confirmar) que no depende de red
// ni de Supabase - `mergeClientsCsv` (src/client-csv.mjs) y
// `readFileSmart`/`file.arrayBuffer()` (src/text-decode.mjs) son puro
// JS/jsdom, así que se puede ejercitar de punta a punta con un File real,
// sin mocks frágiles. Ver el reporte final para lo que se dejó afuera
// (export CSV/backup por `URL.createObjectURL` no implementado en jsdom,
// y todo lo que toca Supabase/fetch: cartera maestra, sincronizar
// WhatsApp, importar fichas técnicas).
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { loadJsxModule } from "./helpers/load-jsx.mjs";

afterEach(cleanup);

