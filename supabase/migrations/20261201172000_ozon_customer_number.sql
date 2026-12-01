alter table public.edpvz_points add column ozon_customer_number text
  check (ozon_customer_number ~ '^[0-9]{3,15}$');
comment on column public.edpvz_points.ozon_customer_number is
  'Optional customer-facing Ozon pickup point number selected from the public directory. The profile point_id is the owner-facing ID.';
