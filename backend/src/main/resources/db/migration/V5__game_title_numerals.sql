-- Array positions correspond to the Arabic numbers 1 through 30.
CREATE FUNCTION game_roman_numerals() RETURNS text[]
LANGUAGE SQL IMMUTABLE PARALLEL SAFE
RETURN ARRAY['I','II','III','IV','V','VI','VII','VIII','IX','X',
             'XI','XII','XIII','XIV','XV','XVI','XVII','XVIII','XIX','XX',
             'XXI','XXII','XXIII','XXIV','XXV','XXVI','XXVII','XXVIII','XXIX','XXX'];

CREATE FUNCTION game_number_words(words text[]) RETURNS text[]
LANGUAGE SQL IMMUTABLE STRICT PARALLEL SAFE
RETURN ARRAY(
    SELECT coalesce(array_position(game_roman_numerals(), word)::text, word)
    FROM unnest(words) WITH ORDINALITY AS w(word, pos) ORDER BY pos
);

CREATE OR REPLACE FUNCTION game_title_candidates(search_text text)
RETURNS TABLE (id bigint, name text, game_type_id bigint)
LANGUAGE plpgsql STABLE STRICT
SET pg_trgm.word_similarity_threshold = 0.20
SET pg_trgm.strict_word_similarity_threshold = 0.25
AS $$
DECLARE
    terms text[] := string_to_array(game_search_title(search_text), ' ');
    anchor text;
    required_words text[];
    numeral text;
BEGIN
    IF cardinality(terms) = 0 OR (cardinality(terms) = 1 AND length(terms[1]) < 3) THEN RETURN; END IF;
    terms := game_number_words(terms);
    SELECT word INTO anchor FROM unnest(terms) word ORDER BY length(word) DESC LIMIT 1;
    IF length(anchor) = 4 AND cardinality(terms) = 1 THEN
        -- A middle swap can leave just one shared trigram. Look up all three
        -- swaps as exact words to avoid scanning every word with the same initial.
        RETURN QUERY SELECT g.id, g.name, g.game_type_id FROM games g
                     WHERE game_search_title(g.name) %>> anchor
                        OR string_to_array(game_search_title(g.name), ' ') && game_adjacent_swaps(anchor);
    ELSIF length(anchor) >= 4 THEN
        -- A swap in a short word (Hdaes/Hades) can leave a similarity of just 0.20.
        RETURN QUERY SELECT g.id, g.name, g.game_type_id FROM games g
                     WHERE game_search_title(g.name) %> anchor;
    ELSE
        -- The last term may be a prefix. Earlier nonnumeric words must match exactly.
        SELECT array_agg(word) INTO required_words
        FROM unnest(terms) WITH ORDINALITY AS w(word, pos)
        WHERE (pos < cardinality(terms) OR cardinality(terms) = 1)
          AND word !~ '^([1-9]|[12][0-9]|30)$';
        IF required_words IS NOT NULL THEN
            RETURN QUERY SELECT g.id, g.name, g.game_type_id FROM games g
                         WHERE string_to_array(game_search_title(g.name), ' ') @> required_words;
        ELSE
            -- Only numerals remain as mandatory words. Probe both spellings in the GIN index.
            numeral := terms[1];
            RETURN QUERY SELECT g.id, g.name, g.game_type_id FROM games g
                         WHERE string_to_array(game_search_title(g.name), ' ') &&
                               ARRAY[numeral, (game_roman_numerals())[numeral::int]];
        END IF;
    END IF;
END;
$$;

-- Lower ranks win. NULL excludes the game from both suggestions and library results.
CREATE OR REPLACE FUNCTION game_title_rank(title text, search_text text) RETURNS integer
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
DECLARE
    terms text[];
    words text[];
    term_value text;
    last_term int;
    next_word int := 1;
    joined_match boolean;
    fuzzy boolean := false;
BEGIN
    IF upper(title) = upper(search_text) THEN RETURN 0; END IF;
    IF starts_with(upper(title), upper(search_text)) THEN RETURN 1; END IF;
    IF strpos(upper(title), upper(search_text)) > 0 THEN RETURN 2; END IF;

    terms := string_to_array(game_search_title(search_text), ' ');
    words := string_to_array(game_search_title(title), ' ');
    last_term := cardinality(terms);
    IF last_term = 0 OR (last_term = 1 AND length(terms[1]) < 3) THEN RETURN NULL; END IF;

    joined_match := cardinality(words) <> last_term AND length(array_to_string(terms, '')) >= 4
                    AND array_to_string(words, '') = array_to_string(terms, '');

    -- Keep literal and joined-title matching on the original spelling.
    IF terms && game_roman_numerals() THEN
        terms := game_number_words(terms);
    END IF;
    IF words && game_roman_numerals() THEN
        words := game_number_words(words);
    END IF;

    IF words @> terms AND NOT EXISTS (
        SELECT 1 FROM unnest(terms) term GROUP BY term
        HAVING count(*) > cardinality(array_positions(words, term))
    ) THEN
        FOREACH term_value IN ARRAY terms LOOP
            next_word := array_position(words, term_value, next_word) + 1;
            IF next_word IS NULL THEN RETURN 4; END IF;
        END LOOP;
        RETURN 3;
    END IF;

    -- Preserve whole-title matches with a missing separator, e.g. HollowKnight.
    IF joined_match THEN
        RETURN 6;
    END IF;

    -- A partial final word and misspellings require distinct words in title order.
    FOR i IN 1..last_term LOOP
        LOOP
            IF next_word > cardinality(words) THEN RETURN NULL; END IF;
            IF words[next_word] = terms[i] THEN EXIT; END IF;
            IF i = last_term AND last_term > 1 AND length(terms[i]) >= 3
               AND terms[i] !~ '^[IVXLCDM]+$|[[:digit:]]' AND starts_with(words[next_word], terms[i]) THEN
                RETURN CASE WHEN fuzzy THEN 6 ELSE 5 END;
            END IF;
            IF (i = last_term OR NOT starts_with(words[next_word], terms[i]))
               AND game_word_matches(terms[i], words[next_word]) THEN
                fuzzy := true;
                EXIT;
            END IF;
            next_word := next_word + 1;
        END LOOP;
        next_word := next_word + 1;
    END LOOP;
    RETURN 6;
END;
$$;
