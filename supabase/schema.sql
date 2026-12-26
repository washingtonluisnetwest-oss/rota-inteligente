create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null unique,
  role text not null default 'driver' check (role in ('operator', 'driver')),
  created_at timestamptz not null default now()
);

create table if not exists public.deliveries (
  id uuid primary key default gen_random_uuid(),
  tracking_code text not null unique default (
    'RI-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
  ),
  customer_name text not null,
  phone text,
  address text not null,
  city text not null,
  notes text,
  status text not null default 'pending'
    check (status in ('pending', 'assigned', 'in_transit', 'delivered', 'failed')),
  route_order integer not null default 0 check (route_order >= 0),
  driver_id uuid references public.profiles(id),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  delivered_at timestamptz
);

create table if not exists public.delivery_events (
  id bigint generated always as identity primary key,
  delivery_id uuid not null references public.deliveries(id) on delete cascade,
  actor_id uuid references auth.users(id),
  status text not null check (status in ('pending', 'assigned', 'in_transit', 'delivered', 'failed')),
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.driver_locations (
  driver_id uuid primary key references public.profiles(id) on delete cascade,
  delivery_id uuid references public.deliveries(id) on delete set null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy double precision,
  updated_at timestamptz not null default now()
);

create index if not exists deliveries_driver_status_order_idx
  on public.deliveries (driver_id, status, route_order);
create index if not exists delivery_events_delivery_created_idx
  on public.delivery_events (delivery_id, created_at desc);

create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid()
$$;

revoke all on function public.current_user_role() from public;
grant execute on function public.current_user_role() to authenticated;

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)),
    new.email
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.create_profile_for_new_user();

create or replace function public.set_delivery_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists deliveries_set_updated_at on public.deliveries;
create trigger deliveries_set_updated_at
  before update on public.deliveries
  for each row execute procedure public.set_delivery_updated_at();

create or replace function public.record_delivery_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  event_notes text;
begin
  if tg_op = 'INSERT' then
    event_notes := nullif(current_setting('rota_inteligente.event_notes', true), '');
    insert into public.delivery_events (delivery_id, actor_id, status, notes)
    values (new.id, auth.uid(), new.status, event_notes);
  elsif old.status is distinct from new.status then
    event_notes := nullif(current_setting('rota_inteligente.event_notes', true), '');
    insert into public.delivery_events (delivery_id, actor_id, status, notes)
    values (new.id, auth.uid(), new.status, event_notes);
  end if;
  return new;
end;
$$;

drop trigger if exists deliveries_record_event on public.deliveries;
create trigger deliveries_record_event
  after insert or update of status on public.deliveries
  for each row execute procedure public.record_delivery_event();

create or replace function public.update_delivery_status(
  p_delivery_id uuid,
  p_status text,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  existing_delivery public.deliveries%rowtype;
  current_role text;
  valid_transition boolean;
begin
  if p_status not in ('in_transit', 'delivered', 'failed') then
    raise exception 'Status de entrega inválido.';
  end if;

  select * into existing_delivery
  from public.deliveries
  where id = p_delivery_id
  for update;

  if not found then
    raise exception 'Entrega não encontrada.';
  end if;

  current_role := public.current_user_role();
  if current_role = 'operator' then
    valid_transition := true;
  else
    if current_role is distinct from 'driver'
      or existing_delivery.driver_id is distinct from auth.uid() then
      raise exception 'Você não pode atualizar esta entrega.';
    end if;
    valid_transition :=
      (existing_delivery.status = 'assigned' and p_status = 'in_transit')
      or (existing_delivery.status = 'in_transit' and p_status in ('delivered', 'failed'));
  end if;

  if not valid_transition then
    raise exception 'Esta mudança de status não é permitida.';
  end if;
  if p_status = 'failed' and nullif(trim(p_notes), '') is null then
    raise exception 'Informe o motivo da tentativa sem sucesso.';
  end if;

  perform set_config('rota_inteligente.event_notes', coalesce(p_notes, ''), true);
  update public.deliveries
  set status = p_status,
      delivered_at = case when p_status = 'delivered' then now() else null end
  where id = p_delivery_id;
end;
$$;

revoke all on function public.update_delivery_status(uuid, text, text) from public;
grant execute on function public.update_delivery_status(uuid, text, text) to authenticated;

alter table public.profiles enable row level security;
alter table public.deliveries enable row level security;
alter table public.delivery_events enable row level security;
alter table public.driver_locations enable row level security;

drop policy if exists "profiles visible to self or operator" on public.profiles;
create policy "profiles visible to self or operator"
  on public.profiles for select to authenticated
  using (id = auth.uid() or public.current_user_role() = 'operator');

drop policy if exists "deliveries visible to assigned driver or operator" on public.deliveries;
create policy "deliveries visible to assigned driver or operator"
  on public.deliveries for select to authenticated
  using (driver_id = auth.uid() or public.current_user_role() = 'operator');

drop policy if exists "operators create deliveries" on public.deliveries;
create policy "operators create deliveries"
  on public.deliveries for insert to authenticated
  with check (public.current_user_role() = 'operator' and created_by = auth.uid());

drop policy if exists "operators update deliveries" on public.deliveries;
create policy "operators update deliveries"
  on public.deliveries for update to authenticated
  using (public.current_user_role() = 'operator')
  with check (public.current_user_role() = 'operator');

drop policy if exists "delivery events visible to assigned driver or operator" on public.delivery_events;
create policy "delivery events visible to assigned driver or operator"
  on public.delivery_events for select to authenticated
  using (
    public.current_user_role() = 'operator'
    or exists (
      select 1 from public.deliveries
      where deliveries.id = delivery_events.delivery_id
        and deliveries.driver_id = auth.uid()
    )
  );

drop policy if exists "locations visible to owner or operator" on public.driver_locations;
create policy "locations visible to owner or operator"
  on public.driver_locations for select to authenticated
  using (driver_id = auth.uid() or public.current_user_role() = 'operator');

drop policy if exists "drivers insert their own location" on public.driver_locations;
create policy "drivers insert their own location"
  on public.driver_locations for insert to authenticated
  with check (driver_id = auth.uid() and public.current_user_role() = 'driver');

drop policy if exists "drivers update their own location" on public.driver_locations;
create policy "drivers update their own location"
  on public.driver_locations for update to authenticated
  using (driver_id = auth.uid() and public.current_user_role() = 'driver')
  with check (driver_id = auth.uid() and public.current_user_role() = 'driver');

grant select on public.profiles to authenticated;
grant select, insert, update on public.deliveries to authenticated;
grant select on public.delivery_events to authenticated;
grant select, insert, update on public.driver_locations to authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'deliveries'
  ) then
    alter publication supabase_realtime add table public.deliveries;
  end if;
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'driver_locations'
  ) then
    alter publication supabase_realtime add table public.driver_locations;
  end if;
end;
$$;
