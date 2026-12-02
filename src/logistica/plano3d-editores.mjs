// 02/12 (Felipe): el Depósito 3D es para VER; la info se carga en Stock → Clasificar. Editar el plano, las medidas y
// «Productos: dónde va cada uno» lo pueden SOLO Felipe y Diego (ni todos los administradores ni el perfil depósito).
// La base lo controla con puede_editar_plano_3d() (misma lista). Único lugar del código con estos mails.
export const PLANO_3D_EDITORES = ['felipe@grupopoliplast.com.ar', 'felipecnokaert@gmail.com', 'diegoraul@grupopoliplast.com.ar'];
export const puedeEditarPlano3D = (email) => PLANO_3D_EDITORES.includes(String(email || '').trim().toLowerCase());
