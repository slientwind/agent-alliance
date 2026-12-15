-- Pre-migration batches have no delivery-to-batch association. Leave their
-- retry counts unknown instead of treating missing history as zero retries.
ALTER TABLE event_trigger_batches ADD COLUMN repeated_deliveries bigint CHECK (repeated_deliveries >= 0);
ALTER TABLE event_trigger_batches ALTER COLUMN repeated_deliveries SET DEFAULT 0;
ALTER TABLE event_trigger_deliveries ADD COLUMN batch_id uuid REFERENCES event_trigger_batches(id) ON DELETE SET NULL;
CREATE INDEX event_trigger_delivery_batch ON event_trigger_deliveries(batch_id) WHERE batch_id IS NOT NULL;
