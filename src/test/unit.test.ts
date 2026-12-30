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
  classifyJournalFailure,
  computeEffectiveJournalStatus,
  executeJournalRequestWithRetry,
  fetchOpenRouterWithReasoningFallback,
  getClampedCharacterHistory,
  isReasoningUnsupportedError,
  isStoryEnvelopeLeakInJournal,
  normalizeJournalStatus,
  parseStoryEnvelopeResponse,
  sanitizeJournalErrorReason,
  sanitizeStoredStoryFields,
  validateJournalResponseText,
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

    const expectedDirectives =
      'Maintain strict continuity with the current location, posture, props, and state of dress from recent messages; do not contradict or reset them without an explicit in-scene action. Vary openings, imagery, and beats; avoid repeating phrasing, gestures, or conclusions from the last two turns unless required by the scene.';

    expect(parts).toHaveLength(3);
    expect(parts[0].text.startsWith(expectedDirectives)).toBe(true);
    expect(parts[0].text.indexOf(expectedDirectives)).toBeLessThan(
      parts[0].text.indexOf('You are an immersive interactive story partner.')
    );
    expect(parts[0].text.indexOf(expectedDirectives)).toBeLessThan(
      parts[0].text.indexOf('--- CHAT STYLE: DARK ---')
    );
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
    expect(journalBody.reasoning).toEqual({ enabled: false });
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
    expect(storyBody.reasoning).toEqual({ enabled: false });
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
    expect(preSummaryBody.reasoning).toEqual({ enabled: false });
    expect(preSummaryBody.messages[0].content[0].cache_control).toEqual({ type: 'ephemeral' });
  });
});

