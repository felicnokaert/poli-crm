-- 02/12 (Felipe): perfiles editables. Que la base acepte también los perfiles Gerencia y Jefe de ventas en
-- app_user_roles (hasta ahora el CHECK solo dejaba admin, comercial, deposito, expedicion y administrativo).
-- NO APLICADA: la aprueba Felipe. Después de aplicarla, vaciar ROLES_PENDING_DB en src/poliplast-app-plan.mjs.
-- Lo que ve cada perfil NO necesita tabla: se guarda en crm_system_status key 'role-access' (escribe el servidor).
alter table public.app_user_roles drop constraint if exists app_user_roles_role_check;
alter table public.app_user_roles add constraint app_user_roles_role_check
  check (role = any (array['admin', 'gerencia', 'jefe_ventas', 'comercial', 'administrativo', 'deposito', 'expedicion']));
