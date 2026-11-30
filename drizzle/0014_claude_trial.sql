ALTER TABLE research_runs ADD provider text;
--> statement-breakpoint
ALTER TABLE research_runs ADD model text;
--> statement-breakpoint
UPDATE settings SET model='' WHERE model LIKE 'gemini%' OR model LIKE 'gpt%';
