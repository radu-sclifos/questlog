CREATE EXTENSION IF NOT EXISTS fuzzystrmatch;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE FUNCTION game_search_title(title TEXT) RETURNS TEXT
LANGUAGE SQL IMMUTABLE STRICT PARALLEL SAFE
RETURN btrim(regexp_replace(upper(translate(title, '''‘’', '')), '[^[:alnum:]]+', ' ', 'g'));

CREATE INDEX games_name_words_idx ON games
    USING gin (string_to_array(game_search_title(name), ' '));

CREATE INDEX games_name_length_idx ON games (char_length(upper(name)));

CREATE INDEX games_name_trgm_idx ON games USING gin (upper(name) gin_trgm_ops);
