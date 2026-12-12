import { describe, expect, it } from 'vitest';
import { CONSENT_VERSION, SPIKE_FACTS } from '@learn/domain';
import { consentConfigText, tutor } from './tutor';

describe('the tutor copy (approved mockup, 2026-11-12)', () => {
  it('names one agent and one company, and no other', () => {
    const card = JSON.stringify(tutor.consent);
    expect(card).toContain('Claude Code');
    expect(card).toContain('Anthropic');
    expect(card).not.toMatch(/OpenAI|Codex/);
    expect(tutor.agentName('claude')).toBe('Claude Code');
  });
  it('keeps the Learn-only line to what the spike found: the second sentence for the separate login, the third for the records', () => {
    expect(SPIKE_FACTS).toEqual({ separateLogin: true, historyLine: true });
    const all = consentConfigText({ separateLogin: true, historyLine: true });
    expect(all.split('. ').length).toBe(3);
    expect(all).toContain('따로 로그인해야 합니다');
    expect(all).toContain('대화 기록을');
    expect(tutor.consent.config.text).toBe(all);
    const noLogin = consentConfigText({ separateLogin: false, historyLine: true });
    expect(noLogin).not.toContain('로그인');
    expect(noLogin).toContain('대화 기록을');
    const noHistory = consentConfigText({ separateLogin: true, historyLine: false });
    expect(noHistory).toContain('로그인');
    expect(noHistory).not.toContain('기록');
    expect(consentConfigText({ separateLogin: false, historyLine: false })).toBe('에이전트는 평소 설정과 따로, Learn\u00a0전용\u00a0설정\u00a0폴더를 씁니다.'); // the term stays whole at a narrow panel
  });
  it('binds "이 Mac" and "다른 자료" with U+00A0, and never says an internal word', () => {
    expect(tutor.consent.title).toContain('이 Mac');
    expect(tutor.consent.lead).toContain('이 Mac');
    expect(tutor.consent.notSent.text).toContain('세션에 더하지 않은 자료');
    expect(JSON.stringify(tutor)).not.toMatch(/ACP|MCP|어댑터|백엔드|토큰|프로세스/);
  });
  it('says what the agent\'s tools are since the tutor proposes notes and check questions (spec 13.9, N38): the sentence verbatim, its binds in place; the card\'s version stays 1', () => {
    expect(tutor.consent.tools.text).toBe('파일·셸·웹 도구를 끄고, Learn이 허락한 이\u00a0세션의 자료만 읽게 합니다. 노트와 확인\u00a0문제는 제안만 하고, 저장은 사용자가 고릅니다.');
    expect(CONSENT_VERSION).toBe(1);
  });
  it('names the agent that starts with the right particle', () => {
    expect(tutor.agents.startWith(tutor.agentName('claude'))).toBe('Claude\u00a0Code로 시작');
    expect(tutor.agents.startWith('Learn 앱')).toBe('Learn 앱으로 시작');
  });
  it('binds the consent card\'s video words so a narrow column never splits them (the mockup\'s own binds)', () => {
    expect(tutor.consent.sends.text).toContain('재생\u00a0위치와');
    expect(tutor.consent.notSent.text).toContain('동영상\u00a0화면은');
    expect(tutor.empty.video).toContain('지금\u00a0화면을');
    expect(tutor.empty.videoNoSubtitles).toContain('붙인\u00a0화면으로');
  });
  it('binds 연결 도구 (the chooser) and the @ picker\'s words with U+00A0', () => {
    const all = JSON.stringify(tutor);
    expect(all).not.toContain('연결 도구');
    expect(tutor.agents.flag.adapter).toBe('연결\u00a0도구 필요');
    expect(tutor.material.button).toBe('자료\u00a0더하기 @');
    expect(tutor.material.off.inSession).toContain('이\u00a0세션');
    expect(tutor.material.off.sameFile).toBe('같은\u00a0파일의 자료가 이미 이\u00a0세션에 있습니다');
    expect(tutor.material.off.missing).toContain('원본\u00a0파일');
    expect(tutor.material.tip('B', '세포막 강의', '동영상', false)).toBe('B · 세포막 강의 · 동영상');
    expect(tutor.material.tip('A', '분자생물학', 'PDF', true)).toBe('A · 분자생물학 · PDF · 세션을 연 자료');
    // A deleted material keeps no kind: no dangling separator, and the state is said; one in the trash says so after its kind.
    expect(tutor.material.tip('B', '지운 자료', '', false, 'purged')).toBe('B · 지운 자료 · 삭제된 자료');
    expect(tutor.material.tip('C', '버린 자료', 'PDF', false, 'trashed')).toBe('C · 버린 자료 · PDF · 휴지통에 있음');
    expect(tutor.material.buttonName + ' @').toBe(tutor.material.button);
    expect(tutor.material.refused).toBe('이\u00a0자료를 더하지 못했습니다');
  });
  it('a session row\'s time part adds the material count only for several materials (spec 6.11)', () => {
    expect(tutor.sessions.when('오늘 오전 9:31', false)).toBe('오늘\u00a0오전\u00a09:31');
    expect(tutor.sessions.when('오늘 오전 9:31', false, 1)).toBe('오늘\u00a0오전\u00a09:31');
    expect(tutor.sessions.when('오늘 오전 9:31', false, 3)).toBe('오늘\u00a0오전\u00a09:31\u00a0·\u00a0자료\u00a03개');
    expect(tutor.sessions.when('오늘 오전 9:31', true, 2)).toBe('오늘\u00a0오전\u00a09:31\u00a0·\u00a0가짜\u00a0에이전트\u00a0·\u00a0자료\u00a02개');
  });
  it('the search chips and the unverified reasons say what spec 14 says, with the particle by how the query reads', () => {
    expect(tutor.tools.search('세포 신호', 12)).toBe('‘세포 신호’ 찾음 · 12곳');
    expect(tutor.tools.searchTip('세포 신호', 12)).toBe('세션의 자료에서 ‘세포 신호’\u2060를 찾아 12곳을 보았습니다');
    expect(tutor.tools.searchTip('전사', 3)).toBe('세션의 자료에서 ‘전사’\u2060를 찾아 3곳을 보았습니다');
    expect(tutor.tools.searchTip('인산화', 3)).toBe('세션의 자료에서 ‘인산화’\u2060를 찾아 3곳을 보았습니다');
    expect(tutor.tools.searchTip('효소 억제제', 3)).toBe('세션의 자료에서 ‘효소 억제제’\u2060를 찾아 3곳을 보았습니다');
    expect(tutor.tools.searchTip('막', 3)).toBe('세션의 자료에서 ‘막’\u2060을 찾아 3곳을 보았습니다');
    expect(tutor.tools.searching('세포 신호')).toBe('‘세포 신호’ 찾는 중');
    expect(tutor.tools.searchNone('세포 신호')).toBe('‘세포 신호’ 찾은 곳 없음');
    expect([tutor.tools.searchLimit, tutor.tools.searchLimitTip]).toEqual(['찾기 한도에 닿음', '이번 질문에서 찾기는 10번까지입니다']);
    expect(tutor.cite.paraOutsideTip(42, 9)).toBe('확인되지 않은 인용 · 42쪽에는 문단 9개가 있습니다');
    expect(tutor.cite.paraNoMarksTip(42)).toBe('확인되지 않은 인용 · 42쪽은 아직 문단으로 나뉘지 않았습니다');
    expect(tutor.cite.keyMissingTip('F')).toBe('확인되지 않은 인용 · 이\u00a0세션에 F\u00a0자료가 없습니다');
    expect(tutor.cite.keyRemovedTip('B')).toBe('확인되지 않은 인용 · B\u00a0자료는 이\u00a0세션에서 뺐습니다');
    expect(tutor.cite.keyTrashedTip('B')).toBe('확인되지 않은 인용 · B\u00a0자료는 휴지통에 있습니다');
    expect(tutor.cite.keyPurgedTip('B')).toBe('확인되지 않은 인용 · B\u00a0자료는 삭제되었습니다');
    expect(tutor.unverified.outsideAll).toBe('튜터가 이\u00a0세션에 없는 자료나 문단을 가리켰습니다.');
    expect(tutor.unverified.bodyMixed).toContain('원문\u00a0근거로');
    expect(tutor.unverified.askPlaces('A\u00a057쪽\u00a0문단\u00a03', 'B\u00a018:20 대본')).toBe('A\u00a057쪽\u00a0문단\u00a03, B\u00a018:20 대본을 먼저 읽고 다시 답해 주세요.');
    expect(tutor.unverified.askPlaces('57쪽\u00a0문단\u00a02')).toBe('57쪽\u00a0문단\u00a02를 먼저 읽고 다시 답해 주세요.');
  });
});
