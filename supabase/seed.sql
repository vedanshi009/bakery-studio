-- Synthetic fixtures only. Apply manually to the isolated development project.
begin;
insert into public.customers(id,name,phone) values
  ('10000000-0000-4000-8000-000000000001','Sample Riya','0000000000'),
  ('10000000-0000-4000-8000-000000000002','Sample Aarav','0000000001')
on conflict (id) do nothing;

insert into public.orders(id,customer_id,source,status,due_date,fulfillment_time,occasion,fulfillment,delivery_address,delivery_fee_paise,revision,schedule_revision)
values
  ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','phone','confirmed',((now() at time zone 'Asia/Kolkata')::date + 1), '17:00','Birthday','delivery','Sample address, fictional neighborhood',10000,1,1),
  ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','whatsapp','preparing',((now() at time zone 'Asia/Kolkata')::date - 1), null,'Anniversary','pickup','',0,1,1),
  ('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','phone','confirmed',((now() at time zone 'Asia/Kolkata')::date), null,'Birthday','pickup','',0,1,1)
on conflict (id) do nothing;

insert into public.orders(id,customer_id,source,status,requested_date,occasion,fulfillment,revision)
values ('20000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000002','website','inquiry',((now() at time zone 'Asia/Kolkata')::date + 5),'Celebration','pickup',1)
on conflict (id) do nothing;

insert into public.cake_items(id,order_id,position,flavour,weight_kg,design,inscription,price_paise,prepared) values
  ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',0,'Chocolate',0.5,'Pink flowers','Happy Birthday Riya',80000,false),
  ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001',1,'Vanilla',1,'Simple ivory frosting','',null,false),
  ('30000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000002',0,'Pineapple',1,'White roses','Happy Anniversary',120000,true),
  ('30000000-0000-4000-8000-000000000004','20000000-0000-4000-8000-000000000003',0,'Chocolate',0.5,'Blue frosting','Happy Birthday',50000,false),
  ('30000000-0000-4000-8000-000000000005','20000000-0000-4000-8000-000000000004',0,'Red velvet',null,'Reference pending','',null,false)
on conflict (id) do nothing;

insert into public.checklist_items(id,cake_item_id,position,label,type,done) values
  ('40000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',0,'Pink flowers','decoration',false),
  ('40000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000001',1,'Confirm exact inscription','question',true),
  ('40000000-0000-4000-8000-000000000003','30000000-0000-4000-8000-000000000002',0,'Vanilla frosting','ingredient',false),
  ('40000000-0000-4000-8000-000000000004','30000000-0000-4000-8000-000000000004',0,'Blue frosting','decoration',false)
on conflict (id) do nothing;

insert into public.reminders(order_id,schedule_revision,kind,scheduled_at,idempotency_key)
select id, schedule_revision,
  case when ((due_date - 1) + time '18:00') at time zone 'Asia/Kolkata' <= now() then 'urgent' else 'preceding_evening' end,
  greatest(now(), ((due_date - 1) + time '18:00') at time zone 'Asia/Kolkata'),
  id::text || ':' || schedule_revision::text || ':seed'
from public.orders o where id in ('20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000003')
and o.schedule_revision=1 and o.status in ('confirmed','preparing','ready') and not exists(select 1 from public.reminders r where r.order_id=o.id)
on conflict (idempotency_key) do nothing;

insert into public.rate_card(weight_kg,tier,base_price_paise,approved_for_public) values (0.5,'simple',50000,false),(0.5,'standard',80000,false),(1,'simple',120000,false),(1,'special',150000,false)
on conflict (weight_kg,tier) do nothing;
commit;
