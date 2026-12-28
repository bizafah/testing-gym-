-- RepFlow 5. Run once in the SQL Editor of this gym's Supabase project.
-- Fresh project: first manually create and confirm the owner's account in
-- Authentication > Users. Verify that it is the ONLY user before running this file.
-- Existing installation: preserve the linked owner and existing gym records.
-- No email, project URL or keys need to be pasted into this SQL.
-- Keep the repflow schema private. Expose only public through the Data API.
begin;
create schema if not exists repflow;
revoke all on schema repflow from public, anon, authenticated;
set local search_path = pg_catalog, repflow, pg_temp;

create table if not exists repflow.gyms (
 id bigint generated always as identity primary key,
 name varchar(100) not null check (btrim(name)<>''),
 owner varchar(100) not null check (btrim(owner)<>''),
 email varchar(254) not null, phone varchar(60) not null default '',
 address varchar(400) not null default '', logo text default '', photo text default '',
 timezone text not null default 'UTC', revision bigint not null default 1,
 days int not null default 14 check(days between 1 and 365),
 grace int not null default 3 check(grace between 0 and 90),
 "allowQR" boolean not null default true, "notifyExpiry" boolean not null default true,
 "notifyPay" boolean not null default true, "notifyRenew" boolean not null default true,
 "notifyChallenge" boolean not null default true,
 created_at timestamptz not null default now()
);
create table if not exists repflow.rules (
 gym bigint primary key references repflow.gyms,
 referral int not null default 250, renewal int not null default 100, bonus int not null default 200,
 weekly int not null default 4 check(weekly between 1 and 7),
 monthly int not null default 16 check(monthly between 1 and 31),
 streak int not null default 5 check(streak between 1 and 31),
 workout int not null default 10, "streakBonus" int not null default 50,
 "attendanceDiscount" numeric(5,2) not null default 10 check ("attendanceDiscount" between 0 and 100),
 redemption int not null default 100,
 "refDiscount" numeric(5,2) not null default 5 check ("refDiscount" between 0 and 100),
 check(least(referral,renewal,bonus,workout,"streakBonus",redemption)>=0)
);
create table if not exists repflow.plans (
 gym bigint not null references repflow.gyms,
 id bigint generated always as identity, primary key(gym,id),
 name varchar(100) not null check(btrim(name)<>''), unique(gym,name),
 months int not null check(months in (1,3,6,12)),
 price numeric(12,2) not null check(price>0),
 discount numeric(5,2) not null check(discount between 0 and 100),
 active boolean not null default true, description varchar(2000) not null
);
create table if not exists repflow.members (
 gym bigint not null references repflow.gyms,
 id bigint generated always as identity (start with 1001), primary key(gym,id),
 name varchar(60) not null check(btrim(name)<>''),
 email varchar(254) check(position('@' in email)>1),
 phone varchar(60) not null, photo text default '', goal varchar(500) default '',
 plan bigint not null, foreign key(gym,plan) references repflow.plans,
 joined date not null, expires date not null check(expires>=joined),
 state text not null default 'Active' check(state in ('Active','Cancelled','Inactive')),
 code text not null default ('RF'||upper(left(gen_random_uuid()::text,8))), unique(gym,code),
 archived boolean not null default false
);
create unique index if not exists member_email on repflow.members(gym,lower(email)) where not archived;
create table if not exists repflow.staff (
 gym bigint not null references repflow.gyms,
 id bigint generated always as identity, primary key(gym,id),
 name varchar(100) not null check(btrim(name)<>''), email varchar(254) not null check(position('@' in email)>1),
 phone varchar(60) not null, photo text default '', role text not null check(role in ('Trainer','Manager','Accountant','Receptionist')),
 availability varchar(300) not null, active boolean not null, events jsonb not null default '[]',
 access text[] not null check(access <@ array['Members','Payments','Attendance','Classes','Reports','Equipment','Rewards']),
 unique(gym,email)
);
create table if not exists repflow.accounts (
 uid uuid primary key references auth.users(id) on delete cascade,
 gym bigint not null references repflow.gyms,
 role text not null check(role in ('owner','member','staff')), member bigint, staff bigint,
 foreign key(gym,member) references repflow.members, foreign key(gym,staff) references repflow.staff,
 unique(gym,member), unique(gym,staff),
 check((role='member')=(member is not null) and (role='staff')=(staff is not null))
);
create unique index if not exists one_owner on repflow.accounts(gym) where role='owner';
create table if not exists repflow.invites (
 token uuid primary key default gen_random_uuid(), gym bigint not null references repflow.gyms,
 member bigint, staff bigint, email text not null, expires timestamptz not null default now()+interval '48 hours',
 foreign key(gym,member) references repflow.members, foreign key(gym,staff) references repflow.staff,
 unique(gym,member), unique(gym,staff), check(num_nonnulls(member,staff)=1)
);
create table if not exists repflow.payments (
 gym bigint not null, id bigint generated always as identity, primary key(gym,id),
 member bigint not null, foreign key(gym,member) references repflow.members,
 date date not null, label varchar(250) not null check(btrim(label)<>''),
 amount numeric(12,2) not null check(amount>=0),
 method text not null check(method in ('Cash','Online','Pending')),
 status text not null check(status in ('Paid','Pending','Refunded'))
);
create table if not exists repflow.expenses (
 gym bigint not null references repflow.gyms, id bigint generated always as identity, primary key(gym,id),
 name varchar(120) not null, category varchar(60) not null, date date not null,
 amount numeric(12,2) not null check(amount>0),
 recurring text not null check(recurring in ('One-time','Weekly','Monthly','Yearly'))
);
create table if not exists repflow.changes (
 gym bigint not null, id bigint generated always as identity, primary key(gym,id),
 member bigint not null, foreign key(gym,member) references repflow.members,
 plan bigint not null, foreign key(gym,plan) references repflow.plans,
 date date not null, action text not null, expires date not null
);
create table if not exists repflow.visits (
 gym bigint not null, id bigint generated always as identity, primary key(gym,id),
 member bigint not null, foreign key(gym,member) references repflow.members,
 date date not null, start time(0) not null, "end" time(0) check("end">=start)
);
create unique index if not exists one_open_visit on repflow.visits(gym,member,date) where "end" is null;
create index if not exists visit_by_member on repflow.visits(gym,member,date);
create table if not exists repflow.metrics (
 gym bigint not null, id bigint generated always as identity, primary key(gym,id),
 member bigint not null, foreign key(gym,member) references repflow.members,
 date date not null, weight numeric(7,1) not null check(weight>0),
 squat numeric(8,2) not null check(squat>=0), note varchar(2000) default ''
);
create table if not exists repflow.equipment (
 gym bigint not null references repflow.gyms, id bigint generated always as identity, primary key(gym,id),
 name varchar(120) not null, condition text not null check(condition in ('Excellent','Good','Needs service','Out of order')),
 date date not null, history jsonb not null default '[]'
);
create table if not exists repflow.classes (
 gym bigint not null, id bigint generated always as identity, primary key(gym,id),
 trainer bigint not null, foreign key(gym,trainer) references repflow.staff,
 title varchar(48) not null, room varchar(100) not null, picture int not null check(picture between 0 and 3),
 date date not null, time time(0) not null, duration int not null check(duration>0),
 capacity int not null check(capacity>0), cancelled boolean not null default false
);
create table if not exists repflow.bookings (
 gym bigint not null, class bigint not null, member bigint not null, primary key(gym,class,member),
 foreign key(gym,class) references repflow.classes, foreign key(gym,member) references repflow.members,
 status text not null check(status in ('Pending','Approved','Cancelled'))
);
create table if not exists repflow.points (
 gym bigint not null, id bigint generated always as identity, primary key(gym,id),
 member bigint not null, foreign key(gym,member) references repflow.members,
 value numeric(12,2) not null, reason varchar(160) not null, date date not null
);
create table if not exists repflow.referrals (
 gym bigint not null, id bigint generated always as identity, primary key(gym,id),
 member bigint not null, foreign key(gym,member) references repflow.members,
 friend varchar(100) not null, date date not null, points numeric(12,2) not null default 0 check(points>=0),
 status text not null default 'Pending' check(status in ('Pending','Approved','Rejected'))
);
create table if not exists repflow.challenges (
 gym bigint not null references repflow.gyms, id bigint generated always as identity, primary key(gym,id),
 name varchar(120) not null, "from" date not null, until date not null,
 target int not null check(target between 1 and until-"from"+1), reward numeric(12,2) not null check(reward>=0),
 discount numeric(5,2) not null check(discount between 0 and 100), criteria varchar(100) not null
);
create table if not exists repflow.participants (
 gym bigint not null, challenge bigint not null, member bigint not null, primary key(gym,challenge,member),
 foreign key(gym,challenge) references repflow.challenges, foreign key(gym,member) references repflow.members,
 progress int not null default 0 check(progress>=0), status text not null default 'Joined' check(status in ('Joined','Completed')),
 completed date
);
create table if not exists repflow.coupons (
 gym bigint not null references repflow.gyms, id bigint generated always as identity, primary key(gym,id),
 code varchar(24) not null check(btrim(code)<>''), unique(gym,code),
 kind text not null check(kind in ('Percentage','Fixed')),
 value numeric(12,2) not null check(value>0 and (kind='Fixed' or value<=100)),
 cost numeric(12,2) not null check(cost>=0), "limit" int not null check("limit">0),
 eligibility varchar(100) not null, expires date not null
);
create table if not exists repflow.claims (
 gym bigint not null, id bigint generated always as identity, primary key(gym,id),
 member bigint not null, foreign key(gym,member) references repflow.members,
 coupon bigint, foreign key(gym,coupon) references repflow.coupons, unique(gym,coupon,member),
 code varchar(40) not null, kind text not null check(kind in ('Percentage','Fixed')),
 value numeric(12,2) not null check(value>0 and (kind='Fixed' or value<=100)),
 cost numeric(12,2) not null default 0 check(cost>=0), date date not null, expires date not null, used date
);
create table if not exists repflow.requests (
 gym bigint not null, id bigint generated always as identity, primary key(gym,id),
 member bigint not null, foreign key(gym,member) references repflow.members,
 plan bigint not null, foreign key(gym,plan) references repflow.plans,
 claim bigint, foreign key(gym,claim) references repflow.claims,
 date date not null, mode text not null check(mode in ('Renew','Assign')),
 amount numeric(12,2) not null check(amount>=0),
 status text not null default 'Pending' check(status in ('Pending','Approved','Rejected'))
);
create unique index if not exists one_pending_request on repflow.requests(gym,member) where status='Pending';
create table if not exists repflow.messages (
 gym bigint not null references repflow.gyms, id bigint generated always as identity, primary key(gym,id),
 member bigint, foreign key(gym,member) references repflow.members,
 title varchar(150) not null, body varchar(4000) not null, type varchar(50) not null, date date not null
);
create table if not exists repflow.activity (
 gym bigint not null references repflow.gyms, id bigint generated always as identity, primary key(gym,id),
 member bigint, foreign key(gym,member) references repflow.members,
 action varchar(300) not null, area varchar(80) not null, date date not null, time varchar(8) not null
);
create table if not exists repflow.reads (
 uid uuid not null references repflow.accounts on delete cascade, item varchar(100) not null, primary key(uid,item)
);
create index if not exists member_activity on repflow.activity(gym,member,id);
create index if not exists member_payments on repflow.payments(gym,member,date);
create index if not exists member_points on repflow.points(gym,member);
create index if not exists member_messages on repflow.messages(gym,member);
create index if not exists member_metrics on repflow.metrics(gym,member);
create index if not exists member_changes on repflow.changes(gym,member);
-- Reject a combined database. An existing single gym keeps its owner and records.
lock table repflow.gyms in share row exclusive mode;
create table if not exists repflow.installation(
 singleton boolean primary key default true check(singleton),
 owner_email varchar(254) not null check(owner_email=lower(btrim(owner_email)) and position('@' in owner_email)>1)
);
-- Pin the owner by Auth UUID. Never allow the first web signup to select its role.
alter table repflow.installation add column if not exists owner_uid uuid;
do $$
declare
 configured text; pinned uuid; linked uuid; buyer uuid; buyer_email text; candidate_count bigint;
