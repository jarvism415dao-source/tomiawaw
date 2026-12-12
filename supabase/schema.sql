create extension if not exists pgcrypto;

create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 100),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.business_members (
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'manager', 'cashier')),
  display_name text not null check (char_length(trim(display_name)) between 1 and 100),
  created_at timestamptz not null default now(),
  primary key (business_id, user_id)
);

create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  email text not null,
  display_name text not null,
  token uuid not null unique default gen_random_uuid(),
  created_by uuid not null references auth.users(id),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 100),
  category text not null check (char_length(trim(category)) between 1 and 50),
  price integer not null check (price > 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  cashier_id uuid not null references auth.users(id),
  total integer not null check (total > 0),
  payment_method text not null check (payment_method in ('cash', 'qris', 'debit', 'transfer')),
  created_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  created_by uuid not null references auth.users(id),
  category text not null check (category in ('bahan_baku', 'operasional', 'lain_lain')),
  description text not null check (char_length(trim(description)) between 1 and 120),
  amount integer not null check (amount > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  menu_item_id uuid not null references public.menu_items(id),
  name text not null,
  unit_price integer not null check (unit_price > 0),
  quantity integer not null check (quantity > 0),
  subtotal integer not null check (subtotal = unit_price * quantity)
);

create table if not exists public.attendance_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id),
  display_name text not null,
  action text not null check (action in ('clock_in', 'clock_out')),
  occurred_at timestamptz not null default now()
);

create index if not exists menu_items_business_active_idx
  on public.menu_items (business_id, active, category);
create index if not exists sales_business_created_idx
  on public.sales (business_id, created_at desc);
create index if not exists expenses_business_created_idx
  on public.expenses (business_id, created_at desc);
create index if not exists expenses_business_category_created_idx
  on public.expenses (business_id, category, created_at desc);
create index if not exists attendance_business_time_idx
  on public.attendance_events (business_id, occurred_at desc);
create index if not exists attendance_user_time_idx
  on public.attendance_events (business_id, user_id, occurred_at desc);

create or replace function public.is_business_member(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.business_members
    where business_id = p_business_id and user_id = auth.uid()
  );
$$;

create or replace function public.is_business_manager(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.business_members
    where business_id = p_business_id
      and user_id = auth.uid()
      and role in ('owner', 'manager')
  );
$$;

