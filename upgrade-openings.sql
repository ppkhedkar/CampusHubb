-- CampusHub: closing dates and spot limits on openings.
-- For a database that was created from an earlier schema.sql. Run once in Supabase > SQL Editor
-- (running it again is harmless). New projects only need schema.sql.
begin;
lock table public.recruitments, public.applications in share row exclusive mode;

alter table public.recruitments add column if not exists accepted_count int not null default 0;
update public.recruitments r set accepted_count=(select count(*) from public.applications a where a.recruitment_id=r.id and a.status='accepted');

-- openings: no applications after the closing date (the closing day itself still counts) or once every spot is taken.
-- A spot is taken by an accepted applicant, not by an application. Keep the time zone the same as CAMPUS_TZ in app.js.
create or replace function public.campus_today() returns date language sql stable set search_path=public as
$$ select (now() at time zone 'Asia/Kolkata')::date $$;
create or replace function public.count_application() returns trigger language plpgsql security definer set search_path=public as
$$ declare job recruitments; was boolean := false; is_in boolean := false; begin
 if tg_op='INSERT' then
  select * into job from recruitments where id=new.recruitment_id;
  if job.closes_on<campus_today() then raise exception 'This opening has closed'; end if;
  if job.accepted_count>=job.spots then raise exception 'All spots are filled'; end if;
 end if;
 if tg_op<>'INSERT' then was := old.status='accepted'; end if;
 if tg_op<>'DELETE' then is_in := new.status='accepted'; end if;
 if is_in and not was then
  update recruitments set accepted_count=accepted_count+1 where id=new.recruitment_id and (spots is null or accepted_count<spots);
  if not found then raise exception 'All spots are filled'; end if;
 elsif was and not is_in then
  update recruitments set accepted_count=accepted_count-1 where id=old.recruitment_id;
 end if;
 return null;
end $$;
drop trigger if exists application_count on public.applications;
create trigger application_count after insert or update of status or delete on public.applications for each row execute function public.count_application();

-- club admins may not set accepted_count themselves
revoke insert on public.recruitments from authenticated;
grant insert(club_id,title,kind,description,spots,closes_on) on public.recruitments to authenticated;
commit;
notify pgrst, 'reload schema';
