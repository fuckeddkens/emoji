create table if not exists public.users (
  telegram_id bigint primary key,
  username text,
  first_name text,
  generations integer not null default 0 check (generations >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_states (
  telegram_id bigint primary key references public.users(telegram_id) on delete cascade,
  state jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.templates (
  id bigint generated always as identity primary key,
  title text not null,
  lottie_json jsonb not null,
  active boolean not null default true,
  created_by bigint,
  created_at timestamptz not null default now()
);

create table if not exists public.payments (
  id bigint generated always as identity primary key,
  telegram_id bigint not null references public.users(telegram_id),
  generations integer not null,
  stars integer not null,
  telegram_charge_id text not null unique,
  payload text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.generation_ledger (
  id bigint generated always as identity primary key,
  telegram_id bigint not null references public.users(telegram_id),
  delta integer not null,
  operation text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Keep tables private: only the server-side service role should access them.
alter table public.users enable row level security;
alter table public.user_states enable row level security;
alter table public.templates enable row level security;
alter table public.payments enable row level security;
alter table public.generation_ledger enable row level security;

create or replace function public.credit_star_payment(
  p_telegram_id bigint, p_generations integer, p_stars integer,
  p_charge_id text, p_payload text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare inserted_id bigint;
begin
  insert into users(telegram_id) values (p_telegram_id) on conflict do nothing;
  insert into payments(telegram_id, generations, stars, telegram_charge_id, payload)
  values (p_telegram_id, p_generations, p_stars, p_charge_id, p_payload)
  on conflict (telegram_charge_id) do nothing
  returning id into inserted_id;

  if inserted_id is null then
    return jsonb_build_object('already_processed', true);
  end if;

  update users set generations = generations + p_generations,
    updated_at = now() where telegram_id = p_telegram_id;
  insert into generation_ledger(telegram_id, delta, operation, details)
  values (p_telegram_id, p_generations, 'star_purchase',
    jsonb_build_object('stars', p_stars, 'charge_id', p_charge_id));
  return jsonb_build_object('already_processed', false);
end; $$;

create or replace function public.admin_change_generations(
  p_telegram_id bigint, p_amount integer, p_operation text, p_admin_id bigint
) returns jsonb language plpgsql security definer set search_path = public as $$
declare new_balance integer;
declare delta_value integer;
begin
  if p_amount < 0 or p_operation not in ('add','remove','set') then
    raise exception 'Invalid balance operation';
  end if;
  insert into users(telegram_id) values (p_telegram_id) on conflict do nothing;
  select generations into new_balance from users where telegram_id = p_telegram_id for update;

  if p_operation = 'add' then
    new_balance := new_balance + p_amount;
    delta_value := p_amount;
  elsif p_operation = 'remove' then
    if new_balance < p_amount then raise exception 'Insufficient balance'; end if;
    new_balance := new_balance - p_amount;
    delta_value := -p_amount;
  else
    delta_value := p_amount - new_balance;
    new_balance := p_amount;
  end if;

  update users set generations = new_balance, updated_at = now()
    where telegram_id = p_telegram_id;
  insert into generation_ledger(telegram_id, delta, operation, details)
    values (p_telegram_id, delta_value, 'admin_' || p_operation,
      jsonb_build_object('admin_id', p_admin_id));
  return jsonb_build_object('balance', new_balance);
end; $$;

create or replace function public.spend_generation(
  p_telegram_id bigint, p_reason text default 'generation'
) returns jsonb language plpgsql security definer set search_path = public as $$
declare new_balance integer;
begin
  update users set generations = generations - 1, updated_at = now()
    where telegram_id = p_telegram_id and generations >= 1
    returning generations into new_balance;
  if new_balance is null then raise exception 'Insufficient generations'; end if;
  insert into generation_ledger(telegram_id, delta, operation, details)
    values (p_telegram_id, -1, 'generation_spent', jsonb_build_object('reason', p_reason));
  return jsonb_build_object('balance', new_balance);
end; $$;

create or replace function public.refund_generation(
  p_telegram_id bigint, p_reason text default 'generation_refund'
) returns jsonb language plpgsql security definer set search_path = public as $$
declare new_balance integer;
begin
  update users set generations = generations + 1, updated_at = now()
    where telegram_id = p_telegram_id returning generations into new_balance;
  if new_balance is null then raise exception 'User not found'; end if;
  insert into generation_ledger(telegram_id, delta, operation, details)
    values (p_telegram_id, 1, 'generation_refunded', jsonb_build_object('reason', p_reason));
  return jsonb_build_object('balance', new_balance);
end; $$;

revoke all on function public.credit_star_payment(bigint,integer,integer,text,text) from public, anon, authenticated;
revoke all on function public.admin_change_generations(bigint,integer,text,bigint) from public, anon, authenticated;
revoke all on function public.spend_generation(bigint,text) from public, anon, authenticated;
revoke all on function public.refund_generation(bigint,text) from public, anon, authenticated;
grant execute on function public.credit_star_payment(bigint,integer,integer,text,text) to service_role;
grant execute on function public.admin_change_generations(bigint,integer,text,bigint) to service_role;
grant execute on function public.spend_generation(bigint,text) to service_role;
grant execute on function public.refund_generation(bigint,text) to service_role;

-- Run this migration for existing installations as well.
alter table public.users
  add column if not exists sticker_set_name text,
  add column if not exists sticker_set_title text,
  add column if not exists sticker_count integer not null default 0;