describe('journal resilience: pipeline separation, retries, fallback, and status', () => {
  it('rejects <<<SUMMARY>>> / <<<END_STORY>>> markers in journal output instead of parsing them as stories', () => {
    expect(isStoryEnvelopeLeakInJournal('She stayed.\n<<<END_STORY>>>')).toBe(true);
    expect(isStoryEnvelopeLeakInJournal('<<<SUMMARY>>>\nShort recap.\n<<<END_SUMMARY>>>')).toBe(
      true
    );
    expect(isStoryEnvelopeLeakInJournal('<<SUMMARY>>\nRecap.')).toBe(true);
    expect(isStoryEnvelopeLeakInJournal('<<<END_STORY')).toBe(true);
    expect(isStoryEnvelopeLeakInJournal('Vesper met Clara by the harbor and handed over the key.')).toBe(
      false
    );

    const leaked = validateJournalResponseText(
      'Story text\n<<<END_STORY>>>\n<<<SUMMARY>>>\nRecap.\n<<<END_SUMMARY>>>'
    );
    expect(leaked.ok).toBe(false);
    if (!leaked.ok) {
      expect(leaked.retryable).toBe(true);
      expect(leaked.error).toMatch(/story-format markers/i);
    }

    const empty = validateJournalResponseText('   ');
    expect(empty.ok).toBe(false);

    const valid = validateJournalResponseText(
      'Updated Story Journal:\nClara gave Vesper the brass key at midnight. He promised to guard it.'
    );
    expect(valid).toEqual({
      ok: true,
      text: 'Clara gave Vesper the brass key at midnight. He promised to guard it.',
    });
  });

  it('sanitizes error reasons by stripping newlines/stacks and redacting keys', () => {
    const raw =
      'Error with Bearer secretToken123 and sk-1234567890abcdef\n    at line 42\n    at module';
    const clean = sanitizeJournalErrorReason(raw);
    expect(clean).not.toContain('secretToken123');
    expect(clean).not.toContain('sk-1234567890abcdef');
    expect(clean).not.toContain('\n');
    expect(clean).toContain('Bearer [redacted]');
    expect(clean).toContain('sk-[redacted]');

    const longMsg = sanitizeJournalErrorReason('x'.repeat(240));
    expect(longMsg.length).toBeLessThanOrEqual(160);
  });

  it('classifies transient vs non-transient journal failures accurately', () => {
    expect(classifyJournalFailure({ status: 408 }).retryable).toBe(true);
    expect(classifyJournalFailure({ status: 429 }).retryable).toBe(true);
    expect(classifyJournalFailure({ status: 500 }).retryable).toBe(true);
    expect(classifyJournalFailure({ status: 503 }).retryable).toBe(true);
    expect(classifyJournalFailure({ empty: true, finishReason: 'length' }).retryable).toBe(true);
    expect(classifyJournalFailure({ invalid: true, reason: 'Bad output' }).retryable).toBe(true);
    expect(classifyJournalFailure({ error: new TypeError('Failed to fetch') }).retryable).toBe(
      true
    );
    expect(
      classifyJournalFailure({ error: Object.assign(new Error('Aborted'), { name: 'AbortError' }) })
        .retryable
    ).toBe(true);

    expect(classifyJournalFailure({ status: 400 }).retryable).toBe(false);
    expect(classifyJournalFailure({ status: 401 }).retryable).toBe(false);
    expect(classifyJournalFailure({ status: 403 }).retryable).toBe(false);
    expect(classifyJournalFailure({ status: 404 }).retryable).toBe(false);
  });

  it('retries bounded transient errors with backoff and preserves session_id and cache_control', async () => {
    const delays: number[] = [];
    const seenBodies: any[] = [];
    let callCount = 0;

    const result = await executeJournalRequestWithRetry({
      apiKey: 'sk-test-key',
      primaryModel: 'openrouter/free',
      sessionId: 'dc_journal_42_sticky',
      systemInstruction: 'Journal system prompt',
      userPrompt: 'Events',
      promptCachingEnabled: true,
      maxRetries: 2,
      retryDelaysMs: [10, 20],
      sleepFn: async (ms) => {
        delays.push(ms);
      },
      fetchFn: async (_url, init) => {
        callCount += 1;
        seenBodies.push(JSON.parse(String(init?.body)));
        if (callCount === 1) {
          return new Response(JSON.stringify({ error: { message: 'Rate limited' } }), {
            status: 429,
          });
        }
        if (callCount === 2) {
          return new Response(
            JSON.stringify({ choices: [{ message: { content: '<<<SUMMARY>>>leak<<<END_SUMMARY>>>' } }] }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: { content: 'Clara and Vesper escaped the dockside warehouse safely.' },
                finish_reason: 'stop',
              },
            ],
          }),
          { status: 200 }
        );
      },
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.attempts).toBe(3);
      expect(result.usedFallback).toBe(false);
      expect(result.modelUsed).toBe('openrouter/free');
      expect(result.text).toBe('Clara and Vesper escaped the dockside warehouse safely.');
    }
    expect(delays).toEqual([10, 20]);
    for (const body of seenBodies) {
      expect(body.session_id).toBe('dc_journal_42_sticky');
      expect(body.messages[0].content[0].cache_control).toEqual({ type: 'ephemeral' });
    }
  });

  it('uses fallbackSummaryModel after primary exhausts retries, but skips fallback on 401', async () => {
    const modelsTried: string[] = [];
    const fallbackResult = await executeJournalRequestWithRetry({
      apiKey: 'sk-test-key',
      primaryModel: 'primary/free',
      fallbackModel: 'fallback/free',
      sessionId: 'dc_journal_99',
      systemInstruction: 'Sys',
      userPrompt: 'Events',
      promptCachingEnabled: true,
      maxRetries: 1,
      retryDelaysMs: [5],
      sleepFn: async () => {},
      fetchFn: async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        modelsTried.push(body.model);
        if (body.model === 'primary/free') {
          return new Response(JSON.stringify({ error: { message: 'Overloaded' } }), {
            status: 503,
          });
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: 'Fallback summary succeeded.' }, finish_reason: 'stop' }],
          }),
          { status: 200 }
        );
      },
    });

    expect(modelsTried).toEqual(['primary/free', 'primary/free', 'fallback/free']);
    expect(fallbackResult.ok).toBe(true);
    if (fallbackResult.ok) {
      expect(fallbackResult.usedFallback).toBe(true);
      expect(fallbackResult.modelUsed).toBe('fallback/free');
    }

    const authModels: string[] = [];
    const authResult = await executeJournalRequestWithRetry({
      apiKey: 'sk-bad',
      primaryModel: 'primary/free',
      fallbackModel: 'fallback/free',
      sessionId: 'dc_journal_99',
      systemInstruction: 'Sys',
      userPrompt: 'Events',
      promptCachingEnabled: true,
      maxRetries: 2,
      sleepFn: async () => {},
      fetchFn: async (_url, init) => {
        authModels.push(JSON.parse(String(init?.body)).model);
        return new Response(JSON.stringify({ error: { message: 'Unauthorized' } }), {
          status: 401,
        });
      },
    });
    expect(authModels).toEqual(['primary/free']);
    expect(authResult.ok).toBe(false);
  });

  it('normalizes journal sync statuses and detects stale windows', () => {
    expect(normalizeJournalStatus(undefined)).toBe('ok');
    expect(normalizeJournalStatus('failed')).toBe('failed');
    expect(normalizeJournalStatus('pending', { coercePendingToOk: true })).toBe('ok');
    expect(normalizeJournalStatus('pending')).toBe('pending');

    const messages = Array.from({ length: 14 }, (_, i) => ({
      id: i + 1,
      characterId: 1,
      role: (i % 2 === 0 ? 'assistant' : 'user') as 'assistant' | 'user',
      type: 'normal' as const,
      content: `Line ${i + 1}`,
      timestamp: 1000 + i,
    }));

    expect(
      computeEffectiveJournalStatus({
        char: { journalStatus: 'ok', journalLastMessageId: 0 },
        messages,
        contextWindowSize: 12,
      })
    ).toBe('stale');

    expect(
      computeEffectiveJournalStatus({
        char: { journalStatus: 'ok', journalLastMessageId: 2 },
        messages,
        contextWindowSize: 12,
      })
    ).toBe('ok');

    expect(
      computeEffectiveJournalStatus({
        char: { journalStatus: 'failed', journalLastMessageId: 2 },
        messages,
        contextWindowSize: 12,
      })
    ).toBe('failed');

    expect(
      computeEffectiveJournalStatus({
        char: { journalStatus: 'failed', journalLastMessageId: 2 },
        messages,
        contextWindowSize: 12,
        isUpdating: true,
      })
    ).toBe('pending');
  });
});

