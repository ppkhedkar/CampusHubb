-- For a database already set up with an older schema.sql: run in Supabase > SQL Editor
-- before publishing the matching app.js. New projects get this from schema.sql. Safe to run twice.
-- a club owner can edit and resubmit their own rejected club; it always goes back to pending
create or replace function public.resubmit_club(item bigint, new_name text, new_icon text, new_category text, new_description text) returns void language plpgsql security definer set search_path=public as
$$ begin
 update clubs set name=new_name, icon=new_icon, category=new_category, description=new_description, status='pending'
  where id=item and owner_id=auth.uid() and status='rejected';
 if not found then raise exception 'Only the owner of a rejected club can resubmit it'; end if;
end $$;
revoke execute on function public.resubmit_club(bigint,text,text,text,text) from public, anon;
grant execute on function public.resubmit_club(bigint,text,text,text,text) to authenticated;
