// Poliplast App (25/11): qué ve cada persona = su ROL (conjunto de módulos) + lo que Felipe le suma o le saca
// a mano (overrides: { 'modulo': true/false, 'modulo.submodulo': false }). Solo administradores lo cambian.
import { PERMISSION_ONLY, ROLES, SUBMODULES, cleanRoleChanges, factoryChildAllows, factoryRoleAllows, getRoleChanges, roleAllows, roleChildAllows, roleHasChange } from './poliplast-app-plan.mjs';
import { demoTeam } from './demo-data.mjs';
import { ADMIN_ONLY, MODULES, PAUSED_MODULES } from './module-access.mjs';
import { QUE_VE_EXTRA, STANDALONE_KEYS, queVeInfo, savedTabKey } from './screen-tabs.mjs';
import { MOSTRADOR_EMAILS } from './mostrador-nav.mjs';
import { FICHAR_EMAILS } from './expedicion-accounts.mjs';

export const slug = (text = '') => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// Los submódulos que ya existían (Mercado Libre, Shopify) usan las mismas claves que module_access hoy.
export const childKey = (module, label) => {
  const known = MODULES.find((item) => item.id === module)?.children?.find(([, name]) => name === label);
  return `${module}.${known ? known[0] : savedTabKey(module, label) || slug(label)}`;
};

// Módulos nuevos de Poliplast App (28/11, regla de Felipe: «todo módulo nuevo lo ve solo Felipe hasta que él lo habilite»):
// una cuenta SIN rol no los ve; se habilitan dándole un rol (Jefe de depósito, Expedición…) o tildándolos en «Qué ve cada persona».
// 01/12: «deposito3d» es nuevo: no lo ve nadie salvo los administradores hasta que Felipe lo habilite.
// 02/12: «gerencia» también (una cuenta sin perfil no la ve).
// 03/12: «tambores» y «fichero» también (antes iban por una lista fija en App.jsx y no figuraban en «Qué ve»).
// 03/12 (Felipe: «sacá los candados»): Prospección también (antes «solo Felipe» por código).
// 03/12: RADAR también (una cuenta sin perfil no lo ve; lo traen Gerencia, Jefe de ventas y Comercial).
export const NEW_MODULES = new Set(['gerencia', 'etiquetas', 'conteo', 'dosificado', 'recibos', 'facturacion', 'compras', 'gastos', 'deposito3d', 'tambores', 'fichar', 'expresos', 'prospecting', 'radar', 'pdf', 'produccion', 'mastin']);

// 03/12 (Felipe: «no me pongas el candado; habilito el módulo según lo que le sirva a cada uno»): lo que antes era
// «solo Felipe» ya no tiene candado: arranca OCULTO para todos (también para los otros administradores) y se habilita
// tildándolo en «Qué ve» (module_access = true). Felipe (access.owner) lo ve siempre. Los submódulos de esta lista
// además están en OPT_IN (poliplast-app-plan.mjs). Lo que era «solo administradores» (Automatizaciones, Productos y
// kits, Categorías de gastos) va en OPT_IN: los administradores lo ven siempre y al resto se le tilda.
export const OWNER_KEYS = new Set(['prospecting', 'map.prospectos', 'mercadolibre.dinero', 'rrhh.fichero']);

// 03/12 (Felipe: «el Fichero que lo tengan habilitado Felipe y Diego nomás; que esté en RRHH»): pestaña RRHH → Fichero.
// Lo ve Felipe (owner) y a quien se lo tilden en «Qué ve» (module_access rrhh.fichero = true). Los lectores de RRHH NO
// lo ven solos. Hasta aplicar la migración 20261203_rrhh_fichero_pestana.sql vale el tilde viejo «fichero» (mismo criterio
// en lib/fichero.mjs y en la base: puede_ver_fichero).
export const FICHERO_KEY = 'rrhh.fichero';
export function ficheroPermitido(access = {}) {
  if (access.owner) return true;
  const overrides = access.overrides || {};
  if (FICHERO_KEY in overrides) return overrides[FICHERO_KEY] === true;
  return overrides.fichero === true;
}

