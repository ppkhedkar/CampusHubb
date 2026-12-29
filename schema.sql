-- CampusHub: run once in Supabase > SQL Editor (on a new project)
create table public.profiles(
  id uuid primary key references auth.users on delete cascade,
  full_name text not null default 'Student',
  role text not null default 'student' check (role in ('student','super_admin')),
  department text, year text, skills text, interests text, achievements text);

create table public.clubs(
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references public.profiles on delete cascade,
  name text not null unique, icon text default '🎯', category text, description text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  followers_count int not null default 0);

create table public.events(
  id bigint generated always as identity primary key,
  club_id bigint not null references public.clubs on delete cascade,
  title text not null, kind text not null default 'event' check (kind in ('event','workshop')),
  description text, venue text, starts_at timestamptz not null,
  capacity int not null default 100 check (capacity > 0),
  reg_count int not null default 0,
  status text not null default 'pending' check (status in ('pending','approved','rejected')));

create table public.follows(
  user_id uuid default auth.uid() references public.profiles on delete cascade,
  club_id bigint references public.clubs on delete cascade, primary key(user_id,club_id));
create table public.registrations(
  user_id uuid default auth.uid() references public.profiles on delete cascade,
  event_id bigint references public.events on delete cascade, primary key(user_id,event_id));
create table public.saved_events(
  user_id uuid default auth.uid() references public.profiles on delete cascade,
  event_id bigint references public.events on delete cascade, primary key(user_id,event_id));
create table public.announcements(
  id bigint generated always as identity primary key,
  club_id bigint not null references public.clubs on delete cascade,
  title text not null, body text, created_at timestamptz not null default now());
create table public.recruitments(
  id bigint generated always as identity primary key,
  club_id bigint not null references public.clubs on delete cascade,
  title text not null, kind text not null default 'team' check (kind in ('team','volunteer')),
  description text, spots int, closes_on date,
  accepted_count int not null default 0);
create table public.applications(
  id bigint generated always as identity primary key,
  recruitment_id bigint not null references public.recruitments on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  message text, status text not null default 'applied' check (status in ('applied','accepted','rejected')),
  unique(recruitment_id,user_id));
create table public.lost_items(
  id bigint generated always as identity primary key,
  reporter_id uuid not null default auth.uid() references public.profiles on delete cascade,
  title text not null, location text, contact text, resolved boolean not null default false,
  created_at timestamptz not null default now());

-- helpers
create function public.is_admin() returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from profiles where id=auth.uid() and role='super_admin') $$;
create function public.owns_club(cid bigint) returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from clubs where id=cid and owner_id=auth.uid()) $$;
create function public.can_see_profile(pid uuid) returns boolean language sql stable security definer set search_path=public as
$$ select pid=auth.uid() or is_admin()
 or exists(select 1 from applications a join recruitments r on r.id=a.recruitment_id join clubs c on c.id=r.club_id where a.user_id=pid and c.owner_id=auth.uid())
 or exists(select 1 from registrations g join events e on e.id=g.event_id join clubs c on c.id=e.club_id where g.user_id=pid and c.owner_id=auth.uid()) $$;

-- create a profile on sign up
create function public.new_user() returns trigger language plpgsql security definer set search_path=public as
$$ begin
 insert into profiles(id,full_name) values(new.id, coalesce(nullif(new.raw_user_meta_data->>'full_name',''),'Student'));
 return new;
end $$;
create trigger on_signup after insert on auth.users for each row execute function public.new_user();

-- seat limit + counters
create function public.count_registration() returns trigger language plpgsql security definer set search_path=public as
$$ begin
 if tg_op='INSERT' then
  update events set reg_count=reg_count+1 where id=new.event_id and reg_count<capacity and status='approved';
  if not found then raise exception 'Event is full or not open'; end if;
  return new;
 end if;
 update events set reg_count=reg_count-1 where id=old.event_id;
 return old;
end $$;
create trigger reg_count after insert or delete on public.registrations for each row execute function public.count_registration();

create function public.count_follow() returns trigger language plpgsql security definer set search_path=public as
$$ begin
 if tg_op='INSERT' then update clubs set followers_count=followers_count+1 where id=new.club_id; return new; end if;
 update clubs set followers_count=followers_count-1 where id=old.club_id; return old;
end $$;
create trigger follow_count after insert or delete on public.follows for each row execute function public.count_follow();

