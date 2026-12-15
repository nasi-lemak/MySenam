/**
 * What lib/i18n.ts's import of a part other than common.ts reaches in the
 * browser's bundle (lib/dictionary-split.ts): nothing. The part itself comes
 * with the client modules that import it, and fills `ENGLISH`
 * (lib/phrases/english.ts) as it is loaded.
 */
const STAND_IN: Record<string, string> = {};

export default STAND_IN;
