-- The first transition from queued to running has no previous hour.
-- Never enqueue a null bucket when an action acquires its start timestamp.
CREATE OR REPLACE FUNCTION monitor_mark_call_hour() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP <> 'DELETE' AND NEW.started_at IS NOT NULL THEN
  INSERT INTO monitor_rollup_dirty(bucket_hour) VALUES(date_trunc('hour',NEW.started_at,'UTC'));
 END IF;
 IF TG_OP <> 'INSERT' AND OLD.started_at IS NOT NULL AND
    (TG_OP='DELETE' OR OLD.started_at IS DISTINCT FROM NEW.started_at) THEN
  INSERT INTO monitor_rollup_dirty(bucket_hour) VALUES(date_trunc('hour',OLD.started_at,'UTC'));
 END IF;
 RETURN NULL;
END $$;
