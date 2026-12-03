-- Refunds sent from the dashboard's flyer support page (/dashboard/flyers).
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to run twice.
--
-- refunded_at is set once, just before Paystack is asked to send the money
-- back, so two clicks (or two browser tabs) can never refund a payment twice.
alter table public.payments add column if not exists refunded_at timestamptz;

-- Finding a group's payments: purpose is {"groupId": "...", ...} on flyer payments.
create index if not exists payments_flyer_group_idx on public.payments ((purpose->>'groupId')) where product = 'flyer';
