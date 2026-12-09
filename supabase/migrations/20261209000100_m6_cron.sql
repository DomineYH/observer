-- pg_cron only (#251 §1, #260 §2): daily, clear unnamed anonymous users and job history older than 7 days.
-- Kept apart from the base file because PGlite has no pg_cron; the function it calls is in the base file and tested there.
create extension if not exists pg_cron with schema pg_catalog;

select cron.schedule(
  'purge-unnamed-users',
  '17 3 * * *',
  $$select public.purge_unnamed_users(); delete from cron.job_run_details where end_time < now() - interval '7 days'$$
);
