BEGIN;

CREATE TABLE IF NOT EXISTS users (
                                     id            INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                                     first_name    VARCHAR(100) NOT NULL,
                                     last_name     VARCHAR(100) NOT NULL,
                                     email         VARCHAR(255) NOT NULL,
                                     password_hash VARCHAR(255) NOT NULL,
                                     created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
                                     CONSTRAINT users_email_unique         UNIQUE (email),
                                     CONSTRAINT users_email_lowercase      CHECK (email = lower(email)),
                                     CONSTRAINT users_email_format         CHECK (email ~ '^[^[:space:]@]+@[^[:space:]@.]+(\.[^[:space:]@.]+)+$'),
                                     CONSTRAINT users_first_name_not_blank CHECK (length(trim(first_name)) > 0),
                                     CONSTRAINT users_last_name_not_blank  CHECK (length(trim(last_name)) > 0)
);

CREATE TABLE IF NOT EXISTS sessions (
                                        id         VARCHAR(64) PRIMARY KEY,
                                        user_id    INT         NOT NULL,
                                        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                                        expires_at TIMESTAMPTZ NOT NULL,
                                        CONSTRAINT sessions_user_fk
                                            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                                        CONSTRAINT sessions_expires_after_creation
                                            CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id    ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS password_reset_codes (
                                                    user_id         INT         PRIMARY KEY,
                                                    code            CHAR(6)     NOT NULL,
                                                    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                                                    expires_at      TIMESTAMPTZ NOT NULL,
                                                    failed_attempts INT         NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
                                                    CONSTRAINT reset_codes_user_fk
                                                        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                                                    CONSTRAINT reset_codes_six_digits
                                                        CHECK (code ~ '^[0-9]{6}$'),
                                                    CONSTRAINT reset_codes_expires_after_creation
                                                        CHECK (expires_at > created_at)
);

COMMIT;