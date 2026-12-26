-- Allow a customer to be identified by their name and stable UUID alone.
-- The existing CHECK still rejects blank or excessively long non-null numbers.
-- PostgreSQL permits NULL through that check. Existing records and IDs are unchanged.
alter table public.customers alter column phone drop not null;
