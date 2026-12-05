-- The manager's weekly report (QUOTE_WEEKLY_REPORT): the Monday it was last
-- sent, claimed before sending so a restart or a second server never sends
-- it twice. Owners who switch off the morning summary don't get it either.
alter table public.quote_businesses add column if not exists weekly_report_sent_on date;
