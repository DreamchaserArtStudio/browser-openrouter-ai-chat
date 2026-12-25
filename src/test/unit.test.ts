import { describe, expect, it } from 'vitest';
import {
  FIELD_LIMITS,
  type CharacterProfile,
  type PromptContentPart,
  type UserPersona,
} from '../types/chat';
import {
  STORY_ADAPTATION_SYSTEM_PROMPT,
  STORY_SUMMARY_MAX_CHARS,
  buildEditedStorySummaryRequestConfig,
  buildJournalOpenRouterRequestConfig,
  buildStoryGenerationRequestConfig,
  getClampedCharacterHistory,
  parseStoryEnvelopeResponse,
  sanitizeStoredStoryFields,
} from '../utils/roleplayHelpers';
import {
  insertDictationTranscript,
  mapSpeechRecognitionError,
} from '../utils/speechDictation';
import { MODEL_PROMPTS } from '../App';

const INNER_THOUGHT_RE = /^\/i(?:\s|$)/i;
const EVENT_RE = /^\/e(?:\s|$)/i;

function classifyComposerCommand(raw: string): {
  turnType: 'normal' | 'thought' | 'event';
  focus: string;
} {
  const trimmed = raw.trim();
  const isThought = INNER_THOUGHT_RE.test(trimmed);
  const isEvent = !isThought && EVENT_RE.test(trimmed);
  if (isThought) {
    return { turnType: 'thought', focus: trimmed.replace(/^\/i\s*/i, '').trim() };
  }
  if (isEvent) {
    return { turnType: 'event', focus: trimmed.replace(/^\/e\s*/i, '').trim() };
  }
  return { turnType: 'normal', focus: trimmed };
}

describe('FIELD_LIMITS invariants', () => {
  it('preserves History (1200) and Story Journal (2000) character limits', () => {
    expect(FIELD_LIMITS.characterHistory).toBe(1200);
    expect(FIELD_LIMITS.storyJournal).toBe(2000);
  });

  it('clamps character history to FIELD_LIMITS.characterHistory', () => {
    const longHistory = 'a'.repeat(1500);
    expect(getClampedCharacterHistory(longHistory).length).toBe(1200);
  });
});

describe('story sanitization and delimiter parsing', () => {
  it('strips stray <<<SUMMARY>>> and <<<END_STORY>>> markers from stored stories', () => {
    const rawStory = `<<<STORY>>>\nShe stepped into the candlelit hall.\n<<<END_STORY>>>\n<<<SUMMARY>>>\nMet in the hall.\n<<<END_SUMMARY>>>`;
    const result = sanitizeStoredStoryFields(rawStory, '');
    expect(result.changed).toBe(true);
    expect(result.storyText).toBe('She stepped into the candlelit hall.');
    expect(result.storyText).not.toMatch(/<<<|SUMMARY|END_STORY|END_SUMMARY/);
    expect(result.summary).toBe('Met in the hall.');
  });

  it('parses typoed 2-or-3-angle-bracket delimiters and caps rolling summary length', () => {
    const longSummary = Array.from({ length: 40 }, () => 'Key continuity fact here.').join(' ');
    const rawResponse = `Midnight Letter\n\nHe folded the parchment slowly.\n<<<END_STORY>>\n<<<SUMMARY>>\n${longSummary}\n<<<END_SUMMARY>>>`;
    const parsed = parseStoryEnvelopeResponse(rawResponse, 'Julian');

    expect(parsed.title).toBe('Midnight Letter');
    expect(parsed.storyText).toBe('He folded the parchment slowly.');
    expect(parsed.storyText).not.toMatch(/<<<SUMMARY|<<<END_STORY|<<<END_SUMMARY/);
    expect(parsed.summary.length).toBeLessThanOrEqual(STORY_SUMMARY_MAX_CHARS);
    expect(parsed.summary.length).toBeGreaterThan(0);
  });

  it('strips orphan delimiter markers when no summary section exists', () => {
    const parsed = parseStoryEnvelopeResponse(
      'Storm at dusk.\n<<<END_STORY>>>',
      'Elena'
    );
    expect(parsed.storyText).toBe('Storm at dusk.');
    expect(parsed.storyText).not.toContain('<<<');
    expect(parsed.usedFallback).toBe(true);
  });
});

describe('/i and /e composer parsing', () => {
  it('distinguishes inner thought commands, event commands, and normal prose', () => {
    expect(classifyComposerCommand('/i')).toEqual({ turnType: 'thought', focus: '' });
    expect(classifyComposerCommand('/i   her doubt')).toEqual({
      turnType: 'thought',
      focus: 'her doubt',
    });
    expect(classifyComposerCommand('/e')).toEqual({ turnType: 'event', focus: '' });
    expect(classifyComposerCommand('/E power goes out')).toEqual({
      turnType: 'event',
      focus: 'power goes out',
    });
    expect(classifyComposerCommand('/ignore him')).toEqual({
      turnType: 'normal',
      focus: '/ignore him',
    });
    expect(classifyComposerCommand('/eventful night')).toEqual({
      turnType: 'normal',
      focus: '/eventful night',
    });
    expect(classifyComposerCommand('Good evening.')).toEqual({
      turnType: 'normal',
      focus: 'Good evening.',
    });
  });
});

