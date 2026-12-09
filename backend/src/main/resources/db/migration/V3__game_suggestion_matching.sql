CREATE EXTENSION IF NOT EXISTS fuzzystrmatch;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX games_name_words_idx ON games
    USING gin (regexp_split_to_array(upper(name), '[^[:alnum:]]+'));

CREATE INDEX games_name_length_idx ON games (char_length(upper(name)));

CREATE INDEX games_name_trgm_idx ON games USING gin (upper(name) gin_trgm_ops);
