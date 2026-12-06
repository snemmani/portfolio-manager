ALTER TABLE `alert_settings` ADD `research_done` integer DEFAULT 1;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS research_change_alerts (
	id text PRIMARY KEY NOT NULL,
	run_id text NOT NULL,
	ticker text,
	content text NOT NULL,
	status text NOT NULL,
	created_at text NOT NULL,
	expires_at text NOT NULL,
	delivered_at text,
	error text,
	next_attempt text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS research_change_alerts_pending ON research_change_alerts (status, created_at);
