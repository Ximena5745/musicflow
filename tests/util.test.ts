import { describe, expect, it } from 'vitest';
import { fmtBytes, fmtTime, levenshtein, relevance, suggestCorrection } from '../src/util';
import { parseFileName } from '../src/local';
import type { Track } from '../src/types';

const t = (title: string, artist: string, extra: Partial<Track> = {}): Track =>
  ({ id: title, source: 'audius', title, artist, duration: 100, downloadable: false, ...extra });

describe('util', () => {
  it('formatea tiempo y bytes', () => {
    expect(fmtTime(65)).toBe('1:05'); expect(fmtTime(NaN)).toBe('0:00');
    expect(fmtBytes(512)).toBe('512 B'); expect(fmtBytes(1536)).toBe('1.5 KB'); expect(fmtBytes(5 * 1024 ** 2)).toBe('5.0 MB');
  });
  it('levenshtein', () => { expect(levenshtein('salsa', 'sasla')).toBe(2); expect(levenshtein('a', 'a')).toBe(0); });
  it('corrige errores ortográficos', () => {
    expect(suggestCorrection('vallenatto', ['vallenato', 'salsa'])).toBe('vallenato');
    expect(suggestCorrection('reggaeon', ['reggaeton'])).toBe('reggaeton');
    expect(suggestCorrection('salsa', ['salsa'])).toBeNull();
    expect(suggestCorrection('xyz', ['salsa'])).toBeNull();
  });
  it('ordena por relevancia ignorando tildes', () => {
    const exact = t('Salsa', 'X'), partial = t('Mi salsa rica', 'Y'), artist = t('Otra', 'Salsa Band');
    expect(relevance(exact, 'salsa')).toBeGreaterThan(relevance(partial, 'salsa'));
    expect(relevance(t('Corazón', 'A'), 'corazon')).toBeGreaterThan(0);
    expect(relevance(artist, 'salsa')).toBeGreaterThan(0);
    expect(relevance(t('abc', 'def'), 'zzz')).toBe(0);
  });
  it('interpreta nombres de archivo', () => {
    expect(parseFileName('Shakira - Hips Don_t Lie.mp3')).toEqual({ artist: 'Shakira', title: 'Hips Don t Lie' });
    expect(parseFileName('cancion.mp3')).toEqual({ artist: 'Archivo local', title: 'cancion' });
  });
});
