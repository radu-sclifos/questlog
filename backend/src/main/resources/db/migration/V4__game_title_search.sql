-- Keep punctuation handling identical for index lookups and word comparisons.
CREATE INDEX games_search_title_trgm_idx ON games USING gin (game_search_title(name) gin_trgm_ops);
DROP INDEX games_name_length_idx;

CREATE FUNCTION game_adjacent_swaps(term text) RETURNS text[]
LANGUAGE SQL IMMUTABLE STRICT PARALLEL SAFE
RETURN ARRAY(
    SELECT left(term, i - 1) || substr(term, i + 1, 1) || substr(term, i, 1) || substr(term, i + 2)
    FROM generate_series(1, length(term) - 1) i
);

-- The longest term narrows the catalog before edit distances are calculated.
-- Thresholds are local to this function, including on pooled connections.
CREATE FUNCTION game_title_candidates(search_text text)
RETURNS TABLE (id bigint, name text, game_type_id bigint)
LANGUAGE plpgsql STABLE STRICT
SET pg_trgm.word_similarity_threshold = 0.20
SET pg_trgm.strict_word_similarity_threshold = 0.25
AS $$
DECLARE
    terms text[] := string_to_array(game_search_title(search_text), ' ');
    anchor text;
BEGIN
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
    ELSIF cardinality(terms) > 1 THEN
        RETURN QUERY SELECT g.id, g.name, g.game_type_id FROM games g
                     WHERE string_to_array(game_search_title(g.name), ' ') @> trim_array(terms, 1);
    ELSIF length(anchor) = 3 THEN
        RETURN QUERY SELECT g.id, g.name, g.game_type_id FROM games g
                     WHERE string_to_array(game_search_title(g.name), ' ') @> terms;
    END IF;
END;
$$;

-- An adjacent swap counts as a single typo. Keep digits and Roman numerals exact.
CREATE FUNCTION game_word_matches(term text, word text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
DECLARE
    budget int := CASE WHEN length(term) >= 7 THEN 2 ELSE 1 END;
BEGIN
    IF length(term) NOT BETWEEN 4 AND 255 OR length(word) > 255
       OR abs(length(term) - length(word)) > budget
       OR term ~ '[[:digit:]]' OR word ~ '[[:digit:]]'
       OR term ~ '^[IVXLCDM]+$' OR word ~ '^[IVXLCDM]+$' THEN
        RETURN false;
    END IF;
    IF levenshtein_less_equal(term, word, budget) <= budget THEN RETURN true; END IF;
    RETURN budget = 1 AND length(term) = length(word) AND word = ANY(game_adjacent_swaps(term));
END;
$$;

-- Lower ranks win. NULL excludes the game from both suggestions and library results.
CREATE FUNCTION game_title_rank(title text, search_text text) RETURNS integer
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
DECLARE
    terms text[];
    words text[];
    term_value text;
    last_term int;
    next_word int := 1;
    fuzzy boolean := false;
BEGIN
    IF upper(title) = upper(search_text) THEN RETURN 0; END IF;
    IF starts_with(upper(title), upper(search_text)) THEN RETURN 1; END IF;
    IF strpos(upper(title), upper(search_text)) > 0 THEN RETURN 2; END IF;

    terms := string_to_array(game_search_title(search_text), ' ');
    words := string_to_array(game_search_title(title), ' ');
    last_term := cardinality(terms);
    IF last_term = 0 OR (last_term = 1 AND length(terms[1]) < 3) THEN RETURN NULL; END IF;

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
    IF cardinality(words) <> last_term AND length(array_to_string(terms, '')) >= 4
       AND array_to_string(words, '') = array_to_string(terms, '') THEN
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
