-- Additive migration. Run after schema synchronization, before serving this revision.
BEGIN;
SET LOCAL lock_timeout = '8s';
SELECT pg_advisory_xact_lock(hashtextextended('mahadev:upgrade',0));
CREATE OR REPLACE FUNCTION public.desk_guard_date() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d text;
BEGIN
 FOR d IN SELECT DISTINCT v FROM unnest(ARRAY[
   CASE WHEN TG_OP <> 'INSERT' THEN OLD.date END,
   CASE WHEN TG_OP <> 'DELETE' THEN NEW.date END]) v WHERE v IS NOT NULL ORDER BY v
 LOOP
   PERFORM pg_advisory_xact_lock_shared(hashtextextended('sealed:'||d,0));
   IF EXISTS (SELECT 1 FROM public."DeskSeal" WHERE date=d) THEN
     RAISE EXCEPTION 'DAY_SEALED: Owner must reopen % before corrections', d;
   END IF;
 END LOOP;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;

-- Daily totals in integer paise, excluding every part of a pending split.
CREATE OR REPLACE FUNCTION public.desk_credit(d text) RETURNS TABLE(paise bigint, waiting int)
LANGUAGE sql STABLE AS $$
 WITH entries AS (
  SELECT kind::text AS k,"paymentMode"::text AS m,round("amountInr"::text::numeric*100)::bigint AS amt,
    details #>> '{split,id}' AS split,coalesce(details #> '{track,payPending}'='true'::jsonb,false) AS pending
  FROM public."RegisterEntry" WHERE date=d
 ), posted AS (
  SELECT *,pending OR (split IS NOT NULL AND bool_or(pending) OVER (PARTITION BY split)) AS held FROM entries
 )
 SELECT coalesce(sum(CASE WHEN held THEN 0 WHEN k='UDHAAR_IN' THEN -amt
    WHEN m='CREDIT' AND k='SALE_RETURN' THEN -amt WHEN m='CREDIT' AND k IN ('SALE','FRESH_CRUSH') THEN amt ELSE 0 END),0)::bigint,
    count(*) FILTER(WHERE k='SALE' AND pending)::int FROM posted
$$;
CREATE OR REPLACE FUNCTION public.desk_refresh_credit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d text;
BEGIN
 FOR d IN SELECT DISTINCT v FROM unnest(ARRAY[
   CASE WHEN TG_OP <> 'INSERT' THEN OLD.date END,
   CASE WHEN TG_OP <> 'DELETE' THEN NEW.date END]) v WHERE v IS NOT NULL ORDER BY v
 LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended('credit:'||d,0));
  INSERT INTO public."DeskRollup"(date,credit,pending) SELECT d,paise,waiting FROM public.desk_credit(d)
    ON CONFLICT (date) DO UPDATE SET credit=EXCLUDED.credit,pending=EXCLUDED.pending;
 END LOOP;
 RETURN NULL;
END $$;
DO $$
DECLARE t text;
BEGIN
 IF EXISTS(SELECT 1 FROM public."DeskUpgrade" WHERE version='001_integrity') THEN RETURN; END IF;
 FOREACH t IN ARRAY ARRAY['RegisterEntry','Expense','PurchaseBill','SalesInvoice','DailyClosing','CashHandover','CashMemoTotal','StockAdjustment','JobWorkDayOutput','EmployeeEntry'] LOOP
  EXECUTE format('CREATE TRIGGER desk_protect_date BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.desk_guard_date()',t);
 END LOOP;
 CREATE TRIGGER desk_credit_change AFTER INSERT OR UPDATE OR DELETE ON public."RegisterEntry" FOR EACH ROW EXECUTE FUNCTION public.desk_refresh_credit();
 INSERT INTO public."DeskRollup"(date,credit,pending)
 SELECT d,paise,waiting FROM (SELECT DISTINCT date AS d FROM public."RegisterEntry") x CROSS JOIN LATERAL public.desk_credit(d);
 INSERT INTO public."DeskUpgrade"(version) VALUES ('001_integrity');
END $$;
COMMIT;