begin
 if (select count(*) from repflow.gyms)>1 then
   raise exception 'This database contains more than one gym. Use a separate project for each gym.';
 end if;
 select owner_email,owner_uid into configured,pinned from repflow.installation;
 if exists(select from repflow.gyms) then
   select uid into linked from repflow.accounts where role='owner';
   if linked is null then raise exception 'Existing gym has no linked owner. Restore its account before upgrading.'; end if;
 end if;
 if pinned is not null then
   if linked is not null and linked<>pinned then
     raise exception 'Existing owner does not match the original account. No changes applied.';
   end if;
   buyer:=pinned;
 elsif linked is not null then
   buyer:=linked;
 elsif configured is not null then
   -- Version 2 may have reserved the owner email before the first login.
   select id into buyer from auth.users where lower(email)=configured;
 else
   -- A new project has no configuration yet. Do not choose among multiple users.
   select count(*), (array_agg(id))[1] into candidate_count,buyer from auth.users;
   if candidate_count<>1 then
     raise exception 'Fresh install requires exactly one Auth user. Check that the only account belongs to the gym owner. No changes applied.';
   end if;
 end if;
 select lower(email) into buyer_email from auth.users where id=buyer and email_confirmed_at is not null;
 if buyer_email is null then
   raise exception 'Create and confirm the gym owner in Authentication > Users first. For an existing installation use the original owner account.';
 end if;
 if pinned is null and configured is not null and configured<>buyer_email then
   raise exception 'The linked owner does not match the configured email. No changes applied.';
 end if;
 insert into repflow.installation(owner_email,owner_uid) values(buyer_email,buyer)
 on conflict(singleton) do update set owner_uid=excluded.owner_uid,owner_email=excluded.owner_email;
end $$;
alter table repflow.installation alter column owner_uid set not null;
create unique index if not exists repflow_single_gym on repflow.gyms((true));

-- Upgrade the first version without renumbering members or altering existing payments.
alter table repflow.gyms add column if not exists currency varchar(3) not null default 'USD' check(currency ~ '^[A-Z]{3}$');
alter table repflow.members
 alter column plan drop not null, alter column expires drop not null,
 add column if not exists monthly_fee numeric(12,2),
 add column if not exists billing_day smallint,
 add column if not exists next_due date;
alter table repflow.changes
 alter column plan drop not null, alter column expires drop not null,
 add column if not exists monthly_fee numeric(12,2);
alter table repflow.payments add column if not exists monthly_due date;
do $$
begin
 if not exists(select 1 from pg_constraint where conname='member_billing_choice' and conrelid='repflow.members'::regclass) then
   alter table repflow.members add constraint member_billing_choice check(
    (plan is not null and expires is not null and monthly_fee is null and billing_day is null and next_due is null)
    or
    (plan is null and expires is null and monthly_fee is not null and monthly_fee>0 and monthly_fee<'Infinity'::numeric
     and billing_day is not null and billing_day between 1 and 31 and next_due is not null and next_due>=joined)
   );
 end if;
end $$;
create unique index if not exists monthly_fee_once on repflow.payments(gym,member,monthly_due)
 where monthly_due is not null;
create index if not exists monthly_pending_dates on repflow.members(gym,next_due)
 where not archived and state='Active' and next_due is not null;

-- A single random key per gym. Reinstalling preserves printed codes.
alter table repflow.gyms add column if not exists attendance_key uuid not null default gen_random_uuid();
-- Separate member access from owner/staff Auth and from public check-in numbers.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
-- Existing Supabase projects may have installed pgcrypto in another schema.
do $block$
declare ns text;
begin
 select n.nspname into strict ns from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='pgcrypto';
 execute format($ddl$
  create or replace function repflow.password_hash(pass text, salt text default null) returns text
  language sql volatile set search_path='' as $func$
    select %1$I.crypt(pass,coalesce(salt,%1$I.gen_salt('bf',10)))
  $func$ $ddl$,ns);
 execute format($ddl$
  create or replace function repflow.random_bytes(n integer) returns bytea
  language sql volatile set search_path='' as $func$ select %I.gen_random_bytes(n) $func$ $ddl$,ns);
end $block$;
create or replace function repflow.new_member_id() returns text language plpgsql volatile set search_path='' as $$
declare seed bytea:=repflow.random_bytes(16); value text:='';
begin
 for idx in 0..15 loop
   value:=value||substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ',1+(get_byte(seed,idx)%32),1);
 end loop;
 return value;
end $$;
alter table repflow.members alter column email drop not null;
create table if not exists repflow.member_access(
 gym bigint not null, member bigint not null, primary key(gym,member),
 foreign key(gym,member) references repflow.members(gym,id) on delete cascade,
 login_id text not null unique default repflow.new_member_id(),
 pass_hash text, attempts integer not null default 0, locked_until timestamptz,
 session_digest bytea unique, expires_at timestamptz,
 read_items text[] not null default '{}'
);
-- Null pass_hash is the starter state. Only the agreed initial password works then.
-- Existing records get an ID once. Re-running the installer preserves passwords.
insert into repflow.member_access(gym,member,read_items)
 select m.gym,m.id,array(select r.item from repflow.reads r join repflow.accounts a on a.uid=r.uid
                         where a.gym=m.gym and a.member=m.id)
 from repflow.members m where not m.archived on conflict(gym,member) do nothing;
