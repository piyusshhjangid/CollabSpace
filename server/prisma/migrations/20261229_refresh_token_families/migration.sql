-- prisma migrate deploy does not wrap this file in a transaction; without one, a failure would leave the table half converted.
BEGIN;

DROP INDEX "idx_refresh_tokens_token";
ALTER TABLE "refresh_tokens"
  ALTER COLUMN "token" TYPE VARCHAR(64) USING encode(sha256(convert_to("token", 'UTF8')), 'hex'),
  ADD COLUMN "family_id" UUID NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE "refresh_tokens" RENAME COLUMN "token" TO "token_hash";
ALTER INDEX "refresh_tokens_token_key" RENAME TO "refresh_tokens_token_hash_key";
CREATE INDEX "idx_refresh_tokens_family_id" ON "refresh_tokens"("family_id");

COMMIT;
