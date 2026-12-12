create schema rasf_private;
revoke all on schema rasf_private from public;
grant usage on schema rasf_private to authenticated;

create table rasf_private.staff (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create function rasf_private.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from rasf_private.staff where user_id = auth.uid());
$$;

create function public.is_staff() returns boolean
language sql stable security invoker set search_path = '' as $$
  select rasf_private.is_staff();
$$;

revoke execute on function rasf_private.is_staff(), public.is_staff() from public, anon;
grant execute on function rasf_private.is_staff(), public.is_staff() to authenticated;

create table public.shop_settings (
  singleton boolean primary key default true check (singleton),
  margin numeric(3,2) not null default .30 check (margin in (.20,.30,.50)),
  courier numeric(8,2) not null default 3 check (courier >= 0),
  machine_hour numeric(8,2) not null default .25 check (machine_hour >= 0),
  handling numeric(8,2) not null default 4 check (handling >= 0),
  design_hour numeric(8,2) not null default 8 check (design_hour >= 0),
  pla numeric(8,2) not null default 24 check (pla >= 0),
  petg numeric(8,2) not null default 28 check (petg >= 0),
  asa numeric(8,2) not null default 33 check (asa >= 0),
  contact text not null default '' check (length(contact) <= 100),
  workshop text not null default '' check (length(workshop) <= 300)
);
insert into public.shop_settings default values;

create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 100),
  description text not null default '' check (length(description) <= 600),
  photo_url text not null default '' check (photo_url = '' or photo_url ~ '^https://[^[:space:]]{1,490}$'),
  price numeric(10,2) not null check (price >= 0),
  stock integer not null check (stock between 0 and 1000000),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity unique,
  customer_id uuid not null references auth.users(id),
  kind text not null check (kind in ('print','store')),
  title text not null check (length(btrim(title)) between 1 and 100),
  customer text not null check (length(btrim(customer)) between 1 and 80),
  phone text not null check (length(btrim(phone)) between 6 and 24),
  delivery text not null check (delivery in ('pickup','courier')),
  address text not null default '' check (length(address) <= 300),
  requested_on date not null,
  promised_on date,
  specs jsonb not null default '{}',
  estimated numeric(14,2) check (estimated >= 0),
  final_price numeric(14,2) check (final_price >= 0),
  paid numeric(14,2) not null default 0 check (paid >= 0 and paid <= coalesce(final_price,0)),
  status text not null check (status in ('draft','review','offered','queued','printing','ready','shipped','completed','cancelled')),
  created_at timestamptz not null default now(),
  check (delivery <> 'courier' or length(btrim(address)) > 0)
);
create index orders_customer_created on public.orders(customer_id,created_at desc);
create index orders_schedule on public.orders(status,requested_on);

create table public.order_items (
  order_id uuid not null references public.orders(id),
  product_id uuid not null references public.products(id),
  quantity integer not null check (quantity between 1 and 1000),
  name text not null,
  unit_price numeric(10,2) not null check (unit_price >= 0),
  primary key (order_id,product_id)
);
create table public.order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id),
  status text not null,
  created_at timestamptz not null default now()
);
create index order_events_order on public.order_events(order_id,id);
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  sender_id uuid not null default auth.uid() references auth.users(id),
  staff boolean not null default false,
  body text not null check (length(btrim(body)) between 1 and 3000),
  created_at timestamptz not null default now()
);
create index messages_order_created on public.messages(order_id,created_at);

alter table public.shop_settings enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_events enable row level security;
alter table public.messages enable row level security;

revoke all on public.shop_settings, public.products, public.orders, public.order_items, public.order_events, public.messages from public, anon, authenticated;
grant select on public.shop_settings, public.products to anon, authenticated;
grant select on public.orders, public.order_items, public.order_events, public.messages to authenticated;
grant update on public.shop_settings to authenticated;
grant insert, update on public.products to authenticated;
grant insert(order_id,body) on public.messages to authenticated;

create policy rates_read on public.shop_settings for select using (true);
create policy rates_manage on public.shop_settings for update to authenticated using ((select rasf_private.is_staff())) with check ((select rasf_private.is_staff()));
create policy products_public on public.products for select using (active);
create policy products_staff_read on public.products for select to authenticated using ((select rasf_private.is_staff()));
create policy products_staff_insert on public.products for insert to authenticated with check ((select rasf_private.is_staff()));
create policy products_staff_update on public.products for update to authenticated using ((select rasf_private.is_staff())) with check ((select rasf_private.is_staff()));
create policy orders_read on public.orders for select to authenticated using (
  customer_id = (select auth.uid()) or ((select rasf_private.is_staff()) and status <> 'draft')
);
create policy items_read on public.order_items for select to authenticated using (
  exists (
    select 1 from public.orders o where o.id = order_items.order_id
    and (o.customer_id = (select auth.uid()) or ((select rasf_private.is_staff()) and o.status <> 'draft'))
  )
);
create policy events_read on public.order_events for select to authenticated using (
  exists (
    select 1 from public.orders o where o.id = order_events.order_id
    and (o.customer_id = (select auth.uid()) or ((select rasf_private.is_staff()) and o.status <> 'draft'))
  )
);
create policy messages_read on public.messages for select to authenticated using (
  exists (
    select 1 from public.orders o where o.id = messages.order_id
    and (o.customer_id = (select auth.uid()) or ((select rasf_private.is_staff()) and o.status <> 'draft'))
  )
);
create policy messages_send on public.messages for insert to authenticated with check (
  sender_id = (select auth.uid()) and exists(
    select 1 from public.orders o where o.id = messages.order_id and o.status not in ('draft','cancelled')
    and (o.customer_id = (select auth.uid()) or (select rasf_private.is_staff()))
  )
);

