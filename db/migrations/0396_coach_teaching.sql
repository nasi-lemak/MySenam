-- What a venue says a coach prefers to teach (B142, the owner's decision: "Approve optional structured
-- coach attributes"; docs/features/programmes.md#what-a-coach-teaches; lib/coach-teaching.ts). Every part is optional:
-- no coach has to have any, and nothing said is read as nothing said, never as suiting everybody. These are preferences,
-- shown to customers where the venue set them; no lesson is refused by them, and who books a lesson is unchanged.
--
-- One row per coach and activity they coach, kept only while something is said: the levels (the app's playing levels,
-- lib/games.ts), the ages as whole years, the kinds of lesson, short specialities, and qualifications as the venue states
-- them (declared, never verified). The languages they teach in are the coach's, in any activity: the app's languages.
CREATE TABLE IF NOT EXISTS coach_teaching (
  coach_id INTEGER NOT NULL REFERENCES coaches(id) ON DELETE CASCADE,
  sport TEXT NOT NULL,
  levels TEXT[] NOT NULL DEFAULT '{}' CHECK (levels <@ ARRAY['beginner', 'intermediate', 'advanced', 'competitive']::text[]),
  age_min INTEGER CHECK (age_min BETWEEN 0 AND 99),
  age_max INTEGER CHECK (age_max BETWEEN 0 AND 99),
  formats TEXT[] NOT NULL DEFAULT '{}' CHECK (formats <@ ARRAY['private', 'semi_private', 'group']::text[]),
  specialities TEXT CHECK (char_length(specialities) BETWEEN 1 AND 120),
  qualifications TEXT CHECK (char_length(qualifications) BETWEEN 1 AND 200),
  CHECK (age_min IS NULL OR age_max IS NULL OR age_min <= age_max),
  PRIMARY KEY (coach_id, sport)
);

ALTER TABLE coaches ADD COLUMN IF NOT EXISTS teaching_languages TEXT[] NOT NULL DEFAULT '{}'
  CHECK (teaching_languages <@ ARRAY['en', 'ms', 'zh', 'ta']::text[]);
