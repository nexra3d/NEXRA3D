CREATE TABLE IF NOT EXISTS "collection_attempts" (
  "id" TEXT PRIMARY KEY,
  "customOrderId" TEXT NOT NULL REFERENCES "custom_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "requestedPaise" DECIMAL(16,0) NOT NULL CHECK ("requestedPaise" > 0),
  "kind" TEXT NOT NULL CHECK ("kind" IN ('ADVANCE','PARTIAL','BALANCE')),
  "status" TEXT NOT NULL CHECK ("status" IN ('RESERVED','ACTIVE','VERIFIED','EXPIRED')),
  "cashfreeOrderId" TEXT NOT NULL UNIQUE,
  "cashfreeLinkId" TEXT UNIQUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS "collection_attempts_customOrderId_idx" ON "collection_attempts"("customOrderId");
CREATE UNIQUE INDEX IF NOT EXISTS "collection_one_open" ON "collection_attempts"("customOrderId")
  WHERE "status" IN ('RESERVED','ACTIVE');

CREATE TABLE IF NOT EXISTS "collection_receipts" (
  "id" TEXT PRIMARY KEY,
  "attemptId" TEXT NOT NULL REFERENCES "collection_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "acknowledgement" TEXT NOT NULL,
  "verifiedPaise" DECIMAL(16,0) NOT NULL CHECK ("verifiedPaise" > 0),
  "source" TEXT NOT NULL,
  "paidAt" TIMESTAMP(3) NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "review" TEXT
);
CREATE INDEX IF NOT EXISTS "collection_receipts_attemptId_idx" ON "collection_receipts"("attemptId");

REVOKE ALL ON "collection_attempts", "collection_receipts" FROM PUBLIC;
-- Supabase can grant privileges through default ACLs, including to browser roles.
DO $$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON collection_attempts, collection_receipts FROM %I', client_role);
    END IF;
  END LOOP;
END $$;

-- Only the trusted backend role should have access to receipts and QR references.
ALTER TABLE "collection_attempts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "collection_receipts" ENABLE ROW LEVEL SECURITY;