create or replace function public.create_business(p_name text, p_display_name text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_business_id uuid;
begin
  if auth.uid() is null then raise exception 'Silakan masuk terlebih dahulu.'; end if;
  if char_length(trim(p_name)) not between 2 and 100 then raise exception 'Nama bisnis harus 2–100 karakter.'; end if;
  if char_length(trim(p_display_name)) not between 1 and 100 then raise exception 'Nama pegawai tidak valid.'; end if;

  insert into public.businesses (name, created_by)
  values (trim(p_name), auth.uid())
  returning id into new_business_id;

  insert into public.business_members (business_id, user_id, role, display_name)
  values (new_business_id, auth.uid(), 'owner', trim(p_display_name));
  return new_business_id;
end;
$$;

create or replace function public.create_invitation(
  p_business_id uuid,
  p_email text,
  p_display_name text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_token uuid;
begin
  if not public.is_business_manager(p_business_id) then raise exception 'Hanya pemilik atau manajer yang dapat mengundang pegawai.'; end if;
  if p_email !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'Alamat email tidak valid.'; end if;
  if char_length(trim(p_display_name)) not between 1 and 100 then raise exception 'Nama pegawai tidak valid.'; end if;

  insert into public.invitations (business_id, email, display_name, created_by)
  values (p_business_id, lower(trim(p_email)), trim(p_display_name), auth.uid())
  returning token into new_token;
  return new_token;
end;
$$;

create or replace function public.accept_invitation(p_token uuid, p_display_name text default null)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  invitation public.invitations%rowtype;
  authenticated_email text;
begin
  if auth.uid() is null then raise exception 'Silakan masuk terlebih dahulu.'; end if;
  authenticated_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  select * into invitation from public.invitations
  where token = p_token and accepted_at is null and expires_at > now()
  for update;
  if not found then raise exception 'Kode undangan tidak valid atau sudah kedaluwarsa.'; end if;
  if invitation.email <> authenticated_email then raise exception 'Gunakan akun dengan email yang menerima undangan.'; end if;

  insert into public.business_members (business_id, user_id, role, display_name)
  values (invitation.business_id, auth.uid(), 'cashier', coalesce(nullif(trim(p_display_name), ''), invitation.display_name))
  on conflict (business_id, user_id) do nothing;
  update public.invitations set accepted_at = now() where id = invitation.id;
  return invitation.business_id;
end;
$$;

create or replace function public.create_sale(
  p_business_id uuid,
  p_payment_method text,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_sale_id uuid;
  item jsonb;
  menu_item public.menu_items%rowtype;
  item_quantity integer;
  sale_total integer := 0;
begin
  if auth.uid() is null or not public.is_business_member(p_business_id) then raise exception 'Akses bisnis ditolak.'; end if;
  if p_payment_method not in ('cash', 'qris', 'debit', 'transfer') then raise exception 'Metode pembayaran tidak valid.'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Keranjang masih kosong.'; end if;

  for item in select value from jsonb_array_elements(p_items)
  loop
    item_quantity := (item ->> 'quantity')::integer;
    if item_quantity < 1 or item_quantity > 999 then raise exception 'Jumlah item tidak valid.'; end if;
    select * into menu_item from public.menu_items
    where id = (item ->> 'menu_item_id')::uuid and business_id = p_business_id and active = true
    for share;
    if not found then raise exception 'Salah satu menu tidak tersedia.'; end if;
    sale_total := sale_total + menu_item.price * item_quantity;
  end loop;

  insert into public.sales (business_id, cashier_id, total, payment_method)
  values (p_business_id, auth.uid(), sale_total, p_payment_method)
  returning id into new_sale_id;

  for item in select value from jsonb_array_elements(p_items)
  loop
    item_quantity := (item ->> 'quantity')::integer;
    select * into menu_item from public.menu_items
    where id = (item ->> 'menu_item_id')::uuid and business_id = p_business_id and active = true;
    insert into public.sale_items (sale_id, menu_item_id, name, unit_price, quantity, subtotal)
    values (new_sale_id, menu_item.id, menu_item.name, menu_item.price, item_quantity, menu_item.price * item_quantity);
  end loop;

  return jsonb_build_object('id', new_sale_id, 'total', sale_total);
end;
$$;

create or replace function public.toggle_attendance(p_business_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  member_name text;
  last_action text;
  next_action text;
  event_time timestamptz;
begin
  if auth.uid() is null then raise exception 'Silakan masuk terlebih dahulu.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_business_id::text || auth.uid()::text, 0));
  select display_name into member_name from public.business_members
  where business_id = p_business_id and user_id = auth.uid();
  if not found then raise exception 'Akses bisnis ditolak.'; end if;

  select action into last_action from public.attendance_events
  where business_id = p_business_id and user_id = auth.uid()
    and occurred_at >= ((now() at time zone 'Asia/Jakarta')::date::timestamp at time zone 'Asia/Jakarta')
  order by occurred_at desc limit 1 for update;
  next_action := case when last_action = 'clock_in' then 'clock_out' else 'clock_in' end;

  insert into public.attendance_events (business_id, user_id, display_name, action)
  values (p_business_id, auth.uid(), member_name, next_action)
  returning occurred_at into event_time;
  return jsonb_build_object('action', next_action, 'occurred_at', event_time);
end;
$$;

alter table public.businesses enable row level security;
alter table public.business_members enable row level security;
alter table public.invitations enable row level security;
alter table public.menu_items enable row level security;
alter table public.sales enable row level security;
alter table public.expenses enable row level security;
alter table public.sale_items enable row level security;
alter table public.attendance_events enable row level security;

drop policy if exists "Members can view their businesses" on public.businesses;
create policy "Members can view their businesses" on public.businesses
  for select to authenticated using (public.is_business_member(id));

drop policy if exists "Members can view their team" on public.business_members;
create policy "Members can view their team" on public.business_members
  for select to authenticated using (public.is_business_member(business_id));

drop policy if exists "Members can read their business menu" on public.menu_items;
create policy "Members can read their business menu" on public.menu_items
  for select to authenticated using (public.is_business_member(business_id));
drop policy if exists "Managers can add menu items" on public.menu_items;
create policy "Managers can add menu items" on public.menu_items
  for insert to authenticated with check (public.is_business_manager(business_id));
drop policy if exists "Managers can update menu items" on public.menu_items;
create policy "Managers can update menu items" on public.menu_items
  for update to authenticated using (public.is_business_manager(business_id))
  with check (public.is_business_manager(business_id));

drop policy if exists "Members can read business sales" on public.sales;
create policy "Members can read business sales" on public.sales
  for select to authenticated using (public.is_business_member(business_id));
drop policy if exists "Managers can view business expenses" on public.expenses;
create policy "Managers can view business expenses" on public.expenses
  for select to authenticated using (public.is_business_manager(business_id));
drop policy if exists "Managers can record business expenses" on public.expenses;
create policy "Managers can record business expenses" on public.expenses
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.is_business_manager(business_id)
  );
drop policy if exists "Members can read sale items" on public.sale_items;
create policy "Members can read sale items" on public.sale_items
  for select to authenticated using (
    exists (select 1 from public.sales s where s.id = sale_id and public.is_business_member(s.business_id))
  );

drop policy if exists "Members can read permitted attendance" on public.attendance_events;
create policy "Members can read permitted attendance" on public.attendance_events
  for select to authenticated using (
    user_id = auth.uid() or public.is_business_manager(business_id)
  );

revoke all on public.businesses, public.business_members, public.invitations,
  public.menu_items, public.sales, public.expenses, public.sale_items, public.attendance_events from anon;
grant select on public.businesses, public.business_members, public.menu_items,
  public.sales, public.sale_items, public.attendance_events to authenticated;
grant select, insert on public.expenses to authenticated;
grant insert, update on public.menu_items to authenticated;
grant usage on schema public to authenticated;

revoke all on function public.create_business(text, text) from public, anon;
revoke all on function public.is_business_member(uuid) from public, anon;
revoke all on function public.is_business_manager(uuid) from public, anon;
revoke all on function public.create_invitation(uuid, text, text) from public, anon;
revoke all on function public.accept_invitation(uuid, text) from public, anon;
revoke all on function public.create_sale(uuid, text, jsonb) from public, anon;
revoke all on function public.toggle_attendance(uuid) from public, anon;
grant execute on function public.create_business(text, text) to authenticated;
grant execute on function public.is_business_member(uuid) to authenticated;
grant execute on function public.is_business_manager(uuid) to authenticated;
grant execute on function public.create_invitation(uuid, text, text) to authenticated;
grant execute on function public.accept_invitation(uuid, text) to authenticated;
grant execute on function public.create_sale(uuid, text, jsonb) to authenticated;
grant execute on function public.toggle_attendance(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.menu_items, public.sales, public.attendance_events;
  end if;
exception
  when duplicate_object then null;
end;
$$;

notify pgrst, 'reload schema';
