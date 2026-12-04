create or replace function public.limit_links() returns trigger language plpgsql as $$
begin
  if (select count(*) from public.links where owner = new.owner) >= 10 then
    raise exception 'links_limit';
  end if;
  return new;
end $$;
drop trigger if exists limit_links_trg on public.links;
create trigger limit_links_trg before insert on public.links for each row execute function public.limit_links();

create or replace function public.send_message(p_code text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare v_link public.links%rowtype; v_body text := btrim(p_body);
begin
  select * into v_link from public.links where code = p_code;
  if not found or not v_link.active then raise exception 'not_found'; end if;
  if v_body is null or char_length(v_body) < 1 or char_length(v_body) > 1000 then raise exception 'invalid'; end if;
  if (select count(*) from public.messages where link_id = v_link.id and created_at > now() - interval '1 hour') >= 30 then raise exception 'rate_limited'; end if;
  insert into public.messages (link_id, body) values (v_link.id, v_body);
  delete from public.messages where id in (select id from public.messages where link_id = v_link.id order by created_at desc offset 500);
end $$;
