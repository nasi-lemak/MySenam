# ADR 0084: Sport pictures are shown in the colours of the real thing, beside the drawing, never in it

- **Status:** current, decided 2026-11-19 by the owner. No migration. How to colour a picture is in
  [images](../../development/images.md#colour); the colours are tokens in `src/app/globals.css`.
- **Context:** every picture was a line drawing in the text's colour ([the glyph standard](../../development/images.md#the-standard)). Sports are
  recognised by their objects' colours as much as their shapes: a tennis ball's optic yellow, a basketball's orange, a green pitch.

## Decision

- **The drawing does not change.** A glyph stays a line drawing in `currentColor`, and `parseGlyph` still refuses any other colour inside it. Its colours
  are a separate list, `GLYPH_PAINTS` in `src/lib/icons/glyphs.ts`: element by element, a fill for a shape's inside, a line colour, or nothing. Every
  activity's picture has one; the generic set has them where there is an object to colour (not the goal's net).
- **Twelve colours, illustration only.** `--color-glyph-*` in `src/app/globals.css` (plain variables: Tailwind drops theme variables no class uses).
  Never a control's or a status's colour. The tennis ball's optic yellow sits near the brand's lime and the basketball's orange near what the brand avoids;
  both are objects in a picture, not brand colours ([ADR 0081](0081-the-brand-sky-blue-and-volt-lime-from-one-set-of-tokens.md)).
- **Where colour shows.** Everywhere a picture appears, except on a chosen or dark control (inside `[aria-pressed="true"]` or `.text-white`) and on the
  staff dashboard (`.glyph-plain`, set by `src/app/admin/layout.tsx`), where it is drawn plain as before: one rule in the stylesheet, so no screen has to
  say which it wants. The dark outlines stay, so a picture is still known by its shape without colour, and its name is always beside it.
- **Tiles.** A coloured picture's tile is white with a hairline, where its colours read true; a picture without colours (kinds of business, categories)
  keeps its category's tint.

## Consequences

- A designer replacing a drawing keeps or updates its colour list; `tests/glyphs.test.ts` checks every activity has one, that each list matches its
  drawing element by element (a fill only on a shape), and that every colour is in the stylesheet.
- The export for designers (`npm run glyphs:export`) still writes the line drawings.