describe('dictation transcript insertion and error mapping', () => {
  it('inserts transcripts with sensible spacing without altering text into a send command', () => {
    expect(insertDictationTranscript('', 'hello there')).toEqual({
      nextText: 'hello there',
      nextCursor: 11,
    });
    expect(insertDictationTranscript('Hello', 'world')).toEqual({
      nextText: 'Hello world',
      nextCursor: 11,
    });
    expect(insertDictationTranscript('Hello world', 'there', 5, 5)).toEqual({
      nextText: 'Hello there world',
      nextCursor: 11,
    });
    expect(insertDictationTranscript('Hello', ', friend')).toEqual({
      nextText: 'Hello, friend',
      nextCursor: 13,
    });
    expect(insertDictationTranscript('Wait here', 'now', 5, 9)).toEqual({
      nextText: 'Wait now',
      nextCursor: 8,
    });
  });

  it('maps Web Speech API errors cleanly', () => {
    expect(mapSpeechRecognitionError('not-allowed')).toMatch(/permission denied/i);
    expect(mapSpeechRecognitionError('no-speech')).toMatch(/no speech/i);
    expect(mapSpeechRecognitionError('audio-capture')).toMatch(/microphone/i);
    expect(mapSpeechRecognitionError('aborted')).toBe('');
    expect(mapSpeechRecognitionError('network')).toMatch(/network/i);
  });
});

describe('prompt ordering, session_id routing, and cache_control breakpoints', () => {
  const sampleChar: CharacterProfile = {
    id: 1,
    name: 'Vesper',
    gender: 'Male',
    personality: 'Guarded and observant',
    appearance: 'Tall, dark coat',
    setting: 'Gaslit harbor town',
    history: 'Arrived three winters ago.',
    memories: ['Owes Clara a debt', '', ''],
    greeting: 'You are late.',
    journal: 'They met near the docks during a storm.',
    journalLastMessageId: 4,
    createdAt: 1000,
  };

  const samplePersona: UserPersona = {
    id: 1,
    name: 'Clara',
    gender: 'Female',
    personality: 'Sharp-witted',
    appearance: 'Lantern in hand',
    background: 'Archivist',
    isDefault: true,
    createdAt: 1000,
  };

  it('orders main chat prompt blocks least-mutable to most-mutable with cache_control breakpoints', () => {
    const parts: PromptContentPart[] = MODEL_PROMPTS.buildMainChatSystemPromptParts(
      'dark',
      'Brooding tension.',
      { name: 'Victorian', description: 'Foggy cobblestone streets.' },
      sampleChar,
      samplePersona
    );

    expect(parts).toHaveLength(3);
    expect(parts[0].text).toContain('--- CHAT STYLE: DARK ---');
    expect(parts[0].text).toContain('--- WORLD SETTING: VICTORIAN ---');
    expect(parts[0].cache_control).toEqual({ type: 'ephemeral' });

    expect(parts[1].text).toContain('--- ACTIVE CHARACTER SHEET ---');
    expect(parts[1].text).toContain('--- USER / PLAYER PERSONA ---');
    expect(parts[1].cache_control).toEqual({ type: 'ephemeral' });

    expect(parts[2].text).toContain('--- KEY / PERSISTENT MEMORIES ---');
    expect(parts[2].text).toContain('--- STORY JOURNAL');
    expect(parts[2].cache_control).toEqual({ type: 'ephemeral' });
  });

  it('omits Block 3 when memories and journal are empty', () => {
    const cleanChar: CharacterProfile = {
      ...sampleChar,
      memories: ['', '', ''],
      journal: '',
      journalLastMessageId: 0,
    };
    const parts = MODEL_PROMPTS.buildMainChatSystemPromptParts(
      'romance',
      '',
      { name: 'Contemporary', description: 'Modern city.' },
      cleanChar,
      samplePersona
    );
    expect(parts).toHaveLength(2);
    expect(parts.every((p) => p.cache_control?.type === 'ephemeral')).toBe(true);
  });

  it('preserves session_id and cache_control on Journal and Story OpenRouter requests', () => {
    const journalReq = buildJournalOpenRouterRequestConfig({
      apiKey: 'sk-test-key',
      model: 'openrouter/free',
      sessionId: 'dc_journal_1_abc',
      systemInstruction: 'Journal system prompt',
      userPrompt: 'Transcript here',
      promptCachingEnabled: true,
    });
    const journalBody = JSON.parse(String(journalReq.init.body));
    expect(journalReq.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(journalBody.session_id).toBe('dc_journal_1_abc');
    expect(journalBody.stream).toBe(false);
    expect(journalBody.messages[0].role).toBe('system');
    expect(journalBody.messages[0].content[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(journalBody.messages[1].role).toBe('user');

    const storyReq = buildStoryGenerationRequestConfig({
      apiKey: 'sk-test-key',
      model: 'openrouter/free',
      sessionId: 'dc_story_1_xyz',
      mode: 'continuation',
      userContent: 'New scene',
      promptCachingEnabled: true,
    });
    const storyBody = JSON.parse(String(storyReq.init.body));
    expect(storyBody.session_id).toBe('dc_story_1_xyz');
    expect(storyBody.messages[0].content[0].text.startsWith(STORY_ADAPTATION_SYSTEM_PROMPT)).toBe(
      true
    );
    expect(storyBody.messages[0].content[0].cache_control).toEqual({ type: 'ephemeral' });

    const preSummaryReq = buildEditedStorySummaryRequestConfig({
      apiKey: 'sk-test-key',
      model: 'openrouter/free',
      sessionId: 'dc_story_1_xyz',
      storyText: 'A long edited story.',
      promptCachingEnabled: true,
    });
    const preSummaryBody = JSON.parse(String(preSummaryReq.init.body));
    expect(preSummaryBody.session_id).toBe('dc_story_1_xyz');
    expect(preSummaryBody.max_tokens).toBe(320);
    expect(preSummaryBody.messages[0].content[0].cache_control).toEqual({ type: 'ephemeral' });
  });
});
