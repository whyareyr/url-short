CREATE TABLE "urls" (
    "id" BIGSERIAL NOT NULL,
    "short_code" VARCHAR(16) NOT NULL,
    "original_url" VARCHAR(2048) NOT NULL,
    "is_custom_alias" BOOLEAN NOT NULL DEFAULT false,
    "click_count" BIGINT NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "urls_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "click_events" (
    "id" BIGSERIAL NOT NULL,
    "url_id" BIGINT NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "referrer" VARCHAR(512),
    "user_agent" VARCHAR(512),
    "ip_hash" VARCHAR(64),

    CONSTRAINT "click_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "urls_short_code_key" ON "urls"("short_code");

CREATE INDEX "urls_expires_at_idx" ON "urls"("expires_at");

CREATE INDEX "click_events_url_id_occurred_at_idx" ON "click_events"("url_id", "occurred_at");

ALTER TABLE "click_events" ADD CONSTRAINT "click_events_url_id_fkey" FOREIGN KEY ("url_id") REFERENCES "urls"("id") ON DELETE CASCADE ON UPDATE CASCADE;
