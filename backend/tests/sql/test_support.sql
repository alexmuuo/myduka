-- Assertions for migration 0014: support tickets and messages.
\set ON_ERROR_STOP on

do $$
declare
  v_b constant uuid := '00000000-0000-0000-0000-000000000b01';
  v_ticket uuid;
  v_failed boolean;
begin
  insert into public.support_tickets (business_id, subject)
  values (v_b, 'Cannot print receipts') returning id into v_ticket;

  assert (select status from public.support_tickets where id = v_ticket) = 'open', 'starts open';
  assert (select category from public.support_tickets where id = v_ticket) = 'general', 'default category';

  insert into public.support_messages (ticket_id, author_type, body)
  values (v_ticket, 'business', 'The receipt printer is offline.');

  v_failed := false;
  begin insert into public.support_tickets (business_id, subject) values (v_b, 'x');
  exception when check_violation then v_failed := true; end;
  assert v_failed, 'short subject refused';

  v_failed := false;
  begin insert into public.support_tickets (business_id, subject, status) values (v_b, 'Valid subject', 'done');
  exception when check_violation then v_failed := true; end;
  assert v_failed, 'unknown status refused';

  v_failed := false;
  begin insert into public.support_tickets (business_id, subject, category) values (v_b, 'Valid subject', 'sales');
  exception when check_violation then v_failed := true; end;
  assert v_failed, 'unknown category refused';

  v_failed := false;
  begin insert into public.support_messages (ticket_id, author_type, body) values (v_ticket, 'customer', 'hi');
  exception when check_violation then v_failed := true; end;
  assert v_failed, 'unknown author type refused';

  v_failed := false;
  begin insert into public.support_messages (ticket_id, author_type, body) values (v_ticket, 'platform', '   ');
  exception when check_violation then v_failed := true; end;
  assert v_failed, 'blank message refused';

  -- Deleting a ticket removes its messages.
  delete from public.support_tickets where id = v_ticket;
  assert (select count(*) from public.support_messages where ticket_id = v_ticket) = 0, 'messages cascade';

  assert not has_table_privilege('anon', 'public.support_tickets', 'select'), 'anon cannot read tickets';
  assert not has_table_privilege('authenticated', 'public.support_messages', 'insert'), 'authed cannot write messages';
end $$;

select 'support tests: OK';
