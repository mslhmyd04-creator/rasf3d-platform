import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

const customer = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const order = '33333333-3333-4333-8333-333333333333';
const staff = '44444444-4444-4444-8444-444444444444';
const store = '55555555-5555-4555-8555-555555555555';
const product = '66666666-6666-4666-8666-666666666666';

test('order workflow, catalog inventory, and isolation between accounts', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create schema storage;
      grant usage on schema auth, storage to authenticated;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint);
      create table storage.objects(bucket_id text,name text);
      alter table storage.objects enable row level security;
      grant select,insert on storage.objects to authenticated;
      create function storage.foldername(text) returns text[] language sql as $$ select a[1:cardinality(a)-1] from string_to_array($1,'/') a $$;
      create function storage.filename(text) returns text language sql as $$ select reverse(split_part(reverse($1),'/',1)) $$;
      create function storage.extension(text) returns text language sql as $$ select reverse(split_part(reverse($1),'.',1)) $$;
    `);
    await db.exec(await readFile(new URL('../supabase/migrations/20261212002910_rasf_platform_explicit_owner_and_staff_policies.sql', import.meta.url), 'utf8'));
    await db.exec(`insert into auth.users values ('${customer}'), ('${other}'), ('${staff}');
      insert into rasf_private.staff values ('${staff}');
      insert into public.products(id,name,price,stock) values ('${product}','قطعة',5,2);`);
    const use = id => db.exec(`reset role; select set_config('request.jwt.claim.sub','${id}',false); set role authenticated;`);
    const change = (id, action, price = null, paid = null) => db.query(
      "select public.change_order($1,$2,$3,(now() at time zone 'Asia/Aden')::date+3,$4)", [id,action,price,paid]);
    const read = async (table, id) => (await db.query(`select * from public.${table} where id=$1`, [id])).rows[0];
    await use(customer);
    const details = {title:'حامل', customer:'مهند', phone:'+967700000000', delivery:'pickup',
      requested_on:(await db.query("select ((now() at time zone 'Asia/Aden')::date + 2)::text as day")).rows[0].day};
    const print = { ...details, kind:'print', specs:{grams:125,hours:4,quantity:1,design:0,material:'PLA',layer:'0.20',colors:['#714cf1']} };
    const make = (id, data) => db.query('select public.create_order($1,$2::jsonb)', [id,JSON.stringify(data)]);
    await make(order,print);
    assert.equal((await read('orders',order)).estimated,'11.43');
    await assert.rejects(change(order,'submit'), /FILES_REQUIRED/);
    await db.query("insert into storage.objects values ('order-files',$1)", [order+'/model.stl']);
    await change(order,'submit');
    await assert.rejects(change(order,'offer',15), /INVALID_TRANSITION/);
    await db.query("insert into public.messages(order_id,body) values ($1,'صورة مرجعية')", [order]);
    await make(store,{...details,kind:'store',cart:{[product]:2}});
    await make(store,{...details,kind:'store',cart:{[product]:2}});
    assert.equal((await read('products',product)).stock,0);
    assert.equal((await read('orders',store)).final_price,'10.00');
    await use(other);
    assert.equal(await read('orders',order),undefined);
    assert.equal((await db.query('select * from storage.objects')).rows.length,0);
    assert.equal((await db.query('select * from public.messages')).rows.length,0);
    await assert.rejects(change(order,'accept'), /INVALID_ORDER/);
    await assert.rejects(make(crypto.randomUUID(),{...details,kind:'store',cart:{[product]:1}}), /OUT_OF_STOCK/);
    assert.equal((await db.query('select * from public.orders')).rows.length,0);
    await use(staff);
    await change(order,'offer',15);
    await change(store,'cancelled');
    assert.equal((await read('products',product)).stock,2);
    await use(customer);
    await change(order,'accept');
    await use(staff);
    await change(order,'payment',null,5);
    await change(order,'printing');
    await change(order,'ready');
    await change(order,'completed');
    assert.equal((await read('orders',order)).status,'completed');
    assert.equal((await read('orders',order)).paid,'5.00');
    assert.ok((await db.query('select * from public.order_events where order_id=$1', [order])).rows.length >= 6);
  } finally {
    await db.close();
  }
});
