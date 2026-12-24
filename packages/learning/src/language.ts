export interface LanguageToken {
  text: string;
  normalized: string;
  /** Optional grammar tag from a replaceable language/grammar engine. */
  role?: string;
  lemma?: string;
}

/**
 * The only thing a course engine needs from a language.
 * Normalization and numeric parsing are deliberately separate from Indonesian-specific code.
 */
export interface LanguageEngine {
  readonly id: string;
  readonly language: string;
  normalize(text: string): string;
  /** Return a canonical numeric string (digits, no separators), or null. */
  normalizeNumeric(text: string): string | null;
  tokenize(text: string): string[];
  analyze?(text: string): LanguageToken[];
}
