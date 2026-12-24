import { describe, expect, it } from 'vitest';
import { IndonesianLanguageEngine } from './index.js';

const id = new IndonesianLanguageEngine();

describe('Indonesian language engine', () => {
  it('normalizes case, whitespace and punctuation for answer comparison', () => {
    expect(id.normalize('  Saya   dari Tiongkok. ')).toBe('saya dari tiongkok');
    expect(id.normalize('Bisa kurang, Bu?')).toBe('bisa kurang bu');
    expect(id.normalize('Rp25.000')).toBe('rp25 000');
  });

  it('tokenizes and tags core function words', () => {
    expect(id.tokenize('Saya mau ke pasar.')).toEqual(['saya', 'mau', 'ke', 'pasar']);
    const roles = id.analyze('Saya mau ke pasar.').map((token) => token.role);
    expect(roles).toEqual(['subject', 'verb', 'prep', undefined]);
  });

  it.each([
    ['25000', '25000'],
    ['25.000', '25000'],
    ['25,000', '25000'],
    ['Rp25.000', '25000'],
    ['Rp 25.000', '25000'],
    ['Rp 25.000,00', '25000'],
    ['dua puluh lima ribu', '25000'],
    ['dua puluh lima ribu rupiah', '25000'],
    ['25 ribu', '25000'],
    ['25rb', '25000'],
    ['25k', '25000'],
    ['lima belas ribu', '15000'],
    ['satu juta', '1000000'],
    ['dua juta lima ratus ribu', '2500000'],
    ['seratus dua puluh lima ribu', '125000'],
    ['seribu lima ratus', '1500'],
    ['sepuluh ribu', '10000'],
    ['sebelas ribu', '11000'],
    ['1,5 juta', '1500000'],
    ['nol', '0']
  ])('parses %s as %s', (input, expected) => {
    expect(id.normalizeNumeric(input)).toBe(expected);
  });

  it('returns null for non-numeric input', () => {
    expect(id.normalizeNumeric('bisa kurang')).toBeNull();
    expect(id.normalizeNumeric('dua puluh ribu ribu')).toBeNull();
    expect(id.normalizeNumeric('25 ribu ribu')).toBeNull();
  });
});