create or replace function repflow.member_credentials() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then
   insert into repflow.member_access(gym,member) values(new.gym,new.id);
 elsif new.archived or new.state<>'Active' then
   update repflow.member_access set session_digest=null,expires_at=null where gym=new.gym and member=new.id;
 end if;
 return new;
end $$;
create or replace trigger member_credentials after insert or update of state,archived on repflow.members
 for each row execute function repflow.member_credentials();

-- Deny direct client queries. All access goes through the role-filtered API below.
do $$
declare t text;
begin
 for t in select tablename from pg_tables where schemaname='repflow' loop
   execute format('alter table repflow.%I enable row level security',t);
 end loop;
end $$;
revoke all on all tables in schema repflow from public,anon,authenticated;
revoke all on all sequences in schema repflow from public,anon,authenticated;

-- Validate photos before accepting them. The UI crops uploads to 240 x 240 WebP.
create or replace function repflow.photo_data(v text) returns text language plpgsql immutable as $$
begin
 if v is not null and v<>'' and (length(v)>180000 or v !~ '^data:image/webp;base64,[a-zA-Z0-9+/=]+$') then
   raise exception 'Use a smaller photo in the profile form.';
 end if;
 return v;
end $$;

create or replace function repflow.bonus(g bigint,m bigint,d date,prefix text,n numeric)
returns void language plpgsql set search_path=pg_catalog,repflow,pg_temp as $$
begin
 if n>0 then
   insert into claims(gym,member,date,code,kind,value,expires)
   values(g,m,d,prefix||trim_scale(n)::text,'Percentage',n,d+60);
 end if;
end $$;

-- A consistent, role-filtered projection of the rows used by the original dashboard.
-- Member views expose class totals, never another member's booking, profile or ledger.
create or replace function repflow.snapshot(a repflow.accounts, rights text[], d date)
returns jsonb language plpgsql stable set search_path=pg_catalog,repflow,pg_temp as $$
declare
 g bigint:=a.gym; me bigint:=a.member; boss boolean:=a.role='owner';
 directory boolean:=boss or 'Members'=any(rights);
 reports boolean:=boss or 'Reports'=any(rights);
 billing boolean:=boss or 'Payments'=any(rights);
 lessons boolean:=boss or 'Classes'=any(rights);
 rewards boolean:=boss or 'Rewards'=any(rights);
 result jsonb; k text;
begin
 select jsonb_build_object(
   'version',5, 'gym',
     (case when boss then to_jsonb(x) else to_jsonb(x)-'owner'-'photo' end - 'attendance_key') ||
     case when x."allowQR" and (boss or 'Attendance'=any(rights))
          then jsonb_build_object('attendanceKey',x.attendance_key) else '{}'::jsonb end,
   'role',a.role,'self',me,'staffId',a.staff,'permissions',rights,'today',d,
   'rules',(select to_jsonb(t)-'gym' from rules t where gym=g),
   'plans',(select jsonb_agg(to_jsonb(t)-'gym' order by id) from plans t where gym=g),
   'members',(select jsonb_agg(
     case when directory or id=me then (to_jsonb(t)-'gym'-'email') ||
       case when boss or id=me then coalesce((select jsonb_build_object('loginId',c.login_id,'starter',c.pass_hash is null)
           from member_access c where c.gym=t.gym and c.member=t.id),'{}'::jsonb) else '{}'::jsonb end
     else jsonb_build_object('id',id,'name',name,'plan',plan,'joined',joined,'expires',expires,'state',state,
       'monthly_fee',case when billing or reports then monthly_fee end,'next_due',case when billing then next_due end,
       'code',case when rewards then code end) end order by id desc)
     from members t where gym=g and not archived and (id=me or directory or billing or lessons or rewards or reports or 'Attendance'=any(rights))),
   'staff',(select jsonb_agg(case when boss or id=a.staff then (to_jsonb(t)-'gym')||jsonb_build_object('linked',
         exists(select from accounts y where y.gym=g and y.staff=t.id))
     else jsonb_build_object('id',id,'name',name,'role',role,'active',active,'availability',availability) end order by id)
     from staff t where gym=g and (boss or id=a.staff or (role='Trainer' and (me is not null or lessons)))),
   'visits',(select jsonb_agg((to_jsonb(t)-'gym')||jsonb_build_object('start',to_char(start,'HH24:MI'),'end',to_char("end",'HH24:MI')) order by date desc,start desc,id desc)
     from visits t where gym=g and (member=me or reports or 'Attendance'=any(rights) or rewards)),
   'payments',(select jsonb_agg(to_jsonb(t)-'gym' order by id desc) from payments t where gym=g and (member=me or billing or reports)),
   'expenses',(select jsonb_agg(to_jsonb(t)-'gym' order by id desc) from expenses t where gym=g and (billing or reports)),
   'changes',(select jsonb_agg(to_jsonb(t)-'gym' order by id desc) from changes t where gym=g and (member=me or directory)),
   'requests',(select jsonb_agg(to_jsonb(t)-'gym' order by id desc) from requests t where gym=g and (member=me or directory)),
   'metrics',(select jsonb_agg(to_jsonb(t)-'gym' order by id desc) from metrics t where gym=g and (member=me or directory)),
   'points',(select jsonb_agg(to_jsonb(t)-'gym' order by id desc) from points t where gym=g and (member=me or rewards or reports)),
   'referrals',(select jsonb_agg(to_jsonb(t)-'gym' order by id desc) from referrals t where gym=g and (member=me or rewards or reports)),
   'claims',(select jsonb_agg(to_jsonb(t)-'gym' order by id desc) from claims t where gym=g and (member=me or rewards or reports)),
   'messages',(select jsonb_agg(to_jsonb(t)-'gym' order by id desc) from messages t where gym=g and (boss or (me is not null and (member is null or member=me)))),
   'activity',(select jsonb_agg(to_jsonb(t)-'gym' order by id desc) from
     (select * from activity where gym=g and (boss or member=me) order by id desc limit 60) t),
   'read',case when me is not null then (select to_jsonb(c.read_items) from member_access c where c.gym=g and c.member=me)
                else (select jsonb_agg(item) from reads where uid=a.uid) end,
   'equipment',(select jsonb_agg(to_jsonb(t)-'gym' order by id desc) from equipment t where gym=g and (boss or 'Equipment'=any(rights))),
   'classes',(select jsonb_agg((to_jsonb(c)-'gym')||jsonb_build_object(
     'time',to_char(c.time,'HH24:MI'),
     'booked',(select count(*) from bookings b where b.gym=g and b.class=c.id and b.status<>'Cancelled'),
     'bookings',coalesce((select jsonb_agg(to_jsonb(b)-'gym'-'class' order by member)
       from bookings b where b.gym=g and b.class=c.id and (lessons or b.member=me)),'[]'::jsonb)) order by c.date,c.time)
     from classes c where gym=g and (me is not null or lessons)),
   'coupons',(select jsonb_agg((to_jsonb(c)-'gym')||jsonb_build_object('claimed',
      (select count(*) from claims b where b.gym=g and b.coupon=c.id)) order by id desc)
      from coupons c where gym=g and (me is not null or rewards)),
   'challenges',(select jsonb_agg((to_jsonb(c)-'gym')||jsonb_build_object('participants',coalesce(
      (select jsonb_agg(jsonb_build_object('member',case when rewards or b.member=me then b.member end,
       'progress',progress,'completed',completed,'status',b.status) order by progress desc,b.member)
       from participants b where b.gym=g and b.challenge=c.id),'[]'::jsonb)) order by id desc)
       from challenges c where gym=g and (me is not null or rewards or reports))
 ) into result from gyms x where x.id=g;
 for k in select key from jsonb_each(result) where value='null'::jsonb and key not in ('self','staffId') loop
    result:=jsonb_set(result,array[k],'[]'::jsonb);
 end loop;
 return result;
end $$;

-- Calculate prices in PostgreSQL. A coupon belongs to exactly one member.
create or replace function repflow.fee(m repflow.members,p repflow.plans,d date,v bigint,renew boolean)
returns numeric language plpgsql set search_path=pg_catalog,repflow,pg_temp as $$
declare n numeric; discount_row claims;
begin
 if p.id is null or not p.active then raise exception 'Select an available plan.'; end if;
 n:=p.price*(1-case when renew then p.discount else 0 end/100);
 if v is not null then
   select * into discount_row from claims where gym=m.gym and member=m.id and id=v and used is null and expires>=d;
   if not found then raise exception 'This discount is no longer available.'; end if;
   n:=n-case when discount_row.kind='Fixed' then discount_row.value else n*discount_row.value/100 end;
 end if;
 return greatest(round(n,2),0);
