-- Removes a test business with everything in it, and the sign-ins that belong to no other one:
--   psql -v store=sunny-day-party-rentals -f demo/remove.sql
-- For the database on this computer only. Relay itself deletes no business whose bookings hold
-- money that was paid, and a test business is full of them.
\set ON_ERROR_STOP on
begin;
create temp table gone on commit drop as select id, slug from spaces where slug = :'store';
create temp table team on commit drop as select who from roles where space in (select id from gone);
delete from jobs where space in (select id from gone);
delete from sessions where space in (select id from gone);
delete from tickets where space in (select id from gone);
delete from roles where space in (select id from gone);
delete from audit where space in (select id from gone);
delete from spaces where id in (select id from gone);
delete from team where who in (select who from roles);
delete from sessions where who in (select who from team);
delete from staff where id in (select who from team);
select case when count(*) > 0 then 'Removed ' || max(slug) else 'There is no store at that address.' end as result from gone;
commit;
