ALTER TABLE task_step_questions ADD COLUMN reply_read_at timestamptz CHECK (reply_read_at IS NULL OR answer IS NOT NULL);
