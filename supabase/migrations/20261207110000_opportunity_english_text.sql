-- English display text for postings published in another language. Bound to the
-- exact source by translated_hash (sha256 of the cleaned title + description): when
-- the employer edits the posting the hash no longer matches and the original shows
-- until it is translated again. The employer text stays authoritative.
ALTER TABLE public.opportunities
    ADD COLUMN title_en varchar(255),
    ADD COLUMN description_en text,
    ADD COLUMN translated_hash char(64);
