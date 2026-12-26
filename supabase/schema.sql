-- Asset Manager database schema
-- Run this entire file in Supabase SQL Editor.
create extension if not exists pgcrypto;
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  role text not null default 'user' check (role in ('user','admin')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  institution text not null check (length(trim(institution)) between 1 and 100),
  account_type text not null check (account_type in ('bank','wallet')),
  balance numeric(18,2) not null default 0 check (balance >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.loans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  direction text not null check (direction in ('borrowed','lent')),
  counterparty text not null check (length(trim(counterparty)) between 1 and 120),
  principal numeric(18,2) not null check (principal > 0),
  outstanding numeric(18,2) not null check (outstanding >= 0 and outstanding <= principal),
  due_date date,
  notes text,
  status text not null default 'active' check (status in ('active','settled')),
  created_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete restrict,
  type text not null check (type in ('add','deduct','transfer_in','transfer_out','loan_received','loan_given','loan_repayment','loan_collection')),
  amount numeric(18,2) not null check (amount > 0),
  description text,
  related_account_id uuid references public.accounts(id) on delete set null,
  loan_id uuid references public.loans(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists accounts_user_id_idx on public.accounts(user_id);
create index if not exists loans_user_id_idx on public.loans(user_id);
create index if not exists transactions_user_created_idx on public.transactions(user_id, created_at desc);

create or replace function private.is_active_user()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists(select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true);
$$;
create or replace function private.is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists(select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin' and p.is_active = true);
$$;
revoke all on function private.is_active_user() from public, anon;
revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_active_user() to authenticated;
grant execute on function private.is_admin() to authenticated;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles(id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name',''));
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.accounts enable row level security;
alter table public.loans enable row level security;
alter table public.transactions enable row level security;

drop policy if exists "profile owner or admin reads profiles" on public.profiles;
create policy "profile owner or admin reads profiles" on public.profiles for select to authenticated
using (id = (select auth.uid()) or (select private.is_admin()));
drop policy if exists "active users read own accounts" on public.accounts;
create policy "active users read own accounts" on public.accounts for select to authenticated
using (user_id = (select auth.uid()) and (select private.is_active_user()));
drop policy if exists "active users create own accounts" on public.accounts;
create policy "active users create own accounts" on public.accounts for insert to authenticated
with check (user_id = (select auth.uid()) and (select private.is_active_user()));
drop policy if exists "active users read own loans" on public.loans;
create policy "active users read own loans" on public.loans for select to authenticated
using (user_id = (select auth.uid()) and (select private.is_active_user()));
drop policy if exists "active users read own transactions" on public.transactions;
create policy "active users read own transactions" on public.transactions for select to authenticated
using (user_id = (select auth.uid()) and (select private.is_active_user()));

grant select on public.profiles to authenticated;
grant select, insert on public.accounts to authenticated;
grant select on public.loans, public.transactions to authenticated;

create or replace function public.adjust_account_balance(p_account_id uuid, p_action text, p_amount numeric, p_description text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_balance numeric(18,2);
begin
  if v_user is null or not private.is_active_user() then raise exception 'Not authorized'; end if;
  if p_action not in ('add','deduct') or p_amount is null or p_amount <= 0 or p_amount <> round(p_amount,2) then raise exception 'Invalid amount or action'; end if;
  select balance into v_balance from public.accounts where id = p_account_id and user_id = v_user for update;
  if not found then raise exception 'Account not found'; end if;
  if p_action = 'deduct' and v_balance < p_amount then raise exception 'Insufficient balance'; end if;
  update public.accounts set balance = balance + case when p_action = 'add' then p_amount else -p_amount end where id = p_account_id;
  insert into public.transactions(user_id,account_id,type,amount,description)
  values(v_user,p_account_id,p_action,p_amount,coalesce(nullif(trim(p_description),''),initcap(p_action)||' balance'));
end;
$$;

create or replace function public.transfer_between_accounts(p_from_account_id uuid, p_to_account_id uuid, p_amount numeric, p_description text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_from numeric(18,2);
begin
  if v_user is null or not private.is_active_user() then raise exception 'Not authorized'; end if;
  if p_from_account_id = p_to_account_id or p_amount is null or p_amount <= 0 or p_amount <> round(p_amount,2) then raise exception 'Invalid transfer'; end if;
  perform 1 from public.accounts where id in (p_from_account_id,p_to_account_id) and user_id = v_user for update;
  if (select count(*) from public.accounts where id in (p_from_account_id,p_to_account_id) and user_id = v_user) <> 2 then raise exception 'Account not found'; end if;
  select balance into v_from from public.accounts where id = p_from_account_id and user_id = v_user;
  if v_from < p_amount then raise exception 'Insufficient balance'; end if;
  update public.accounts set balance = balance - p_amount where id = p_from_account_id;
  update public.accounts set balance = balance + p_amount where id = p_to_account_id;
  insert into public.transactions(user_id,account_id,type,amount,description,related_account_id)
  values(v_user,p_from_account_id,'transfer_out',p_amount,coalesce(p_description,'Transfer sent'),p_to_account_id),
        (v_user,p_to_account_id,'transfer_in',p_amount,coalesce(p_description,'Transfer received'),p_from_account_id);
end;
$$;

create or replace function public.create_loan_record(p_account_id uuid, p_direction text, p_counterparty text, p_amount numeric, p_due_date date default null, p_notes text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_balance numeric(18,2); v_loan uuid;
begin
  if v_user is null or not private.is_active_user() then raise exception 'Not authorized'; end if;
  if p_direction not in ('borrowed','lent') or p_amount is null or p_amount <= 0 or p_amount <> round(p_amount,2) or length(trim(p_counterparty)) = 0 then raise exception 'Invalid loan details'; end if;
  select balance into v_balance from public.accounts where id = p_account_id and user_id = v_user for update;
  if not found then raise exception 'Account not found'; end if;
  if p_direction = 'lent' and v_balance < p_amount then raise exception 'Insufficient balance to lend'; end if;
  update public.accounts set balance = balance + case when p_direction = 'borrowed' then p_amount else -p_amount end where id = p_account_id;
  insert into public.loans(user_id,direction,counterparty,principal,outstanding,due_date,notes)
  values(v_user,p_direction,trim(p_counterparty),p_amount,p_amount,p_due_date,p_notes) returning id into v_loan;
  insert into public.transactions(user_id,account_id,type,amount,description,loan_id)
  values(v_user,p_account_id,case when p_direction = 'borrowed' then 'loan_received' else 'loan_given' end,p_amount,
    case when p_direction = 'borrowed' then 'Loan received: ' else 'Loan given to: ' end||trim(p_counterparty),v_loan);
  return v_loan;
end;
$$;

create or replace function public.pay_loan_record(p_loan_id uuid, p_account_id uuid, p_amount numeric)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_direction text; v_outstanding numeric(18,2); v_balance numeric(18,2);
begin
  if v_user is null or not private.is_active_user() then raise exception 'Not authorized'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount,2) then raise exception 'Invalid payment amount'; end if;
  select direction,outstanding into v_direction,v_outstanding from public.loans where id = p_loan_id and user_id = v_user for update;
  if not found then raise exception 'Loan not found'; end if;
  if p_amount > v_outstanding then raise exception 'Payment exceeds outstanding balance'; end if;
  select balance into v_balance from public.accounts where id = p_account_id and user_id = v_user for update;
  if not found then raise exception 'Account not found'; end if;
  if v_direction = 'borrowed' and v_balance < p_amount then raise exception 'Insufficient account balance'; end if;
  update public.accounts set balance = balance + case when v_direction = 'lent' then p_amount else -p_amount end where id = p_account_id;
  update public.loans set outstanding = outstanding - p_amount, status = case when outstanding - p_amount = 0 then 'settled' else 'active' end where id = p_loan_id;
  insert into public.transactions(user_id,account_id,type,amount,description,loan_id)
  values(v_user,p_account_id,case when v_direction = 'borrowed' then 'loan_repayment' else 'loan_collection' end,p_amount,
    case when v_direction = 'borrowed' then 'Loan repayment' else 'Loan collection' end,p_loan_id);
end;
$$;

create or replace function public.admin_set_user_active(p_user_id uuid, p_is_active boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_user_id = auth.uid() then raise exception 'You cannot change your own account status'; end if;
  update public.profiles set is_active = p_is_active where id = p_user_id;
  if not found then raise exception 'User not found'; end if;
end;
$$;

revoke all on function public.adjust_account_balance(uuid,text,numeric,text) from public, anon;
revoke all on function public.transfer_between_accounts(uuid,uuid,numeric,text) from public, anon;
revoke all on function public.create_loan_record(uuid,text,text,numeric,date,text) from public, anon;
revoke all on function public.pay_loan_record(uuid,uuid,numeric) from public, anon;
revoke all on function public.admin_set_user_active(uuid,boolean) from public, anon;
grant execute on function public.adjust_account_balance(uuid,text,numeric,text) to authenticated;
grant execute on function public.transfer_between_accounts(uuid,uuid,numeric,text) to authenticated;
grant execute on function public.create_loan_record(uuid,text,text,numeric,date,text) to authenticated;
grant execute on function public.pay_loan_record(uuid,uuid,numeric) to authenticated;
grant execute on function public.admin_set_user_active(uuid,boolean) to authenticated;

-- After registering your own account, promote it to administrator manually:
-- update public.profiles set role = 'admin' where email = 'YOUR_ADMIN_EMAIL';
