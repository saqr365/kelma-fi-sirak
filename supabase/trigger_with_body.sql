create or replace function public.notify_new_message() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := 'https://dlnkycamxlgophivjcxa.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', 'REPLACE_WITH_WEBHOOK_SECRET'),
    body := jsonb_build_object('type', 'INSERT', 'record', jsonb_build_object('link_id', new.link_id, 'body', new.body))
  );
  return new;
exception when others then
  return new;
end $$;