create function rasf_private.label_message() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.staff := rasf_private.is_staff();
  return new;
end;
$$;
revoke execute on function rasf_private.label_message() from public, anon, authenticated;
create trigger message_sender before insert on public.messages
for each row execute function rasf_private.label_message();

create function rasf_private.log_order() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status <> old.status then
    insert into public.order_events(order_id,status) values(new.id,new.status);
  end if;
  return new;
end;
$$;
revoke execute on function rasf_private.log_order() from public, anon, authenticated;
create trigger order_history after insert or update on public.orders
for each row execute function rasf_private.log_order();

insert into storage.buckets(id,name,public,file_size_limit)
values ('order-files','order-files',false,20971520);
create policy order_files_read on storage.objects for select to authenticated using (
  bucket_id = 'order-files' and exists (
    select 1 from public.orders o where o.id::text = (storage.foldername(objects.name))[1]
    and (o.customer_id = (select auth.uid()) or ((select rasf_private.is_staff()) and o.status <> 'draft'))
  )
);
create policy order_files_write on storage.objects for insert to authenticated with check (
  bucket_id = 'order-files' and cardinality(storage.foldername(name)) = 1
  and length(storage.filename(name)) <= 180
  and lower(storage.extension(name)) in ('stl','3mf','obj','step','stp','pdf','png','jpg','jpeg','webp','gcode')
  and exists (
    select 1 from public.orders o where o.id::text = (storage.foldername(objects.name))[1]
    and o.status <> 'cancelled'
    and (o.customer_id = (select auth.uid()) or ((select rasf_private.is_staff()) and o.status <> 'draft'))
  )
);

create function rasf_private.create_order(p_id uuid, p_data jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  cfg public.shop_settings%rowtype;
  product public.products%rowtype;
  entry record;
  is_print boolean := p_data->>'kind' = 'print';
  due date := (p_data->>'requested_on')::date;
  cart jsonb := p_data->'cart';
  total numeric := 0;
  grams numeric;
  hours numeric;
  qty integer;
  design numeric;
  rate numeric;
  specs jsonb;
  previous public.orders%rowtype;
begin
  if uid is null or p_id is null then raise exception 'AUTH_REQUIRED'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,0));
  select * into previous from public.orders where id = p_id;
  if found then
    if previous.customer_id <> uid then raise exception 'INVALID_ORDER'; end if;
    return previous.id;
  end if;
  if p_data->>'kind' is null or p_data->>'kind' not in ('print','store')
     or due is null or due < (now() at time zone 'Asia/Aden')::date
     or due > (now() at time zone 'Asia/Aden')::date + 365 then
    raise exception 'INVALID_ORDER';
  end if;
  select * into strict cfg from public.shop_settings where singleton;
  if p_data->>'delivery' = 'courier' then total := cfg.courier; end if;
  if is_print then
    specs := coalesce(p_data->'specs','{}');
    grams := (specs->>'grams')::numeric;
    hours := (specs->>'hours')::numeric;
    qty := (specs->>'quantity')::integer;
    design := coalesce((specs->>'design')::numeric,0);
    rate := case specs->>'material' when 'PLA' then cfg.pla when 'PETG' then cfg.petg when 'ASA' then cfg.asa end;
    if octet_length(specs::text) > 6000 or rate is null or qty is null or qty not between 1 and 1000
       or design not between 0 and 100 or coalesce(specs->>'layer','') not in ('0.20','0.16','0.12')
       or coalesce(jsonb_typeof(specs->'colors'),'') <> 'array' then
      raise exception 'INVALID_SPECS';
    end if;
    if jsonb_array_length(specs->'colors') not between 1 and 4 or exists (
      select 1 from jsonb_array_elements_text(specs->'colors') as c where c !~ '^#[0-9a-fA-F]{6}$'
    ) then raise exception 'INVALID_SPECS'; end if;
    if grams is null and hours is null then total := null;
    elsif grams between .1 and 10000 and hours between .1 and 240 then
      total := total + ceil(100 * (round(rate * grams * qty / 1000,2)
        + round(cfg.machine_hour * hours * qty,2) + round(cfg.handling * qty,2)
        + round(cfg.design_hour * design,2)) / (1 - cfg.margin)) / 100;
    else raise exception 'INVALID_SPECS';
    end if;
  else
    if coalesce(jsonb_typeof(cart),'') <> 'object' then raise exception 'INVALID_CART'; end if;
    select count(*) into qty from jsonb_object_keys(cart);
    if qty not between 1 and 50 then raise exception 'INVALID_CART'; end if;
    specs := '{}';
  end if;
  insert into public.orders(id,customer_id,kind,title,customer,phone,delivery,address,requested_on,specs,estimated,status)
  values(p_id,uid,p_data->>'kind',case when is_print then btrim(p_data->>'title') else 'طلب من المتجر' end,
    btrim(p_data->>'customer'),btrim(p_data->>'phone'),p_data->>'delivery',
    btrim(coalesce(p_data->>'address','')),due,specs,total,case when is_print then 'draft' else 'review' end);
  if not is_print then
    for entry in select * from jsonb_each_text(cart) order by key loop
      qty := entry.value::integer;
      select * into product from public.products where id = entry.key::uuid for update;
      if not found or not product.active or qty not between 1 and 1000 or product.stock < qty then
        raise exception 'OUT_OF_STOCK';
      end if;
      update public.products set stock = stock - qty where id = product.id;
      insert into public.order_items(order_id,product_id,quantity,name,unit_price)
        values(p_id,product.id,qty,product.name,product.price);
      total := total + product.price * qty;
    end loop;
    update public.orders set estimated = total, final_price = total where id = p_id;
  end if;
  return p_id;