// 02/12 (Felipe): Conteo real y Dosificado (elegir quién sos y sumar) son herramientas de Expedición y del jefe de
// depósito. A nadie más le sirven: no les aparecen salvo que se los tilden a mano. 06/12: los administradores sí los ven
// (ven todo); el que no los quiere los oculta en «Mi menú». Los reportes de conteo quedan en Stock para quien esté habilitado y el jefe de depósito.
export const EXPEDITION_ONLY = new Set(['conteo', 'dosificado']);
// 7/12 (Felipe: «solo para ellos»): Depósito → Fichar es de la cuenta de Expedición. Los administradores lo ven (si no lo
// quieren, «Mi menú»); a otra persona se le puede tildar en «Qué ve».
export const FICHAR_ROLES = new Set(['expedicion']);
export const PENDING_ROLE = 'pendiente';

// Clave guardada de un módulo o submódulo (Mostrador guarda «sales.mostrador», que es lo que mira la base).
export const permissionKey = (module, child = '') => (child ? childKey(module, child) : STANDALONE_KEYS[module] || module);

// 06/12 (Felipe: «quiero usarlo tranquilo y sacarme módulos que no quiero ver»): «Mi menú». Cada persona oculta para SÍ
// misma pestañas que tiene permitidas (data.menuHidden, src/menu-hidden.mjs). No es un permiso: los que son solo permiso
// (PERMISSION_ONLY: precios, productividad…) nunca se ocultan así. Los módulos enteros se sacan del menú en AppSidebar.
const hiddenByMe = (access, module, child) => {
  const hidden = access?.menuHidden;
  if (!child || !hidden || !(hidden.size || hidden.length)) return false;
  const key = childKey(module, child);
  if (PERMISSION_ONLY.has(key)) return false;
  return typeof hidden.has === 'function' ? hidden.has(key) : hidden.includes(key);
};

export function accessAllows(access = {}, module, child = '') {
  // 7/12 (Felipe: «Braian se registró solo y aparecía como administrador»): una cuenta nueva sin perfil asignado queda en
  // espera: solo ve su Perfil hasta que un administrador le asigna uno (la base tampoco la deja leer la oficina).
  if (access.role === PENDING_ROLE) return module === 'profile' && !child;
  if (hiddenByMe(access, module, child)) return false;
  const overrides = access.overrides || {};
  // 06/12: Mostrador (Vender → Mostrador). Los administradores lo ven siempre; el resto, con el tilde de «Qué ve»
  // (module_access sales.mostrador, el mismo que mira la base). De fábrica, Ezequiel. No depende del perfil.
  if (module in STANDALONE_KEYS) {
    if (child) return false;
    if (access.role === 'admin') return true;
    const key = STANDALONE_KEYS[module];
    if (key in overrides) return Boolean(overrides[key]);
    return MOSTRADOR_EMAILS.has(String(access.email || '').toLowerCase());
  }
  if (module === 'fichar' && !child) {
    if (module in overrides) return Boolean(overrides[module]);
    if (access.role === 'admin') return true;
    if (access.role && roleHasChange(access.role, module, access.roleChanges)) return roleAllows(access.role, module, access.roleChanges);
    // La cuenta de Mar del Plata no (tiene su propio fichero en el depósito); sin mail (vista de un perfil), sí.
    return FICHAR_ROLES.has(access.role) && (!access.email || FICHAR_EMAILS.includes(String(access.email).toLowerCase()));
  }
  if (EXPEDITION_ONLY.has(module) && !child) {
    if (module in overrides) return Boolean(overrides[module]);
    // 06/12 (Felipe: «en modo administrador quiero ver absolutamente todo, así no tengo que ir a otros perfiles»):
    // el administrador ve también Contar y Dosificar (si no los quiere, los oculta en «Mi menú»).
    if (access.role === 'admin') return true;
    // Si el administrador cambió este módulo en el perfil, manda el perfil.
    if (access.role && access.role !== 'admin' && roleHasChange(access.role, module, access.roleChanges)) return roleAllows(access.role, module, access.roleChanges);
    return access.role === 'expedicion' || access.role === 'deposito';
  }
  if (access.role === 'admin') {
    const key = child ? childKey(module, child) : module;
    if (child && OWNER_KEYS.has(module) && !accessAllows(access, module)) return false;
    return !OWNER_KEYS.has(key) || Boolean(access.owner) || overrides[key] === true;
  }
  if (module === 'profile') return true;
  if (access.owner && OWNER_KEYS.has(child ? childKey(module, child) : module) && (!child || accessAllows(access, module))) return true;
  // Sin rol asignado (cuentas de antes): ve todo, como hoy; solo cuentan los módulos que se le sacaron.
  const base = module in overrides ? Boolean(overrides[module]) : (access.role ? roleAllows(access.role, module, access.roleChanges) : !NEW_MODULES.has(module));
  if (!base || !child) return base;
  const key = childKey(module, child);
  return key in overrides ? Boolean(overrides[key]) : roleChildAllows(access.role, key, access.roleChanges);
}

