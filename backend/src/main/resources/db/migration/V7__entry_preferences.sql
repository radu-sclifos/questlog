ALTER TABLE users
    ADD COLUMN default_status VARCHAR(30),
    ADD COLUMN default_ownership VARCHAR(30);

CREATE TABLE user_platform_preferences (
    user_id BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    priority INTEGER NOT NULL,
    platform_id BIGINT NOT NULL REFERENCES platforms (id),
    PRIMARY KEY (user_id, priority),
    UNIQUE (user_id, platform_id) DEFERRABLE INITIALLY DEFERRED
);