end $$;

-- Keep the original billing day through short months (Jan 31, Feb 28, Mar 31).
create or replace function repflow.billing_date(month_start date, preferred_day int)
returns date language sql immutable strict set search_path='' as $$
 select least(date_trunc('month',month_start::timestamp)::date+preferred_day-1,
              (date_trunc('month',month_start::timestamp)+interval '1 month')::date-1)
$$;

-- Preserve the amount and billing period on each charge. The caller locks the gym row.
create or replace function repflow.accrue(g bigint, through_date date)
returns integer language plpgsql set search_path=pg_catalog,repflow,pg_temp as $$
declare m members; added integer:=0; due_day date;
begin
 for m in select * from members where gym=g and not archived and state='Active' and next_due<=through_date
           order by id for update loop
   due_day:=m.next_due;
   while due_day<=through_date loop
     insert into payments(gym,member,date,label,amount,method,status,monthly_due)
       values(g,m.id,due_day,'Monthly fee · '||to_char(due_day,'Mon YYYY'),m.monthly_fee,'Pending','Pending',due_day)
       on conflict(gym,member,monthly_due) where monthly_due is not null do nothing;
     if found then added:=added+1; end if;
     due_day:=billing_date((date_trunc('month',due_day::timestamp)+interval '1 month')::date,m.billing_day);
   end loop;
   update members set next_due=due_day where gym=g and id=m.id;
 end loop;
 if added>0 then update gyms set revision=revision+1 where id=g; end if;
 return added;
end $$;

-- Optional Supabase Cron entry point. Only the database administrator can run this.
create or replace function repflow.post_monthly_dues()
returns integer language plpgsql set search_path=pg_catalog,repflow,pg_temp as $$
declare x gyms;
begin
 select * into x from gyms for update;
 if not found then return 0; end if;
 return accrue(x.id,(now() at time zone x.timezone)::date);
end $$;

-- A paused account skips paused billing cycles, including on a direct profile edit.
create or replace function repflow.restart_billing()
returns trigger language plpgsql set search_path=pg_catalog,repflow,pg_temp as $$
declare d date;
begin
 if old.state<>'Active' and new.state='Active' and new.plan is null then
   select (now() at time zone timezone)::date into d from gyms where id=new.gym;
   if new.next_due<d then
     new.next_due:=billing_date(d,new.billing_day);
     if new.next_due<d then new.next_due:=billing_date((date_trunc('month',d::timestamp)+interval '1 month')::date,new.billing_day); end if;
   end if;
 end if;
 return new;
end $$;
create or replace trigger resume_monthly before update of state on repflow.members
 for each row execute function repflow.restart_billing();

create or replace function repflow.membership(g bigint,mid bigint,pid bigint,d date,mode text,
 payment_method text,extension int,v bigint,quoted numeric)
returns void language plpgsql set search_path=pg_catalog,repflow,pg_temp as $$
declare m members; p plans; r rules; n numeric; label_text text;
begin
 select * into strict m from members where gym=g and id=mid and not archived;
 if m.plan is null and mode in ('Renew','Extend') then
   raise exception 'Monthly accounts have no plan to extend. Use Assign to switch to a plan.';
 end if;
 if mode in ('Renew','Assign','Joined') then
   select * into p from plans where gym=g and id=pid;
   n:=fee(m,p,d,v,mode='Renew');
   if quoted is not null and (quoted<>n or (mode='Renew')<>coalesce(m.plan=p.id,false)) then
     raise exception 'The plan or price changed. Reject this request and ask for a new one.';
   end if;
   m.plan:=p.id; m.state:='Active';m.monthly_fee:=null;m.billing_day:=null;m.next_due:=null;
   m.expires:=((case when mode='Joined' then m.joined when mode='Renew' then greatest(m.expires,d) else d end)
               +make_interval(months=>p.months))::date;
   insert into payments(gym,member,date,amount,label,method,status)
   values(g,mid,d,n,p.name||case when mode='Renew' then ' renewal' else ' membership' end,payment_method,
     case when payment_method='Pending' and n>0 then 'Pending' else 'Paid' end);
   if v is not null then update claims set used=d where gym=g and id=v and member=mid; end if;
   if mode='Renew' then
     select * into r from rules where gym=g;
     insert into points(gym,member,date,reason,value) values(g,mid,d,'Membership renewal',r.renewal);
     if d-m.joined>=365 or p.months=12 then
       insert into points(gym,member,date,reason,value) values(g,mid,d,'Loyalty bonus',r.bonus);
     end if;
     if (select "notifyRenew" from gyms where id=g) then
       insert into messages(gym,member,date,title,body,type) values(g,mid,d,'Membership renewed',
         'Your '||p.name||' plan is valid through '||m.expires||'.','Membership renewal');
     end if;
   end if;
 elsif mode='Extend' and extension between 1 and 3650 then m.expires:=greatest(m.expires,d)+extension;
 elsif mode='Activate' then m.state:='Active';
 elsif mode='Deactivate' then m.state:='Inactive';
 elsif mode='Cancel' then m.state:='Cancelled';
 else raise exception 'Invalid membership action.'; end if;
 label_text:=case mode when 'Renew' then 'Renewed' when 'Assign' then 'Assigned' when 'Extend' then 'Extended'
   when 'Activate' then 'Activated' when 'Deactivate' then 'Deactivated' when 'Cancel' then 'Cancelled' else 'Joined' end;
 update members set state=m.state,expires=m.expires,plan=m.plan,
   monthly_fee=m.monthly_fee,billing_day=m.billing_day,next_due=m.next_due where gym=g and id=mid;
 insert into changes(gym,member,date,plan,action,expires,monthly_fee)
 values(g,mid,case when mode='Joined' then m.joined else d end,m.plan,label_text,m.expires,m.monthly_fee);
 insert into activity(gym,member,date,time,area,action) values(g,mid,d,to_char(localtime,'HH24:MI'),'Memberships',label_text||' membership');
end $$;

create or replace function repflow.check_in(g bigint,mid bigint,d date,at_time time)
returns void language plpgsql set search_path=pg_catalog,repflow,pg_temp as $$
declare r rules; streak_days int:=0; first_visit boolean;
begin
 if not exists(select from members m join gyms x on x.id=m.gym where m.gym=g and m.id=mid
    and not m.archived and m.state='Active' and d>=m.joined and (m.plan is null or d<=m.expires+x.grace))
    then raise exception 'An active membership is required.'; end if;
 first_visit:=not exists(select from visits where gym=g and member=mid and date=d);
 insert into visits(gym,member,date,start) values(g,mid,d,at_time);
 if first_visit then
   select * into r from rules where gym=g;
   insert into points(gym,member,date,value,reason) values(g,mid,d,r.workout,'Workout attendance');
   while exists(select from visits where gym=g and member=mid and date=d-streak_days) loop
     streak_days:=streak_days+1;
   end loop;
   if streak_days%r.streak=0 then
     insert into points(gym,member,date,value,reason) values(g,mid,d,r."streakBonus",'Workout streak');
   end if;
   if (select count(distinct date) from visits where gym=g and member=mid and date>=date_trunc('month',d)::date)=r.monthly
     then perform bonus(g,mid,d,'WORKOUT',r."attendanceDiscount"); end if;
   update participants b set progress=progress+1 from challenges c
     where b.gym=g and c.gym=g and b.member=mid and b.challenge=c.id and b.status='Joined' and d between c."from" and c.until;
 end if;
end $$;

-- Staff grants are checked here even when a request does not come from the UI.
-- Admin actions (invites, access, gym settings, announcements) have no staff grant.
create or replace function repflow.write_action(a repflow.accounts, rights text[], d date, op text, b jsonb)
returns jsonb language plpgsql set search_path=pg_catalog,repflow,pg_temp as $$
declare
 g bigint:=a.gym; me bigint:=a.member; i bigint:=(b->>'id')::bigint;
 mid bigint:=coalesce(me,(b->>'member')::bigint); pid bigint:=(b->>'plan')::bigint;
 v bigint:=(b->>'claim')::bigint; dt date:=(b->>'date')::date;
 who text:=btrim(b->>'name'); mail text:=lower(btrim(b->>'email')); pic text:=photo_data(b->>'photo');
 state_text text:=b->>'status'; charge text:=coalesce(b->>'fee',b->>'method','Pending');
 n numeric:=(b->>'amount')::numeric; val numeric:=(b->>'value')::numeric;
 pct numeric:=(b->>'discount')::numeric; start_date date:=(b->>'joined')::date;
 rate numeric:=(b->>'monthly_fee')::numeric; first_due date:=coalesce((b->>'first_due')::date,d);
 cap int:=(b->>'capacity')::int; ev text; area_name text; needed text;
 m members; p plans; c classes; h challenges; co coupons; q requests;
 inv uuid; sid bigint; linked_email text; response jsonb:='{}';