// Submódulos que son pestañas (sin los que son solo permiso).
export const tabSubs = (module) => (SUBMODULES[module] || []).filter((sub) => !PERMISSION_ONLY.has(childKey(module, sub)));

export function navForAccess(groups, access) {
  return groups
    .map(([name, items]) => [name, items.filter(([id]) => accessAllows(access, id))])
    .filter(([, items]) => items.length > 0);
}

// Cambiar el rol borra lo que se había tocado a mano (arranca limpio del conjunto del rol).
export function setRole(person, role) {
  return { ...person, role, overrides: {} };
}

// Prender/apagar un módulo o submódulo. Si queda igual que el rol, se borra la excepción.
export function toggleAccess(person, module, child = '') {
  const overrides = { ...(person.overrides || {}) };
  if (module in STANDALONE_KEYS && !child) {
    const key = STANDALONE_KEYS[module];
    const byDefault = accessAllows({ ...person, overrides: {} }, module);
    const next = !accessAllows(person, module);
    if (next === byDefault) delete overrides[key]; else overrides[key] = next;
    return { ...person, overrides };
  }
  if (child) {
    const key = childKey(module, child);
    const byDefault = roleChildAllows(person.role, key);
    const next = !(key in overrides ? overrides[key] : byDefault);
    if (next === byDefault) delete overrides[key]; else overrides[key] = next;
  } else {
    const roleDefault = accessAllows({ role: person.role, overrides: {} }, module);
    const now = module in overrides ? overrides[module] : roleDefault;
    if (!now === roleDefault) delete overrides[module]; else overrides[module] = !now;
  }
  return { ...person, overrides };
}

// 06/12: claves de module_access que todavía corresponden a algo de la app. Una fila vieja (una pestaña que se borró
// o se fusionó, ej. compras.comparar-con-la-factura-ia) queda en la base pero no se muestra ni se cuenta.
export function isKnownKey(key = '') {
  const [module, child] = String(key).split('.');
  if (Object.values(STANDALONE_KEYS).includes(key)) return true;
  if (!child) {
    return module === 'fichero' || module in SUBMODULES || NEW_MODULES.has(module) || MODULES.some((item) => item.id === module)
      || QUE_VE_EXTRA.some(([, id]) => id === module) || ROLES.some((role) => Array.isArray(role.modules) && role.modules.includes(module));
  }
  return (SUBMODULES[module] || []).some((label) => childKey(module, label) === key);
}

export function changesCount(person) {
  return Object.keys(person.overrides || {}).filter(isKnownKey).length;
}

export const CORPORATE = /@grupopoliplast\.com\.ar$/i;

export function newPerson({ email, name, role }) {
  const clean = String(email || '').trim().toLowerCase();
  if (!CORPORATE.test(clean)) return { error: 'El mail tiene que ser @grupopoliplast.com.ar.' };
  if (!ROLES.some((item) => item.id === role)) return { error: 'Elegí un rol.' };
  return { person: { email: clean, name: String(name || '').trim() || clean.split('@')[0], role, overrides: {}, registered: false } };
}

// Lista de módulos y submódulos para el panel «Qué ve», por familia (grupo del menú) y en el orden del menú.
// 30/11 (Felipe): aparecen TODOS los módulos (también los nuevos) y todos sus submódulos, incluidos los que son solo
// permiso. Se sacan los que no se pueden dar a nadie: Perfil (siempre) y los que son solo de administradores.
// 03/12: suma las pantallas que no están en el menú lateral (Tambores, Depósito 3D, RRHH, Fichero: QUE_VE_EXTRA) y la
// nota de cada una («oculto de fábrica», «además lo controla la base»…). 03/12: sin candados, todo se puede tildar.
// 06/12 (Felipe: «la lista de Qué ve no coincide con el menú»): cada pantalla extra va donde la ve la persona (después
// de su ancla) y Mostrador figura en Vender. test/que-ve-menu.test.mjs falla si el árbol y el menú se desfasan.
export function moduleTree(groups) {
  const withExtra = groups.map(([group, items]) => {
    const list = [...items];
    for (const [where, id, label, after] of QUE_VE_EXTRA) {
      if (where !== group || list.some(([itemId]) => itemId === id)) continue;
      const at = after ? list.findIndex(([itemId]) => itemId === after) : -1;
      list.splice(at >= 0 ? at + 1 : list.length, 0, [id, label]);
    }
    return [group, list];
  });
  return withExtra
    .map(([group, items]) => [group, items
      .filter(([id]) => id !== 'profile' && !ADMIN_ONLY.includes(id) && !PAUSED_MODULES.includes(id))
      .map(([id, label]) => {
        const info = queVeInfo(id);
        return {
          id, label, note: info?.note || '',
          ...(id in STANDALONE_KEYS ? { personOnly: true } : {}),
          children: SUBMODULES[id] || [],
          childInfo: Object.fromEntries((SUBMODULES[id] || []).map((child) => [child, queVeInfo(id, childKey(id, child)) || null])),
        };
      })])
    .filter(([, items]) => items.length);
}

