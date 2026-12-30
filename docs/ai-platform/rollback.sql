-- Rollback of 20270114000000_ai_platform. First set AI_PLATFORM_ENABLED=false and redeploy, take a backup,
-- then run this. It removes the AI cost records and switches of this module only.
BEGIN;
DROP TABLE IF EXISTS "ai_tool_calls", "ai_usage", "ai_runs", "ai_agent_settings";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20270114000000_ai_platform';
COMMIT;
