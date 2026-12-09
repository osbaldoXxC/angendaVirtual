CREATE TABLE "closure_operation" (
  "id" UUID PRIMARY KEY,
  "content" TEXT NOT NULL,
  "audit_id" UUID NOT NULL UNIQUE,
  CONSTRAINT "closure_operation_audit_id_fkey" FOREIGN KEY ("audit_id")
    REFERENCES "session_security_audit"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
