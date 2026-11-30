create table public.edpvz_ipeye_connections (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  label text not null check (char_length(label) between 1 and 80),
  encrypted_key text not null,
  fingerprint text not null,
  unique (user_id, fingerprint),
  primary key (user_id, id)
);

create table public.edpvz_ipeye_camera_points (
  user_id uuid not null,
  connection_id uuid not null,
  camera_id text not null check (camera_id ~ '^[a-zA-Z0-9_-]{8,128}$'),
  point_id text not null references public.edpvz_points(point_id) on delete cascade,
  primary key (user_id, connection_id, camera_id),
  foreign key (user_id, connection_id)
    references public.edpvz_ipeye_connections(user_id, id) on delete cascade
);

alter table public.edpvz_ipeye_connections enable row level security;
alter table public.edpvz_ipeye_camera_points enable row level security;
revoke all on public.edpvz_ipeye_connections, public.edpvz_ipeye_camera_points from public, anon, authenticated;
grant select, insert, update, delete on public.edpvz_ipeye_connections, public.edpvz_ipeye_camera_points to service_role;
