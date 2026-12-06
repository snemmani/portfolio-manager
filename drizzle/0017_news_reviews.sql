CREATE TABLE IF NOT EXISTS `holding_news_reviews` (`ticker` text PRIMARY KEY NOT NULL, `data_json` text NOT NULL, `reviewed_at` text NOT NULL, `run_id` text);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `news_review_runs` (`run_date` text PRIMARY KEY NOT NULL, `created_at` text NOT NULL, `companies` integer DEFAULT 0 NOT NULL, `run_id` text);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `sell_suggestion_scan` (`id` text PRIMARY KEY NOT NULL, `scanned_at` text NOT NULL);
