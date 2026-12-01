# Etiquetas · ubicaciones para «Qué falta preparar» (base de conteo `coldwrbfxpdfutbekysr`)

Pedido de Diego (01/12). Hacen falta dos cosas en la base:
1. Que `etq_guardar_config` acepte la clave `ubicaciones`. Sigue siendo solo para administradores de Logística (firma de la app).
2. Arrancar con las ubicaciones que mandó Diego. Se cargan solo si la clave no existe: no pisa nada.

Se aplica una sola vez, con el OK de Felipe.

```sql
create or replace function public.etq_guardar_config(p_nombre text, p_pin text, p_key text, p_value jsonb)
 returns boolean language plpgsql security definer set search_path to 'public', 'extensions' as $function$
begin
  if p_key not in ('cortes','calendario','despacho','ubicaciones') then return false; end if;
  if not public._dosif_admin_ok(p_nombre, p_pin) then return false; end if;
  insert into etq_config(key, value, updated_at) values (p_key, p_value, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return true;
end $function$;

insert into etq_config(key, value, updated_at) values ('ubicaciones', '{"skus": {
  "3M-6001-1": {"prep":"JERE","zona":"P","pasillo":"1"},
  "SP-PU-750-1": {"prep":"FACU","zona":"A","pasillo":"2"},
  "PS-CAJA-810ML-12": {"prep":"JERE","zona":"A","pasillo":"2"},
  "KT-PS-810ML-3": {"prep":"JERE","zona":"A","pasillo":"2"},
  "BL-20LST-4-NE": {"prep":"JUAN","zona":"","pasillo":""},
  "KT-PS-810ML-1": {"prep":"FACU","zona":"","pasillo":""},
  "KT-R29-5": {"prep":"JERE","zona":"","pasillo":""},
  "ALRB-8040-4": {"prep":"JERE","zona":"","pasillo":""},
  "PS-810ML-1": {"prep":"JERE","zona":"","pasillo":""},
  "SP-VL300T-1": {"prep":"JERE","zona":"","pasillo":""},
  "BLNE-20-1": {"prep":"JERE","zona":"","pasillo":""}
}, "familias": []}'::jsonb, now())
on conflict (key) do nothing;
```

Ojo: en la pestaña Resumen del archivo en vivo, las columnas PREPARADOR / ZONA / PASILLO están escritas a mano al lado de una fórmula y **ya se corrieron de fila**. Por ejemplo, hoy PS-810ML-1 figura con «JERE · P · 1», que en la lista de Diego era de 3M-6001-1. Por eso arrancamos solo con la lista que mandó Diego, y lo demás lo carga él desde la app.
