-- Preserve historical graphic-only jobs; new jobs may select licensed media first.
begin;
alter table public.std_news_longform_jobs drop constraint std_news_longform_jobs_settings_check;
alter table public.std_news_longform_jobs add constraint std_news_longform_jobs_settings_check
check(coalesce(settings->>'contract'='news_longform/v1'
 and settings#>>'{output_format,aspect_ratio}'='16:9'
 and settings#>>'{output_format,mode}'='longform'
 and settings->>'visual_mode' in ('graphics','media_first')
 and settings->>'publish'='save_only',false));
commit;
notify pgrst,'reload schema';