describe('OpenRouter silent reasoning opt-out and single-retry fallback', () => {
  it('identifies only 400/422 errors referencing reasoning', () => {
    expect(
      isReasoningUnsupportedError(400, { error: { message: "Unknown parameter: 'reasoning'" } })
    ).toBe(true);
    expect(
      isReasoningUnsupportedError(
        422,
        JSON.stringify({ error: { message: 'Validation failed', metadata: { raw: 'reasoning unsupported' } } })
      )
    ).toBe(true);
    expect(isReasoningUnsupportedError(400, { error: { message: 'Invalid model slug' } })).toBe(
      false
    );
    expect(
      isReasoningUnsupportedError(429, { error: { message: 'reasoning model rate limited' } })
    ).toBe(false);
    expect(
      isReasoningUnsupportedError(500, { error: { message: 'reasoning backend error' } })
    ).toBe(false);
  });

  it('retries exactly once without reasoning on 400/422 rejection and preserves other fields', async () => {
    const sentBodies: Record<string, any>[] = [];
    let calls = 0;

    const { response, retriedWithoutReasoning } = await fetchOpenRouterWithReasoningFallback(
      'https://openrouter.ai/api/v1/chat/completions',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'provider/no-reasoning',
          session_id: 'dc_chat_1_sticky',
          stream: true,
          reasoning: { enabled: false },
          messages: [{ role: 'user', content: 'Hello' }],
        }),
      },
      async (_url, init) => {
        calls += 1;
        sentBodies.push(JSON.parse(String(init?.body)));
        if (calls === 1) {
          return new Response(
            JSON.stringify({ error: { message: "Unsupported parameter 'reasoning'" } }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ choices: [{ message: { content: 'Hi.' } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    );

    expect(retriedWithoutReasoning).toBe(true);
    expect(response.ok).toBe(true);
    expect(sentBodies).toHaveLength(2);
    expect(sentBodies[0].reasoning).toEqual({ enabled: false });
    expect('reasoning' in sentBodies[1]).toBe(false);
    expect(sentBodies[1].session_id).toBe('dc_chat_1_sticky');
  });

  it('does not loop if the reasoning-omitted retry also fails with 400/422', async () => {
    let calls = 0;
    const { response, retriedWithoutReasoning } = await fetchOpenRouterWithReasoningFallback(
      'https://openrouter.ai/api/v1/chat/completions',
      {
        method: 'POST',
        body: JSON.stringify({
          model: 'provider/still-rejects',
          reasoning: { enabled: false },
          messages: [],
        }),
      },
      async () => {
        calls += 1;
        return new Response(
          JSON.stringify({ error: { message: 'Invalid reasoning configuration' } }),
          { status: 422, headers: { 'Content-Type': 'application/json' } }
        );
      }
    );

    expect(calls).toBe(2);
    expect(retriedWithoutReasoning).toBe(true);
    expect(response.status).toBe(422);
  });

  it('does not retry on unrelated 400/422 or non-400/422 errors', async () => {
    let calls = 0;
    const result = await fetchOpenRouterWithReasoningFallback(
      'https://openrouter.ai/api/v1/chat/completions',
      {
        method: 'POST',
        body: JSON.stringify({
          model: 'provider/bad-key',
          reasoning: { enabled: false },
          messages: [],
        }),
      },
      async () => {
        calls += 1;
        return new Response(JSON.stringify({ error: { message: 'Context length exceeded' } }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    );

    expect(calls).toBe(1);
    expect(result.retriedWithoutReasoning).toBe(false);
    expect(result.response.status).toBe(400);
    // Body must remain readable by caller when not retried
    const body = await result.response.json();
    expect(body.error.message).toBe('Context length exceeded');
  });

  it('stops retrying journal requests without looping when reasoning-omitted retry returns empty with finish_reason length', async () => {
    const sentBodies: Record<string, any>[] = [];
    const result = await executeJournalRequestWithRetry({
      apiKey: 'sk-test-key',
      primaryModel: 'provider/reasoning-reject',
      sessionId: 'dc_journal_77',
      systemInstruction: 'Journal sys',
      userPrompt: 'Events',
      promptCachingEnabled: true,
      maxRetries: 2,
      retryDelaysMs: [5, 5],
      sleepFn: async () => {},
      fetchFn: async (_url, init) => {
        sentBodies.push(JSON.parse(String(init?.body)));
        if (sentBodies.length === 1) {
          return new Response(
            JSON.stringify({ error: { message: 'Unknown parameter: reasoning' } }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: '' }, finish_reason: 'length' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      },
    });

    expect(sentBodies).toHaveLength(2);
    expect(sentBodies[0].reasoning).toEqual({ enabled: false });
    expect('reasoning' in sentBodies[1]).toBe(false);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/token limit/i);
    }
  });
});