begin
 needed:=case
   when op in ('member','plan','membership','review','metric') then 'Members'
   when op in ('payment','collect','refund','expense') then 'Payments'
   when op in ('checkin','checkout') then 'Attendance'
   when op in ('class','cancelClass','booking') then 'Classes'
   when op in ('machine','service') then 'Equipment'
   when op in ('award','referral','reviewReferral','challenge','complete','coupon','useCoupon','newCode') then 'Rewards'
   else 'Owner' end;
 if a.role='staff' and not (needed=any(rights)) then raise exception 'Access denied.'; end if;
 if a.role='member' and op not in ('profile','metric','booking','join','redeem','request') then raise exception 'Access denied.'; end if;
 if op in ('profile','join','redeem','request') and me is null then raise exception 'Member account required.'; end if;
 if a.role='staff' and op in ('member','membership') and charge<>'Pending' and not ('Payments'=any(rights))
   then raise exception 'Choose Pending. Your account cannot record payments.'; end if;
 if mid is not null then
   select * into m from members where gym=g and id=mid and not archived;
   if not found then raise exception 'Member unavailable.'; end if;
 end if;
 if (op='member' and i is null and b->>'billing'='monthly') or (op='membership' and b->>'mode'='Monthly') then
   if rate is null or not (rate>0 and rate<=9999999999.99 and rate=round(rate,2)) then
     raise exception 'Enter a positive monthly fee with up to two decimal places.';
   end if;
   if charge not in ('Pending','Cash','Online') then raise exception 'Invalid payment method.'; end if;
   if first_due<d or first_due>date '9999-12-31' or (first_due>d and charge<>'Pending') then
     raise exception 'Choose today or a future first billing date. Future fees must be pending.';
   end if;
 end if;
 if op in ('payment','expense','metric') and dt>d then raise exception 'Choose a date up to today.'; end if;
 case op
 when 'rotateAttendance' then
   if a.role<>'owner' then raise exception 'Access denied.'; end if;
   update gyms set attendance_key=gen_random_uuid() where id=g and "allowQR";
   if not found then raise exception 'QR check-in is disabled.'; end if;
   ev:='Replaced gym QR code'; needed:='Attendance';
 when 'reissueMember' then
   if a.role<>'owner' or mid is null then raise exception 'Access denied.'; end if;
   update member_access set login_id=new_member_id(),pass_hash=null,session_digest=null,expires_at=null,
      attempts=0,locked_until=null where gym=g and member=mid;
   if not found then raise exception 'Member unavailable.'; end if;
   ev:='Member sign-in reissued'; needed:='Members';
 when 'invite','disconnect' then
   if mid is not null then raise exception 'Members sign in with a member ID.'; end if;
   sid:=(b->>'staff')::bigint;
   if num_nonnulls(mid,sid)<>1 then raise exception 'Choose one account.'; end if;
   select email into linked_email from staff where gym=g and id=sid and active;
   delete from invites where gym=g and (member=mid or staff=sid);
   if op='disconnect' then
     delete from accounts where gym=g and (member=mid or staff=sid);
   else
     if linked_email is null or exists(select from accounts where gym=g and (member=mid or staff=sid))
       then raise exception 'This profile is inactive or already linked.'; end if;
     insert into invites(gym,member,staff,email) values(g,mid,sid,linked_email) returning token into inv;
     response:=jsonb_build_object('invite',inv);
   end if;
 when 'settings' then
   case b->>'section'
   when 'gym' then update gyms set name=who,phone=b->>'phone',address=b->>'address',logo=coalesce(photo_data(b->>'logo'),logo) where id=g;
   when 'account' then update gyms set owner=b->>'owner',email=mail,photo=coalesce(pic,photo) where id=g;
   when 'membership' then update gyms set days=(b->>'days')::int where id=g;
   when 'attendance' then update gyms set grace=(b->>'grace')::int,"allowQR"=(b->>'allowQR')::boolean where id=g;
   when 'notifications' then update gyms set "notifyExpiry"=(b->>'notifyExpiry')::boolean,"notifyPay"=(b->>'notifyPay')::boolean,
     "notifyRenew"=(b->>'notifyRenew')::boolean,"notifyChallenge"=(b->>'notifyChallenge')::boolean where id=g;
   else raise exception 'Unknown setting.'; end case;
 when 'rules' then
   update rules set referral=(b->>'referral')::int,renewal=(b->>'renewal')::int,bonus=(b->>'bonus')::int,
     weekly=(b->>'weekly')::int,monthly=(b->>'monthly')::int,streak=(b->>'streak')::int,workout=(b->>'workout')::int,
     "streakBonus"=(b->>'streakBonus')::int,"attendanceDiscount"=(b->>'attendanceDiscount')::numeric,
     redemption=(b->>'redemption')::int,"refDiscount"=(b->>'refDiscount')::numeric where gym=g;
 when 'staff' then
   if i is null then
     insert into staff(gym,name,email,phone,role,availability,photo,active,access,events)
     values(g,who,mail,b->>'phone',b->>'role',b->>'availability',pic,(b->>'active')::boolean,array(select jsonb_array_elements_text(b->'access')),
       jsonb_build_array(jsonb_build_object('date',d,'note','Staff account created')));
   else
     delete from invites where gym=g and staff=i and (email<>mail or not (b->>'active')::boolean);
     if exists(select from accounts x join staff y on y.gym=x.gym and y.id=x.staff where x.gym=g and x.staff=i and y.email<>mail)
       then raise exception 'Disconnect the staff login before changing its email.'; end if;
     update staff set name=who,email=mail,phone=b->>'phone',role=b->>'role',availability=b->>'availability',photo=coalesce(pic,photo),
       active=(b->>'active')::boolean,access=array(select jsonb_array_elements_text(b->'access')),
       events=jsonb_build_array(jsonb_build_object('date',d,'note','Staff account updated'))||events where gym=g and id=i;
     if not found then raise exception 'Staff account unavailable.'; end if;
   end if;
 when 'plan' then
   if i is null then
     insert into plans(gym,name,months,price,discount,description,active)
      values(g,who,(b->>'months')::int,(b->>'price')::numeric,pct,b->>'description',(b->>'active')::boolean);
   else
     select * into strict p from plans where gym=g and id=i;
     update plans set name=who,months=(b->>'months')::int,price=(b->>'price')::numeric,discount=pct,
       description=b->>'description',active=(b->>'active')::boolean where gym=g and id=i;
     update challenges set criteria=who where gym=g and criteria=p.name;
     update coupons set eligibility=who where gym=g and eligibility=p.name;
   end if;
 when 'member' then
   if i is null then
     if start_date>d then raise exception 'Start date cannot be in the future.'; end if;
     if coalesce(b->>'ref','')<>'' then
       insert into referrals(gym,member,friend,date)
       select g,id,who,d from members where gym=g and code=upper(b->>'ref') and not archived;
       if not found then raise exception 'Referral code not found.'; end if;
     end if;
     if b->>'billing'='monthly' then
       if pid is not null then raise exception 'Choose a fee or a plan, not both.'; end if;
       insert into members(gym,name,phone,goal,joined,photo,monthly_fee,billing_day,next_due)
       values(g,who,b->>'phone',b->>'goal',start_date,pic,rate,extract(day from first_due),first_due) returning id into mid;
       perform accrue(g,d);
       if charge<>'Pending' then
         update payments set status='Paid',method=charge where gym=g and member=mid and monthly_due=d;
       end if;
       insert into changes(gym,member,date,action,monthly_fee) values(g,mid,start_date,'Joined',rate);
       ev:='Joined on monthly billing';
     else
       if coalesce(b->>'billing','plan')<>'plan' or pid is null or rate is not null
         then raise exception 'Choose a plan or select a custom monthly fee.'; end if;
       insert into members(gym,plan,name,phone,goal,joined,expires,photo)
        values(g,pid,who,b->>'phone',b->>'goal',start_date,start_date,pic) returning id into mid;
       perform membership(g,mid,pid,d,'Joined',charge,0,null,null);
     end if;
     response:=jsonb_build_object('addedMember',mid);
   else
     mid:=i;
     select * into strict m from members where gym=g and id=i and not archived;
     if rate is not null and rate is distinct from m.monthly_fee then
       if m.plan is not null or not (rate>0 and rate<=9999999999.99 and rate=round(rate,2)) then
         raise exception 'Enter a positive monthly rate for a monthly account.';
       end if;
       update members set monthly_fee=rate where gym=g and id=mid;
       insert into changes(gym,member,date,action,monthly_fee) values(g,mid,d,'Rate changed',rate);
     end if;
     update members set name=who,phone=b->>'phone',goal=b->>'goal',photo=coalesce(pic,photo),state=b->>'state'
       where gym=g and id=i and not archived;
     if not found then raise exception 'Member unavailable.'; end if;
     ev:='Updated profile';
   end if;
 when 'profile' then
   update members set name=who,phone=b->>'phone',goal=b->>'goal',photo=coalesce(pic,photo) where gym=g and id=me;
   ev:='Updated profile'; needed:='Members';
 when 'archive' then
   delete from accounts where gym=g and member=mid;
   delete from invites where gym=g and member=mid;
   delete from bookings where gym=g and member=mid;
   delete from participants where gym=g and member=mid;
   update requests set status='Rejected' where gym=g and member=mid and status='Pending';
   update members set archived=true,state='Cancelled' where gym=g and id=mid;
   if not found then raise exception 'Member unavailable.'; end if;
 when 'metric' then
   insert into metrics(gym,member,date,weight,squat,note) values(g,mid,dt,(b->>'weight')::numeric,(b->>'squat')::numeric,b->>'note');
   ev:='Logged fitness progress'; needed:='Fitness';
 when 'membership' then
   if b->>'mode'='Joined' then raise exception 'Invalid action.'; end if;
   if b->>'mode'='Monthly' then
     if m.id is null then raise exception 'Select a member.'; end if;
     if m.plan is null then
       if charge<>'Pending' or b ? 'first_due' then raise exception 'Use Payments to collect a monthly fee.'; end if;
       update members set monthly_fee=rate where gym=g and id=mid;
       ev:='Rate changed';
     else
       if exists(select from requests where gym=g and member=mid and status='Pending') then
         raise exception 'Review the open plan request first.';
       end if;
       if exists(select from payments where gym=g and member=mid and monthly_due=first_due)
         then raise exception 'A charge already exists for that date. Choose another first due date.'; end if;
       update members set plan=null,expires=null,monthly_fee=rate,billing_day=extract(day from first_due),
         next_due=first_due,state='Active' where gym=g and id=mid;
       perform accrue(g,d);
       if charge<>'Pending' then update payments set status='Paid',method=charge where gym=g and member=mid and monthly_due=d; end if;
       ev:='Switched to monthly billing';
     end if;
     insert into changes(gym,member,date,action,monthly_fee) values(g,mid,d,ev,rate);
   else
     perform membership(g,mid,pid,d,b->>'mode',charge,(b->>'extension')::int,null,null);
   end if;
 when 'request' then
   if m.plan is null then raise exception 'Contact your gym to switch from a monthly fee to a plan.'; end if;
   select * into p from plans where gym=g and id=pid;
   n:=fee(m,p,d,v,coalesce(pid=m.plan,false));
   insert into requests(gym,member,plan,date,mode,amount,claim) values(g,me,pid,d,case when pid=m.plan then 'Renew' else 'Assign' end,n,v);
   ev:='Requested '||p.name; needed:='Memberships';
 when 'review' then
   select * into strict q from requests where gym=g and id=i and status='Pending';
   mid:=q.member;
   if state_text='Approved' then
     perform membership(g,mid,q.plan,d,q.mode,'Pending',0,q.claim,q.amount);
   elsif state_text is distinct from 'Rejected' then raise exception 'Select Approved or Rejected.'; end if;
   update requests set status=state_text where gym=g and id=i;
   insert into messages(gym,member,title,body,type,date) values(g,mid,'Membership request', 'Your request was '||lower(state_text)||'.','Membership renewal',d);
 when 'checkin' then
   perform check_in(g,mid,d,(b->>'time')::time); ev:='Checked in';
 when 'checkout' then
   update visits set "end"=(b->>'time')::time where gym=g and id=i and "end" is null returning member into mid;
   if not found or b->>'time' is null then raise exception 'Check-out unavailable.'; end if;
   ev:='Checked out';
 when 'payment' then
   if n<=0 or state_text not in ('Paid','Pending') or charge not in ('Cash','Online') then raise exception 'Invalid payment.'; end if;
   if i is null then
     insert into payments(gym,member,date,label,amount,method,status) values(g,mid,dt,b->>'label',n,charge,state_text);
   else
     update payments set member=mid,date=dt,label=b->>'label',amount=n,method=charge,status=state_text where gym=g and id=i and status<>'Refunded' and monthly_due is null;
     if not found then raise exception 'This payment cannot be corrected.'; end if;
   end if;
   ev:='Payment recorded';
 when 'collect' then
   if charge not in ('Cash','Online') then raise exception 'Select how payment was received.'; end if;
   update payments set status='Paid',method=charge,date=d where gym=g and id=i and status='Pending' returning member into mid;
   if not found then raise exception 'No pending payment found.'; end if;
   ev:='Payment collected';
 when 'refund' then
   update payments set status='Refunded' where gym=g and id=i and status='Paid' returning member into mid;
   if not found then raise exception 'No paid transaction found.'; end if;
   ev:='Refund recorded';
 when 'expense' then
   if i is null then
     insert into expenses(gym,name,category,date,amount,recurring) values(g,who,b->>'category',dt,n,b->>'recurring');
   else
     update expenses set name=who,category=b->>'category',date=dt,amount=n,recurring=b->>'recurring' where gym=g and id=i;
     if not found then raise exception 'Expense unavailable.'; end if;
   end if;
 when 'machine' then
   if i is null then insert into equipment(gym,name,condition,date) values(g,who,b->>'condition',dt);
   else update equipment set name=who,condition=b->>'condition',date=dt where gym=g and id=i;
     if not found then raise exception 'Equipment unavailable.'; end if;
   end if;
 when 'service' then
   if (b->>'completed')::date>d or dt<d then raise exception 'Check the service dates.'; end if;
   update equipment set condition=b->>'condition',date=dt,
     history=jsonb_build_array(jsonb_build_object('date',(b->>'completed')::date,'note',b->>'note'))||history where gym=g and id=i;
   if not found then raise exception 'Equipment unavailable.'; end if;
 when 'class' then
   sid:=(b->>'trainer')::bigint;
   if dt<d or not exists(select from staff where gym=g and id=sid and role='Trainer' and active)
     then raise exception 'Choose a current date and active trainer.'; end if;
   if i is null then
     insert into classes(gym,trainer,title,room,picture,date,time,duration,capacity)
       values(g,sid,b->>'title',b->>'room',(b->>'picture')::int,dt,(b->>'time')::time,(b->>'duration')::int,cap);
   else
     if cap<(select count(*) from bookings where gym=g and class=i and status<>'Cancelled') then raise exception 'Too many existing bookings.'; end if;
     update classes set trainer=sid,title=b->>'title',room=b->>'room',picture=(b->>'picture')::int,date=dt,
       time=(b->>'time')::time,duration=(b->>'duration')::int,capacity=cap where gym=g and id=i and not cancelled;
     if not found then raise exception 'Class unavailable.'; end if;
   end if;
 when 'cancelClass' then
   update classes set cancelled=true where gym=g and id=i and not cancelled;
   if not found then raise exception 'Class unavailable.'; end if;
   update bookings set status='Cancelled' where gym=g and class=i;
 when 'booking' then
   select * into c from classes where gym=g and id=i and not cancelled;
   if not found then raise exception 'Class unavailable.'; end if;
   if state_text='Cancelled' then
     update bookings set status='Cancelled' where gym=g and class=i and member=mid and status<>'Cancelled';
     if not found then raise exception 'Booking unavailable.'; end if;
   else
     if me is not null and state_text is distinct from 'Pending' then raise exception 'Only staff can approve a booking.'; end if;
     if m.state<>'Active' or (m.plan is not null and m.expires<d) or c.date<d or (c.date=d and c.time<localtime)
       then raise exception 'An active membership and upcoming class are required.'; end if;
     if me is not null and exists(select from bookings where gym=g and class=i and member=mid and status<>'Cancelled')
       then raise exception 'Already booked.'; end if;
     if c.capacity<=(select count(*) from bookings where gym=g and class=i and status<>'Cancelled' and member<>mid)
       then raise exception 'This class is full.'; end if;
     insert into bookings(gym,class,member,status) values(g,i,mid,state_text)
       on conflict(gym,class,member) do update set status=excluded.status;
   end if;
   ev:=c.title||' · '||lower(state_text);
 when 'message' then
   insert into messages(gym,member,title,body,type,date) values(g,mid,b->>'title',b->>'body',b->>'type',d);
 when 'award' then
   if val<=0 then raise exception 'Enter positive points.'; end if;
   insert into points(gym,member,value,reason,date) values(g,mid,val,b->>'reason',d);
   ev:='Earned '||val||' points';
 when 'newCode' then
   update members set code=default where gym=g and id=mid;
   if not found then raise exception 'Member unavailable.'; end if;
 when 'referral' then
   insert into referrals(gym,member,date,friend) values(g,mid,d,b->>'friend');
 when 'reviewReferral' then
   if state_text='Rejected' then val:=0; pct:=0;
   elsif state_text is distinct from 'Approved' then raise exception 'Invalid review.'; end if;
   update referrals set status=state_text,points=val where gym=g and id=i and status='Pending' returning member into mid;
   if not found then raise exception 'Referral already reviewed.'; end if;
   if val>0 then insert into points(gym,member,date,reason,value) values(g,mid,d,'Referral approved',val); end if;
   perform bonus(g,mid,d,'REFER',pct);
   ev:='Referral '||lower(state_text);
 when 'challenge' then
   if i is null then
     insert into challenges(gym,name,"from",until,target,reward,discount,criteria)
       values(g,who,(b->>'from')::date,(b->>'until')::date,(b->>'target')::int,(b->>'reward')::numeric,pct,b->>'criteria');
   else
     update challenges set name=who,"from"=(b->>'from')::date,until=(b->>'until')::date,target=(b->>'target')::int,
       reward=(b->>'reward')::numeric,discount=pct,criteria=b->>'criteria' where gym=g and id=i;
     if not found then raise exception 'Challenge unavailable.'; end if;
   end if;
   if (b->>'announce')::boolean and (select "notifyChallenge" from gyms where id=g) then
     insert into messages(gym,title,body,type,date) values(g,who,'Complete '||(b->>'target')||' workout days by '||(b->>'until')||' for '||(b->>'reward')||' points.','Challenge',d);
   end if;
 when 'join' then
   select * into h from challenges where gym=g and id=i and d between "from" and until;
   if not found or m.state<>'Active' or (m.plan is not null and m.expires<d) or
     (h.criteria<>'All active members' and h.criteria is distinct from (select name from plans where gym=g and id=m.plan))
     then raise exception 'This challenge is unavailable for your membership.'; end if;
   insert into participants(gym,challenge,member) values(g,i,mid);
   ev:='Joined '||h.name; needed:='Challenges';
 when 'complete' then
   select * into strict h from challenges where gym=g and id=i;
   update participants set status='Completed',completed=d where gym=g and challenge=i and member=mid and status='Joined' and progress>=h.target;
   if not found then raise exception 'No qualifying completion to approve.'; end if;
   insert into points(gym,member,date,value,reason) values(g,mid,d,h.reward,'Challenge completed');
   perform bonus(g,mid,d,'CHAMP',h.discount); ev:='Completed '||h.name;
 when 'coupon' then
   if i is null then
     insert into coupons(gym,code,kind,value,cost,"limit",eligibility,expires)
       values(g,upper(b->>'code'),b->>'kind',val,(b->>'cost')::numeric,(b->>'limit')::int,b->>'eligibility',(b->>'expires')::date);
   else
     update coupons set code=upper(b->>'code'),kind=b->>'kind',value=val,cost=(b->>'cost')::numeric,
       "limit"=(b->>'limit')::int,eligibility=b->>'eligibility',expires=(b->>'expires')::date where gym=g and id=i;
     if not found then raise exception 'Coupon unavailable.'; end if;
   end if;
 when 'redeem' then
   select * into co from coupons where gym=g and id=i and expires>=d;
   if not found or (co.eligibility<>'All members' and (m.state<>'Active' or (m.plan is not null and m.expires<d) or
     (co.eligibility<>'Active members' and co.eligibility is distinct from (select name from plans where gym=g and id=m.plan))))
     then raise exception 'This coupon is unavailable for your membership.'; end if;
   if co."limit"<=(select count(*) from claims where gym=g and coupon=i) then raise exception 'Redemption limit reached.'; end if;
   n:=case when co.cost>0 then greatest(co.cost,(select redemption from rules where gym=g)) else 0 end;
   if n>(select coalesce(sum(value),0) from points where gym=g and member=me) then raise exception 'Insufficient points.'; end if;
   insert into claims(gym,member,coupon,code,kind,value,cost,date,expires) values(g,me,i,co.code,co.kind,co.value,n,d,co.expires);
   if n>0 then insert into points(gym,member,date,reason,value) values(g,me,d,'Redeemed '||co.code,-n); end if;
   ev:='Redeemed '||co.code; needed:='Rewards';
 when 'useCoupon' then
   update claims set used=d where gym=g and id=i and used is null and expires>=d;
   if not found then raise exception 'Coupon unavailable.'; end if;
 else raise exception 'Unknown action.';
 end case;
 if ev is not null then
   insert into activity(gym,member,date,time,action,area) values(g,mid,d,to_char(localtime,'HH24:MI'),ev,needed);
 end if;
 return response;
