begin;
create table if not exists users(
    id int generated always as identity primary key,
    first_name varchar(100) not null,
    last_name varchar(100) not null,
    email varchar(255) not null,
    password_hash varchar(255) not null,
    created_at timestamptz not null default now(),
    constraint users_email_unique unique (email),
    constraint users_email_lowercase check ( email = lower(email) ),
    constraint users_email_format check ( email ~ '^[^[:space:]@]+@[^[:space:]@.]+(\.[^[:space:]@.]+)+$' ),
    constraint users_first_name_not_blank check (length((trim(first_name))>0)),
    constraint users_last_name_not_blank check ( length(trim(last_name))>0 )
);

create table if not exists sessions (
    id varchar(64) primary key,
    user_id int not null,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null,
    constraint sessions_user_fk foreign key (user_id) references users(id) on delete cascade,
    constraint sessions_expires_after_creation check ( expires_at > created_at )
);
create index if not exists idx_sessions_user_id on sessions(user_id);
create index if not exists idx_sessions_expires_at on sessions(expires_at);

create table if not exists password_reset_codes(
    user_id int primary key,
    code char(6) not null,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null,
    failed_attempts int not null default 0 check (failed_attempts>=0),
    CONSTRAINT reset_codes_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT reset_codes_six_digits CHECK (code ~ '^[0-9]{6}$'),
    CONSTRAINT reset_codes_expires_after_creation CHECK (expires_at > created_at)
);
commit;
