begin;

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null
    check (length(trim(title)) between 1 and 200),
  notes text not null default ''
    check (length(notes) <= 4000),
  due_date date,
  is_important boolean not null default false,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index tasks_active_date_idx
  on public.tasks(due_date)
  where completed_at is null;

-- Maintain the modification timestamp.
create function private.touch_task_updated_at()
returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.touch_task_updated_at()
  from public, anon, authenticated, service_role;

create trigger tasks_updated_at
before update on public.tasks
for each row
execute function private.touch_task_updated_at();

-- Owner-only access.
alter table public.tasks enable row level security;

revoke all on public.tasks
  from public, anon, authenticated, service_role;

grant select, delete on public.tasks to authenticated;

grant insert (id, title, notes, due_date, is_important)
  on public.tasks to authenticated;

grant update (title, notes, due_date, is_important, completed_at)
  on public.tasks to authenticated;

create policy owner_task_read
  on public.tasks for select to authenticated
  using ((select private.is_owner()));

create policy owner_task_insert
  on public.tasks for insert to authenticated
  with check ((select private.is_owner()));

create policy owner_task_update
  on public.tasks for update to authenticated
  using ((select private.is_owner()))
  with check ((select private.is_owner()));

create policy owner_task_delete
  on public.tasks for delete to authenticated
  using ((select private.is_owner()));

commit;