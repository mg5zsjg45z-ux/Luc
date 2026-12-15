-- Remove the Muse integration: dropping its tables revokes every token
-- already issued and deletes the stored task digests.
DROP TABLE IF EXISTS "muse_digests";
DROP TABLE IF EXISTS "muse_tokens";
