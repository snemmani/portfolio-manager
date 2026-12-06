CREATE TABLE IF NOT EXISTS research_requests (
	id text PRIMARY KEY NOT NULL,
	ticker text NOT NULL,
	note text,
	status text NOT NULL,
	run_id text,
	created_at text NOT NULL,
	started_at text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS research_requests_pending ON research_requests (status, created_at);
