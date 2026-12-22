ALTER TABLE entries
    ADD COLUMN amount_spent NUMERIC(10, 2) CHECK (amount_spent >= 0);