end $$;

-- The owner and staff entry point. The session determines the gym and identity.
-- A row lock and revision check serialize writes and prevent stale form overwrites.
create or replace function repflow.run(op text,b jsonb,expected bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); mail text; a repflow.accounts; iv repflow.invites;
 g bigint; d date; rev bigint; zone text; rights text[]:='{}'; extra jsonb:='{}';
begin
 if u is null then raise exception 'Sign in first.'; end if;
 if op is null or jsonb_typeof(b) is distinct from 'object' or octet_length(b::text)>400000 then raise exception 'Invalid request.'; end if;
 select lower(email) into mail from auth.users where id=u and email_confirmed_at is not null;
 if mail is null then raise exception 'Confirm your email before signing in.'; end if;
 select gym into g from repflow.accounts where uid=u;
 if not found then
   if op='load' then return jsonb_build_object('role','new','version',5,'canSetup',
       exists(select from repflow.installation where owner_uid=u) and not exists(select from repflow.gyms)); end if;
   if op='createGym' then
     perform 1 from repflow.installation where owner_uid=u for update;
     if not found or exists(select from repflow.gyms) then
       raise exception 'Only the configured owner can initialize this gym, once.';
     end if;
     zone:=coalesce(b->>'timezone','UTC');
     if not exists(select from pg_timezone_names where name=zone) then raise exception 'Invalid gym time zone.'; end if;
     insert into repflow.gyms(name,owner,email,timezone,currency)
     values(btrim(b->>'name'),btrim(b->>'owner'),mail,zone,upper(coalesce(b->>'currency','USD'))) returning id into g;
     insert into repflow.accounts(uid,gym,role) values(u,g,'owner');
     insert into repflow.rules(gym) values(g);
   elsif op='accept' then
     select gym into g from repflow.invites where staff is not null and token=(b->>'token')::uuid and email=mail;
     perform 1 from repflow.gyms where id=g for update;
     delete from repflow.invites where staff is not null and gym=g and token=(b->>'token')::uuid and expires>now() and email=mail returning * into iv;
     if not found then raise exception 'Check your invite code, email address and expiry.'; end if;
     insert into repflow.accounts(uid,gym,role,member,staff)
       values(u,g,'staff',null,iv.staff);
     update repflow.gyms set revision=revision+1 where id=g;
   else raise exception 'Account access changed. Sign in again.'; end if;
   op:='load';
 end if;
 -- The same lock protects scheduled billing and app-initiated changes.
 select revision,timezone into rev,zone from repflow.gyms where id=g for update;
 select * into a from repflow.accounts where uid=u and gym=g;
 if not found then raise exception 'Account access changed. Sign in again.'; end if;
 if a.role='member' then raise exception 'This member account has moved. Sign out and use your Member ID.'; end if;
 if a.role='staff' then
   select access into rights from repflow.staff where gym=g and id=a.staff and active;
   if not found then raise exception 'Staff access is disabled.'; end if;
 end if;
 perform set_config('TimeZone',zone,true);
 d:=current_date;
 -- Post any missed cycles before changing a rate or loading records.
 if repflow.accrue(g,d)>0 and op='poll' then rev:=rev+1; end if;
 if op='poll' and rev=expected then return jsonb_build_object('unchanged',true,'today',d); end if;
 if op='read' then
   insert into repflow.reads(uid,item) select u,x from jsonb_array_elements_text(b->'items') x
    where x ~ '^(owner|member)[a-zA-Z0-9_-]+$' limit 5000 on conflict do nothing;
 elsif op not in ('load','poll') then
   if rev is distinct from expected then raise exception 'Records changed. Review the latest data and try again.'; end if;
   extra:=repflow.write_action(a,rights,d,op,b);
   perform repflow.accrue(g,d);
   update repflow.gyms set revision=revision+1 where id=g;
 end if;
 return repflow.snapshot(a,rights,d)||extra;