// Guardado local (modo de prueba). En la app real va a las tablas app_user_roles y module_access.
export const TEAM_KEY = 'poliplast-app-team';
export function loadLocalTeam(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage?.getItem(TEAM_KEY));
    if (Array.isArray(saved) && saved.length) return saved;
  } catch { /* copia rota: arranca de nuevo */ }
  return demoTeam().map((person) => ({ ...person, overrides: {} }));
}
export function saveLocalTeam(team, storage = globalThis.localStorage) {
  try { storage?.setItem(TEAM_KEY, JSON.stringify(team)); } catch { /* sin almacenamiento */ }
}

// Filas de module_access (allowed true/false) → overrides, y al revés (lo que hay que escribir para una persona).
export function overridesFromRows(rows = []) {
  return Object.fromEntries((rows || []).filter((row) => row && row.module).map((row) => [String(row.module), row.allowed !== false]));
}

export function overrideChanges(before = {}, after = {}) {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  const upserts = [];
  const deletes = [];
  for (const key of keys) {
    if (!(key in (after || {}))) deletes.push(key);
    else if ((before || {})[key] !== after[key]) upserts.push({ module: key, allowed: Boolean(after[key]) });
  }
  return { upserts, deletes };
}

// ---- Perfiles editables (02/12) ----
// Qué ve un perfil (fábrica + cambios del administrador), con la misma forma que una persona sin cambios a mano.
export const roleAccess = (role, changes) => ({ role, overrides: {}, ...(changes ? { roleChanges: changes } : {}) });

// Marca de cada módulo en «Qué ve» de una persona: «sumado» o «quitado» a mano encima de su perfil.
export function personMark(person, module, child = '') {
  const key = permissionKey(module, child);
  const overrides = person?.overrides || {};
  if (!(key in overrides)) return '';
  return overrides[key] ? 'sumado' : 'quitado';
}

// Prender/apagar un módulo o submódulo de un PERFIL. Devuelve todos los cambios (de todos los perfiles), limpios:
// lo que vuelve a quedar como de fábrica se borra solo.
export function toggleRoleAccess(changes = {}, role, module, child = '') {
  const key = child ? childKey(module, child) : module;
  const now = accessAllows(roleAccess(role, changes || {}), module, child);
  const own = { ...((changes || {})[role] || {}), [key]: !now };
  return cleanRoleChanges({ ...(changes || {}), [role]: own });
}

// Marca de un módulo en el editor de perfiles: «cambiado» si difiere de fábrica.
export function roleMark(changes = getRoleChanges(), role, module, child = '') {
  const key = child ? childKey(module, child) : module;
  if (!changes?.[role] || !(key in changes[role])) return '';
  return changes[role][key] ? 'sumado' : 'quitado';
}

export function resetRole(changes = {}, role) {
  const next = { ...(changes || {}) };
  delete next[role];
  return cleanRoleChanges(next);
}

export const roleChangesCount = (changes = {}, role) => Object.keys((changes || {})[role] || {}).length;

// Perfiles que se pueden editar (el Administrador ve todo siempre).
export const editableRoles = () => ROLES.filter((role) => role.id !== 'admin');

// Cuántos módulos (sin submódulos) trae un perfil hoy, sobre los del árbol.
export function roleModuleCount(groups, role, changes) {
  return moduleTree(groups).flatMap(([, items]) => items).filter((item) => accessAllows(roleAccess(role, changes), item.id)).length;
}

export { factoryRoleAllows, factoryChildAllows };
