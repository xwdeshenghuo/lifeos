import type { LanguageEngine, LanguageToken } from '@lifeos/learning';

const DIGITS: Record<string, number> = {
  nol: 0,
  satu: 1,
  dua: 2,
  tiga: 3,
  empat: 4,
  lima: 5,
  enam: 6,
  tujuh: 7,
  delapan: 8,
  sembilan: 9
};

const ROLE_LEXICON: Record<string, string> = {
  saya: 'subject',
  aku: 'subject',
  kamu: 'subject',
  anda: 'subject',
  dia: 'subject',
  kami: 'subject',
  kita: 'subject',
  mereka: 'subject',
  apa: 'question',
  siapa: 'question',
  mana: 'question',
  berapa: 'question',
  kapan: 'question',
  bagaimana: 'question',
  mengapa: 'question',
  kenapa: 'question',
  tidak: 'negative',
  tak: 'negative',
  bukan: 'negative',
  belum: 'negative',
  jangan: 'negative',
  di: 'prep',
  ke: 'prep',
  dari: 'prep',
  untuk: 'prep',
  dengan: 'prep',
  pada: 'prep',
  oleh: 'prep',
  sampai: 'prep',
  tanpa: 'prep',
  mau: 'verb',
  pergi: 'verb',
  beli: 'verb',
  jual: 'verb',
  makan: 'verb',
  minum: 'verb',
  ambil: 'verb',
  naik: 'verb',
  turun: 'verb',
  buka: 'verb',
  tutup: 'verb',
  punya: 'verb',
  ada: 'verb',
  bawa: 'verb',
  bayar: 'verb',
  kembali: 'verb',
  datang: 'verb',
  lihat: 'verb',
  dengar: 'verb',
  pesan: 'verb',
  tanya: 'verb',
  ini: 'modifier',
  itu: 'modifier',
  sini: 'place',
  situ: 'place',
  sana: 'place',
  satu: 'quantity',
  dua: 'quantity',
  tiga: 'quantity',
  empat: 'quantity',
  lima: 'quantity',
  enam: 'quantity',
  tujuh: 'quantity',
  delapan: 'quantity',
  sembilan: 'quantity',
  sepuluh: 'quantity',
  sebelas: 'quantity',
  seratus: 'quantity',
  seribu: 'quantity',
  kilo: 'measure',
  kilogram: 'measure',
  gram: 'measure',
  liter: 'measure',
  gelas: 'measure',
  porsi: 'measure',
  potong: 'measure',
  buah: 'measure',
  orang: 'measure',
  lembar: 'measure',
  botol: 'measure',
  meter: 'measure',
  rupiah: 'measure'
};

function parseBelowHundred(tokens: string[]): number | null {
  if (tokens.length === 0) return 0;

  const belasIndex = tokens.indexOf('belas');
  if (belasIndex >= 0) {
    if (tokens.length !== 2 || belasIndex !== 1) return null;
    const base = DIGITS[tokens[0] ?? ''];
    return base === undefined || base < 1 ? null : base + 10;
  }

  const puluhIndex = tokens.indexOf('puluh');
  if (puluhIndex >= 0) {
    const before = tokens.slice(0, puluhIndex);
    const after = tokens.slice(puluhIndex + 1);
    if (before.length !== 1 || after.length > 1) return null;
    const tens = DIGITS[before[0] ?? ''];
    const units = after.length === 0 ? 0 : DIGITS[after[0] ?? ''];
    if (tens === undefined || units === undefined || tens < 1 || units > 9) return null;
    return tens * 10 + units;
  }

  if (tokens.length !== 1) return null;
  return DIGITS[tokens[0] ?? ''] ?? null;
}

function parseBelowThousand(tokens: string[]): number | null {
  if (tokens.length === 0) return 0;

  const ratusIndex = tokens.indexOf('ratus');
  if (ratusIndex >= 0) {
    const before = tokens.slice(0, ratusIndex);
    const after = tokens.slice(ratusIndex + 1);
    if (before.length !== 1) return null;
    const hundreds = DIGITS[before[0] ?? ''];
    if (hundreds === undefined || hundreds < 1) return null;
    const rest = parseBelowHundred(after);
    return rest === null ? null : hundreds * 100 + rest;
  }

  return parseBelowHundred(tokens);
}

