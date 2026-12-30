BEGIN;
SET LOCAL lock_timeout = '8s';
SELECT pg_advisory_xact_lock(hashtextextended('mahadev:upgrade',0));
CREATE OR REPLACE FUNCTION public.desk_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Audit history is append only';
END $$;
CREATE OR REPLACE FUNCTION public.desk_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO public."CounterRevision" (id,revision) VALUES ('counter',1)
 ON CONFLICT(id) DO UPDATE SET revision="CounterRevision".revision+1;
 RETURN NULL;
END $$;
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM public."DeskUpgrade" WHERE version='002_controls') THEN RETURN; END IF;
 CREATE TRIGGER desk_history BEFORE UPDATE OR DELETE OR TRUNCATE ON public."AuditLog" FOR EACH STATEMENT EXECUTE FUNCTION public.desk_append_only();
 CREATE TRIGGER desk_changed AFTER INSERT OR UPDATE OR DELETE ON public."RegisterEntry" FOR EACH STATEMENT EXECUTE FUNCTION public.desk_changed();
 INSERT INTO public."DeskUpgrade"(version) VALUES ('002_controls');
END $$;
COMMIT;
