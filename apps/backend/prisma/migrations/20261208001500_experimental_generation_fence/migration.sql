-- Experimental coordination only. Provision exactly one row through a controlled
-- procedure; never recreate it automatically after loss or restoration.
CREATE TABLE experimental_generation_fence (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  store_id uuid NOT NULL,
  db_epoch uuid NOT NULL,
  generation uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('SEALED', 'ACTIVE'))
);