function parseWordNumber(tokens: string[]): number | null {
  if (tokens.length === 0) return null;

  const jutaIndex = tokens.indexOf('juta');
  if (jutaIndex >= 0) {
    if (tokens.indexOf('juta', jutaIndex + 1) >= 0) return null;
    const left = parseBelowThousand(tokens.slice(0, jutaIndex));
    const rightTokens = tokens.slice(jutaIndex + 1);
    const right = rightTokens.length === 0 ? 0 : parseWordNumber(rightTokens);
    if (left === null || right === null || left < 1) return null;
    return left * 1_000_000 + right;
  }

  const ribuIndex = tokens.indexOf('ribu');
  if (ribuIndex >= 0) {
    if (tokens.indexOf('ribu', ribuIndex + 1) >= 0) return null;
    const left = parseBelowThousand(tokens.slice(0, ribuIndex));
    const right = parseBelowThousand(tokens.slice(ribuIndex + 1));
    if (left === null || right === null || left < 1) return null;
    return left * 1000 + right;
  }

  return parseBelowThousand(tokens);
}

function expandNumberTokens(tokens: string[]): string[] {
  const expanded: string[] = [];
  for (const token of tokens) {
    if (token === 'sepuluh') expanded.push('satu', 'puluh');
    else if (token === 'sebelas') expanded.push('satu', 'belas');
    else if (token === 'seratus') expanded.push('satu', 'ratus');
    else if (token === 'seribu') expanded.push('satu', 'ribu');
    else if (token === 'sejuta') expanded.push('satu', 'juta');
    else expanded.push(token);
  }
  return expanded;
}

function parseNumericToken(raw: string): number | null {
  let value = raw;
  if (value.includes(',') && value.includes('.')) {
    value = value.replace(/\./g, '').replace(',', '.');
  } else if (value.includes(',')) {
    const [whole, fraction] = value.split(',');
    value = fraction !== undefined && fraction.length === 3 ? `${whole}${fraction}` : `${whole}.${fraction}`;
  } else if (value.includes('.')) {
    const parts = value.split('.');
    const thousands = parts.length > 2 || (parts.length === 2 && parts[1]?.length === 3);
    if (thousands) value = parts.join('');
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Indonesian language/grammar engine. It deliberately exposes a small port so a
 * different language module can replace it without touching course or review engines.
 */
export class IndonesianLanguageEngine implements LanguageEngine {
  readonly id = 'id';
  readonly language = 'id';

  normalize(text: string): string {
    return text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[’‘`]/g, "'")
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  tokenize(text: string): string[] {
    const normalized = this.normalize(text);
    return normalized ? normalized.split(' ') : [];
  }

  normalizeNumeric(text: string): string | null {
    let source = text.normalize('NFKC').toLowerCase().trim();
    source = source
      .replace(/(^|\s)rp\.?(?=\s|\d)/g, ' ')
      .replace(/(^|\s)idr(?=\s|\d)/g, ' ')
      .replace(/\brupiah\b/g, ' ')
      .replace(/(\d)\s+(?=\d)/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
    if (!source) return null;

    const numeric = source.match(/^([+-]?\d[\d.,]*)\s*(ribu|rb|k|juta|jt)?$/);
    if (numeric) {
      const base = parseNumericToken(numeric[1] ?? '');
      if (base === null) return null;
      const unit = numeric[2];
      const multiplier = unit === 'ribu' || unit === 'rb' || unit === 'k'
        ? 1000
        : unit === 'juta' || unit === 'jt'
          ? 1_000_000
          : 1;
      const value = base * multiplier;
      if (!Number.isFinite(value)) return null;
      return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
    }

    if (/\d/.test(source)) return null;
    const tokens = source.split(' ').filter(Boolean);
    const parsed = parseWordNumber(expandNumberTokens(tokens));
    return parsed === null ? null : String(parsed);
  }

  analyze(text: string): LanguageToken[] {
    return this.tokenize(text).map((token) => {
      const role = ROLE_LEXICON[token];
      return role ? { text: token, normalized: token, role, lemma: token } : { text: token, normalized: token };
    });
  }
}

export const indonesianLanguage = new IndonesianLanguageEngine();
