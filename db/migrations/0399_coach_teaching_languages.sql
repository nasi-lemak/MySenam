-- The languages a coach teaches in, beyond the app's own four (B142; docs/features/programmes.md#what-a-coach-teaches).
-- Migration 0396 held them to the app's languages (en, ms, zh, ta); a coach may teach in Cantonese, Hokkien, Hindi or
-- Japanese as well. The list is data in lib/coach-teaching-shared.ts (`TEACHING_LANGUAGES`, ISO 639 codes, named by
-- Intl in the reader's language), so a language is added there without a migration: here only each code's shape is
-- held, two or three lower-case letters. Every value 0396 allowed still holds; nothing stored changes.
ALTER TABLE coaches DROP CONSTRAINT IF EXISTS coaches_teaching_languages_check;
ALTER TABLE coaches ADD CONSTRAINT coaches_teaching_languages_check
  CHECK (array_to_string(teaching_languages, ',') ~ '^([a-z]{2,3}(,[a-z]{2,3})*)?$');