end;
$$;

create function public.create_order(p_id uuid, p_data jsonb) returns uuid
language sql security invoker set search_path = '' as $$ select rasf_private.create_order(p_id,p_data); $$;
revoke execute on function rasf_private.create_order(uuid,jsonb), public.create_order(uuid,jsonb) from public, anon;
grant execute on function rasf_private.create_order(uuid,jsonb), public.create_order(uuid,jsonb) to authenticated;

create function rasf_private.change_order(p_id uuid,p_action text,p_price numeric,p_due date,p_paid numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders%rowtype;
  next_status text;
  item public.order_items%rowtype;
  staff boolean := rasf_private.is_staff();
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into o from public.orders where id = p_id for update;
  if not found or (not staff and o.customer_id <> auth.uid()) then raise exception 'INVALID_ORDER'; end if;
  if p_action = 'submit' and o.status in ('draft','review') and o.customer_id = auth.uid() then
    if o.status = 'review' then return; end if;
    if not exists(select 1 from storage.objects where bucket_id = 'order-files' and (storage.foldername(name))[1] = p_id::text) then
      raise exception 'FILES_REQUIRED';
    end if;
    next_status := 'review';
  elsif p_action = 'accept' and o.status = 'offered' and o.customer_id = auth.uid() then
    next_status := 'queued';
  elsif staff and o.status <> 'draft' then
    if p_action = 'offer' and o.status in ('review','offered') and p_price between o.paid and 99999999
       and p_due >= (now() at time zone 'Asia/Aden')::date then
      update public.orders set final_price = p_price, promised_on = p_due where id = p_id;
      next_status := 'offered';
    elsif p_action = 'payment' and o.status <> 'cancelled' and p_paid between 0 and o.final_price then
      update public.orders set paid = p_paid where id = p_id;
      return;
    elsif p_action = 'cancelled' and o.status in ('review','offered','queued') and o.paid = 0 then
      if o.kind = 'store' then
        for item in select * from public.order_items where order_id = p_id order by product_id loop
          update public.products set stock = stock + item.quantity where id = item.product_id;
        end loop;
      end if;
      next_status := 'cancelled';
    elsif (o.status = 'review' and o.kind = 'store' and p_action = 'queued')
       or (o.status = 'queued' and p_action = 'printing' and o.kind = 'print')
       or (o.status in ('queued','printing') and p_action = 'ready')
       or (o.status = 'ready' and p_action = 'shipped' and o.delivery = 'courier')
       or (o.status in ('ready','shipped') and p_action = 'completed') then
      next_status := p_action;
    end if;
  end if;
  if next_status is null then raise exception 'INVALID_TRANSITION'; end if;
  update public.orders set status = next_status where id = p_id;
end;
$$;

create function public.change_order(p_id uuid,p_action text,p_price numeric default null,p_due date default null,p_paid numeric default null)
returns void language sql security invoker set search_path = '' as $$
  select rasf_private.change_order(p_id,p_action,p_price,p_due,p_paid);
$$;
revoke execute on function rasf_private.change_order(uuid,text,numeric,date,numeric), public.change_order(uuid,text,numeric,date,numeric) from public, anon;
grant execute on function rasf_private.change_order(uuid,text,numeric,date,numeric), public.change_order(uuid,text,numeric,date,numeric) to authenticated;
