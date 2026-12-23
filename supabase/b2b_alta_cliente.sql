-- Alta de un cliente B2B (acción 2.09). Se ejecuta a mano en Supabase → SQL Editor.
-- Cambia los valores entre comillas. El código lo escriben las personas al crear su cuenta.
-- NO subas al repositorio códigos reales de clientes.
insert into public.organizaciones (nombre, tipo, color, logo, mensaje, codigo, max_usuarios)
values ('Nombre del cliente', 'empresa', '#0b6e4f', '🏢', 'Bienvenido a tu cocina. Cocina rico y sano con lo que tienes.', 'CLIENTE-2027', 50)
returning id;

-- Para que alguien del cliente vea el panel anónimo (debe haberse unido antes con el código):
-- update public.org_miembros set rol = 'responsable'
--  where user_id = (select id from auth.users where email = 'correo@cliente.es');