-- openings: no applications after the closing date (the closing day itself still counts) or once every spot is taken.
-- A spot is taken by an accepted applicant, not by an application. Keep the time zone the same as CAMPUS_TZ in app.js.
create function public.campus_today() returns date language sql stable set search_path=public as
$$ select (now() at time zone 'Asia/Kolkata')::date $$;
create function public.count_application() returns trigger language plpgsql security definer set search_path=public as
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
create trigger application_count after insert or update of status or delete on public.applications for each row execute function public.count_application();

-- only the super admin can approve or reject
create function public.set_status(kind text, item bigint, new_status text) returns void language plpgsql security definer set search_path=public as
$$ begin
 if not is_admin() then raise exception 'Admins only'; end if;
 if kind='club' then update clubs set status=new_status where id=item;
 else update events set status=new_status where id=item; end if;
end $$;

-- a club owner can edit and resubmit their own rejected club; it always goes back to pending
create function public.resubmit_club(item bigint, new_name text, new_icon text, new_category text, new_description text) returns void language plpgsql security definer set search_path=public as
$$ begin
 update clubs set name=new_name, icon=new_icon, category=new_category, description=new_description, status='pending'
  where id=item and owner_id=auth.uid() and status='rejected';
 if not found then raise exception 'Only the owner of a rejected club can resubmit it'; end if;
end $$;
revoke execute on function public.resubmit_club(bigint,text,text,text,text) from public, anon;
grant execute on function public.resubmit_club(bigint,text,text,text,text) to authenticated;

-- security
do $$ declare t text; begin
 foreach t in array array['profiles','clubs','events','follows','registrations','saved_events','announcements','recruitments','applications','lost_items'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from anon, authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
 end loop;
end $$;

grant update(full_name,department,year,skills,interests,achievements) on public.profiles to authenticated;
grant insert(name,icon,category,description), update(name,icon,category,description) on public.clubs to authenticated;
grant insert(club_id,title,kind,description,venue,starts_at,capacity), delete on public.events to authenticated;
grant insert, delete on public.follows, public.registrations, public.saved_events to authenticated;
grant insert, delete on public.announcements to authenticated;
grant insert(club_id,title,kind,description,spots,closes_on), delete on public.recruitments to authenticated;
grant insert(recruitment_id,message), update(status) on public.applications to authenticated;
grant insert(title,location,contact), update(resolved) on public.lost_items to authenticated;

create policy p_read on public.profiles for select to authenticated using (can_see_profile(id));
create policy p_edit on public.profiles for update to authenticated using (id=auth.uid());
create policy c_read on public.clubs for select to authenticated using (status='approved' or owner_id=auth.uid() or is_admin());
create policy c_add on public.clubs for insert to authenticated with check (owner_id=auth.uid());
create policy c_edit on public.clubs for update to authenticated using (owner_id=auth.uid());
create policy e_read on public.events for select to authenticated using (status='approved' or owns_club(club_id) or is_admin());
create policy e_add on public.events for insert to authenticated with check (owns_club(club_id));
create policy e_del on public.events for delete to authenticated using (owns_club(club_id));
create policy f_own on public.follows for all to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
create policy s_own on public.saved_events for all to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
create policy g_own on public.registrations for all to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
create policy g_owner on public.registrations for select to authenticated using (exists(select 1 from events e where e.id=event_id and owns_club(e.club_id)));
create policy an_read on public.announcements for select to authenticated using (true);
create policy an_write on public.announcements for all to authenticated using (owns_club(club_id)) with check (owns_club(club_id) and exists(select 1 from clubs c where c.id=club_id and c.status='approved'));
create policy r_read on public.recruitments for select to authenticated using (true);
create policy r_write on public.recruitments for all to authenticated using (owns_club(club_id)) with check (owns_club(club_id) and exists(select 1 from clubs c where c.id=club_id and c.status='approved'));
create policy a_read on public.applications for select to authenticated using (user_id=auth.uid() or exists(select 1 from recruitments r where r.id=recruitment_id and owns_club(r.club_id)));
create policy a_add on public.applications for insert to authenticated with check (user_id=auth.uid());
create policy a_edit on public.applications for update to authenticated using (exists(select 1 from recruitments r where r.id=recruitment_id and owns_club(r.club_id)));
create policy l_read on public.lost_items for select to authenticated using (true);
create policy l_add on public.lost_items for insert to authenticated with check (reporter_id=auth.uid());
create policy l_edit on public.lost_items for update to authenticated using (reporter_id=auth.uid() or is_admin());
