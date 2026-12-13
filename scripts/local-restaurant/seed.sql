-- Synthetic local data only. Not production guests or a real floor survey.
insert into public.menu_staff_scope (email, branch_id, role) values
  ('host.khobar@nac.test', 'khobar', 'branch_gm'),
  ('waiter.khobar@nac.test', 'khobar', 'branch_gm'),
  ('kitchen.khobar@nac.test', 'khobar', 'branch_gm'),
  ('cashier.khobar@nac.test', 'khobar', 'branch_gm'),
  ('host.riyadh@nac.test', 'riyadh', 'branch_gm'),
  ('manager.khobar@nac.test', 'khobar', 'branch_gm')
on conflict (email) do nothing;

insert into public.restaurant_staff_grants (email, branch_id, role) values
  ('host.khobar@nac.test', 'khobar', 'host'),
  ('waiter.khobar@nac.test', 'khobar', 'waiter'),
  ('kitchen.khobar@nac.test', 'khobar', 'kitchen'),
  ('cashier.khobar@nac.test', 'khobar', 'cashier'),
  ('host.riyadh@nac.test', 'riyadh', 'host'),
  ('manager.khobar@nac.test', 'khobar', 'manager')
on conflict do nothing;

-- All SevenRooms Khobar floor labels. Capacities are applied as operational covers in the API snapshot.
insert into public.restaurant_tables (id, branch_id, label) values
  ('khobar:50', 'khobar', '50'),
  ('khobar:51', 'khobar', '51'),
  ('khobar:52', 'khobar', '52'),
  ('khobar:53', 'khobar', '53'),
  ('khobar:54', 'khobar', '54'),
  ('khobar:55', 'khobar', '55'),
  ('khobar:56', 'khobar', '56'),
  ('khobar:57', 'khobar', '57'),
  ('khobar:58', 'khobar', '58'),
  ('khobar:59', 'khobar', '59'),
  ('khobar:60', 'khobar', '60'),
  ('khobar:35', 'khobar', '35'),
  ('khobar:34', 'khobar', '34'),
  ('khobar:33', 'khobar', '33'),
  ('khobar:32', 'khobar', '32'),
  ('khobar:40', 'khobar', '40'),
  ('khobar:41', 'khobar', '41'),
  ('khobar:30', 'khobar', '30'),
  ('khobar:31', 'khobar', '31'),
  ('khobar:42', 'khobar', '42'),
  ('khobar:49', 'khobar', '49'),
  ('khobar:48', 'khobar', '48'),
  ('khobar:43', 'khobar', '43'),
  ('khobar:47', 'khobar', '47'),
  ('khobar:44', 'khobar', '44'),
  ('khobar:45', 'khobar', '45'),
  ('khobar:15', 'khobar', '15'),
  ('khobar:14', 'khobar', '14'),
  ('khobar:16', 'khobar', '16'),
  ('khobar:19', 'khobar', '19'),
  ('khobar:12', 'khobar', '12'),
  ('khobar:18', 'khobar', '18'),
  ('khobar:11', 'khobar', '11'),
  ('khobar:17', 'khobar', '17'),
  ('khobar:10', 'khobar', '10'),
  ('khobar:20', 'khobar', '20'),
  ('khobar:21', 'khobar', '21'),
  ('khobar:22', 'khobar', '22'),
  ('khobar:23', 'khobar', '23'),
  ('khobar:24', 'khobar', '24'),
  ('khobar:25', 'khobar', '25'),
  ('khobar:26', 'khobar', '26'),
  ('khobar:27', 'khobar', '27'),
  ('khobar:28', 'khobar', '28'),
  ('khobar:105', 'khobar', '105'),
  ('khobar:104', 'khobar', '104'),
  ('khobar:103', 'khobar', '103'),
  ('khobar:102', 'khobar', '102'),
  ('khobar:101', 'khobar', '101')
on conflict (id) do nothing;

insert into public.restaurant_floor_layouts (id, branch_id, name, status, document, created_by)
select 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'khobar', 'Synthetic Khobar service tables', 'published',
  '{"synthetic":true,"note":"Ids only. Coordinates stay in the photographed Khobar floor. Operational covers come from the floor map, not a seat survey.","tables":[{"id":"khobar:12","label":"12"},{"id":"khobar:22","label":"22"},{"id":"khobar:23","label":"23"},{"id":"khobar:24","label":"24"},{"id":"khobar:35","label":"35"}]}'::jsonb,
  'local-setup'
where not exists (
  select 1 from public.restaurant_floor_layouts where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
);