end $$;

-- A member can only operate on the record identified by a valid session.
-- The owner/staff API remains authenticated by Supabase Auth.
create or replace function repflow.member_portal(op text,b jsonb,expected bigint,ticket text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 k repflow.member_access; a repflow.accounts; g bigint; rev bigint; zone text; d date;
 visit_time time; event_name text; scan_result text;
 handle text; digest bytea; secret text; pass text; replacement text; valid boolean;
 invalid_login constant jsonb:='{"code":"MEMBER_LOGIN","message":"Check your member ID and password or ask the gym for help."}';
 expired constant jsonb:='{"code":"MEMBER_SESSION","message":"Your session has ended. Sign in again."}';
begin
 if op is null or jsonb_typeof(b) is distinct from 'object' or octet_length(b::text)>400000 then raise exception 'Invalid request.'; end if;
 if op='login' then
   handle:=upper(regexp_replace(b->>'memberId','[-[:space:]]','','g'));
   if handle is null or length(handle)<>16 then return invalid_login; end if;
   select gym into g from repflow.member_access where login_id=handle;
   if g is null then return invalid_login; end if;
 else
   if ticket is null or ticket !~ '^[0-9a-f]{64}$' then return expired; end if;
   digest:=sha256(convert_to(ticket,'UTF8'));
   select gym into g from repflow.member_access where session_digest=digest;
   if g is null then return expired; end if;
 end if;
 -- Lock in the same order as updates by the owner. Recheck credentials under lock.
 select revision,timezone into rev,zone from repflow.gyms where id=g for update;
 select c.* into k from repflow.member_access c join repflow.members m on m.gym=c.gym and m.id=c.member
 where c.gym=g and m.state='Active' and not m.archived and
  ((op='login' and c.login_id=handle) or (op<>'login' and c.session_digest=digest and c.expires_at>clock_timestamp()))
 for update of c;
 if not found then return case when op='login' then invalid_login else expired end; end if;
 if op<>'login' and b ? '_context' and b->>'_context' is distinct from k.member::text then
   return '{"code":"MEMBER_CHANGED","message":"The signed-in member changed. Reload this page."}';
 end if;
 if op='logout' then
   update repflow.member_access set session_digest=null,expires_at=null where gym=g and member=k.member;
   return '{"signedOut":true}';
 end if;
 if op in ('login','password') then
   if k.locked_until>clock_timestamp() then
     return '{"code":"MEMBER_LIMIT","message":"Too many attempts. Wait 15 minutes before trying again."}';
   end if;
   pass:=case when op='login' then b->>'password' else b->>'old' end;
   valid:=case when pass is null or octet_length(pass)>72 then false
         when k.pass_hash is null then pass='0000'
         else repflow.password_hash(pass,k.pass_hash)=k.pass_hash end;
   if valid is not true then
     update repflow.member_access set attempts=case when attempts>=4 then 0 else attempts+1 end,
       locked_until=case when attempts>=4 then clock_timestamp()+interval '15 minutes' end
       where gym=g and member=k.member;
     if k.attempts>=4 then return '{"code":"MEMBER_LIMIT","message":"Too many attempts. Wait 15 minutes before trying again."}'; end if;
     if op='password' then return '{"code":"MEMBER_LOGIN","message":"Current password is incorrect."}'; end if;
     return invalid_login;
   end if;
   if op='password' then
     replacement:=b->>'next';
     if replacement is null or char_length(btrim(replacement))<8 or octet_length(replacement)>72 or replacement=pass
        or replacement ~ '^0+$' then
       raise exception 'Choose a different password of at least 8 characters and at most 72 bytes.';
     end if;
     k.pass_hash:=repflow.password_hash(replacement);
     update repflow.gyms set revision=revision+1 where id=g;
   end if;
   secret:=encode(repflow.random_bytes(32),'hex');
   update repflow.member_access set attempts=0,locked_until=null,pass_hash=k.pass_hash,
    session_digest=sha256(convert_to(secret,'UTF8')),expires_at=clock_timestamp()+interval '12 hours'
    where gym=g and member=k.member;
   op:='load';
 end if;
 a.gym:=g; a.member:=k.member; a.role:='member';
 perform set_config('TimeZone',zone,true);
 d:=current_date;
 if repflow.accrue(g,d)>0 then rev:=rev+1; end if;
 if op='poll' and rev=expected then return jsonb_build_object('unchanged',true,'today',d); end if;
 -- The gym and member rows are locked above. Read the current database time in the
 -- gym's time zone. A scan never accepts a member, day or time supplied by the phone.
 -- Independent arrivals can share a revision because no fetched record is overwritten.
 if op in ('qrCheckin','selfCheckout') then
   visit_time:=date_trunc('minute',localtimestamp)::time;
   if op='qrCheckin' then
     if not exists(select from repflow.gyms where id=g and "allowQR") then
       raise exception 'QR check-in is disabled. Ask the front desk for help.';
     end if;
     if not exists(select from repflow.gyms where id=g and attendance_key::text=b->>'code') then
       raise exception 'This QR code is invalid or has been replaced. Scan the current gym code.';
     end if;
     if exists(select from repflow.visits where gym=g and member=k.member and date=d) then
       return repflow.snapshot(a,'{}',d)||jsonb_build_object('attendanceStatus','already');
     end if;
     perform repflow.check_in(g,k.member,d,visit_time);
     event_name:='QR check-in'; scan_result:='recorded';
   else
     update repflow.visits set "end"=visit_time
       where gym=g and member=k.member and date=d and id::text=b->>'visit'
         and "end" is null and start<=visit_time;
     if not found then raise exception 'No matching open visit for today. Refresh or ask the front desk.'; end if;
     event_name:='Member check-out'; scan_result:='checkedOut';
   end if;
   insert into repflow.activity(gym,member,date,time,action,area)
     values(g,k.member,d,to_char(visit_time,'HH24:MI'),event_name,'Attendance');
   update repflow.gyms set revision=revision+1 where id=g;
   return repflow.snapshot(a,'{}',d)||jsonb_build_object('attendanceStatus',scan_result);
 elsif op='read' then
   update repflow.member_access set read_items=array(
     select distinct item from (
       select unnest(k.read_items) item union all
       select x from jsonb_array_elements_text(b->'items') x where x ~ '^member[a-zA-Z0-9_-]{1,90}$'
     ) seen limit 5000) where gym=g and member=k.member;
 elsif op not in ('load','poll') then
   if op not in ('profile','metric','booking','join','redeem','request') then raise exception 'Access denied.'; end if;
   if rev is distinct from expected then raise exception 'Records changed. Review the latest data and try again.'; end if;
   perform repflow.write_action(a,'{}',d,op,b);
   update repflow.gyms set revision=revision+1 where id=g;
 end if;
 return repflow.snapshot(a,'{}',d) || case when secret is null then '{}'::jsonb else jsonb_build_object('sessionToken',secret) end;
end $$;

create or replace function public.repflow_member_api(action text,payload jsonb default '{}'::jsonb,
 expected_revision bigint default null,session_token text default null)
returns jsonb language sql volatile security invoker set search_path='' as $$
 select repflow.member_portal(action,payload,expected_revision,session_token)
$$;
revoke all on function public.repflow_member_api(text,jsonb,bigint,text) from public,anon,authenticated;

create or replace function public.repflow_api(action text,payload jsonb default '{}'::jsonb,expected_revision bigint default null)
returns jsonb language sql volatile security invoker set search_path='' as $$
 select repflow.run(action,payload,expected_revision)
$$;
revoke all on all functions in schema repflow from public,anon,authenticated;
revoke all on function public.repflow_api(text,jsonb,bigint) from public,anon,authenticated;
grant usage on schema repflow to authenticated,anon;
grant execute on function repflow.member_portal(text,jsonb,bigint,text) to anon;
grant execute on function public.repflow_member_api(text,jsonb,bigint,text) to anon;
grant execute on function repflow.run(text,jsonb,bigint) to authenticated;
grant execute on function public.repflow_api(text,jsonb,bigint) to authenticated;
-- Install an hourly job only when Supabase Cron has already been enabled.
-- The authenticated app also catches up on load, including missed months.
do $$
begin
 if exists(select from pg_extension where extname='pg_cron') then
   perform cron.schedule('repflow-monthly-dues','0 * * * *','select repflow.post_monthly_dues()');
 end if;
end $$;
notify pgrst,'reload schema';
commit;

-- A successful run returns 27 tables, 27 RLS-enabled tables, true, false.
select 5 as repflow_version, (select owner_email from repflow.installation) as gym_owner,
       exists(select from pg_catalog.pg_extension where extname='pg_cron') as cron_enabled,
       count(*) as repflow_tables,
       count(*) filter(where rowsecurity) as rls_enabled,
       has_function_privilege('authenticated','public.repflow_api(text,jsonb,bigint)','EXECUTE') as signed_in_access,
       has_function_privilege('anon','public.repflow_api(text,jsonb,bigint)','EXECUTE') as anonymous_access
from pg_catalog.pg_tables where schemaname='repflow';
