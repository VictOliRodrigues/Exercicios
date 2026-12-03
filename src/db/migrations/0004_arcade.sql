CREATE TABLE `arcade_actions` (
	`session_id` char(36) NOT NULL,
	`action_id` varchar(64) NOT NULL,
	`payload_hash` char(64) NOT NULL,
	`revision` int NOT NULL,
	`result_enc` text NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `arcade_actions_session_id_action_id_pk` PRIMARY KEY(`session_id`,`action_id`)
);
--> statement-breakpoint
CREATE TABLE `arcade_attempts` (
	`id` char(36) NOT NULL,
	`session_id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`campaign_id` varchar(64) NOT NULL,
	`campaign_version` int NOT NULL,
	`is_demo` boolean NOT NULL,
	`stage_id` varchar(64) NOT NULL,
	`challenge_id` varchar(64) NOT NULL,
	`mechanic` varchar(64) NOT NULL,
	`skills` json NOT NULL,
	`attempt_number` int NOT NULL,
	`outcome` enum('correct','partial','incorrect') NOT NULL,
	`score` int NOT NULL,
	`max_score` int NOT NULL,
	`answer_enc` text NOT NULL,
	`action_id` varchar(64) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `arcade_attempts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `arcade_profiles` (
	`user_id` char(36) NOT NULL,
	`xp` int NOT NULL DEFAULT 0,
	`demo_xp` int NOT NULL DEFAULT 0,
	`created_at` datetime NOT NULL,
	`updated_at` datetime NOT NULL,
	CONSTRAINT `arcade_profiles_user_id` PRIMARY KEY(`user_id`)
);
--> statement-breakpoint
CREATE TABLE `arcade_progress` (
	`user_id` char(36) NOT NULL,
	`campaign_id` varchar(64) NOT NULL,
	`campaign_version` int NOT NULL,
	`stage_id` varchar(64) NOT NULL,
	`is_demo` boolean NOT NULL,
	`completions` int NOT NULL DEFAULT 0,
	`best_score` int NOT NULL DEFAULT 0,
	`max_score` int NOT NULL DEFAULT 0,
	`first_completed_at` datetime(3) NOT NULL,
	`last_completed_at` datetime(3) NOT NULL,
	CONSTRAINT `arcade_progress_user_id_campaign_id_campaign_version_stage_id_pk` PRIMARY KEY(`user_id`,`campaign_id`,`campaign_version`,`stage_id`)
);
--> statement-breakpoint
CREATE TABLE `arcade_rewards` (
	`user_id` char(36) NOT NULL,
	`reward_key` varchar(191) NOT NULL,
	`source` enum('challenge','campaign') NOT NULL,
	`campaign_id` varchar(64) NOT NULL,
	`campaign_version` int NOT NULL,
	`session_id` char(36) NOT NULL,
	`is_demo` boolean NOT NULL,
	`xp` int NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `arcade_rewards_user_id_reward_key_pk` PRIMARY KEY(`user_id`,`reward_key`)
);
--> statement-breakpoint
CREATE TABLE `arcade_sessions` (
	`id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`campaign_id` varchar(64) NOT NULL,
	`campaign_version` int NOT NULL,
	`campaign_title` varchar(200) NOT NULL,
	`is_demo` boolean NOT NULL,
	`status` enum('in_progress','completed','abandoned') NOT NULL,
	`state_enc` mediumtext NOT NULL,
	`revision` int NOT NULL DEFAULT 0,
	`score` int NOT NULL DEFAULT 0,
	`max_score` int NOT NULL,
	`xp_awarded` int NOT NULL DEFAULT 0,
	`started_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	`finished_at` datetime(3),
	`duration_seconds` int,
	CONSTRAINT `arcade_sessions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `arcade_actions` ADD CONSTRAINT `arcade_actions_session_id_arcade_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `arcade_sessions`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `arcade_attempts` ADD CONSTRAINT `arcade_attempts_session_id_arcade_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `arcade_sessions`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `arcade_attempts` ADD CONSTRAINT `arcade_attempts_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `arcade_profiles` ADD CONSTRAINT `arcade_profiles_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `arcade_progress` ADD CONSTRAINT `arcade_progress_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `arcade_rewards` ADD CONSTRAINT `arcade_rewards_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `arcade_rewards` ADD CONSTRAINT `arcade_rewards_session_id_arcade_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `arcade_sessions`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `arcade_sessions` ADD CONSTRAINT `arcade_sessions_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `arcade_attempts_session_idx` ON `arcade_attempts` (`session_id`,`challenge_id`);--> statement-breakpoint
CREATE INDEX `arcade_attempts_user_campaign_idx` ON `arcade_attempts` (`user_id`,`campaign_id`,`is_demo`);--> statement-breakpoint
CREATE INDEX `arcade_rewards_session_idx` ON `arcade_rewards` (`session_id`);--> statement-breakpoint
CREATE INDEX `arcade_sessions_user_status_idx` ON `arcade_sessions` (`user_id`,`status`);--> statement-breakpoint
CREATE INDEX `arcade_sessions_user_campaign_idx` ON `arcade_sessions` (`user_id`,`campaign_id`);