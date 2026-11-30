import { describe, expect, it } from 'vitest';
import { SUBTITLE_PARSER, defaultTrack, fileStem, languageTail, subtitleFormatOf } from '../src/subtitles';

describe('subtitle names', () => {
  it('reads the format from the extension, case-insensitively', () => {
    expect(subtitleFormatOf('A.SRT')).toBe('srt');
    expect(subtitleFormatOf('b.vtt')).toBe('vtt');
    expect(subtitleFormatOf('c.txt')).toBeNull();
  });
  it('takes the stem across both separators', () => {
    expect(fileStem('/x/강의.ko.srt')).toBe('강의.ko');
    expect(fileStem('C:\\y\\a.b.vtt')).toBe('a.b');
  });
  it('splits a language tail', () => {
    expect(languageTail('강의.ko')).toEqual({ base: '강의', language: 'ko' });
    expect(languageTail('lecture.en-us')).toEqual({ base: 'lecture', language: 'en-US' });
    expect(languageTail('강의.kor').language).toBe('ko');
    expect(languageTail('강의.KO').language).toBe('ko');
  });
  it('leaves a name without a language tail whole', () => {
    expect(languageTail('강의.v2')).toEqual({ base: '강의.v2', language: null });
    expect(languageTail('강의.new')).toEqual({ base: '강의.new', language: null });
    expect(languageTail('강의')).toEqual({ base: '강의', language: null });
  });
});

describe('defaultTrack', () => {
  const t = (language: string | null) => ({ language });
  it('is the first Korean track (ko, ko-…), else the first, and null for none', () => {
    const [en, ko, koKr] = [t('en'), t('ko'), t('ko-KR')];
    expect(defaultTrack([en, ko])).toBe(ko);
    expect(defaultTrack([koKr, en])).toBe(koKr);
    expect(defaultTrack([en, koKr, ko])).toBe(koKr);
    expect(defaultTrack([en])).toBe(en);
    expect(defaultTrack([t(null), en])).toEqual(t(null));
    expect(defaultTrack([t('kok'), en])).toEqual(t('kok'));
    expect(defaultTrack([])).toBeNull();
  });
  it('names the parser that read the cues', () => {
    expect(SUBTITLE_PARSER).toBe('subtitle-1');
  });
});
