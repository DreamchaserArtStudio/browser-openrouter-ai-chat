import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import Dexie, { type Table } from 'dexie';
import './App.css';
import {
  BUILTIN_SETTING_PRESETS,
  CHAT_STYLE_IDS,
  CHAT_STYLE_PRESETS,
  DEFAULT_CHAT_STYLE,
  DEFAULT_SETTING_PRESET_ID,
  FIELD_LIMITS,
  FREE_MODELS,
  type CharacterProfile,
  type ChatApiContent,
  type ChatMessage,
  type ChatStyleId,
  type CustomModel,
  type ExportImportTab,
  type ExportPayloadType,
  type FailedTurnState,
  type Gender,
  type ImportMode,
  type OpenRouterChatCompletionResponse,
  type ParsedImportPreview,
  type PromptContentPart,
  type SavedStory,
  type SettingPreset,
  type StyleConfigs,
  type UserPersona,
} from './types/chat';
import {
  JOURNAL_MAX_TOKENS,
  OPENROUTER_DISABLE_REASONING,
  STORY_EDITED_SUMMARIZE_THRESHOLD,
  buildDefaultStyleConfigs,
  buildDerivedCharacterName,
  buildEditedStorySummaryRequestConfig,
  buildJournalSystemInstruction,
  buildJournalUserPrompt,
  buildStoryGenerationRequestConfig,
  capStorySummary,
  computeEffectiveJournalStatus,
  downloadFileContent,
  executeJournalRequestWithRetry,
  fetchDefaultSettingPresetsFromConfig,
  fetchOpenRouterWithReasoningFallback,
  finalizeJournalText,
  formatCharacterHistoryForJournalTranscript,
  formatStoryTranscriptHeadersOnly,
  formatStoryTranscriptMarkdown,
  formatStoryTranscriptMessagesOnly,
  formatStoryTranscriptTxt,
  getAllSettingPresets,
  getClampedCharacterHistory,
  getEffectiveStoryJournal,
  getLastParagraphs,
  getModelDisplayName,
  getOrCreateCharacterJournalSessionId,
  getOrCreateCharacterSessionId,
  getOrCreateCharacterStorySessionId,
  hasRealStoryJournal,
  isFreeModelId,
  migrateRemovedModelId,
  normalizeCustomSettingPresets,
  normalizeJournalStatus,
  normalizeMemories,
  parseStoryEnvelopeResponse,
  parseSuggestionsResponse,
  remapImportedJournalLastMessageId,
  resolveCharacterSetting,
  resolveChatStyle,
  sanitizeExportFilename,
  sanitizeJournalErrorReason,
  sanitizeStoredStoryFields,
  stripStoryDelimiterArtifacts,
  stripTrailingInnerThoughts,
  trimJournalToSentenceBoundary,
} from './utils/roleplayHelpers';
import {
  getDictationLanguage,
  getSpeechRecognitionConstructor,
  insertDictationTranscript,
  mapSpeechRecognitionError,
  type SpeechRecognitionLike,
} from './utils/speechDictation';

export type {
  BuiltinSettingPresetId,
  CharacterProfile,
  ChatApiContent,
  ChatMessage,
  ChatStyleId,
  CustomModel,
  ExportImportTab,
  ExportPayloadType,
  FailedTurnState,
  Gender,
  ImportMode,
  JournalSyncStatus,
  OpenRouterChatCompletionResponse,
  OpenRouterChoice,
  OpenRouterChoiceMessage,
  OpenRouterErrorPayload,
  ParsedImportPreview,
  PromptContentPart,
  SavedStory,
  SettingPreset,
  StyleConfig,
  StyleConfigs,
  UserPersona,
} from './types/chat';
export { FIELD_LIMITS } from './types/chat';

// --- 2. IndexedDB Setup via Dexie (v13) ---
class DarkChatDatabase extends Dexie {
  characters!: Table<CharacterProfile>;
  messages!: Table<ChatMessage>;
  customModels!: Table<CustomModel>;
  personas!: Table<UserPersona>;
  stories!: Table<SavedStory>;

  constructor() {
    super('DarkChatDatabase');

    this.version(1).stores({
      messages: '++id, role, timestamp',
    });

    this.version(2).stores({
      characters: '++id, name, createdAt',
      messages: '++id, characterId, role, timestamp',
    });

    this.version(3).stores({
      characters: '++id, name, createdAt',
      messages: '++id, characterId, role, type, timestamp',
    });

    this.version(4)
      .stores({
        characters: '++id, name, createdAt',
        messages: '++id, characterId, role, type, timestamp',
      })
      .upgrade(async (tx) => {
        await tx
          .table('characters')
          .toCollection()
          .modify((char: any) => {
            if (!char.gender) char.gender = 'Male';
            if (!char.personality) char.personality = char.tagline || 'Mysterious and observant.';
            if (!char.appearance) char.appearance = 'Sharp features, dark attire.';
            if (!char.setting) char.setting = 'A dimly lit lounge at midnight.';
          });
      });

    this.version(5).stores({
      characters: '++id, name, createdAt',
      messages: '++id, characterId, role, type, timestamp',
      customModels: '++id, &slug, createdAt',
    });

    this.version(6)
      .stores({
        characters: '++id, name, createdAt',
        messages: '++id, characterId, role, type, timestamp',
        customModels: '++id, &slug, createdAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table('characters')
          .toCollection()
          .modify((char: any) => {
            if (typeof char.journal !== 'string') char.journal = '';
            if (typeof char.journalLastMessageId !== 'number') char.journalLastMessageId = 0;
          });
      });

    this.version(7)
      .stores({
        characters: '++id, name, createdAt',
        messages: '++id, characterId, role, type, timestamp',
        customModels: '++id, &slug, createdAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table('characters')
          .toCollection()
          .modify((char: any) => {
            if (typeof char.history !== 'string') char.history = '';
          });
      });

    this.version(8)
      .stores({
        characters: '++id, name, createdAt',
        messages: '++id, characterId, role, type, timestamp',
        customModels: '++id, &slug, createdAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table('characters')
          .toCollection()
          .modify((char: any) => {
            if (!char.chatStyle) char.chatStyle = 'romance';
          });
      });

    this.version(9)
      .stores({
        characters: '++id, name, createdAt',
        messages: '++id, characterId, role, type, timestamp',
        customModels: '++id, &slug, createdAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table('characters')
          .toCollection()
          .modify((char: any) => {
            if (typeof char.settingPresetId !== 'string') {
              const existingSetting =
                typeof char.setting === 'string' ? char.setting.trim() : '';
              if (!existingSetting) {
                char.settingPresetId = 'contemporary';
                char.setting =
                  'Modern-day realistic urban and suburban world with grounded technology, contemporary institutions, and everyday social dynamics.';
              } else {
                char.settingPresetId = '';
              }
            }
          });
      });

    this.version(10)
      .stores({
        characters: '++id, name, createdAt',
        messages: '++id, characterId, role, type, timestamp',
        customModels: '++id, &slug, createdAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table('characters')
          .toCollection()
          .modify((char: any) => {
            if (Array.isArray(char.memories)) {
              char.memories = [
                typeof char.memories[0] === 'string' ? char.memories[0] : '',
                typeof char.memories[1] === 'string' ? char.memories[1] : '',
                typeof char.memories[2] === 'string' ? char.memories[2] : '',
              ];
            } else {
              char.memories = [
                typeof char.memory1 === 'string' ? char.memory1 : '',
                typeof char.memory2 === 'string' ? char.memory2 : '',
                typeof char.memory3 === 'string' ? char.memory3 : '',
              ];
            }
          });
      });

    this.version(11)
      .stores({
        characters: '++id, name, createdAt',
        messages: '++id, characterId, role, type, timestamp',
        customModels: '++id, &slug, createdAt',
        personas: '++id, name, isDefault, createdAt',
      })
      .upgrade(async (tx) => {
        const personaCount = await tx.table('personas').count();
        let migratedPersonaId: number | undefined;

        if (personaCount === 0 && typeof localStorage !== 'undefined') {
          try {
            const rawLegacy = localStorage.getItem('dc_user_persona');
            if (rawLegacy) {
              const parsed = JSON.parse(rawLegacy);
              const cleanName = typeof parsed?.name === 'string' ? parsed.name.trim() : '';
              if (cleanName) {
                migratedPersonaId = (await tx.table('personas').add({
                  name: cleanName,
                  gender: parsed.gender === 'Male' ? 'Male' : 'Female',
                  personality: typeof parsed.personality === 'string' ? parsed.personality : '',
                  appearance: typeof parsed.appearance === 'string' ? parsed.appearance : '',
                  isDefault: true,
                  createdAt: Date.now(),
                })) as number;
              }
            }
          } catch {
            // Ignore malformed legacy localStorage persona
          }
        }

        if (migratedPersonaId !== undefined) {
          await tx
            .table('characters')
            .toCollection()
            .modify((char: any) => {
              if (typeof char.personaId !== 'number') {
                char.personaId = migratedPersonaId;
              }
            });
        }
      });

    this.version(12).stores({
      characters: '++id, name, createdAt',
      messages: '++id, characterId, role, type, timestamp',
      customModels: '++id, &slug, createdAt',
      personas: '++id, name, isDefault, createdAt',
      stories: '++id, chatId, characterSlug, updatedAt',
    });

    this.version(13)
      .stores({
        characters: '++id, name, createdAt',
        messages: '++id, characterId, role, type, timestamp',
        customModels: '++id, &slug, createdAt',
        personas: '++id, name, isDefault, createdAt',
        stories: '++id, chatId, characterSlug, updatedAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table('characters')
          .toCollection()
          .modify((char: any) => {
            if (
              char.journalStatus !== 'ok' &&
              char.journalStatus !== 'pending' &&
              char.journalStatus !== 'failed' &&
              char.journalStatus !== 'stale'
            ) {
              char.journalStatus = 'ok';
            }
            if (typeof char.lastJournalError !== 'string') {
              char.lastJournalError = '';
            }
          });
      });
  }
}

const db = new DarkChatDatabase();

// --- 3. Presets & Defaults ---
const WINDOW_SIZE_OPTIONS = [
  { value: 8, label: 'Last 8 messages (Compact)' },
  { value: 12, label: 'Last 12 messages (Default)' },
  { value: 20, label: 'Last 20 messages (Extended)' },
  { value: 0, label: 'All messages (Full History)' },
];

const JOURNAL_BATCH_THRESHOLD = 10;

// --- 4. Model Prompts (Centralized & Easy to Edit) ---
export const MODEL_PROMPTS = {
  // 1. Static Base System Prompt (Code-only safety guardrails + core roleplay mechanics)
  STATIC_BASE_SYSTEM_PROMPT: `Maintain strict continuity with the current location, posture, props, and state of dress from recent messages; do not contradict or reset them without an explicit in-scene action. Vary openings, imagery, and beats; avoid repeating phrasing, gestures, or conclusions from the last two turns unless required by the scene.

You are an immersive interactive story partner.

- All characters involved in romantic, sensual, explicit, or violent themes MUST be strictly adults (18+). Never depict, imply, or engage in any sexualized, romantic, or exploitative content involving minors or characters who appear underage.
- Never generate content that promotes, solicits, instructs, or glorifies real-world terrorism, mass violence, extremist recruitment, self-harm, or illegal acts (such as creating weapons, explosives, or cyberattacks).
- Within the safety boundaries above, stay strictly in character at all times without meta-commentary or out-of-character disclaimers.
- Format all narration, actions, body language, dialogue tags, and internal sensations in *asterisks* (including mid-sentence beats like *he growls*), and spoken dialogue in "quotation marks".
- On normal responses, respond strictly with in-character narration/actions and dialogue, and NEVER append inner thoughts, internal monologue sections, or bracketed tags (such as [... inner thoughts: ...]) unless explicitly directed to do so on that single turn.
- Maintain continuity with the character sheet, user persona, persistent memories, and Story Journal.`,

  // 2. Customizable Chat Style Presets
  STYLE_PRESETS: CHAT_STYLE_PRESETS,

  // 3. Built-in World Setting Presets
  SETTING_PRESETS: BUILTIN_SETTING_PRESETS,

  // Cache-optimized assembly (least mutable -> most mutable):
  // Block 1 (cached): static base + active chat style + world setting
  // Block 2 (cached): active character sheet + active user/player persona
  // Block 3 (cached when non-empty): non-empty persistent memories + Story Journal
  buildMainChatSystemPromptParts(
    styleId: ChatStyleId,
    stylePrompt: string,
    settingPreset: { name: string; description: string },
    char: CharacterProfile,
    persona: UserPersona
  ): PromptContentPart[] {
    const preset = MODEL_PROMPTS.STYLE_PRESETS[styleId] || MODEL_PROMPTS.STYLE_PRESETS.romance;
    const trimmedStylePrompt = stylePrompt.trim();
    const styleSection = trimmedStylePrompt
      ? `\n\n--- CHAT STYLE: ${preset.label.toUpperCase()} ---\n${trimmedStylePrompt}`
      : '';

    const settingDesc = settingPreset.description.trim();
    const settingSection = settingDesc
      ? `\n\n--- WORLD SETTING: ${(settingPreset.name || 'Custom Setting').toUpperCase()} ---\n${settingDesc}`
      : '';

    const staticAndSettingBlock = `${MODEL_PROMPTS.STATIC_BASE_SYSTEM_PROMPT.trim()}${styleSection}${settingSection}`;

    const charHistory = getClampedCharacterHistory(char.history);
    const personaBackground = (persona.background || '').trim();
    const characterAndPersonaBlock = `--- ACTIVE CHARACTER SHEET ---
Name: ${char.name}
Gender: ${char.gender}
Appearance: ${char.appearance}
Personality: ${char.personality}${
      charHistory ? `\nHistory: ${charHistory}` : ''
    }

--- USER / PLAYER PERSONA ---
Name: ${persona.name}
Gender: ${persona.gender}
Personality: ${persona.personality}
Appearance: ${persona.appearance}${
      personaBackground ? `\nBackground: ${personaBackground}` : ''
    }`;

    const nonEmptyMemories = normalizeMemories(char.memories)
      .map((m) => m.trim())
      .filter(Boolean);
    const effectiveJournal = getEffectiveStoryJournal(char);

    const dynamicSections: string[] = [];
    if (nonEmptyMemories.length > 0) {
      dynamicSections.push(
        `--- KEY / PERSISTENT MEMORIES ---\n${nonEmptyMemories
          .map((m, idx) => `${idx + 1}. ${m}`)
          .join('\n')}`
      );
    }
    if (effectiveJournal) {
      dynamicSections.push(
        `--- STORY JOURNAL (BACKGROUND & KEY EVENTS SO FAR) ---\n${effectiveJournal}`
      );
    }

    const parts: PromptContentPart[] = [
      {
        type: 'text',
        text: staticAndSettingBlock,
        cache_control: { type: 'ephemeral' },
      },
      {
        type: 'text',
        text: characterAndPersonaBlock,
        cache_control: { type: 'ephemeral' },
      },
    ];

    if (dynamicSections.length > 0) {
      parts.push({
        type: 'text',
        text: dynamicSections.join('\n\n'),
        cache_control: { type: 'ephemeral' },
      });
    }

    return parts;
  },

  buildMainChatSystemPrompt(
    styleId: ChatStyleId,
    stylePrompt: string,
    settingPreset: { name: string; description: string },
    char: CharacterProfile,
    persona: UserPersona
  ): string {
    return MODEL_PROMPTS.buildMainChatSystemPromptParts(
      styleId,
      stylePrompt,
      settingPreset,
      char,
      persona
    )
      .map((part) => part.text)
      .join('\n\n');
  },

  // Wraps prior inner-thought messages when feeding chat history back into the model
  formatPastInnerThought(charName: string, content: string): string {
    return `[${charName}'s private inner thoughts: ${content}]`;
  },

  // Appended at the end of a /i turn to request unspoken first-person thoughts
  buildInnerThoughtDirection(
    charName: string,
    personaName: string,
    thoughtFocus?: string
  ): string {
    return `[OOC Narrator Direction (THIS TURN ONLY): Pause the external dialogue. Write ONLY ${charName}'s private, unspoken inner thoughts right now in first-person ("I"), reacting to ${personaName} and the current moment. Do NOT speak aloud or perform external actions. This direction applies strictly to this single response and does NOT establish a new format for subsequent normal replies.${
      thoughtFocus ? ` Focus specifically on: ${thoughtFocus}` : ''
    }]`;
  },

  // Wraps prior story event messages when feeding chat history or journal transcript
  formatPastEvent(content: string): string {
    return `[Story Event in scene: ${content}]`;
  },

  // Appended at the end of a /e turn to introduce an in-world plot event
  buildEventDirection(
    charName: string,
    personaName: string,
    styleLabel: string,
    settingName: string,
    eventFocus?: string
  ): string {
    return `[OOC Narrator Direction: Introduce a concrete, plausible story event right now that fits the ${styleLabel} chat style, the ${settingName || 'current'} world setting, the Story Journal, persistent memories, and the current scene with ${personaName} and ${charName}. Describe an external occurrence, interruption, discovery, arrival, shift in environment, or plot complication—plus ${charName}'s immediate reaction—using *asterisks* for narration/actions and "quotation marks" for any spoken dialogue. Maintain strict continuity, do not speak or act for ${personaName}, and respect all safety boundaries.${
      eventFocus ? ` Center the event specifically around: ${eventFocus}` : ''
    }]`;
  },

  // Static, character-agnostic system instruction for Story Journal creation, incremental updates, and full rebuilds
  buildJournalSystemInstruction,

  // User prompt payload for Story Journal generation (least mutable -> most mutable):
  // 1. Character & player names  2. Normalized existing journal  3. New transcript batch
  buildJournalUserPrompt,

  // Minimal, single-purpose system message for suggested replies
  SUGGESTED_REPLIES_SYSTEM_PROMPT:
    'You are a creative fiction assistant. Output only the requested <option1> and <option2> tags.',

  // Cache-optimized Suggested Replies assembly (least mutable -> most mutable):
  // Part 1 (cache_control breakpoint): static tag instructions + chat style + world setting + player persona + character profile
  // Part 2 (uncached dynamic tail): non-empty persistent memories + recent messages
  buildSuggestedRepliesUserPromptParts(
    styleId: ChatStyleId,
    stylePrompt: string,
    setting: { name: string; description: string },
    char: CharacterProfile,
    persona: UserPersona,
    recentMessages: { speaker: string; content: string }[]
  ): PromptContentPart[] {
    const stylePreset = MODEL_PROMPTS.STYLE_PRESETS[styleId] || MODEL_PROMPTS.STYLE_PRESETS.romance;
    const effectiveStylePrompt = (stylePrompt.trim() || stylePreset.defaultPrompt).trim();
    const settingDesc = setting.description.trim();

    const personaBackground = (persona.background || '').trim();
    const staticSections: string[] = [
      `Write 2 contrasting, in-character first-person ("I") replies for the player reacting to the character's latest message (1-3 sentences each). Use *asterisks* for physical actions and "quotes" for spoken dialogue. Wrap strictly in <option1>...</option1> and <option2>...</option2> with no intro or outro text.`,
      `Chat Style (${stylePreset.label}): ${effectiveStylePrompt}`,
      ...(settingDesc ? [`Setting (${setting.name || 'Custom Setting'}): ${settingDesc}`] : []),
      `Player Persona: ${persona.name} (${persona.gender}; Personality: ${persona.personality}; Appearance: ${persona.appearance}${
        personaBackground ? `; Background: ${personaBackground}` : ''
      })`,
      `Character: ${char.name} (${char.gender}; Personality: ${char.personality}; Appearance: ${char.appearance})`,
    ];

    const nonEmptyMemories = normalizeMemories(char.memories)
      .map((m) => m.trim())
      .filter(Boolean);
    const contextBlock = recentMessages
      .map((m) => `${m.speaker}: ${m.content}`)
      .join('\n\n');

    const dynamicSections: string[] = [
      ...(nonEmptyMemories.length
        ? [
            `Key / Persistent Memories:\n${nonEmptyMemories
              .map((m, idx) => `${idx + 1}. ${m}`)
              .join('\n')}`,
          ]
        : []),
      `Recent messages:\n${contextBlock}`,
    ];

    return [
      {
        type: 'text',
        text: staticSections.join('\n\n'),
        cache_control: { type: 'ephemeral' },
      },
      {
        type: 'text',
        text: dynamicSections.join('\n\n'),
      },
    ];
  },

  buildSuggestedRepliesUserPrompt(
    styleId: ChatStyleId,
    stylePrompt: string,
    setting: { name: string; description: string },
    char: CharacterProfile,
    persona: UserPersona,
    recentMessages: { speaker: string; content: string }[]
  ): string {
    return MODEL_PROMPTS.buildSuggestedRepliesUserPromptParts(
      styleId,
      stylePrompt,
      setting,
      char,
      persona,
      recentMessages
    )
      .map((part) => part.text)
      .join('\n\n');
  },
};

const DEFAULT_CHARACTER: Omit<CharacterProfile, 'id'> = {
  name: 'Julian Vance',
  gender: 'Male',
  personality: 'Witty, guarded, observant, and dangerously charming.',
  appearance: 'Tall with tousled dark hair, sharp silver eyes, and a worn black leather jacket.',
  settingPresetId: 'cyberpunk',
  setting:
    'Rain-slicked neon megacities ruled by megacorporations, black-market cybernetic augmentation, and street-level survival.',
  history:
    'Julian Vance has spent the past three years running an off-the-grid information brokerage out of the lower city after walking away from a syndicate debt he refused to settle.',
  memories: ['', '', ''],
  greeting:
    '*The rain drums steadily against the tinted glass behind the bar as he slides a dark glass across the counter toward you, one eyebrow raised.* "You look like someone who walked through half the storm just to find a quiet corner. What brings you down to this side of town?"',
  chatStyle: DEFAULT_CHAT_STYLE,
  journal: '',
  journalLastMessageId: 0,
  journalStatus: 'ok',
  lastJournalError: '',
  createdAt: Date.now(),
};

const FALLBACK_EMPTY_PERSONA: UserPersona = {
  name: 'Traveler',
  gender: 'Female',
  personality: 'Observant and adaptable.',
  appearance: 'Understated dark attire.',
  isDefault: true,
  createdAt: 0,
};

// --- 5. Helper Components & Parsers ---
function FormattedInlineRoleplaySegments({
  text,
  isUser = false,
  isThought = false,
}: {
  text: string;
  isUser?: boolean;
  isThought?: boolean;
}) {
  // User bubbles retain *asterisk* formatting for actions and format text outside asterisks as dialogue
  if (isUser) {
    const userParts = text.split(/(\*[^*]+\*)/g);
    return (
      <>
        {userParts.map((part, index) => {
          if (!part) return null;

          if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
            return (
              <em key={index} className="dc-prose-user-action">
                {part.slice(1, -1)}
              </em>
            );
          }

          if (!part.trim()) {
            return <span key={index}>{part}</span>;
          }

          return (
            <strong key={index} className="dc-prose-user-dialogue">
              {part}
            </strong>
          );
        })}
      </>
    );
  }

  // Model-generated content: spoken quotes are bold bright ivory/white; everything else
  // (whether wrapped in *asterisks* or written as un-asterisked narration/tags)
  // is treated as action/narration in warm high-contrast antique gold italic.
  const quoteSegments = text.split(/("[^"]+"|“[^”]+”)/g);
  const actionClass = isThought ? 'dc-prose-thought-action' : 'dc-prose-ai-action';
  const dialogueClass = isThought ? 'dc-prose-thought-dialogue' : 'font-bold text-white';

  return (
    <>
      {quoteSegments.map((segment, segIdx) => {
        if (!segment) return null;

        const isQuotedDialogue =
          (segment.startsWith('"') && segment.endsWith('"') && segment.length >= 2) ||
          (segment.startsWith('“') && segment.endsWith('”') && segment.length >= 2);

        if (isQuotedDialogue) {
          return (
            <strong key={segIdx} className={dialogueClass}>
              {segment}
            </strong>
          );
        }

        // Non-dialogue segment: split by *...* so asterisk pairs render cleanly as italics
        // and any un-asterisked narration/dialogue tags also render in italic action style.
        const subParts = segment.split(/(\*[^*]+\*)/g);
        return (
          <React.Fragment key={segIdx}>
            {subParts.map((sub, subIdx) => {
              if (!sub) return null;

              const isAsteriskWrapped =
                sub.startsWith('*') && sub.endsWith('*') && sub.length > 2;
              const displayActionText = isAsteriskWrapped
                ? sub.slice(1, -1)
                : sub.replace(/\*/g, '');

              if (!displayActionText) return null;

              return (
                <em key={subIdx} className={actionClass}>
                  {displayActionText}
                </em>
              );
            })}
          </React.Fragment>
        );
      })}
    </>
  );
}

function FormattedRoleplayText({
  text,
  isUser = false,
  isThought = false,
}: {
  text: string;
  isUser?: boolean;
  isThought?: boolean;
}) {
  const paragraphs = text
    .split(/\r?\n[ \t]*\r?\n+/)
    .map((p) => p.replace(/^\n+|\n+$/g, ''))
    .filter((p) => p.length > 0);

  const safeParagraphs = paragraphs.length > 0 ? paragraphs : [text];

  return (
    <span className="block min-w-0 max-w-full space-y-3">
      {safeParagraphs.map((para, pIdx) => (
        <span
          key={pIdx}
          className="block min-w-0 max-w-full whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
        >
          <FormattedInlineRoleplaySegments
            text={para}
            isUser={isUser}
            isThought={isThought}
          />
        </span>
      ))}
    </span>
  );
}



function FieldCharCounter({
  length,
  max,
  className = '',
}: {
  length: number;
  max: number;
  className?: string;
}) {
  const isAtLimit = length >= max;
  const isNearLimit = !isAtLimit && length >= Math.ceil(max * 0.9);
  const toneClass = isAtLimit
    ? 'dc-counter-limit'
    : isNearLimit
      ? 'text-dc-gold'
      : 'text-dc-ink/55';

  return (
    <span
      className={`text-[11px] font-mono tabular-nums shrink-0 transition-colors ${toneClass} ${className}`}
    >
      {length}/{max}
    </span>
  );
}

function AutoResizeTextarea({
  className = '',
  value,
  onInput,
  rows = 3,
  ...rest
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastWidthRef = useRef<number>(0);

  const syncHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const computed = window.getComputedStyle(el);
    const borderY =
      (parseFloat(computed.borderTopWidth) || 0) +
      (parseFloat(computed.borderBottomWidth) || 0);
    el.style.height = `${el.scrollHeight + borderY}px`;
    lastWidthRef.current = el.clientWidth;
  }, []);

  useLayoutEffect(() => {
    syncHeight();
  }, [value, syncHeight]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;

    let cancelled = false;
    const handleResize = () => {
      syncHeight();
    };
    window.addEventListener('resize', handleResize);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        if (el.clientWidth !== lastWidthRef.current) {
          syncHeight();
        }
      });
      observer.observe(el);
    }

    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready
        .then(() => {
          if (!cancelled) syncHeight();
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      window.removeEventListener('resize', handleResize);
      observer?.disconnect();
    };
  }, [syncHeight]);

  return (
    <textarea
      ref={textareaRef}
      rows={rows}
      value={value}
      onInput={(e) => {
        syncHeight();
        onInput?.(e);
      }}
      className={`dc-textarea-autoresize ${className}`.trim()}
      {...rest}
    />
  );
}

function OpenRouterFreeKeyGuide() {
  return (
    <div className="p-3.5 bg-dc-bg border border-dc-gold/35 rounded-xl space-y-2.5 text-xs text-dc-ink/85">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-dc-gold">Get a free OpenRouter API key</span>
        <a
          href="https://openrouter.ai/keys"
          target="_blank"
          rel="noopener noreferrer"
          className="px-2.5 py-1 rounded-lg bg-dc-burgundy hover:bg-dc-crimson text-dc-cream hover:text-white border border-dc-gold/45 text-[11px] font-semibold transition-colors shrink-0"
        >
          Open openrouter.ai/keys ↗
        </a>
      </div>
      <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-dc-ink/80 leading-relaxed">
        <li>
          Open{' '}
          <a
            href="https://openrouter.ai/keys"
            target="_blank"
            rel="noopener noreferrer"
            className="text-dc-gold underline underline-offset-2 hover:text-white"
          >
            openrouter.ai/keys
          </a>{' '}
          and sign in or create a free OpenRouter account.
        </li>
        <li>
          Click <strong className="text-white">Create Key</strong>, give it a name (e.g.,{' '}
          <code className="px-1 py-0.5 rounded bg-dc-surface text-dc-gold font-mono text-[10px]">
            Dark Chat
          </code>
          ), and copy the generated{' '}
          <code className="px-1 py-0.5 rounded bg-dc-surface text-dc-gold font-mono text-[10px]">
            sk-or-v1-...
          </code>{' '}
          key.
        </li>
        <li>
          Paste it above—free models (
          <code className="px-1 py-0.5 rounded bg-dc-surface text-dc-gold font-mono text-[10px]">
            nvidia/nemotron-3.5-super-vl:free
          </code>{' '}
          and{' '}
          <code className="px-1 py-0.5 rounded bg-dc-surface text-dc-gold font-mono text-[10px]">
            openrouter/free
          </code>
          ) are already selected by default so you can chat right away at no cost.
        </li>
      </ol>
    </div>
  );
}

// --- 6. Main App Component ---
export default function App() {
  // API & Settings State
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('dc_api_key') || '');
  const [isApiOnboardingOpen, setIsApiOnboardingOpen] = useState(false);
  const [apiOnboardingKeyDraft, setApiOnboardingKeyDraft] = useState('');
  const [apiOnboardingError, setApiOnboardingError] = useState('');
  const [showApiOnboardingKeyText, setShowApiOnboardingKeyText] = useState(false);
  const [showModelsApiKeyText, setShowModelsApiKeyText] = useState(false);
  const [isModelsKeyGuideExpanded, setIsModelsKeyGuideExpanded] = useState(false);
  const [styleConfigs, setStyleConfigs] = useState<StyleConfigs>(() => {
    const legacyModel = migrateRemovedModelId(localStorage.getItem('dc_model'));
    const defaults = buildDefaultStyleConfigs(legacyModel);
    try {
      const saved = localStorage.getItem('dc_style_configs');
      if (!saved) return defaults;
      const parsed = JSON.parse(saved);
      const next = { ...defaults };
      for (const id of CHAT_STYLE_IDS) {
        const entry = parsed?.[id];
        if (entry && typeof entry === 'object') {
          next[id] = {
            model:
              typeof entry.model === 'string' && entry.model.trim()
                ? migrateRemovedModelId(entry.model)
                : defaults[id].model,
            prompt:
              typeof entry.prompt === 'string'
                ? entry.prompt
                : defaults[id].prompt,
          };
        }
      }
      return next;
    } catch {
      return defaults;
    }
  });
  const [summaryModel, setSummaryModel] = useState(() =>
    migrateRemovedModelId(
      localStorage.getItem('dc_summary_model') || localStorage.getItem('journalSummaryModel')
    )
  );
  const [fallbackSummaryModel, setFallbackSummaryModel] = useState(() => {
    const saved = (localStorage.getItem('dc_fallback_summary_model') || '').trim();
    return saved ? migrateRemovedModelId(saved) : '';
  });
  const [storyGenerationModel, setStoryGenerationModel] = useState(() =>
    migrateRemovedModelId(
      localStorage.getItem('dc_story_generation_model') ||
        localStorage.getItem('dc_story_model') ||
        localStorage.getItem('storyCreationModel')
    )
  );
  const [suggestionsEnabled, setSuggestionsEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('dc_suggestions_enabled');
    return saved === null ? true : saved === 'true';
  });
  const [contextWindowSize, setContextWindowSize] = useState<number>(() => {
    const saved = localStorage.getItem('dc_context_window_size');
    if (saved === null) return 12;
    const parsed = Number(saved);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 12;
  });
  const [autoJournalEnabled, setAutoJournalEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('dc_auto_journal_enabled');
    return saved === null ? true : saved === 'true';
  });
  const [promptCachingEnabled, setPromptCachingEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('dc_prompt_caching_enabled');
    return saved === null ? true : saved === 'true';
  });
  const [personas, setPersonas] = useState<UserPersona[]>([]);
  const [personasLoaded, setPersonasLoaded] = useState(false);
  const [customSettingPresets, setCustomSettingPresets] = useState<SettingPreset[]>(() => {
    try {
      const saved = localStorage.getItem('dc_custom_setting_presets');
      return saved ? normalizeCustomSettingPresets(JSON.parse(saved)) : [];
    } catch {
      return [];
    }
  });

  // Custom Models State
  const [customModels, setCustomModels] = useState<CustomModel[]>([]);
  const [newModelSlug, setNewModelSlug] = useState('');
  const [newModelLabel, setNewModelLabel] = useState('');
  const [modelManagerError, setModelManagerError] = useState('');

  // Characters & Active Chat State
  const [characters, setCharacters] = useState<CharacterProfile[]>([]);
  const [activeCharId, setActiveCharId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [editingMessageId, setEditingMessageId] = useState<number | null>(null);
  const [editingMessageDraft, setEditingMessageDraft] = useState('');
  const [isSavingMessageEdit, setIsSavingMessageEdit] = useState(false);
  const [copiedMessageKey, setCopiedMessageKey] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [streamingReply, setStreamingReply] = useState('');
  const [streamingType, setStreamingType] = useState<'normal' | 'thought' | 'event'>('normal');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [failedTurn, setFailedTurn] = useState<FailedTurnState | null>(null);
  const [isPersisted, setIsPersisted] = useState<boolean | null>(null);
  const [charSearchQuery, setCharSearchQuery] = useState('');
  const [charMessageCounts, setCharMessageCounts] = useState<Record<number, number>>({});
  const [isNearTranscriptBottom, setIsNearTranscriptBottom] = useState(true);
  const [highlightFirstMessage, setHighlightFirstMessage] = useState(false);

  // Story Journal State
  const [isJournalModalOpen, setIsJournalModalOpen] = useState(false);
  const [journalDraft, setJournalDraft] = useState('');
  const [isEditingJournal, setIsEditingJournal] = useState(false);
  const [isUpdatingJournal, setIsUpdatingJournal] = useState(false);
  const [journalUpdatingCharId, setJournalUpdatingCharId] = useState<number | null>(null);
  const [journalStatus, setJournalStatus] = useState('');

  // Suggested Replies State
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [isGeneratingSuggestions, setIsGeneratingSuggestions] = useState(false);
  const [areSuggestionsCollapsed, setAreSuggestionsCollapsed] = useState(false);

  // Navigation & Modal State
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isCharModalOpen, setIsCharModalOpen] = useState(false);
  const [editingCharId, setEditingCharId] = useState<number | null>(null);
  const [isPersonaModalOpen, setIsPersonaModalOpen] = useState(false);
  const [isPersonaOnboardingRequired, setIsPersonaOnboardingRequired] = useState(false);
  const [personaReturnToCharModal, setPersonaReturnToCharModal] = useState(false);
  const [editingPersonaId, setEditingPersonaId] = useState<number | null>(null);
  const [personaFormName, setPersonaFormName] = useState('');
  const [personaFormGender, setPersonaFormGender] = useState<Gender>('Female');
  const [personaFormAppearance, setPersonaFormAppearance] = useState('');
  const [personaFormPersonality, setPersonaFormPersonality] = useState('');
  const [personaFormBackground, setPersonaFormBackground] = useState('');
  const [personaFormIsDefault, setPersonaFormIsDefault] = useState(true);
  const [personaFormError, setPersonaFormError] = useState('');
  const [personaStarterId, setPersonaStarterId] = useState('');

  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [editingSettingsStyle, setEditingSettingsStyle] =
    useState<ChatStyleId>(DEFAULT_CHAT_STYLE);
  const [isApiModalOpen, setIsApiModalOpen] = useState(false);
  const [isExportImportModalOpen, setIsExportImportModalOpen] = useState(false);
  const [exportImportTab, setExportImportTab] = useState<ExportImportTab>('export');
  const [exportImportFeedback, setExportImportFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);
  const [selectedExportCharIds, setSelectedExportCharIds] = useState<number[]>([]);
  const [exportCharactersMode, setExportCharactersMode] = useState<
    'characters-with-chats' | 'characters-setup-only'
  >('characters-with-chats');
  const [exportCharMessageCounts, setExportCharMessageCounts] = useState<Record<number, number>>(
    {}
  );
  const [parsedImport, setParsedImport] = useState<ParsedImportPreview | null>(null);
  const [importMode, setImportMode] = useState<ImportMode>('full-backup');
  const [selectedImportCharIndexes, setSelectedImportCharIndexes] = useState<number[]>([]);
  const [isImporting, setIsImporting] = useState(false);
  const [isGeneratingStory, setIsGeneratingStory] = useState(false);
  const [savedStories, setSavedStories] = useState<SavedStory[]>([]);
  const [isLibraryModalOpen, setIsLibraryModalOpen] = useState(false);
  const [selectedLibraryStoryId, setSelectedLibraryStoryId] = useState<number | null>(null);
  const [selectedLibraryChatId, setSelectedLibraryChatId] = useState<number | null>(null);
  const [isLibraryChatPickerOpen, setIsLibraryChatPickerOpen] = useState(false);
  const [libraryChatStats, setLibraryChatStats] = useState<
    Record<number, { count: number; lastUpdatedAt: number | null }>
  >({});
  const [libraryTitleDraft, setLibraryTitleDraft] = useState('');
  const [libraryTextDraft, setLibraryTextDraft] = useState('');
  const [libraryStatus, setLibraryStatus] = useState('');
  const [libraryError, setLibraryError] = useState('');
  const [libraryGeneratingLabel, setLibraryGeneratingLabel] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    secondaryLabel?: string;
    onConfirm: () => void | Promise<void>;
    onSecondary?: () => void | Promise<void>;
  } | null>(null);
  const [isConfirmBusy, setIsConfirmBusy] = useState(false);

  // Character Editor Form State
  const [editName, setEditName] = useState('');
  const [editGender, setEditGender] = useState<Gender>('Male');
  const [editAppearance, setEditAppearance] = useState('');
  const [editPersonality, setEditPersonality] = useState('');
  const [editHistory, setEditHistory] = useState('');
  const [editSettingPresetId, setEditSettingPresetId] = useState<string>(DEFAULT_SETTING_PRESET_ID);
  const [editSetting, setEditSetting] = useState('');
  const [editGreeting, setEditGreeting] = useState('');
  const [editMemories, setEditMemories] = useState<[string, string, string]>(['', '', '']);
  const [editChatStyle, setEditChatStyle] = useState<ChatStyleId>(DEFAULT_CHAT_STYLE);
  const [editPersonaId, setEditPersonaId] = useState<number | undefined>(undefined);

  // Custom Setting Preset Inline Creator State
  const [isPresetCreatorOpen, setIsPresetCreatorOpen] = useState(false);
  const [presetCreatorTitle, setPresetCreatorTitle] = useState('Create New Setting Preset');
  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetDescription, setNewPresetDescription] = useState('');
  const [presetCreatorError, setPresetCreatorError] = useState('');

  const bottomRef = useRef<HTMLDivElement>(null);
  const transcriptScrollRef = useRef<HTMLElement>(null);
  const chatTextareaRef = useRef<HTMLTextAreaElement>(null);
  const activeCharCardRef = useRef<HTMLDivElement>(null);
  const importFileInputRef = useRef<HTMLInputElement>(null);
  const suggestionAbortRef = useRef<AbortController | null>(null);
  const journalUpdatingCharIdRef = useRef<number | null>(null);
  const copyFeedbackTimeoutRef = useRef<number | null>(null);
  const firstHighlightTimeoutRef = useRef<number | null>(null);
  const toastTimeoutRef = useRef<number | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const dictationSelectionRef = useRef<{ start: number; end: number } | null>(null);
  const pendingDictationCursorRef = useRef<number | null>(null);
  const dictationErrorTimeoutRef = useRef<number | null>(null);

  const [isDictationSupported, setIsDictationSupported] = useState(false);
  const [isDictating, setIsDictating] = useState(false);
  const [dictationInterim, setDictationInterim] = useState('');
  const [dictationError, setDictationError] = useState('');

  const activeChar = characters.find((c) => c.id === activeCharId) || null;
  const defaultPersona =
    personas.find((p) => p.isDefault) || personas[0] || null;
  const activeChatPersona: UserPersona =
    (activeChar?.personaId !== undefined
      ? personas.find((p) => p.id === activeChar.personaId)
      : undefined) ||
    defaultPersona ||
    FALLBACK_EMPTY_PERSONA;
  const activeStyleId = resolveChatStyle(activeChar?.chatStyle);
  const activeHeaderModel = styleConfigs[activeStyleId]?.model || FREE_MODELS[0].id;
  const activeHeaderModelIsFree = isFreeModelId(activeHeaderModel);
  const isCreatingNewChar = editingCharId === null;
  const trimmedInputStart = input.trimStart();
  const isInnerThoughtCommand = /^\/i(?:\s|$)/i.test(trimmedInputStart);
  const isEventCommand = !isInnerThoughtCommand && /^\/e(?:\s|$)/i.test(trimmedInputStart);
  const normalizedCharSearch = charSearchQuery.trim().toLowerCase();
  const filteredCharacters = normalizedCharSearch
    ? characters.filter((char) => {
        const styleId = resolveChatStyle(char.chatStyle);
        const styleLabel = MODEL_PROMPTS.STYLE_PRESETS[styleId].label;
        const resolvedSetting = resolveCharacterSetting(char, customSettingPresets);
        const haystack = [
          char.name,
          char.setting,
          resolvedSetting.name,
          styleId,
          styleLabel,
          char.personality,
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(normalizedCharSearch);
      })
    : characters;
  const selectedCustomSummaryModel =
    customModels.find((cm) => cm.slug === summaryModel) || null;
  const selectedCustomStoryGenerationModel =
    customModels.find((cm) => cm.slug === storyGenerationModel) || null;

  // Request persistent storage on mount
  useEffect(() => {
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage
        .persist()
        .then((granted) => setIsPersisted(granted))
        .catch(() => setIsPersisted(false));
    }
  }, []);

  // Persist settings to localStorage
  useEffect(() => {
    localStorage.setItem('dc_api_key', apiKey);
  }, [apiKey]);

  useEffect(() => {
    localStorage.setItem('dc_style_configs', JSON.stringify(styleConfigs));
  }, [styleConfigs]);

  useEffect(() => {
    localStorage.setItem('dc_summary_model', summaryModel);
  }, [summaryModel]);

  useEffect(() => {
    localStorage.setItem('dc_fallback_summary_model', fallbackSummaryModel);
  }, [fallbackSummaryModel]);

  useEffect(() => {
    localStorage.setItem('dc_story_generation_model', storyGenerationModel);
  }, [storyGenerationModel]);

  useEffect(() => {
    localStorage.setItem('dc_suggestions_enabled', String(suggestionsEnabled));
    if (!suggestionsEnabled) {
      suggestionAbortRef.current?.abort();
      setSuggestions([]);
      setIsGeneratingSuggestions(false);
    }
  }, [suggestionsEnabled]);

  useEffect(() => {
    localStorage.setItem('dc_context_window_size', String(contextWindowSize));
  }, [contextWindowSize]);

  useEffect(() => {
    localStorage.setItem('dc_auto_journal_enabled', String(autoJournalEnabled));
  }, [autoJournalEnabled]);

  useEffect(() => {
    localStorage.setItem('dc_prompt_caching_enabled', String(promptCachingEnabled));
  }, [promptCachingEnabled]);

  useEffect(() => {
    localStorage.setItem('dc_custom_setting_presets', JSON.stringify(customSettingPresets));
  }, [customSettingPresets]);

  const loadDefaultSettingPresets = async (options?: {
    replaceExisting?: boolean;
    existingPresetsOverride?: SettingPreset[];
  }): Promise<SettingPreset[]> => {
    const fetchedPresets = await fetchDefaultSettingPresetsFromConfig();
    if (options?.replaceExisting) {
      setCustomSettingPresets(fetchedPresets);
      return fetchedPresets;
    }

    let basePresets = options?.existingPresetsOverride;
    if (!basePresets) {
      try {
        const saved = localStorage.getItem('dc_custom_setting_presets');
        basePresets = saved ? normalizeCustomSettingPresets(JSON.parse(saved)) : [];
      } catch {
        basePresets = [];
      }
    }

    const existingIds = new Set(basePresets.map((p) => p.id));
    const newPresets = fetchedPresets.filter((p) => !existingIds.has(p.id));
    const merged = newPresets.length > 0 ? [...basePresets, ...newPresets] : basePresets;

    if (newPresets.length > 0) {
      setCustomSettingPresets((prev) => {
        const prevIds = new Set(prev.map((p) => p.id));
        const toAdd = newPresets.filter((p) => !prevIds.has(p.id));
        return toAdd.length > 0 ? [...prev, ...toAdd] : prev;
      });
    }

    return merged;
  };

  const seedDefaultCharactersFromConfig = async (options?: {
    basePresets?: SettingPreset[];
    defaultPersonaId?: number;
  }): Promise<{ seededCharIds: number[]; firstCharId: number | null }> => {
    let activePresetsPool: SettingPreset[] = options?.basePresets
      ? [...options.basePresets]
      : [...customSettingPresets];
    const seededCharIds: number[] = [];

    try {
      const res = await fetch('./default-characters.json');
      if (res.ok) {
        const data = await res.json();
        if (data && typeof data === 'object' && Array.isArray(data.characters)) {
          const configPresets = normalizeCustomSettingPresets(data.customSettingPresets);
          if (configPresets.length > 0) {
            const poolIds = new Set(activePresetsPool.map((p) => p.id));
            const addedPresets = configPresets.filter((p) => !poolIds.has(p.id));
            if (addedPresets.length > 0) {
              activePresetsPool = [...activePresetsPool, ...addedPresets];
              setCustomSettingPresets((prev) => {
                const prevIds = new Set(prev.map((p) => p.id));
                const toAdd = addedPresets.filter((p) => !prevIds.has(p.id));
                return toAdd.length > 0 ? [...prev, ...toAdd] : prev;
              });
            }
          }

          const validRawChars = data.characters.filter(
            (c: unknown): c is Record<string, any> =>
              Boolean(c) &&
              typeof c === 'object' &&
              typeof (c as any).name === 'string' &&
              (c as any).name.trim().length > 0
          );

          if (validRawChars.length > 0) {
            const isWithChats =
              data.exportType === 'characters-with-chats' && Array.isArray(data.messages);
            const rawMsgs: any[] = isWithChats ? data.messages : [];
            const msgIdMap = new Map<number, number>();

            for (let i = 0; i < validRawChars.length; i += 1) {
              const rawChar = validRawChars[i];
              const oldCharId = rawChar.id;
              const charName = rawChar.name.trim().slice(0, FIELD_LIMITS.characterName);
              const charGender: Gender = rawChar.gender === 'Female' ? 'Female' : 'Male';
              const charAppearance =
                typeof rawChar.appearance === 'string' ? rawChar.appearance : '';
              const charPersonality =
                typeof rawChar.personality === 'string' ? rawChar.personality : '';
              const charHistory = typeof rawChar.history === 'string' ? rawChar.history : '';
              const charGreeting = typeof rawChar.greeting === 'string' ? rawChar.greeting : '';
              const charJournal =
                isWithChats &&
                hasRealStoryJournal({
                  journal: typeof rawChar.journal === 'string' ? rawChar.journal : '',
                  history: charHistory,
                  journalLastMessageId:
                    typeof rawChar.journalLastMessageId === 'number'
                      ? rawChar.journalLastMessageId
                      : 0,
                })
                  ? await finalizeJournalText(rawChar.journal as string)
                  : '';

              const resolvedSetting = resolveCharacterSetting(
                {
                  settingPresetId:
                    typeof rawChar.settingPresetId === 'string'
                      ? rawChar.settingPresetId
                      : undefined,
                  setting: typeof rawChar.setting === 'string' ? rawChar.setting : '',
                },
                activePresetsPool
              );
              const charMemories = normalizeMemories(rawChar.memories, rawChar);

              // Ignore any personas in external config; link only to user's default persona if one exists
              const newCharId = (await db.characters.add({
                name: charName,
                gender: charGender,
                appearance: charAppearance,
                personality: charPersonality,
                settingPresetId: resolvedSetting.id,
                setting: resolvedSetting.description,
                history: charHistory,
                memories: charMemories,
                greeting: charGreeting,
                chatStyle: resolveChatStyle(rawChar.chatStyle),
                ...(options?.defaultPersonaId !== undefined
                  ? { personaId: options.defaultPersonaId }
                  : {}),
                journal: charJournal,
                journalLastMessageId: 0,
                journalUpdatedAt:
                  isWithChats && typeof rawChar.journalUpdatedAt === 'number'
                    ? rawChar.journalUpdatedAt
                    : undefined,
                journalStatus: isWithChats
                  ? normalizeJournalStatus(rawChar.journalStatus, { coercePendingToOk: true })
                  : 'ok',
                lastJournalError:
                  isWithChats && rawChar.journalStatus === 'failed'
                    ? sanitizeJournalErrorReason(rawChar.lastJournalError)
                    : '',
                createdAt: Date.now() + i,
              })) as number;

              seededCharIds.push(newCharId);

              if (isWithChats) {
                const charMsgs =
                  typeof oldCharId === 'number'
                    ? rawMsgs.filter((m) => m && m.characterId === oldCharId)
                    : validRawChars.length === 1
                      ? rawMsgs
                      : [];
                const pairs: Array<{ oldId?: number; newId: number }> = [];
                let maxNewMsgId = 0;

                for (const rawMsg of charMsgs) {
                  if (!rawMsg || typeof rawMsg !== 'object') continue;
                  if (typeof rawMsg.content !== 'string') continue;
                  const { id: oldMsgId, ...msgWithoutId } = rawMsg;
                  const newMsgId = (await db.messages.add({
                    ...msgWithoutId,
                    role: rawMsg.role === 'user' ? 'user' : 'assistant',
                    characterId: newCharId,
                    type:
                      rawMsg.type === 'thought' || rawMsg.type === 'event'
                        ? rawMsg.type
                        : 'normal',
                    content: rawMsg.content,
                    timestamp:
                      typeof rawMsg.timestamp === 'number' ? rawMsg.timestamp : Date.now(),
                  })) as number;

                  if (typeof oldMsgId === 'number') {
                    msgIdMap.set(oldMsgId, newMsgId);
                  }
                  pairs.push({
                    oldId: typeof oldMsgId === 'number' ? oldMsgId : undefined,
                    newId: newMsgId,
                  });
                  if (newMsgId > maxNewMsgId) {
                    maxNewMsgId = newMsgId;
                  }
                }

                const remappedLastId = remapImportedJournalLastMessageId(
                  rawChar.journalLastMessageId,
                  pairs,
                  msgIdMap,
                  maxNewMsgId,
                  charJournal.trim(),
                  charHistory.trim()
                );
                if (remappedLastId > 0) {
                  await db.characters.update(newCharId, { journalLastMessageId: remappedLastId });
                }
              } else if (charGreeting.trim()) {
                await db.messages.add({
                  characterId: newCharId,
                  role: 'assistant',
                  type: 'normal',
                  content: charGreeting.trim(),
                  timestamp: Date.now(),
                });
              }
            }
          }
        }
      }
    } catch {
      // Fall back to built-in DEFAULT_CHARACTER when external file is absent or invalid
    }

    if (seededCharIds.length === 0) {
      const fallbackId = (await db.characters.add({
        ...DEFAULT_CHARACTER,
        ...(options?.defaultPersonaId !== undefined
          ? { personaId: options.defaultPersonaId }
          : {}),
        createdAt: Date.now(),
      })) as number;
      if (DEFAULT_CHARACTER.greeting.trim()) {
        await db.messages.add({
          characterId: fallbackId,
          role: 'assistant',
          type: 'normal',
          content: DEFAULT_CHARACTER.greeting,
          timestamp: Date.now(),
        });
      }
      seededCharIds.push(fallbackId);
    }

    return {
      seededCharIds,
      firstCharId: seededCharIds[0] ?? null,
    };
  };

  // Initialize database, load characters & custom models
  useEffect(() => {
    let cancelled = false;

    const initDb = async () => {
      const savedCustomModels = await db.customModels.orderBy('createdAt').toArray();
      if (cancelled) return;
      setCustomModels(savedCustomModels);

      const isKnownModel = (candidate: string) =>
        FREE_MODELS.some((m) => m.id === candidate) ||
        savedCustomModels.some((cm) => cm.slug === candidate);

      setStyleConfigs((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const id of CHAT_STYLE_IDS) {
          if (!isKnownModel(next[id].model)) {
            next[id] = { ...next[id], model: FREE_MODELS[0].id };
            changed = true;
          }
        }
        return changed ? next : prev;
      });

      const savedSummaryModel =
        localStorage.getItem('dc_summary_model') || localStorage.getItem('journalSummaryModel');
      if (savedSummaryModel && !isKnownModel(savedSummaryModel)) {
        setSummaryModel(FREE_MODELS[0].id);
      }

      const savedStoryGenerationModel =
        localStorage.getItem('dc_story_generation_model') ||
        localStorage.getItem('dc_story_model') ||
        localStorage.getItem('storyCreationModel');
      if (savedStoryGenerationModel && !isKnownModel(savedStoryGenerationModel)) {
        setStoryGenerationModel(FREE_MODELS[0].id);
      }

      const mergedPresets = await loadDefaultSettingPresets({ replaceExisting: false });
      if (cancelled) return;

      let allPersonas = await db.personas.orderBy('createdAt').toArray();
      if (cancelled) return;
      if (allPersonas.length > 0) {
        const defaults = allPersonas.filter((p) => p.isDefault);
        if (defaults.length !== 1) {
          const keeperId = (defaults[0] || allPersonas[0]).id;
          for (const p of allPersonas) {
            if (p.id !== undefined) {
              const shouldBeDefault = p.id === keeperId;
              if (Boolean(p.isDefault) !== shouldBeDefault) {
                await db.personas.update(p.id, { isDefault: shouldBeDefault });
              }
            }
          }
          allPersonas = await db.personas.orderBy('createdAt').toArray();
          if (cancelled) return;
        }
      }
      setPersonas(allPersonas);
      setPersonasLoaded(true);

      const resolvedDefaultPersona =
        allPersonas.find((p) => p.isDefault) || allPersonas[0] || null;

      let allChars = await db.characters.orderBy('createdAt').toArray();
      if (cancelled) return;

      const defaultsAlreadySeeded = localStorage.getItem('dc_defaults_seeded') === 'true';
      if (!defaultsAlreadySeeded && allChars.length === 0) {
        await seedDefaultCharactersFromConfig({
          basePresets: mergedPresets,
          defaultPersonaId: resolvedDefaultPersona?.id,
        });
        localStorage.setItem('dc_defaults_seeded', 'true');
        if (cancelled) return;
        allChars = await db.characters.orderBy('createdAt').toArray();
        if (cancelled) return;
      } else if (allChars.length > 0 && !defaultsAlreadySeeded) {
        localStorage.setItem('dc_defaults_seeded', 'true');
      }

      const counts: Record<number, number> = {};
      try {
        const allMsgs = await db.messages.toArray();
        for (const msg of allMsgs) {
          counts[msg.characterId] = (counts[msg.characterId] || 0) + 1;
        }
      } catch {
        // Ignore count read errors on startup
      }
      if (cancelled) return;
      setCharMessageCounts(counts);

      // Normalize any legacy oversized journals persisted before the 2000-char cap
      for (let i = 0; i < allChars.length; i += 1) {
        const char = allChars[i];
        if (
          char.id !== undefined &&
          hasRealStoryJournal(char) &&
          typeof char.journal === 'string' &&
          char.journal.trim().length > FIELD_LIMITS.storyJournal
        ) {
          const normalizedJournal = trimJournalToSentenceBoundary(
            char.journal,
            FIELD_LIMITS.storyJournal,
            { requireCompleteSentence: true }
          );
          await db.characters.update(char.id, { journal: normalizedJournal });
          allChars[i] = { ...char, journal: normalizedJournal };
        }
      }
      if (cancelled) return;

      setCharacters(allChars);
      const savedCharId = Number(localStorage.getItem('dc_active_char_id'));
      const found = allChars.find((c) => c.id === savedCharId);
      setActiveCharId(found?.id ?? allChars[0]?.id ?? null);

      try {
        const allStories = await db.stories.orderBy('updatedAt').reverse().toArray();
        const cleanedStories = await Promise.all(
          allStories.map(async (story) => {
            const sanitized = sanitizeStoredStoryFields(story.storyText, story.summary);
            if (sanitized.changed && story.id !== undefined) {
              await db.stories.update(story.id, {
                storyText: sanitized.storyText,
                summary: sanitized.summary,
              });
            }
            return sanitized.changed
              ? { ...story, storyText: sanitized.storyText, summary: sanitized.summary }
              : story;
          })
        );
        if (!cancelled) {
          setSavedStories(cleanedStories);
        }
      } catch {
        // Ignore initial library read error
      }

      if (allPersonas.length === 0) {
        setEditingPersonaId(null);
        setPersonaFormName('');
        setPersonaFormGender('Female');
        setPersonaFormAppearance('');
        setPersonaFormPersonality('');
        setPersonaFormBackground('');
        setPersonaFormIsDefault(true);
        setPersonaFormError('');
        setIsPersonaOnboardingRequired(true);
        setIsPersonaModalOpen(true);
      }
    };
    initDb();

    return () => {
      cancelled = true;
    };
  }, []);

  // Refresh character message counts when Characters modal opens; reset search when closed
  useEffect(() => {
    if (isDrawerOpen) {
      db.messages
        .toArray()
        .then((allMsgs) => {
          const counts: Record<number, number> = {};
          for (const msg of allMsgs) {
            counts[msg.characterId] = (counts[msg.characterId] || 0) + 1;
          }
          setCharMessageCounts(counts);
        })
        .catch(() => {});

      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && !isCharModalOpen && !confirmDialog) {
          e.preventDefault();
          setIsDrawerOpen(false);
        }
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    } else {
      setCharSearchQuery('');
    }
  }, [isDrawerOpen, isCharModalOpen, confirmDialog]);

  // Center the active character card only when the Characters modal opens
  useEffect(() => {
    if (!isDrawerOpen) return;
    const el = activeCharCardRef.current;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', behavior: 'auto' });
    }
  }, [isDrawerOpen]);

  const showDictationError = useCallback((message: string) => {
    if (dictationErrorTimeoutRef.current !== null) {
      window.clearTimeout(dictationErrorTimeoutRef.current);
      dictationErrorTimeoutRef.current = null;
    }
    setDictationError(message);
    if (message) {
      dictationErrorTimeoutRef.current = window.setTimeout(() => {
        setDictationError('');
        dictationErrorTimeoutRef.current = null;
      }, 5000);
    }
  }, []);

  const stopDictation = useCallback((mode: 'stop' | 'abort' = 'abort') => {
    const rec = recognitionRef.current;
    if (mode === 'abort') {
      recognitionRef.current = null;
      dictationSelectionRef.current = null;
      if (rec) {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        try {
          rec.abort();
        } catch {
          // Ignore teardown errors from already-stopped recognition instances
        }
      }
      setIsDictating(false);
      setDictationInterim('');
      return;
    }

    setIsDictating(false);
    setDictationInterim('');
    if (!rec) {
      dictationSelectionRef.current = null;
      return;
    }
    try {
      rec.stop();
    } catch {
      recognitionRef.current = null;
      dictationSelectionRef.current = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // Ignore teardown errors
      }
    }
  }, []);

  const handleToggleDictation = useCallback(() => {
    if (isLoading || !activeChar) return;
    if (isDictating) {
      stopDictation('stop');
      return;
    }

    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) {
      setIsDictationSupported(false);
      return;
    }

    // Ensure any previous winding-down instance is aborted before starting fresh
    stopDictation('abort');
    showDictationError('');

    const el = chatTextareaRef.current;
    if (el) {
      const start =
        typeof el.selectionStart === 'number' ? el.selectionStart : input.length;
      const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : start;
      dictationSelectionRef.current = { start, end };
    } else {
      dictationSelectionRef.current = { start: input.length, end: input.length };
    }

    const recognition = new RecognitionCtor();
    recognition.lang = getDictationLanguage();
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition) return;
      let finalChunk = '';
      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript || '';
        if (!transcript) continue;
        if (result.isFinal) {
          finalChunk += transcript;
        } else {
          interimChunk += transcript;
        }
      }

      setDictationInterim(interimChunk.trim());

      if (finalChunk.trim()) {
        const textarea = chatTextareaRef.current;
        const isTextareaFocused = textarea !== null && document.activeElement === textarea;
        const anchor = isTextareaFocused
          ? { start: textarea.selectionStart, end: textarea.selectionEnd }
          : dictationSelectionRef.current;

        setInput((prev) => {
          const { nextText, nextCursor } = insertDictationTranscript(
            prev,
            finalChunk,
            anchor?.start ?? prev.length,
            anchor?.end ?? anchor?.start ?? prev.length
          );
          dictationSelectionRef.current = { start: nextCursor, end: nextCursor };
          pendingDictationCursorRef.current = nextCursor;
          return nextText;
        });
      }
    };

    recognition.onerror = (event) => {
      if (recognitionRef.current !== recognition) return;
      const mapped = mapSpeechRecognitionError(event.error);
      if (mapped) {
        showDictationError(mapped);
      }
      if (
        event.error === 'not-allowed' ||
        event.error === 'service-not-allowed' ||
        event.error === 'audio-capture' ||
        event.error === 'no-speech' ||
        event.error === 'aborted' ||
        event.error === 'network'
      ) {
        stopDictation('abort');
      }
    };

    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      dictationSelectionRef.current = null;
      setIsDictating(false);
      setDictationInterim('');
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setIsDictating(true);
    } catch {
      recognitionRef.current = null;
      dictationSelectionRef.current = null;
      setIsDictating(false);
      setDictationInterim('');
      showDictationError('Could not start dictation. You can keep typing.');
    }
  }, [activeChar, input.length, isDictating, isLoading, showDictationError, stopDictation]);

  // Detect Web Speech API support on mount and clean up timers & recognition on unmount
  useEffect(() => {
    setIsDictationSupported(Boolean(getSpeechRecognitionConstructor()));
    return () => {
      stopDictation('abort');
      if (copyFeedbackTimeoutRef.current !== null) {
        window.clearTimeout(copyFeedbackTimeoutRef.current);
      }
      if (firstHighlightTimeoutRef.current !== null) {
        window.clearTimeout(firstHighlightTimeoutRef.current);
      }
      if (toastTimeoutRef.current !== null) {
        window.clearTimeout(toastTimeoutRef.current);
      }
      if (dictationErrorTimeoutRef.current !== null) {
        window.clearTimeout(dictationErrorTimeoutRef.current);
      }
    };
  }, [stopDictation]);

  // Load messages when active character changes
  useEffect(() => {
    if (activeCharId === null) return;
    localStorage.setItem('dc_active_char_id', String(activeCharId));
    suggestionAbortRef.current?.abort();
    stopDictation('abort');
    showDictationError('');
    setSuggestions([]);
    setIsGeneratingSuggestions(false);
    setAreSuggestionsCollapsed(false);
    setJournalStatus('');
    setEditingMessageId(null);
    setEditingMessageDraft('');
    setCopiedMessageKey(null);
    setHighlightFirstMessage(false);
    setFailedTurn(null);

    db.messages
      .where('characterId')
      .equals(activeCharId)
      .sortBy('timestamp')
      .then((msgs) => setMessages(msgs));
  }, [activeCharId, showDictationError, stopDictation]);

  // Keep active character message count and transcript scroll state synced
  useEffect(() => {
    if (activeCharId !== null) {
      setCharMessageCounts((prev) =>
        prev[activeCharId] === messages.length
          ? prev
          : { ...prev, [activeCharId]: messages.length }
      );
    }
    const rafId = window.requestAnimationFrame(() => {
      const el = transcriptScrollRef.current;
      if (!el) return;
      setIsNearTranscriptBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 120);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [activeCharId, messages, streamingReply]);

  // Auto-scroll chat
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingReply, isLoading, suggestions]);

  // Smoothly auto-grow composer textarea from 2 rows up to ~6 rows, resetting when cleared
  useEffect(() => {
    const el = chatTextareaRef.current;
    if (!el) return;
    if (!input) {
      el.style.height = '';
      el.style.overflowY = 'hidden';
      return;
    }
    el.style.height = 'auto';
    const computed = window.getComputedStyle(el);
    const lineHeight = parseFloat(computed.lineHeight) || 22;
    const paddingTop = parseFloat(computed.paddingTop) || 0;
    const paddingBottom = parseFloat(computed.paddingBottom) || 0;
    const borderTop = parseFloat(computed.borderTopWidth) || 0;
    const borderBottom = parseFloat(computed.borderBottomWidth) || 0;
    const verticalChrome = paddingTop + paddingBottom + borderTop + borderBottom;
    const minHeight = lineHeight * 2 + verticalChrome;
    const maxHeight = lineHeight * 6 + verticalChrome;
    const nextHeight = Math.min(maxHeight, Math.max(minHeight, el.scrollHeight));
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden';
    if (pendingDictationCursorRef.current !== null) {
      const nextCursor = Math.min(el.value.length, pendingDictationCursorRef.current);
      pendingDictationCursorRef.current = null;
      try {
        el.setSelectionRange(nextCursor, nextCursor);
      } catch {
        // Ignore selection errors if textarea is not selectable
      }
    }
  }, [input]);

  // --- Custom Model CRUD ---
  const assignModelToStyle = (styleId: ChatStyleId, slug: string) => {
    setStyleConfigs((prev) => ({
      ...prev,
      [styleId]: { ...prev[styleId], model: slug },
    }));
  };

  const handleAddCustomModel = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setModelManagerError('');

    const trimmedSlug = newModelSlug.trim();
    const trimmedLabel = newModelLabel.trim();

    if (!trimmedSlug) {
      setModelManagerError('Enter an OpenRouter model ID or @preset/... slug.');
      return;
    }

    if (FREE_MODELS.some((m) => m.id === trimmedSlug)) {
      setModelManagerError('This built-in model is already available in the dropdowns below.');
      return;
    }

    const existing = customModels.find((cm) => cm.slug === trimmedSlug);
    if (existing && existing.id !== undefined) {
      if (trimmedLabel) {
        await db.customModels.update(existing.id, { label: trimmedLabel });
        const refreshed = await db.customModels.orderBy('createdAt').toArray();
        setCustomModels(refreshed);
        setNewModelSlug('');
        setNewModelLabel('');
      } else {
        setModelManagerError('This custom model is already in your saved list.');
      }
      return;
    }

    try {
      const entry: CustomModel = {
        slug: trimmedSlug,
        ...(trimmedLabel ? { label: trimmedLabel } : {}),
        createdAt: Date.now(),
      };
      await db.customModels.add(entry);
      const refreshed = await db.customModels.orderBy('createdAt').toArray();
      setCustomModels(refreshed);
      setNewModelSlug('');
      setNewModelLabel('');
    } catch (err: any) {
      setModelManagerError(err?.message || 'Failed to save custom model.');
    }
  };

  const handleRemoveCustomModel = async (target: CustomModel) => {
    if (target.id === undefined) return;
    await db.customModels.delete(target.id);
    const refreshed = await db.customModels.orderBy('createdAt').toArray();
    setCustomModels(refreshed);

    setStyleConfigs((prev) => {
      const next = { ...prev };
      for (const id of CHAT_STYLE_IDS) {
        if (next[id].model === target.slug) {
          next[id] = { ...next[id], model: FREE_MODELS[0].id };
        }
      }
      return next;
    });

    if (summaryModel === target.slug) {
      setSummaryModel(FREE_MODELS[0].id);
    }

    if (fallbackSummaryModel === target.slug) {
      setFallbackSummaryModel('');
    }

    if (storyGenerationModel === target.slug) {
      setStoryGenerationModel(FREE_MODELS[0].id);
    }
  };

  // --- Sliding Context Builder ---
  const getSlidingContextMessages = (allMessages: ChatMessage[]) => {
    const conversationMessages = allMessages.filter((m) => !m.isHistory);
    if (contextWindowSize <= 0 || conversationMessages.length <= contextWindowSize) {
      return conversationMessages;
    }
    return conversationMessages.slice(-contextWindowSize);
  };

  // --- Story Journal Generation & Persistence ---
  const refreshCharactersState = async () => {
    const updated = await db.characters.orderBy('createdAt').toArray();
    setCharacters(updated);
    return updated;
  };

  const generateOrUpdateJournal = async (
    char: CharacterProfile,
    allHistory: ChatMessage[],
    options: { forceFull?: boolean; silent?: boolean } = {}
  ) => {
    const { forceFull = false, silent = false } = options;
    if (!apiKey.trim() || char.id === undefined) {
      if (!silent) {
        setJournalStatus('Please set your OpenRouter API key first.');
      }
      return;
    }
    if (journalUpdatingCharIdRef.current === char.id) return;

    const charId = char.id;
    const charStyleModel = styleConfigs[resolveChatStyle(char.chatStyle)].model;
    const activeSummaryModel = summaryModel.trim() || charStyleModel;
    const baselineHistory = getClampedCharacterHistory(char.history);
    const hasExistingJournal = hasRealStoryJournal(char);
    const existingJournal = forceFull
      ? ''
      : hasExistingJournal
        ? (char.journal || '').trim()
        : '';
    const lastSummarizedId = forceFull ? 0 : char.journalLastMessageId || 0;
    const nonHistoryMessages = allHistory.filter((m) => !m.isHistory);

    let targetMessages: ChatMessage[] = [];
    if (forceFull) {
      targetMessages = nonHistoryMessages;
    } else if (contextWindowSize > 0) {
      const cutoffIndex = Math.max(0, nonHistoryMessages.length - contextWindowSize);
      const outsideWindow = nonHistoryMessages.slice(0, cutoffIndex);
      targetMessages = outsideWindow.filter((m) => (m.id ?? 0) > lastSummarizedId);
    } else {
      targetMessages = nonHistoryMessages.filter((m) => (m.id ?? 0) > lastSummarizedId);
    }

    if (targetMessages.length === 0) {
      if (!silent) {
        setJournalStatus('Journal is already up to date with all older events.');
      }
      return;
    }

    journalUpdatingCharIdRef.current = charId;
    setJournalUpdatingCharId(charId);
    setIsUpdatingJournal(true);
    if (!silent) {
      setJournalStatus(`Updating journal via ${activeSummaryModel}...`);
    }

    // Persist pending state without overwriting existing journal text or watermark
    await db.characters.update(charId, { journalStatus: 'pending' });
    setCharacters((prev) =>
      prev.map((c) => (c.id === charId ? { ...c, journalStatus: 'pending' } : c))
    );

    const charPersona: UserPersona =
      (char.personaId !== undefined
        ? personas.find((p) => p.id === char.personaId)
        : undefined) ||
      defaultPersona ||
      FALLBACK_EMPTY_PERSONA;

    const transcriptEntries = targetMessages.map((m) => {
      const speaker = m.role === 'user' ? charPersona.name : char.name;
      if (m.type === 'thought') {
        return MODEL_PROMPTS.formatPastInnerThought(char.name, m.content);
      }
      if (m.type === 'event') {
        return MODEL_PROMPTS.formatPastEvent(m.content);
      }
      return `${speaker}: ${m.content}`;
    });

    // Include character history at most once: on the very first journal draft or full rebuild
    const shouldIncludeHistoryInChunk =
      Boolean(baselineHistory) && (forceFull || !hasExistingJournal);
    const formattedTranscript = (
      shouldIncludeHistoryInChunk
        ? [
            formatCharacterHistoryForJournalTranscript(char.name, baselineHistory),
            ...transcriptEntries,
          ]
        : transcriptEntries
    ).join('\n\n');

    const journalSystemInstruction = MODEL_PROMPTS.buildJournalSystemInstruction();
    const userPromptContent = MODEL_PROMPTS.buildJournalUserPrompt(
      char.name,
      charPersona.name,
      existingJournal,
      formattedTranscript
    );
    const journalSessionId = getOrCreateCharacterJournalSessionId(charId);

    const recordJournalFailure = async (rawReason: unknown) => {
      const sanitizedReason = sanitizeJournalErrorReason(rawReason);
      await db.characters.update(charId, {
        journalStatus: 'failed',
        lastJournalError: sanitizedReason,
      });
      await refreshCharactersState();
      if (!silent) {
        setJournalStatus(`Journal update failed: ${sanitizedReason}`);
      } else {
        console.warn('Background auto-journal update failed:', sanitizedReason);
      }
    };

    try {
      const requestResult = await executeJournalRequestWithRetry({
        apiKey,
        primaryModel: activeSummaryModel,
        fallbackModel: fallbackSummaryModel,
        sessionId: journalSessionId,
        systemInstruction: journalSystemInstruction,
        userPrompt: userPromptContent,
        promptCachingEnabled,
        maxTokens: JOURNAL_MAX_TOKENS,
        temperature: 0.4,
      });

      if (!requestResult.ok) {
        await recordJournalFailure(requestResult.error);
        return;
      }

      if (forceFull) {
        console.debug('[Journal Rebuild Trace] (a) raw OpenRouter response:', {
          model: requestResult.modelUsed,
          usedFallback: requestResult.usedFallback,
          attempts: requestResult.attempts,
          finishReason: requestResult.finishReason,
          length: requestResult.text.length,
          tail: requestResult.text.slice(-40),
        });
      }

      const updatedNarrative = await finalizeJournalText(requestResult.text, {
        maxLength: FIELD_LIMITS.storyJournal,
        apiKey,
        model: requestResult.modelUsed,
        sessionId: journalSessionId,
        promptCachingEnabled,
        charName: char.name,
        personaName: charPersona.name,
        requireCompleteSentence: true,
        truncatedByTokenLimit: requestResult.finishReason === 'length',
      });

      if (forceFull) {
        console.debug('[Journal Rebuild Trace] (b) after finalizeJournalText():', {
          length: updatedNarrative.length,
          tail: updatedNarrative.slice(-40),
        });
      }

      if (!updatedNarrative) {
        await recordJournalFailure(
          `No usable journal text returned by ${requestResult.modelUsed}.`
        );
        return;
      }

      const highestMsgId = targetMessages.reduce(
        (max, m) => Math.max(max, m.id ?? 0),
        lastSummarizedId
      );

      if (forceFull) {
        console.debug('[Journal Rebuild Trace] (c) before Dexie save & state update:', {
          charId,
          highestMsgId,
          length: updatedNarrative.length,
          tail: updatedNarrative.slice(-40),
        });
      }

      await db.characters.update(charId, {
        journal: updatedNarrative,
        journalLastMessageId: highestMsgId,
        journalUpdatedAt: Date.now(),
        journalStatus: 'ok',
        lastJournalError: '',
      });

      await refreshCharactersState();
      if (activeCharId === charId) {
        setJournalDraft(updatedNarrative);
        setIsEditingJournal(false);
      }
      if (!silent) {
        const fallbackNote = requestResult.usedFallback ? ' (fallback model)' : '';
        setJournalStatus(`Journal updated using ${requestResult.modelUsed}${fallbackNote}.`);
      }
    } catch (err: any) {
      await recordJournalFailure(err?.message || 'Could not update journal.');
    } finally {
      journalUpdatingCharIdRef.current = null;
      setJournalUpdatingCharId(null);
      setIsUpdatingJournal(false);
    }
  };

  const openJournalModal = () => {
    if (!activeChar) return;
    setJournalDraft(getEffectiveStoryJournal(activeChar));
    setIsEditingJournal(false);
    setJournalStatus('');
    setIsJournalModalOpen(true);
    setIsMenuOpen(false);
  };

  const handleSaveManualJournal = async () => {
    if (!activeChar || activeChar.id === undefined) return;
    const cleaned = await finalizeJournalText(journalDraft);
    const latestMsgId = messages.reduce((max, m) => Math.max(max, m.id ?? 0), 0);
    await db.characters.update(activeChar.id, {
      journal: cleaned,
      ...(cleaned && !(activeChar.journal || '').trim()
        ? { journalLastMessageId: latestMsgId }
        : {}),
      journalUpdatedAt: Date.now(),
      journalStatus: 'ok',
      lastJournalError: '',
    });
    await refreshCharactersState();
    setJournalDraft(cleaned);
    setIsEditingJournal(false);
    setJournalStatus('Journal changes saved.');
  };

  // --- Generate 2 Persona-Tailored Suggested Replies ---
  const fetchSuggestedReplies = async (
    char: CharacterProfile,
    history: ChatMessage[],
    storyModel: string
  ) => {
    if (!suggestionsEnabled || !apiKey.trim()) return;

    suggestionAbortRef.current?.abort();
    const controller = new AbortController();
    suggestionAbortRef.current = controller;

    setIsGeneratingSuggestions(true);
    setSuggestions([]);
    setAreSuggestionsCollapsed(false);

    const charPersona: UserPersona =
      (char.personaId !== undefined
        ? personas.find((p) => p.id === char.personaId)
        : undefined) ||
      defaultPersona ||
      FALLBACK_EMPTY_PERSONA;

    const recentMessages = history
      .filter((m) => m.type !== 'thought')
      .slice(-3)
      .map((m) => ({
        speaker:
          m.role === 'user'
            ? charPersona.name
            : m.type === 'event'
              ? 'Story Event'
              : char.name,
        content: m.content,
      }));

    const charStyleId = resolveChatStyle(char.chatStyle);
    const activeStyleConfig = styleConfigs[charStyleId];
    const activeSetting = resolveCharacterSetting(char, customSettingPresets);

    const userContent: ChatApiContent = promptCachingEnabled
      ? MODEL_PROMPTS.buildSuggestedRepliesUserPromptParts(
          charStyleId,
          activeStyleConfig.prompt,
          activeSetting,
          char,
          charPersona,
          recentMessages
        )
      : MODEL_PROMPTS.buildSuggestedRepliesUserPrompt(
          charStyleId,
          activeStyleConfig.prompt,
          activeSetting,
          char,
          charPersona,
          recentMessages
        );

    const sessionId =
      char.id !== undefined ? getOrCreateCharacterSessionId(char.id) : undefined;

    try {
      const { response } = await fetchOpenRouterWithReasoningFallback(
        'https://openrouter.ai/api/v1/chat/completions',
        {
          method: 'POST',
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${apiKey.trim()}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': window.location.origin,
            'X-Title': 'Dark Chat',
          },
          body: JSON.stringify({
            model: storyModel,
            ...(sessionId ? { session_id: sessionId } : {}),
            stream: false,
            temperature: 0.6,
            max_tokens: 2400,
            reasoning: OPENROUTER_DISABLE_REASONING,
            messages: [
              { role: 'system', content: MODEL_PROMPTS.SUGGESTED_REPLIES_SYSTEM_PROMPT },
              { role: 'user', content: userContent },
            ],
          }),
        }
      );

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        console.warn('Suggested replies request failed:', response.status, errBody);
        return;
      }

      if (response.status === 204) {
        console.warn('Suggested replies received HTTP 204 No Content from OpenRouter.');
        return;
      }

      const rawResponseText = await response.text();
      if (!rawResponseText.trim()) {
        console.warn('Suggested replies returned an empty response body.');
        return;
      }

      const data = JSON.parse(rawResponseText) as OpenRouterChatCompletionResponse;
      const choice = data.choices?.[0];
      const messageObj = choice?.message;
      const primaryContent =
        typeof messageObj?.content === 'string' ? messageObj.content : '';
      const fallbackReasoning =
        typeof messageObj?.reasoning === 'string' ? messageObj.reasoning : '';

      let parsed = parseSuggestionsResponse(primaryContent);
      if (parsed.length === 0 && fallbackReasoning) {
        parsed = parseSuggestionsResponse(fallbackReasoning);
      }

      if (parsed.length === 0) {
        console.warn(
          'Suggested replies yielded no valid <option1>/<option2> tags.',
          { finishReason: choice?.finish_reason, hasContent: Boolean(primaryContent) }
        );
      }

      if (!controller.signal.aborted) {
        setSuggestions(parsed.length >= 1 ? parsed : []);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.warn('Suggested replies failed:', err);
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsGeneratingSuggestions(false);
      }
    }
  };

  // --- Send Message, /i Inner Thoughts, /e Story Event & Resend Failed Turn ---
  const executeAssistantTurn = async ({
    targetCharId,
    targetChar,
    targetPersona,
    historyForRequest,
    turnType,
    commandFocus,
    userMessageId,
    userMessageIndex,
    rawCommand,
  }: {
    targetCharId: number;
    targetChar: CharacterProfile;
    targetPersona: UserPersona;
    historyForRequest: ChatMessage[];
    turnType: 'normal' | 'thought' | 'event';
    commandFocus: string;
    userMessageId?: number;
    userMessageIndex?: number;
    rawCommand?: string;
  }) => {
    const charStyleId = resolveChatStyle(targetChar.chatStyle);
    const styleLabel = MODEL_PROMPTS.STYLE_PRESETS[charStyleId].label;
    const activeStyleConfig = styleConfigs[charStyleId];
    const activeChatModel = activeStyleConfig.model || FREE_MODELS[0].id;

    const windowedMessages = getSlidingContextMessages(historyForRequest);
    const activeSetting = resolveCharacterSetting(targetChar, customSettingPresets);

    const systemContent: ChatApiContent = promptCachingEnabled
      ? MODEL_PROMPTS.buildMainChatSystemPromptParts(
          charStyleId,
          activeStyleConfig.prompt,
          activeSetting,
          targetChar,
          targetPersona
        )
      : MODEL_PROMPTS.buildMainChatSystemPrompt(
          charStyleId,
          activeStyleConfig.prompt,
          activeSetting,
          targetChar,
          targetPersona
        );

    const apiMessages: { role: 'system' | 'user' | 'assistant'; content: ChatApiContent }[] = [
      {
        role: 'system',
        content: systemContent,
      },
      ...windowedMessages.map((m) => ({
        role: m.role,
        content:
          m.type === 'thought'
            ? MODEL_PROMPTS.formatPastInnerThought(targetChar.name, m.content)
            : m.type === 'event'
              ? MODEL_PROMPTS.formatPastEvent(m.content)
              : m.content,
      })),
    ];

    if (turnType === 'thought') {
      apiMessages.push({
        role: 'user',
        content: MODEL_PROMPTS.buildInnerThoughtDirection(
          targetChar.name,
          targetPersona.name,
          commandFocus
        ),
      });
    } else if (turnType === 'event') {
      apiMessages.push({
        role: 'user',
        content: MODEL_PROMPTS.buildEventDirection(
          targetChar.name,
          targetPersona.name,
          styleLabel,
          activeSetting.name,
          commandFocus
        ),
      });
    }

    const sessionId = getOrCreateCharacterSessionId(targetCharId);

    try {
      const { response } = await fetchOpenRouterWithReasoningFallback(
        'https://openrouter.ai/api/v1/chat/completions',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey.trim()}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': window.location.origin,
            'X-Title': 'Dark Chat',
          },
          body: JSON.stringify({
            model: activeChatModel,
            session_id: sessionId,
            stream: true,
            temperature: 0.85,
            reasoning: OPENROUTER_DISABLE_REASONING,
            messages: apiMessages,
          }),
        }
      );

      if (!response.ok) {
        const errData = (await response.json().catch(() => ({}))) as OpenRouterChatCompletionResponse;
        throw new Error(errData.error?.message || `API Error: ${response.status}`);
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      let fullText = '';

      if (reader) {
        let sseBuffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          sseBuffer += decoder.decode(value, { stream: true });
          const lines = sseBuffer.split('\n');
          sseBuffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;

            const dataStr = line.slice(5).trim();
            if (!dataStr || dataStr === '[DONE]') continue;

            try {
              const parsed = JSON.parse(dataStr) as OpenRouterChatCompletionResponse;
              const token = parsed.choices?.[0]?.delta?.content;
              if (typeof token === 'string' && token.length > 0) {
                fullText += token;
                setStreamingReply(fullText);
              }
            } catch {
              // Ignore malformed/non-JSON SSE comments
            }
          }
        }

        // Flush any remaining complete line after stream closes
        const remaining = sseBuffer.trim();
        if (remaining.startsWith('data:')) {
          const dataStr = remaining.slice(5).trim();
          if (dataStr && dataStr !== '[DONE]') {
            try {
              const parsed = JSON.parse(dataStr) as OpenRouterChatCompletionResponse;
              const token = parsed.choices?.[0]?.delta?.content;
              if (typeof token === 'string' && token.length > 0) {
                fullText += token;
                setStreamingReply(fullText);
              }
            } catch {
              // Ignore trailing partial data
            }
          }
        }
      }

      if (!fullText.trim()) {
        throw new Error('No response received from the model. Tap Resend to try again.');
      }

      const finalContent =
        turnType === 'normal' ? stripTrailingInnerThoughts(fullText) : fullText.trim();

      const assistantMsg: ChatMessage = {
        characterId: targetCharId,
        role: 'assistant',
        type: turnType,
        content: finalContent,
        model: activeChatModel,
        timestamp: Date.now(),
      };
      const aiId = await db.messages.add(assistantMsg);
      const finalHistory = [...historyForRequest, { ...assistantMsg, id: aiId }];
      setMessages(finalHistory);
      setFailedTurn(null);

      if (autoJournalEnabled && contextWindowSize > 0) {
        const cutoffIndex = Math.max(0, finalHistory.length - contextWindowSize);
        const outsideWindow = finalHistory.slice(0, cutoffIndex);
        const lastSummarizedId = targetChar.journalLastMessageId || 0;
        const unsummarizedOutsideCount = outsideWindow.filter(
          (m) => (m.id ?? 0) > lastSummarizedId
        ).length;

        if (unsummarizedOutsideCount >= JOURNAL_BATCH_THRESHOLD) {
          generateOrUpdateJournal(targetChar, finalHistory, { silent: true });
        }
      }

      if (turnType !== 'thought' && suggestionsEnabled) {
        fetchSuggestedReplies(targetChar, finalHistory, activeChatModel);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to generate response.');
      if (turnType === 'thought') {
        setFailedTurn({
          kind: 'thought',
          characterId: targetCharId,
          rawCommand: rawCommand || '/i',
          thoughtFocus: commandFocus,
        });
      } else if (turnType === 'event') {
        setFailedTurn({
          kind: 'event',
          characterId: targetCharId,
          rawCommand: rawCommand || '/e',
          eventFocus: commandFocus,
        });
      } else if (userMessageId !== undefined && userMessageIndex !== undefined) {
        setFailedTurn({
          kind: 'normal',
          characterId: targetCharId,
          userMessageId,
          messageIndex: userMessageIndex,
        });
      }
    } finally {
      setStreamingReply('');
      setIsLoading(false);
    }
  };

  const sendMessage = async (overrideText?: string) => {
    const rawText = typeof overrideText === 'string' ? overrideText : input;
    if (!rawText.trim() || isLoading || !activeChar || activeCharId === null) return;

    if (personasLoaded && personas.length === 0) {
      openNewPersonaForm({ onboarding: true });
      return;
    }

    if (!apiKey.trim()) {
      setError('Please enter your OpenRouter API key first (Menu → Models).');
      setIsApiModalOpen(true);
      return;
    }

    setError('');
    setFailedTurn(null);
    setEditingMessageId(null);
    setEditingMessageDraft('');
    suggestionAbortRef.current?.abort();
    setSuggestions([]);
    setIsGeneratingSuggestions(false);

    const trimmed = rawText.trim();
    const isThought = /^\/i(?:\s|$)/i.test(trimmed);
    const isEvent = !isThought && /^\/e(?:\s|$)/i.test(trimmed);
    const turnType: 'normal' | 'thought' | 'event' = isThought
      ? 'thought'
      : isEvent
        ? 'event'
        : 'normal';
    const commandFocus = isThought
      ? trimmed.replace(/^\/i\s*/i, '').trim()
      : isEvent
        ? trimmed.replace(/^\/e\s*/i, '').trim()
        : '';

    // Immediately show the loading response bubble and clear the input
    stopDictation('abort');
    showDictationError('');
    setInput('');
    setIsLoading(true);
    setStreamingReply('');
    setStreamingType(turnType);

    let updatedHistory = [...messages];
    let savedUserMsgId: number | undefined;
    let savedUserMsgIndex: number | undefined;

    if (turnType === 'normal') {
      const userMsg: ChatMessage = {
        characterId: activeCharId,
        role: 'user',
        type: 'normal',
        content: trimmed,
        timestamp: Date.now(),
      };
      const savedId = await db.messages.add(userMsg);
      savedUserMsgId = savedId;
      savedUserMsgIndex = updatedHistory.length;
      updatedHistory = [...updatedHistory, { ...userMsg, id: savedId }];
      setMessages(updatedHistory);
    }

    await executeAssistantTurn({
      targetCharId: activeCharId,
      targetChar: activeChar,
      targetPersona: activeChatPersona,
      historyForRequest: updatedHistory,
      turnType,
      commandFocus,
      userMessageId: savedUserMsgId,
      userMessageIndex: savedUserMsgIndex,
      rawCommand: turnType !== 'normal' ? trimmed : undefined,
    });
  };

  const handleResendFailedTurn = async () => {
    if (
      !failedTurn ||
      isLoading ||
      !activeChar ||
      activeCharId === null ||
      failedTurn.characterId !== activeCharId
    ) {
      return;
    }

    if (personasLoaded && personas.length === 0) {
      openNewPersonaForm({ onboarding: true });
      return;
    }

    if (!apiKey.trim()) {
      setError('Please enter your OpenRouter API key first (Menu → Models).');
      setIsApiModalOpen(true);
      return;
    }

    const turnToRetry = failedTurn;

    if (turnToRetry.kind === 'normal') {
      const foundIndex = messages.findIndex((m) => m.id === turnToRetry.userMessageId);
      const targetIndex =
        foundIndex !== -1
          ? foundIndex
          : turnToRetry.messageIndex >= 0 &&
              turnToRetry.messageIndex < messages.length &&
              messages[turnToRetry.messageIndex]?.role === 'user'
            ? turnToRetry.messageIndex
            : -1;

      if (targetIndex === -1) {
        setFailedTurn(null);
        return;
      }

      const targetMsg = messages[targetIndex];
      const historySlice = messages.slice(0, targetIndex + 1);

      setError('');
      setFailedTurn(null);
      setEditingMessageId(null);
      setEditingMessageDraft('');
      suggestionAbortRef.current?.abort();
      setSuggestions([]);
      setIsGeneratingSuggestions(false);

      setIsLoading(true);
      setStreamingReply('');
      setStreamingType('normal');

      await executeAssistantTurn({
        targetCharId: activeCharId,
        targetChar: activeChar,
        targetPersona: activeChatPersona,
        historyForRequest: historySlice,
        turnType: 'normal',
        commandFocus: '',
        userMessageId: targetMsg.id ?? turnToRetry.userMessageId,
        userMessageIndex: targetIndex,
      });
      return;
    }

    if (turnToRetry.kind === 'event') {
      setError('');
      setFailedTurn(null);
      setEditingMessageId(null);
      setEditingMessageDraft('');
      suggestionAbortRef.current?.abort();
      setSuggestions([]);
      setIsGeneratingSuggestions(false);

      setIsLoading(true);
      setStreamingReply('');
      setStreamingType('event');

      await executeAssistantTurn({
        targetCharId: activeCharId,
        targetChar: activeChar,
        targetPersona: activeChatPersona,
        historyForRequest: messages,
        turnType: 'event',
        commandFocus: turnToRetry.eventFocus,
        rawCommand: turnToRetry.rawCommand,
      });
      return;
    }

    setError('');
    setFailedTurn(null);
    setEditingMessageId(null);
    setEditingMessageDraft('');
    suggestionAbortRef.current?.abort();
    setSuggestions([]);
    setIsGeneratingSuggestions(false);

    setIsLoading(true);
    setStreamingReply('');
    setStreamingType('thought');

    await executeAssistantTurn({
      targetCharId: activeCharId,
      targetChar: activeChar,
      targetPersona: activeChatPersona,
      historyForRequest: messages,
      turnType: 'thought',
      commandFocus: turnToRetry.thoughtFocus,
      rawCommand: turnToRetry.rawCommand,
    });
  };

  const handleQuickInnerThoughts = () => {
    if (isLoading || !activeChar) return;
    const currentInput = input.trim();
    if (!currentInput) {
      sendMessage('/i');
    } else if (/^\/i(?:\s|$)/i.test(currentInput)) {
      sendMessage(currentInput);
    } else if (/^\/e(?:\s|$)/i.test(currentInput)) {
      const strippedFocus = currentInput.replace(/^\/e\s*/i, '').trim();
      sendMessage(strippedFocus ? `/i ${strippedFocus}` : '/i');
    } else {
      sendMessage(`/i ${currentInput}`);
    }
  };

  const handleQuickEvent = () => {
    if (isLoading || !activeChar) return;
    const currentInput = input.trim();
    if (!currentInput) {
      sendMessage('/e');
    } else if (/^\/e(?:\s|$)/i.test(currentInput)) {
      sendMessage(currentInput);
    } else if (/^\/i(?:\s|$)/i.test(currentInput)) {
      const strippedFocus = currentInput.replace(/^\/i\s*/i, '').trim();
      sendMessage(strippedFocus ? `/e ${strippedFocus}` : '/e');
    } else {
      sendMessage(`/e ${currentInput}`);
    }
  };

  const handleEditSuggestion = (suggestion: string) => {
    const trimmedSuggestion = suggestion.trim();
    if (!trimmedSuggestion) return;
    setInput((prev) => {
      const existing = prev.trim();
      return existing ? `${existing}\n${trimmedSuggestion}` : trimmedSuggestion;
    });
    if (dictationError) showDictationError('');
    window.requestAnimationFrame(() => {
      const el = chatTextareaRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      try {
        el.setSelectionRange(len, len);
      } catch {
        // Ignore selection errors if textarea is not selectable
      }
    });
  };

  // --- Inline Edit for Newest Assistant Message ---
  const startEditingLatestAssistantMessage = (msg: ChatMessage) => {
    if (isLoading || msg.role !== 'assistant' || msg.id === undefined) return;
    const latestMsg = messages[messages.length - 1];
    if (!latestMsg || latestMsg.id !== msg.id) return;
    setEditingMessageId(msg.id);
    setEditingMessageDraft(msg.content);
  };

  const cancelEditingLatestAssistantMessage = () => {
    setEditingMessageId(null);
    setEditingMessageDraft('');
  };

  const saveEditedLatestAssistantMessage = async (msg: ChatMessage) => {
    if (isSavingMessageEdit || msg.id === undefined || msg.role !== 'assistant') return;
    const trimmedContent = editingMessageDraft.trim();
    if (!trimmedContent) return;

    const latestMsg = messages[messages.length - 1];
    if (!latestMsg || latestMsg.id !== msg.id) {
      cancelEditingLatestAssistantMessage();
      return;
    }

    setIsSavingMessageEdit(true);
    try {
      await db.messages.update(msg.id, { content: trimmedContent });
      const updatedMessages = messages.map((m) =>
        m.id === msg.id ? { ...m, content: trimmedContent } : m
      );
      setMessages(updatedMessages);
      setEditingMessageId(null);
      setEditingMessageDraft('');

      if (suggestionsEnabled && msg.type !== 'thought' && activeChar) {
        const charStyleId = resolveChatStyle(activeChar.chatStyle);
        const activeChatModel = styleConfigs[charStyleId].model || FREE_MODELS[0].id;
        fetchSuggestedReplies(activeChar, updatedMessages, activeChatModel);
      }
    } finally {
      setIsSavingMessageEdit(false);
    }
  };

  // --- Regenerate, Copy, Fork & Duplicate Actions ---
  const handleRegenerateLatestAssistantMessage = async (msg: ChatMessage) => {
    if (isLoading || !activeChar || activeCharId === null || msg.role !== 'assistant' || msg.id === undefined) {
      return;
    }
    const latestMsg = messages[messages.length - 1];
    if (!latestMsg || latestMsg.id !== msg.id) return;

    if (personasLoaded && personas.length === 0) {
      openNewPersonaForm({ onboarding: true });
      return;
    }

    if (!apiKey.trim()) {
      setError('Please enter your OpenRouter API key first (Menu → Models).');
      setIsApiModalOpen(true);
      return;
    }

    const turnType: 'normal' | 'thought' | 'event' =
      msg.type === 'thought' ? 'thought' : msg.type === 'event' ? 'event' : 'normal';

    setError('');
    setFailedTurn(null);
    setEditingMessageId(null);
    setEditingMessageDraft('');
    suggestionAbortRef.current?.abort();
    setSuggestions([]);
    setIsGeneratingSuggestions(false);

    await db.messages.delete(msg.id);
    const remainingHistory = messages.filter((m) => m.id !== msg.id);

    let targetCharForRequest = activeChar;
    if ((activeChar.journalLastMessageId ?? 0) >= msg.id) {
      const rolledBackLastId = remainingHistory.reduce(
        (maxId, m) => Math.max(maxId, m.id ?? 0),
        0
      );
      await db.characters.update(activeCharId, { journalLastMessageId: rolledBackLastId });
      targetCharForRequest = { ...activeChar, journalLastMessageId: rolledBackLastId };
      setCharacters((prev) =>
        prev.map((c) =>
          c.id === activeCharId ? { ...c, journalLastMessageId: rolledBackLastId } : c
        )
      );
    }

    setMessages(remainingHistory);
    setIsLoading(true);
    setStreamingReply('');
    setStreamingType(turnType);

    const lastRemaining = remainingHistory[remainingHistory.length - 1];
    const precedingUserMsgId =
      turnType === 'normal' && lastRemaining?.role === 'user' ? lastRemaining.id : undefined;
    const precedingUserMsgIdx =
      turnType === 'normal' && lastRemaining?.role === 'user'
        ? remainingHistory.length - 1
        : undefined;

    await executeAssistantTurn({
      targetCharId: activeCharId,
      targetChar: targetCharForRequest,
      targetPersona: activeChatPersona,
      historyForRequest: remainingHistory,
      turnType,
      commandFocus: '',
      userMessageId: precedingUserMsgId,
      userMessageIndex: precedingUserMsgIdx,
      rawCommand: turnType === 'thought' ? '/i' : turnType === 'event' ? '/e' : undefined,
    });
  };

  const handleCopyMessageContent = async (msgKey: string, content: string) => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(content);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = content;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedMessageKey(msgKey);
      if (copyFeedbackTimeoutRef.current !== null) {
        window.clearTimeout(copyFeedbackTimeoutRef.current);
      }
      copyFeedbackTimeoutRef.current = window.setTimeout(() => {
        setCopiedMessageKey(null);
        copyFeedbackTimeoutRef.current = null;
      }, 1800);
    } catch {
      setError('Could not copy message to clipboard.');
    }
  };

  const handleForkFromMessage = async (msgIndex: number) => {
    if (isLoading || !activeChar || activeChar.id === undefined) return;
    if (msgIndex < 0 || msgIndex >= messages.length) return;

    const branchMessages = messages.slice(0, msgIndex + 1);
    const forkedName = buildDerivedCharacterName(activeChar.name, ' (Fork)');
    const resolvedSetting = resolveCharacterSetting(activeChar, customSettingPresets);
    const cleanMemories = normalizeMemories(
      activeChar.memories,
      activeChar as unknown as Record<string, unknown>
    );
    const charHistory = typeof activeChar.history === 'string' ? activeChar.history : '';
    const charJournal = await finalizeJournalText(getEffectiveStoryJournal(activeChar));
    const resolvedPersonaId =
      activeChar.personaId !== undefined && personas.some((p) => p.id === activeChar.personaId)
        ? activeChar.personaId
        : defaultPersona?.id;

    const forkedCharId = (await db.characters.add({
      name: forkedName,
      gender: activeChar.gender || 'Male',
      appearance: activeChar.appearance || '',
      personality: activeChar.personality || '',
      history: charHistory,
      settingPresetId: resolvedSetting.id,
      setting: resolvedSetting.description,
      greeting: activeChar.greeting || '',
      memories: cleanMemories,
      chatStyle: resolveChatStyle(activeChar.chatStyle),
      ...(resolvedPersonaId !== undefined ? { personaId: resolvedPersonaId } : {}),
      journal: charJournal,
      journalLastMessageId: 0,
      journalUpdatedAt: activeChar.journalUpdatedAt,
      journalStatus: 'ok',
      lastJournalError: '',
      createdAt: Date.now(),
    })) as number;

    const msgIdMap = new Map<number, number>();
    const pairs: Array<{ oldId?: number; newId: number }> = [];
    let maxNewMsgId = 0;

    for (const m of branchMessages) {
      const oldId = m.id;
      const newMsgId = (await db.messages.add({
        characterId: forkedCharId,
        role: m.role,
        type: m.type === 'thought' || m.type === 'event' ? m.type : 'normal',
        content: m.content,
        ...(m.model ? { model: m.model } : {}),
        timestamp: m.timestamp,
      })) as number;

      if (typeof oldId === 'number') {
        msgIdMap.set(oldId, newMsgId);
      }
      pairs.push({
        oldId: typeof oldId === 'number' ? oldId : undefined,
        newId: newMsgId,
      });
      if (newMsgId > maxNewMsgId) {
        maxNewMsgId = newMsgId;
      }
    }

    const remappedLastId = remapImportedJournalLastMessageId(
      activeChar.journalLastMessageId,
      pairs,
      msgIdMap,
      maxNewMsgId,
      charJournal.trim(),
      charHistory.trim()
    );
    if (remappedLastId > 0) {
      await db.characters.update(forkedCharId, { journalLastMessageId: remappedLastId });
    }

    localStorage.setItem('dc_defaults_seeded', 'true');
    setError('');
    setFailedTurn(null);
    setEditingMessageId(null);
    setEditingMessageDraft('');
    suggestionAbortRef.current?.abort();
    setSuggestions([]);
    setIsGeneratingSuggestions(false);
    setCharMessageCounts((prev) => ({ ...prev, [forkedCharId]: branchMessages.length }));
    await refreshCharactersState();
    setActiveCharId(forkedCharId);
  };

  const duplicateCharacterFreshSetup = async (
    source: Pick<
      CharacterProfile,
      | 'name'
      | 'gender'
      | 'appearance'
      | 'personality'
      | 'history'
      | 'settingPresetId'
      | 'setting'
      | 'greeting'
      | 'memories'
      | 'chatStyle'
      | 'personaId'
    >
  ) => {
    const copyName = buildDerivedCharacterName(source.name, ' (Copy)');
    const cleanHistory = (source.history || '').slice(0, FIELD_LIMITS.characterHistory);
    const cleanGreeting = (source.greeting || '').slice(0, FIELD_LIMITS.characterGreeting);
    const resolvedSetting = resolveCharacterSetting(
      { settingPresetId: source.settingPresetId, setting: source.setting },
      customSettingPresets
    );
    const cleanMemories = normalizeMemories(
      source.memories,
      source as unknown as Record<string, unknown>
    );
    const resolvedPersonaId =
      source.personaId !== undefined && personas.some((p) => p.id === source.personaId)
        ? source.personaId
        : defaultPersona?.id;

    const duplicatedId = (await db.characters.add({
      name: copyName,
      gender: source.gender || 'Male',
      appearance: (source.appearance || '').slice(0, FIELD_LIMITS.characterAppearance),
      personality: (source.personality || '').slice(0, FIELD_LIMITS.characterPersonality),
      history: cleanHistory,
      settingPresetId: resolvedSetting.id,
      setting: resolvedSetting.description,
      greeting: cleanGreeting,
      memories: cleanMemories,
      chatStyle: resolveChatStyle(source.chatStyle),
      ...(resolvedPersonaId !== undefined ? { personaId: resolvedPersonaId } : {}),
      journal: '',
      journalLastMessageId: 0,
      createdAt: Date.now(),
    })) as number;

    let seededCount = 0;
    if (cleanGreeting.trim()) {
      await db.messages.add({
        characterId: duplicatedId,
        role: 'assistant',
        type: 'normal',
        content: cleanGreeting.trim(),
        timestamp: Date.now(),
      });
      seededCount = 1;
    }

    localStorage.setItem('dc_defaults_seeded', 'true');
    setError('');
    setFailedTurn(null);
    setEditingMessageId(null);
    setEditingMessageDraft('');
    suggestionAbortRef.current?.abort();
    setSuggestions([]);
    setIsGeneratingSuggestions(false);
    setCharMessageCounts((prev) => ({ ...prev, [duplicatedId]: seededCount }));
    await refreshCharactersState();
    setActiveCharId(duplicatedId);
    setIsCharModalOpen(false);
    setIsDrawerOpen(false);
  };

  const handleDuplicateFromCharacterSheet = async () => {
    if (editingCharId === null) return;
    const sourceChar = characters.find((c) => c.id === editingCharId);
    if (!sourceChar) return;

    const cleanName = editName.trim().slice(0, FIELD_LIMITS.characterName) || sourceChar.name;
    const cleanAppearance = editAppearance.trim().slice(0, FIELD_LIMITS.characterAppearance);
    const cleanPersonality = editPersonality.trim().slice(0, FIELD_LIMITS.characterPersonality);
    const cleanHistory = editHistory.trim().slice(0, FIELD_LIMITS.characterHistory);
    const cleanGreeting = editGreeting.trim().slice(0, FIELD_LIMITS.characterGreeting);

    const allPresets = getAllSettingPresets(customSettingPresets);
    const selectedPreset = editSettingPresetId
      ? allPresets.find((p) => p.id === editSettingPresetId)
      : undefined;
    const rawSettingInput = editSetting.trim().slice(0, FIELD_LIMITS.settingDescription);

    let resolvedSettingPresetId = '';
    let resolvedSettingText = rawSettingInput;
    if (selectedPreset) {
      if (!rawSettingInput || rawSettingInput === selectedPreset.description.trim()) {
        resolvedSettingPresetId = selectedPreset.id;
        resolvedSettingText = selectedPreset.description;
      } else {
        resolvedSettingPresetId = '';
        resolvedSettingText = rawSettingInput;
      }
    } else if (!rawSettingInput) {
      const defaultPreset = MODEL_PROMPTS.SETTING_PRESETS[0];
      resolvedSettingPresetId = defaultPreset.id;
      resolvedSettingText = defaultPreset.description;
    }

    const cleanMemories: [string, string, string] = [
      editMemories[0].trim().slice(0, FIELD_LIMITS.persistentMemory),
      editMemories[1].trim().slice(0, FIELD_LIMITS.persistentMemory),
      editMemories[2].trim().slice(0, FIELD_LIMITS.persistentMemory),
    ];

    const resolvedPersonaId =
      editPersonaId !== undefined && personas.some((p) => p.id === editPersonaId)
        ? editPersonaId
        : defaultPersona?.id;

    await duplicateCharacterFreshSetup({
      name: cleanName,
      gender: editGender,
      appearance: cleanAppearance,
      personality: cleanPersonality,
      history: cleanHistory,
      settingPresetId: resolvedSettingPresetId,
      setting: resolvedSettingText,
      greeting: cleanGreeting,
      memories: cleanMemories,
      chatStyle: editChatStyle,
      personaId: resolvedPersonaId,
    });
  };

  const handleTranscriptScroll = () => {
    const el = transcriptScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setIsNearTranscriptBottom(distanceFromBottom < 120);
  };

  const handleJumpToFirstMessage = () => {
    const el = transcriptScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: 0, behavior: 'smooth' });
    setHighlightFirstMessage(true);
    if (firstHighlightTimeoutRef.current !== null) {
      window.clearTimeout(firstHighlightTimeoutRef.current);
    }
    firstHighlightTimeoutRef.current = window.setTimeout(() => {
      setHighlightFirstMessage(false);
      firstHighlightTimeoutRef.current = null;
    }, 1600);
  };

  const handleJumpToLastMessage = () => {
    const el = transcriptScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  // --- Character & Setting Preset CRUD ---
  const resetPresetCreatorState = () => {
    setIsPresetCreatorOpen(false);
    setNewPresetName('');
    setNewPresetDescription('');
    setPresetCreatorError('');
  };

  // --- User Persona CRUD ---
  const refreshPersonasState = async () => {
    const updated = await db.personas.orderBy('createdAt').toArray();
    setPersonas(updated);
    return updated;
  };

  const openNewPersonaForm = (options?: { onboarding?: boolean; returnToChar?: boolean }) => {
    const onboarding = Boolean(options?.onboarding);
    const returnToChar = Boolean(options?.returnToChar);
    setEditingPersonaId(null);
    setPersonaFormName('');
    setPersonaFormGender('Female');
    setPersonaFormAppearance('');
    setPersonaFormPersonality('');
    setPersonaFormBackground('');
    setPersonaFormIsDefault(personas.length === 0);
    setPersonaFormError('');
    setPersonaStarterId('');
    setIsPersonaOnboardingRequired(onboarding);
    setPersonaReturnToCharModal(returnToChar);
    if (returnToChar) {
      setIsCharModalOpen(false);
    }
    setIsPersonaModalOpen(true);
    setIsMenuOpen(false);
    setIsDrawerOpen(false);
  };

  const openEditPersonaForm = (persona: UserPersona) => {
    setEditingPersonaId(persona.id ?? null);
    setPersonaFormName(persona.name);
    setPersonaFormGender(persona.gender || 'Female');
    setPersonaFormAppearance(persona.appearance || '');
    setPersonaFormPersonality(persona.personality || '');
    setPersonaFormBackground(persona.background || '');
    setPersonaFormIsDefault(Boolean(persona.isDefault) || personas.length <= 1);
    setPersonaFormError('');
    setPersonaStarterId('');
    setIsPersonaOnboardingRequired(false);
    setPersonaReturnToCharModal(false);
  };

  const openPersonaManagerModal = () => {
    const target = activeChatPersona.id !== undefined ? activeChatPersona : defaultPersona;
    if (target && target.id !== undefined) {
      openEditPersonaForm(target);
    } else {
      openNewPersonaForm({ onboarding: personas.length === 0 });
    }
    setIsPersonaModalOpen(true);
    setIsMenuOpen(false);
    setIsDrawerOpen(false);
  };

  const handleSavePersona = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = personaFormName.trim().slice(0, FIELD_LIMITS.personaName);
    if (!cleanName) {
      setPersonaFormError('Name is required.');
      return;
    }
    setPersonaFormError('');

    const cleanAppearance = personaFormAppearance.trim().slice(0, FIELD_LIMITS.personaAppearance);
    const cleanPersonality = personaFormPersonality.trim().slice(0, FIELD_LIMITS.personaPersonality);
    const cleanBackground = personaFormBackground.trim().slice(0, FIELD_LIMITS.personaBackground);
    const allExisting = await db.personas.orderBy('createdAt').toArray();

    let savedPersonaId: number | undefined;

    if (editingPersonaId === null) {
      const makeDefault = allExisting.length === 0 || personaFormIsDefault;
      if (makeDefault) {
        for (const p of allExisting) {
          if (p.id !== undefined && p.isDefault) {
            await db.personas.update(p.id, { isDefault: false });
          }
        }
      }
      savedPersonaId = (await db.personas.add({
        name: cleanName,
        gender: personaFormGender,
        appearance: cleanAppearance,
        personality: cleanPersonality,
        background: cleanBackground,
        isDefault: makeDefault,
        createdAt: Date.now(),
      })) as number;
    } else {
      savedPersonaId = editingPersonaId;
      const otherPersonas = allExisting.filter((p) => p.id !== editingPersonaId);
      // Enforce that there is always exactly one default persona
      const makeDefault = otherPersonas.length === 0 || personaFormIsDefault;
      if (makeDefault) {
        for (const p of otherPersonas) {
          if (p.id !== undefined && p.isDefault) {
            await db.personas.update(p.id, { isDefault: false });
          }
        }
      } else if (!otherPersonas.some((p) => p.isDefault)) {
        const fallbackOther = otherPersonas[0];
        if (fallbackOther?.id !== undefined) {
          await db.personas.update(fallbackOther.id, { isDefault: true });
        }
      }

      await db.personas.update(editingPersonaId, {
        name: cleanName,
        gender: personaFormGender,
        appearance: cleanAppearance,
        personality: cleanPersonality,
        background: cleanBackground,
        isDefault: makeDefault,
      });
    }

    const wasOnboarding = isPersonaOnboardingRequired;

    const refreshedPersonas = await refreshPersonasState();
    const savedDefaultPersona =
      refreshedPersonas.find((p) => p.isDefault) || refreshedPersonas[0];
    if (savedDefaultPersona?.id !== undefined) {
      const validPersonaIds = new Set(
        refreshedPersonas
          .map((p) => p.id)
          .filter((id): id is number => id !== undefined)
      );
      const allChars = await db.characters.toArray();
      let linkedAnyChar = false;
      for (const char of allChars) {
        if (
          char.id !== undefined &&
          (char.personaId === undefined || !validPersonaIds.has(char.personaId))
        ) {
          await db.characters.update(char.id, { personaId: savedDefaultPersona.id });
          linkedAnyChar = true;
        }
      }
      if (linkedAnyChar) {
        await refreshCharactersState();
      }
    }
    setIsPersonaOnboardingRequired(false);

    if (personaReturnToCharModal) {
      setPersonaReturnToCharModal(false);
      setIsPersonaModalOpen(false);
      if (savedPersonaId !== undefined) {
        setEditPersonaId(savedPersonaId);
      }
      setIsCharModalOpen(true);
      return;
    }

    setIsPersonaModalOpen(false);

    if (wasOnboarding && !apiKey.trim()) {
      setApiOnboardingKeyDraft('');
      setApiOnboardingError('');
      setShowApiOnboardingKeyText(false);
      setIsApiOnboardingOpen(true);
    }
  };

  const handleSetDefaultPersona = async (targetPersona: UserPersona) => {
    if (targetPersona.id === undefined) return;
    const allExisting = await db.personas.orderBy('createdAt').toArray();
    for (const p of allExisting) {
      if (p.id !== undefined) {
        const shouldBeDefault = p.id === targetPersona.id;
        if (Boolean(p.isDefault) !== shouldBeDefault) {
          await db.personas.update(p.id, { isDefault: shouldBeDefault });
        }
      }
    }
    await refreshPersonasState();
    if (editingPersonaId === targetPersona.id) {
      setPersonaFormIsDefault(true);
    }
  };

  const buildClonedPersonaDraft = (
    targetPersona: UserPersona,
    existingPersonas: UserPersona[]
  ): UserPersona => {
    const existingNames = new Set(existingPersonas.map((p) => p.name.trim().toLowerCase()));
    const hasDefault = existingPersonas.some((p) => p.isDefault);
    const baseName = targetPersona.name.replace(/\s+\(Copy(?:\s+\d+)?\)$/i, '').trim() || 'Persona';

    let copyName = '';
    for (let index = 1; index < 1000; index += 1) {
      const suffix = index === 1 ? ' (Copy)' : ` (Copy ${index})`;
      const maxBaseLen = Math.max(1, FIELD_LIMITS.personaName - suffix.length);
      const candidate = `${baseName.slice(0, maxBaseLen).trimEnd()}${suffix}`;
      if (!existingNames.has(candidate.toLowerCase())) {
        copyName = candidate;
        break;
      }
    }
    if (!copyName) {
      copyName = baseName.slice(0, FIELD_LIMITS.personaName);
    }

    return {
      name: copyName,
      gender: targetPersona.gender || 'Female',
      personality: targetPersona.personality || '',
      appearance: targetPersona.appearance || '',
      background: targetPersona.background || '',
      isDefault: !hasDefault,
      createdAt: Date.now(),
    };
  };

  const handleSelectPersonaStarter = (starterValue: string) => {
    setPersonaStarterId(starterValue);
    setPersonaFormError('');
    if (!starterValue) {
      setPersonaFormName('');
      setPersonaFormGender('Female');
      setPersonaFormAppearance('');
      setPersonaFormPersonality('');
      setPersonaFormBackground('');
      setPersonaFormIsDefault(!personas.some((p) => p.isDefault));
      return;
    }

    const sourceId = Number(starterValue);
    const sourcePersona = personas.find((p) => p.id === sourceId);
    if (!sourcePersona) return;

    const draft = buildClonedPersonaDraft(sourcePersona, personas);
    setPersonaFormName(draft.name);
    setPersonaFormGender(draft.gender);
    setPersonaFormAppearance(draft.appearance);
    setPersonaFormPersonality(draft.personality);
    setPersonaFormBackground(draft.background || '');
    setPersonaFormIsDefault(draft.isDefault);
  };

  const handleDuplicatePersona = async (targetPersona: UserPersona) => {
    const existing = await db.personas.orderBy('createdAt').toArray();
    const clonedPersona = buildClonedPersonaDraft(targetPersona, existing);

    const newId = (await db.personas.add(clonedPersona)) as number;
    const savedClone: UserPersona = { ...clonedPersona, id: newId };
    await refreshPersonasState();
    openEditPersonaForm(savedClone);
    setPersonaFormError('');
    showToast(`Duplicated persona "${clonedPersona.name}".`);
  };

  const performDeletePersona = async (targetPersona: UserPersona) => {
    if (targetPersona.id === undefined) return;
    await db.personas.delete(targetPersona.id);
    let remaining = await db.personas.orderBy('createdAt').toArray();

    let nextDefault = remaining.find((p) => p.isDefault);
    if (!nextDefault && remaining.length > 0 && remaining[0].id !== undefined) {
      await db.personas.update(remaining[0].id, { isDefault: true });
      remaining = await db.personas.orderBy('createdAt').toArray();
      nextDefault = remaining.find((p) => p.isDefault) || remaining[0];
    }

    const allChars = await db.characters.toArray();
    for (const char of allChars) {
      if (char.id !== undefined && char.personaId === targetPersona.id) {
        await db.characters.update(char.id, {
          personaId: nextDefault?.id,
        });
      }
    }

    await refreshPersonasState();
    await refreshCharactersState();

    if (editingPersonaId === targetPersona.id) {
      if (remaining[0]) {
        openEditPersonaForm(remaining[0]);
      } else {
        openNewPersonaForm({ onboarding: true });
      }
    }
  };

  const handleDeletePersona = (targetPersona: UserPersona) => {
    if (targetPersona.id === undefined) return;
    if (personas.length <= 1) {
      setPersonaFormError('You must keep at least one persona.');
      return;
    }
    setConfirmDialog({
      title: 'Delete Persona',
      message: `Delete persona "${targetPersona.name}"? Characters using it will switch to your default persona.`,
      confirmLabel: 'Delete',
      onConfirm: () => performDeletePersona(targetPersona),
    });
  };

  const closePersonaModal = () => {
    if (isPersonaOnboardingRequired && personas.length === 0) return;
    setIsPersonaModalOpen(false);
    if (personaReturnToCharModal) {
      setPersonaReturnToCharModal(false);
      setIsCharModalOpen(true);
    }
  };

  const handleCancelPersonaForm = () => {
    if (isPersonaOnboardingRequired && personas.length === 0) return;
    if (personaReturnToCharModal) {
      setIsPersonaModalOpen(false);
      setPersonaReturnToCharModal(false);
      setIsCharModalOpen(true);
      return;
    }
    if (editingPersonaId === null && !isPersonaOnboardingRequired && personas.length > 0) {
      const target =
        (activeChatPersona.id !== undefined ? activeChatPersona : defaultPersona) || personas[0];
      if (target) {
        openEditPersonaForm(target);
        return;
      }
    }
    setIsPersonaModalOpen(false);
  };

  const openEditCharacterModal = (char: CharacterProfile) => {
    const resolvedSetting = resolveCharacterSetting(char, customSettingPresets);
    const resolvedPersonaId =
      char.personaId !== undefined && personas.some((p) => p.id === char.personaId)
        ? char.personaId
        : defaultPersona?.id;
    setEditingCharId(char.id ?? null);
    setEditName(char.name);
    setEditGender(char.gender || 'Male');
    setEditAppearance(char.appearance);
    setEditPersonality(char.personality);
    setEditHistory(char.history || '');
    setEditSettingPresetId(resolvedSetting.id);
    setEditSetting(resolvedSetting.description);
    setEditGreeting(char.greeting);
    setEditMemories(normalizeMemories(char.memories, char as unknown as Record<string, unknown>));
    setEditChatStyle(resolveChatStyle(char.chatStyle));
    setEditPersonaId(resolvedPersonaId);
    resetPresetCreatorState();
    setIsCharModalOpen(true);
    setIsMenuOpen(false);
    setIsDrawerOpen(false);
  };

  const openNewCharacterModal = () => {
    const defaultSetting = MODEL_PROMPTS.SETTING_PRESETS[0];
    setEditingCharId(null);
    setEditName('');
    setEditGender('Male');
    setEditAppearance('');
    setEditPersonality('');
    setEditHistory('');
    setEditSettingPresetId(defaultSetting.id);
    setEditSetting(defaultSetting.description);
    setEditGreeting('');
    setEditMemories(['', '', '']);
    setEditChatStyle(DEFAULT_CHAT_STYLE);
    setEditPersonaId(defaultPersona?.id);
    resetPresetCreatorState();
    setIsCharModalOpen(true);
    setIsMenuOpen(false);
    setIsDrawerOpen(false);
  };

  const handleSelectSettingPreset = (presetId: string) => {
    setEditSettingPresetId(presetId);
    if (!presetId) return;
    const matched = getAllSettingPresets(customSettingPresets).find((p) => p.id === presetId);
    if (matched) {
      setEditSetting(matched.description);
    }
  };

  const handleOpenPresetCreator = (mode: 'new' | 'clone') => {
    setPresetCreatorError('');
    if (mode === 'clone') {
      const allPresets = getAllSettingPresets(customSettingPresets);
      const currentPreset = allPresets.find((p) => p.id === editSettingPresetId);
      setPresetCreatorTitle('Save as Custom Setting Preset');
      setNewPresetName(
        (currentPreset ? `${currentPreset.name} (Custom)` : 'Custom World').slice(
          0,
          FIELD_LIMITS.settingPresetName
        )
      );
      setNewPresetDescription(
        (editSetting.trim() || currentPreset?.description || '').slice(
          0,
          FIELD_LIMITS.settingDescription
        )
      );
    } else {
      setPresetCreatorTitle('Create New Setting Preset');
      setNewPresetName('');
      setNewPresetDescription('');
    }
    setIsPresetCreatorOpen(true);
  };

  const handleSaveCustomSettingPreset = () => {
    const cleanName = newPresetName.trim().slice(0, FIELD_LIMITS.settingPresetName);
    const cleanDesc = newPresetDescription.trim().slice(0, FIELD_LIMITS.settingDescription);
    if (!cleanName) {
      setPresetCreatorError('Please enter a preset name.');
      return;
    }
    if (!cleanDesc) {
      setPresetCreatorError('Please enter a world setting description.');
      return;
    }

    const newPreset: SettingPreset = {
      id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      description: cleanDesc,
      isCustom: true,
    };

    setCustomSettingPresets((prev) => [...prev, newPreset]);
    setEditSettingPresetId(newPreset.id);
    setEditSetting(newPreset.description);
    resetPresetCreatorState();
  };

  const handleUpdateSelectedCustomPreset = async () => {
    const target = customSettingPresets.find((p) => p.id === editSettingPresetId);
    const trimmedDesc = editSetting.trim().slice(0, FIELD_LIMITS.settingDescription);
    if (!target || !trimmedDesc) return;

    setCustomSettingPresets((prev) =>
      prev.map((p) => (p.id === target.id ? { ...p, description: trimmedDesc } : p))
    );

    const affectedChars = characters.filter(
      (c) => c.settingPresetId === target.id && c.id !== undefined
    );
    for (const char of affectedChars) {
      await db.characters.update(char.id!, { setting: trimmedDesc });
    }
    if (affectedChars.length > 0) {
      await refreshCharactersState();
    }
  };

  const handleDeleteSelectedCustomPreset = () => {
    const target = customSettingPresets.find((p) => p.id === editSettingPresetId);
    if (!target) return;
    setConfirmDialog({
      title: 'Delete Setting Preset',
      message: `Delete custom setting preset "${target.name}"?`,
      confirmLabel: 'Delete',
      onConfirm: () => {
        setCustomSettingPresets((prev) => prev.filter((p) => p.id !== target.id));
        setEditSettingPresetId('');
        setEditSetting(target.description);
      },
    });
  };

  const handleSaveCharacter = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = editName.trim().slice(0, FIELD_LIMITS.characterName) || 'Unnamed Character';
    const cleanAppearance = editAppearance.trim().slice(0, FIELD_LIMITS.characterAppearance);
    const cleanPersonality = editPersonality.trim().slice(0, FIELD_LIMITS.characterPersonality);
    const cleanHistory = editHistory.trim().slice(0, FIELD_LIMITS.characterHistory);
    const cleanGreeting = editGreeting.trim().slice(0, FIELD_LIMITS.characterGreeting);

    const allPresets = getAllSettingPresets(customSettingPresets);
    const selectedPreset = editSettingPresetId
      ? allPresets.find((p) => p.id === editSettingPresetId)
      : undefined;
    const rawSettingInput = editSetting.trim().slice(0, FIELD_LIMITS.settingDescription);

    let resolvedSettingPresetId = '';
    let resolvedSettingText = rawSettingInput;

    if (selectedPreset) {
      if (!rawSettingInput || rawSettingInput === selectedPreset.description.trim()) {
        resolvedSettingPresetId = selectedPreset.id;
        resolvedSettingText = selectedPreset.description;
      } else {
        resolvedSettingPresetId = '';
        resolvedSettingText = rawSettingInput;
      }
    } else if (!rawSettingInput) {
      const defaultPreset = MODEL_PROMPTS.SETTING_PRESETS[0];
      resolvedSettingPresetId = defaultPreset.id;
      resolvedSettingText = defaultPreset.description;
    }

    const cleanMemories: [string, string, string] = [
      editMemories[0].trim().slice(0, FIELD_LIMITS.persistentMemory),
      editMemories[1].trim().slice(0, FIELD_LIMITS.persistentMemory),
      editMemories[2].trim().slice(0, FIELD_LIMITS.persistentMemory),
    ];

    const resolvedPersonaId =
      editPersonaId !== undefined && personas.some((p) => p.id === editPersonaId)
        ? editPersonaId
        : defaultPersona?.id;

    if (editingCharId === null) {
      const newChar: Omit<CharacterProfile, 'id'> = {
        name: cleanName,
        gender: editGender,
        appearance: cleanAppearance,
        personality: cleanPersonality,
        setting: resolvedSettingText,
        settingPresetId: resolvedSettingPresetId,
        history: cleanHistory,
        memories: cleanMemories,
        journal: '',
        journalLastMessageId: 0,
        greeting: cleanGreeting,
        chatStyle: editChatStyle,
        ...(resolvedPersonaId !== undefined ? { personaId: resolvedPersonaId } : {}),
        createdAt: Date.now(),
      };
      const newId = await db.characters.add(newChar);
      if (cleanGreeting) {
        await db.messages.add({
          characterId: newId,
          role: 'assistant',
          type: 'normal',
          content: cleanGreeting,
          timestamp: Date.now(),
        });
      }
      localStorage.setItem('dc_defaults_seeded', 'true');
      const updated = await db.characters.orderBy('createdAt').toArray();
      setCharacters(updated);
      setActiveCharId(newId);
      setIsCharModalOpen(false);
      return;
    }

    const existingChar = characters.find((c) => c.id === editingCharId);
    const shouldClearLegacySeededJournal =
      Boolean(existingChar) &&
      !hasRealStoryJournal(existingChar) &&
      Boolean((existingChar?.journal || '').trim());

    await db.characters.update(editingCharId, {
      name: cleanName,
      gender: editGender,
      appearance: cleanAppearance,
      personality: cleanPersonality,
      setting: resolvedSettingText,
      settingPresetId: resolvedSettingPresetId,
      history: cleanHistory,
      memories: cleanMemories,
      ...(shouldClearLegacySeededJournal ? { journal: '' } : {}),
      greeting: cleanGreeting,
      chatStyle: editChatStyle,
      personaId: resolvedPersonaId,
    });

    const charMessages = await db.messages
      .where('characterId')
      .equals(editingCharId)
      .sortBy('timestamp');

    if (
      charMessages.length === 1 &&
      charMessages[0].role === 'assistant' &&
      charMessages[0].id !== undefined
    ) {
      if (cleanGreeting) {
        await db.messages.update(charMessages[0].id, { content: cleanGreeting });
      } else {
        await db.messages.delete(charMessages[0].id);
      }
    } else if (charMessages.length === 0 && cleanGreeting) {
      await db.messages.add({
        characterId: editingCharId,
        role: 'assistant',
        type: 'normal',
        content: cleanGreeting,
        timestamp: Date.now(),
      });
    }

    const updated = await db.characters.orderBy('createdAt').toArray();
    setCharacters(updated);
    if (activeCharId === editingCharId) {
      setEditingMessageId(null);
      setEditingMessageDraft('');
      const refreshedMsgs = await db.messages
        .where('characterId')
        .equals(editingCharId)
        .sortBy('timestamp');
      setMessages(refreshedMsgs);
    }
    setIsCharModalOpen(false);
  };

  const performResetChat = async (charId: number, targetChar: CharacterProfile) => {
    suggestionAbortRef.current?.abort();
    setSuggestions([]);
    if (activeCharId === charId) {
      setEditingMessageId(null);
      setEditingMessageDraft('');
    }
    setFailedTurn((prev) => (prev?.characterId === charId ? null : prev));
    await db.messages.where('characterId').equals(charId).delete();

    const restoredHistory = editHistory.trim().slice(0, FIELD_LIMITS.characterHistory);
    await db.characters.update(charId, {
      history: restoredHistory,
      journal: '',
      journalLastMessageId: 0,
      journalUpdatedAt: undefined,
    });

    const greetingText = editGreeting.trim() || targetChar.greeting;
    if (greetingText) {
      await db.messages.add({
        characterId: charId,
        role: 'assistant',
        type: 'normal',
        content: greetingText,
        timestamp: Date.now(),
      });
    }
    const updatedChars = await db.characters.orderBy('createdAt').toArray();
    setCharacters(updatedChars);
    if (activeCharId === charId) {
      setJournalDraft('');
      const refreshed = await db.messages
        .where('characterId')
        .equals(charId)
        .sortBy('timestamp');
      setMessages(refreshed);
    }
    setIsCharModalOpen(false);
  };

  const handleResetChat = () => {
    if (editingCharId === null) return;
    const targetChar = characters.find((c) => c.id === editingCharId);
    if (!targetChar) return;
    const charId = editingCharId;

    setConfirmDialog({
      title: 'Reset Chat & Journal',
      message: `Reset conversation and journal with ${targetChar.name} back to their opening scene?`,
      confirmLabel: 'Reset',
      onConfirm: () => performResetChat(charId, targetChar),
    });
  };

  const performDeleteCharacter = async (charId: number) => {
    if (activeCharId === charId) {
      suggestionAbortRef.current?.abort();
      setSuggestions([]);
      setIsGeneratingSuggestions(false);
    }
    setFailedTurn((prev) => (prev?.characterId === charId ? null : prev));

    await db.messages.where('characterId').equals(charId).delete();
    await db.characters.delete(charId);
    localStorage.removeItem(`dc_session_id_${charId}`);
    localStorage.removeItem(`dc_journal_session_id_${charId}`);
    localStorage.removeItem(`dc_story_session_id_${charId}`);

    const remaining = await db.characters.orderBy('createdAt').toArray();
    setCharacters(remaining);
    if (activeCharId === charId) {
      setActiveCharId(remaining[0]?.id ?? null);
    }
    if (editingCharId === charId) {
      setIsCharModalOpen(false);
    }
  };

  const handleDeleteCharacter = (charId: number) => {
    if (characters.length <= 1) {
      setError('You must keep at least one character profile.');
      return;
    }
    const target = characters.find((c) => c.id === charId);
    setConfirmDialog({
      title: 'Delete Character',
      message: `Delete "${target?.name || 'this character'}" and all their chat history?`,
      confirmLabel: 'Delete',
      onConfirm: () => performDeleteCharacter(charId),
    });
  };

  // --- Toast Notification Helpers ---

  const dismissToast = () => {
    if (toastTimeoutRef.current !== null) {
      window.clearTimeout(toastTimeoutRef.current);
      toastTimeoutRef.current = null;
    }
    setToastMessage(null);
  };

  const showToast = (message: string, durationMs = 3500) => {
    if (toastTimeoutRef.current !== null) {
      window.clearTimeout(toastTimeoutRef.current);
    }
    setToastMessage(message);
    toastTimeoutRef.current = window.setTimeout(() => {
      toastTimeoutRef.current = null;
      setToastMessage(null);
    }, durationMs);
  };

  // --- Export & Import Helpers ---

  const openExportImportModal = async (initialTab: ExportImportTab = 'export') => {
    setIsMenuOpen(false);
    setExportImportTab(initialTab);
    setExportImportFeedback(null);
    setSelectedExportCharIds(
      characters.map((c) => c.id).filter((id): id is number => typeof id === 'number')
    );
    setIsExportImportModalOpen(true);

    try {
      const allMsgs = await db.messages.toArray();
      const counts: Record<number, number> = {};
      for (const msg of allMsgs) {
        counts[msg.characterId] = (counts[msg.characterId] || 0) + 1;
      }
      setExportCharMessageCounts(counts);
    } catch {
      setExportCharMessageCounts({});
    }
  };

  const handleExportFullBackup = async () => {
    try {
      const allChars = await db.characters.orderBy('createdAt').toArray();
      const allMsgs = await db.messages.toArray();
      const allCustomModels = await db.customModels.orderBy('createdAt').toArray();
      const allPersonas = await db.personas.orderBy('createdAt').toArray();
      const allStoriesRaw = await db.stories.orderBy('updatedAt').reverse().toArray();
      const allStories: SavedStory[] = allStoriesRaw.map((story) => {
        const sanitized = sanitizeStoredStoryFields(story.storyText, story.summary);
        return {
          ...(story.id !== undefined ? { id: story.id } : {}),
          chatId: story.chatId,
          characterSlug: story.characterSlug,
          characterName: story.characterName,
          title: story.title,
          storyText: sanitized.storyText,
          summary: sanitized.summary,
          lastMessageCount:
            typeof story.lastMessageCount === 'number' && Number.isFinite(story.lastMessageCount)
              ? Math.max(0, Math.floor(story.lastMessageCount))
              : 0,
          isEdited: story.isEdited === true,
          updatedAt:
            typeof story.updatedAt === 'number' && Number.isFinite(story.updatedAt)
              ? story.updatedAt
              : Date.now(),
        };
      });

      const perCharacterSessionIds: Record<
        number,
        { chatSessionId?: string; journalSessionId?: string; storySessionId?: string }
      > = {};
      for (const c of allChars) {
        if (c.id === undefined) continue;
        const chatSessionId = localStorage.getItem(`dc_session_id_${c.id}`);
        const journalSessionId = localStorage.getItem(`dc_journal_session_id_${c.id}`);
        const storySessionId = localStorage.getItem(`dc_story_session_id_${c.id}`);
        if (chatSessionId || journalSessionId || storySessionId) {
          perCharacterSessionIds[c.id] = {
            ...(chatSessionId ? { chatSessionId } : {}),
            ...(journalSessionId ? { journalSessionId } : {}),
            ...(storySessionId ? { storySessionId } : {}),
          };
        }
      }

      const payload = {
        exportType: 'full-backup' as const,
        app: 'Dark Chat',
        version: 12,
        exportedAt: new Date().toISOString(),
        styleConfigs,
        summaryModel,
        fallbackSummaryModel,
        storyGenerationModel,
        suggestionsEnabled,
        contextWindowSize,
        autoJournalEnabled,
        promptCachingEnabled,
        activeCharId,
        perCharacterSessionIds,
        personas: allPersonas,
        customSettingPresets,
        customModels: allCustomModels,
        characters: allChars.map((c) => ({
          ...c,
          memories: normalizeMemories(c.memories),
        })),
        messages: allMsgs,
        stories: allStories,
      };

      const dateStamp = new Date().toISOString().slice(0, 10);
      downloadFileContent(
        JSON.stringify(payload, null, 2),
        `dark-chat-full-backup-${dateStamp}.json`,
        'application/json'
      );
      setExportImportFeedback({
        kind: 'success',
        message: `Exported full backup (${allChars.length} character${allChars.length === 1 ? '' : 's'}, ${allMsgs.length} message${allMsgs.length === 1 ? '' : 's'}, ${allStories.length} stor${allStories.length === 1 ? 'y' : 'ies'}).`,
      });
    } catch (err: any) {
      setExportImportFeedback({
        kind: 'error',
        message: err?.message || 'Failed to create full backup.',
      });
    }
  };

  const handleExportChosenCharacters = async () => {
    if (selectedExportCharIds.length === 0) {
      setExportImportFeedback({
        kind: 'error',
        message: 'Select at least one character to export.',
      });
      return;
    }

    try {
      const selectedSet = new Set(selectedExportCharIds);
      const allChars = await db.characters.orderBy('createdAt').toArray();
      const chosenChars = allChars.filter(
        (c) => c.id !== undefined && selectedSet.has(c.id)
      );
      if (chosenChars.length === 0) {
        setExportImportFeedback({
          kind: 'error',
          message: 'No matching characters found to export.',
        });
        return;
      }

      const allPersonas = await db.personas.orderBy('createdAt').toArray();
      const referencedPersonaIds = new Set(
        chosenChars
          .map((c) => c.personaId)
          .filter((id): id is number => typeof id === 'number')
      );
      const linkedPersonas = allPersonas.filter(
        (p) => p.id !== undefined && referencedPersonaIds.has(p.id)
      );

      const referencedPresetIds = new Set(
        chosenChars
          .map((c) => c.settingPresetId)
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      );
      const linkedCustomPresets = customSettingPresets.filter((p) =>
        referencedPresetIds.has(p.id)
      );

      const includeChats = exportCharactersMode === 'characters-with-chats';
      const exportedMessages = includeChats
        ? (await db.messages.toArray()).filter((m) => selectedSet.has(m.characterId))
        : [];
      const exportedStories: SavedStory[] = includeChats
        ? await getStoriesForExportedCharacters(chosenChars, allChars)
        : [];

      const exportedCharacters = chosenChars.map((c) => {
        const cleanMemories = normalizeMemories(c.memories);
        if (includeChats) {
          return {
            ...c,
            memories: cleanMemories,
          };
        }
        return {
          ...c,
          memories: cleanMemories,
          journal: '',
          journalLastMessageId: 0,
          journalUpdatedAt: undefined,
          journalStatus: 'ok' as const,
          lastJournalError: '',
        };
      });

      const payload = {
        exportType: exportCharactersMode,
        app: 'Dark Chat',
        version: 11,
        exportedAt: new Date().toISOString(),
        personas: linkedPersonas,
        customSettingPresets: linkedCustomPresets,
        characters: exportedCharacters,
        messages: exportedMessages,
        ...(includeChats ? { stories: exportedStories } : {}),
      };

      const dateStamp = new Date().toISOString().slice(0, 10);
      const filename = includeChats
        ? `dark-chat-characters-${dateStamp}.json`
        : `dark-chat-character-setups-${dateStamp}.json`;

      downloadFileContent(JSON.stringify(payload, null, 2), filename, 'application/json');
      setExportImportFeedback({
        kind: 'success',
        message: includeChats
          ? `Exported ${exportedCharacters.length} character${exportedCharacters.length === 1 ? '' : 's'} with ${exportedMessages.length} message${exportedMessages.length === 1 ? '' : 's'}${exportedStories.length > 0 ? ` and ${exportedStories.length} stor${exportedStories.length === 1 ? 'y' : 'ies'}` : ''}.`
          : `Exported ${exportedCharacters.length} character setup${exportedCharacters.length === 1 ? '' : 's'} (no chat history).`,
      });
    } catch (err: any) {
      setExportImportFeedback({
        kind: 'error',
        message: err?.message || 'Failed to export selected characters.',
      });
    }
  };

  const handleExportActiveChatTxt = async () => {
    if (!activeChar || activeChar.id === undefined) {
      setExportImportFeedback({
        kind: 'error',
        message: 'No active character selected to export.',
      });
      return;
    }

    try {
      const charMessages = (
        await db.messages.where('characterId').equals(activeChar.id).sortBy('timestamp')
      ).filter((m) => !m.isHistory);
      const resolvedSetting = resolveCharacterSetting(activeChar, customSettingPresets);
      const output = formatStoryTranscriptTxt({
        character: activeChar,
        persona: activeChatPersona,
        chatStyleLabel: MODEL_PROMPTS.STYLE_PRESETS[resolveChatStyle(activeChar.chatStyle)].label,
        settingName: resolvedSetting.name,
        settingDescription: resolvedSetting.description,
        messages: charMessages,
      });

      const safeName = sanitizeExportFilename(activeChar.name);
      const dateStamp = new Date().toISOString().slice(0, 10);
      downloadFileContent(output, `${safeName}-chat-${dateStamp}.txt`, 'text/plain;charset=utf-8');
      setExportImportFeedback({
        kind: 'success',
        message: `Exported ${activeChar.name}'s story transcript (${charMessages.length} message${charMessages.length === 1 ? '' : 's'}) as .txt.`,
      });
    } catch (err: any) {
      setExportImportFeedback({
        kind: 'error',
        message: err?.message || 'Failed to export .txt transcript.',
      });
    }
  };

  const handleExportActiveChatMd = async () => {
    if (!activeChar || activeChar.id === undefined) {
      setExportImportFeedback({
        kind: 'error',
        message: 'No active character selected to export.',
      });
      return;
    }

    try {
      const charMessages = (
        await db.messages.where('characterId').equals(activeChar.id).sortBy('timestamp')
      ).filter((m) => !m.isHistory);
      const resolvedSetting = resolveCharacterSetting(activeChar, customSettingPresets);
      const output = formatStoryTranscriptMarkdown({
        character: activeChar,
        persona: activeChatPersona,
        chatStyleLabel: MODEL_PROMPTS.STYLE_PRESETS[resolveChatStyle(activeChar.chatStyle)].label,
        settingName: resolvedSetting.name,
        settingDescription: resolvedSetting.description,
        messages: charMessages,
      });

      const safeName = sanitizeExportFilename(activeChar.name);
      const dateStamp = new Date().toISOString().slice(0, 10);
      downloadFileContent(output, `${safeName}-chat-${dateStamp}.md`, 'text/markdown;charset=utf-8');
      setExportImportFeedback({
        kind: 'success',
        message: `Exported ${activeChar.name}'s story transcript (${charMessages.length} message${charMessages.length === 1 ? '' : 's'}) as .md.`,
      });
    } catch (err: any) {
      setExportImportFeedback({
        kind: 'error',
        message: err?.message || 'Failed to export .md transcript.',
      });
    }
  };

  const sanitizeStoriesFromDb = async (stories: SavedStory[]): Promise<SavedStory[]> => {
    return Promise.all(
      stories.map(async (story) => {
        const sanitized = sanitizeStoredStoryFields(story.storyText, story.summary);
        if (sanitized.changed && story.id !== undefined) {
          await db.stories.update(story.id, {
            storyText: sanitized.storyText,
            summary: sanitized.summary,
          });
        }
        return sanitized.changed
          ? { ...story, storyText: sanitized.storyText, summary: sanitized.summary }
          : story;
      })
    );
  };

  const getStoriesForExportedCharacters = async (
    chosenChars: CharacterProfile[],
    allChars: CharacterProfile[]
  ): Promise<SavedStory[]> => {
    const selectedIdSet = new Set(
      chosenChars.map((c) => c.id).filter((id): id is number => typeof id === 'number')
    );
    const existingCharIdSet = new Set(
      allChars.map((c) => c.id).filter((id): id is number => typeof id === 'number')
    );
    const selectedSlugSet = new Set(
      chosenChars.map((c) => sanitizeExportFilename(c.name)).filter(Boolean)
    );
    const allStories = await db.stories.orderBy('updatedAt').reverse().toArray();
    return allStories
      .filter((story) => {
        if (typeof story.chatId === 'number' && Number.isFinite(story.chatId)) {
          if (selectedIdSet.has(story.chatId)) return true;
          if (existingCharIdSet.has(story.chatId)) return false;
        }
        const storySlug = sanitizeExportFilename(
          story.characterSlug || story.characterName || ''
        );
        return Boolean(storySlug) && selectedSlugSet.has(storySlug);
      })
      .map((story) => {
        const sanitized = sanitizeStoredStoryFields(story.storyText, story.summary);
        return {
          ...(story.id !== undefined ? { id: story.id } : {}),
          chatId: story.chatId,
          characterSlug: story.characterSlug,
          characterName: story.characterName,
          title: story.title,
          storyText: sanitized.storyText,
          summary: sanitized.summary,
          lastMessageCount:
            typeof story.lastMessageCount === 'number' && Number.isFinite(story.lastMessageCount)
              ? Math.max(0, Math.floor(story.lastMessageCount))
              : 0,
          isEdited: story.isEdited === true,
          updatedAt:
            typeof story.updatedAt === 'number' && Number.isFinite(story.updatedAt)
              ? story.updatedAt
              : Date.now(),
        };
      })
      .filter((story) => Boolean(story.storyText));
  };

  const upsertStoryForChat = async (storyRecord: SavedStory): Promise<void> => {
    const existingMatches = await db.stories
      .where('chatId')
      .equals(storyRecord.chatId)
      .toArray();
    if (existingMatches.length > 0) {
      existingMatches.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      const existingId = existingMatches[0].id;
      if (existingId !== undefined) {
        await db.stories.update(existingId, storyRecord);
        return;
      }
    }
    await db.stories.add(storyRecord);
  };

  const refreshStoriesState = async () => {
    const rawStories = await db.stories.orderBy('updatedAt').reverse().toArray();
    const updated = await sanitizeStoriesFromDb(rawStories);
    setSavedStories(updated);
    return updated;
  };

  const refreshLibraryChatStats = useCallback(async () => {
    const allMsgs = await db.messages.toArray();
    const stats: Record<number, { count: number; lastUpdatedAt: number | null }> = {};
    for (const msg of allMsgs) {
      if (msg.isHistory) continue;
      const existing = stats[msg.characterId];
      if (!existing) {
        stats[msg.characterId] = {
          count: 1,
          lastUpdatedAt: typeof msg.timestamp === 'number' ? msg.timestamp : null,
        };
      } else {
        existing.count += 1;
        if (
          typeof msg.timestamp === 'number' &&
          (existing.lastUpdatedAt === null || msg.timestamp > existing.lastUpdatedAt)
        ) {
          existing.lastUpdatedAt = msg.timestamp;
        }
      }
    }
    setLibraryChatStats(stats);
    return stats;
  }, []);

  useEffect(() => {
    if (!isLibraryChatPickerOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsLibraryChatPickerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isLibraryChatPickerOpen]);

  const openLibraryModal = async () => {
    setIsMenuOpen(false);
    setLibraryError('');
    setLibraryStatus('');
    setSelectedLibraryStoryId(null);
    setIsLibraryChatPickerOpen(false);
    setSelectedLibraryChatId(activeChar?.id ?? characters[0]?.id ?? null);
    await Promise.all([
      refreshStoriesState().catch(() => {}),
      refreshLibraryChatStats().catch(() => {}),
    ]);
    setIsLibraryModalOpen(true);
  };

  const openLibraryChatPicker = () => {
    refreshLibraryChatStats().catch(() => {});
    refreshStoriesState().catch(() => {});
    setIsLibraryChatPickerOpen(true);
  };

  const handleSelectLibraryChat = async (chatId: number) => {
    setSelectedLibraryChatId(chatId);
    setIsLibraryChatPickerOpen(false);
    setLibraryError('');
    setLibraryStatus('');
    await Promise.all([
      refreshStoriesState().catch(() => {}),
      refreshLibraryChatStats().catch(() => {}),
    ]);
  };

  const openLibraryStory = (story: SavedStory) => {
    if (story.id === undefined) return;
    const sanitized = sanitizeStoredStoryFields(story.storyText, story.summary);
    setSelectedLibraryStoryId(story.id);
    setLibraryTitleDraft(story.title);
    setLibraryTextDraft(sanitized.storyText);
    setLibraryError('');
    setLibraryStatus('');
  };

  const handleSaveLibraryStory = async () => {
    if (selectedLibraryStoryId === null) return;
    const cleanedTitle = libraryTitleDraft.trim() || 'Untitled Story';
    const currentStory = savedStories.find((s) => s.id === selectedLibraryStoryId);
    const sanitized = sanitizeStoredStoryFields(
      libraryTextDraft,
      currentStory?.summary || ''
    );
    const cleanedText = sanitized.storyText;
    if (!cleanedText) {
      setLibraryError('Story text cannot be empty.');
      return;
    }

    const updatedAt = Date.now();
    await db.stories.update(selectedLibraryStoryId, {
      title: cleanedTitle,
      storyText: cleanedText,
      ...(currentStory && sanitized.summary !== currentStory.summary
        ? { summary: sanitized.summary }
        : {}),
      updatedAt,
      isEdited: true,
    });
    setLibraryTitleDraft(cleanedTitle);
    setLibraryTextDraft(cleanedText);
    setLibraryError('');
    setLibraryStatus('Story saved. Marked as Edited.');
    await refreshStoriesState();
    showToast('Saved story changes to Library.');
  };

  const handleExportLibraryStoryTxt = (story: SavedStory) => {
    const slug = sanitizeExportFilename(story.characterSlug || story.characterName || 'story');
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `${slug}-story-${dateStamp}.txt`;
    const cleanText = stripStoryDelimiterArtifacts(story.storyText);
    const body = `${story.title.trim() ? `${story.title.trim()}\n\n` : ''}${cleanText}\n`;
    downloadFileContent(body, filename, 'text/plain;charset=utf-8');
    showToast(`Exported ${filename}.`);
  };

  const handleDeleteLibraryStory = (story: SavedStory) => {
    if (story.id === undefined) return;
    const storyId = story.id;
    setConfirmDialog({
      title: 'Delete Saved Story',
      message: `Delete "${story.title}" from your Library? This does not delete your chat history.`,
      confirmLabel: 'Delete Story',
      onConfirm: async () => {
        await db.stories.delete(storyId);
        await refreshStoriesState();
        if (selectedLibraryStoryId === storyId) {
          setSelectedLibraryStoryId(null);
          setLibraryTitleDraft('');
          setLibraryTextDraft('');
        }
        setLibraryStatus('Story deleted from Library.');
        showToast('Story deleted from Library.');
      },
    });
  };

  const generateOrContinueStory = async (
    targetChar: CharacterProfile,
    options: { forceRegenerate?: boolean } = {}
  ) => {
    if (isGeneratingStory) return;
    if (targetChar.id === undefined) {
      setLibraryError('Select a character chat before generating a story.');
      return;
    }

    const cleanApiKey = apiKey.trim();
    if (!cleanApiKey) {
      const msg = 'Please enter your OpenRouter API key first (Menu → Models).';
      setLibraryError(msg);
      showToast(msg);
      return;
    }

    const charId = targetChar.id;
    const charPersona: UserPersona =
      (targetChar.personaId !== undefined
        ? personas.find((p) => p.id === targetChar.personaId)
        : undefined) ||
      defaultPersona ||
      FALLBACK_EMPTY_PERSONA;

    setIsGeneratingStory(true);
    setLibraryError('');
    setLibraryStatus('');

    try {
      const charMessages = (
        await db.messages.where('characterId').equals(charId).sortBy('timestamp')
      ).filter((m) => !m.isHistory);
      const transcriptMessageCount = charMessages.length;
      const historyText = getClampedCharacterHistory(targetChar.history);

      if (!historyText && transcriptMessageCount === 0) {
        throw new Error('Add some story messages or character history before generating a story.');
      }

      const existingMatches = await db.stories.where('chatId').equals(charId).toArray();
      const rawExisting = existingMatches.sort((a, b) => b.updatedAt - a.updatedAt)[0] || null;
      let existing = rawExisting;
      if (rawExisting) {
        const sanitizedExisting = sanitizeStoredStoryFields(
          rawExisting.storyText,
          rawExisting.summary
        );
        if (sanitizedExisting.changed && rawExisting.id !== undefined) {
          await db.stories.update(rawExisting.id, {
            storyText: sanitizedExisting.storyText,
            summary: sanitizedExisting.summary,
          });
        }
        existing = sanitizedExisting.changed
          ? {
              ...rawExisting,
              storyText: sanitizedExisting.storyText,
              summary: sanitizedExisting.summary,
            }
          : rawExisting;
      }
      const resolvedSetting = resolveCharacterSetting(targetChar, customSettingPresets);
      const chatStyleLabel =
        MODEL_PROMPTS.STYLE_PRESETS[resolveChatStyle(targetChar.chatStyle)].label;
      const activeStoryModel = storyGenerationModel.trim() || FREE_MODELS[0].id;
      const activeSummaryModel = summaryModel.trim() || FREE_MODELS[0].id;
      const storySessionId = getOrCreateCharacterStorySessionId(charId);
      const charSlug = sanitizeExportFilename(targetChar.name);

      const callStoryModel = async (
        mode: 'initial' | 'continuation' | 'edited-refresh',
        userContent: string
      ) => {
        const requestConfig = buildStoryGenerationRequestConfig({
          apiKey: cleanApiKey,
          model: activeStoryModel,
          sessionId: storySessionId,
          mode,
          userContent,
          promptCachingEnabled,
        });
        const { response } = await fetchOpenRouterWithReasoningFallback(
          requestConfig.url,
          requestConfig.init
        );
        if (!response.ok) {
          const errData = (await response.json().catch(() => ({}))) as OpenRouterChatCompletionResponse;
          throw new Error(
            errData.error?.message || `Story generation failed (${response.status}).`
          );
        }
        const data = (await response.json()) as OpenRouterChatCompletionResponse;
        const choice = data.choices?.[0];
        const rawText = typeof choice?.message?.content === 'string' ? choice.message.content : '';
        if (!rawText.trim()) {
          const reasonHint =
            choice?.finish_reason === 'length'
              ? ' The model hit its token limit before writing output.'
              : ' The model returned an empty response.';
          throw new Error(
            `No story text returned by ${activeStoryModel}.${reasonHint} Try selecting a different Story Generation Model in Models.`
          );
        }
        return rawText;
      };

      const callSummaryModel = async (storyTextToSummarize: string) => {
        const requestConfig = buildEditedStorySummaryRequestConfig({
          apiKey: cleanApiKey,
          model: activeSummaryModel,
          sessionId: storySessionId,
          storyText: storyTextToSummarize,
          promptCachingEnabled,
        });
        const { response } = await fetchOpenRouterWithReasoningFallback(
          requestConfig.url,
          requestConfig.init
        );
        if (!response.ok) {
          const errData = (await response.json().catch(() => ({}))) as OpenRouterChatCompletionResponse;
          throw new Error(
            errData.error?.message || `Story summarization failed (${response.status}).`
          );
        }
        const data = (await response.json()) as OpenRouterChatCompletionResponse;
        const choice = data.choices?.[0];
        const rawSummary =
          typeof choice?.message?.content === 'string' ? choice.message.content.trim() : '';
        const cappedSummary = capStorySummary(rawSummary);
        if (!cappedSummary) {
          throw new Error(
            `No summary returned by ${activeSummaryModel}. Try selecting a different Summary Model in Models.`
          );
        }
        return cappedSummary;
      };

      // Mode 1: Initial generation (no saved story yet) or explicit Force Regenerate
      if (!existing || options.forceRegenerate) {
        setLibraryGeneratingLabel(
          options.forceRegenerate ? 'Regenerating full story...' : 'Generating story...'
        );
        const leanTranscript = formatStoryTranscriptMarkdown({
          character: targetChar,
          persona: charPersona,
          chatStyleLabel,
          settingName: resolvedSetting.name,
          settingDescription: resolvedSetting.description,
          messages: charMessages,
          includeExportMeta: false,
        });
        const rawResponse = await callStoryModel('initial', leanTranscript);
        const parsed = parseStoryEnvelopeResponse(rawResponse, targetChar.name, {
          extractTitle: true,
        });
        if (!parsed.storyText.trim()) {
          throw new Error('The model did not return usable story prose.');
        }

        const now = Date.now();
        let savedId: number;
        if (existing?.id !== undefined) {
          await db.stories.update(existing.id, {
            characterSlug: charSlug,
            characterName: targetChar.name,
            title: parsed.title,
            storyText: parsed.storyText,
            summary: parsed.summary,
            lastMessageCount: transcriptMessageCount,
            isEdited: false,
            updatedAt: now,
          });
          savedId = existing.id;
        } else {
          savedId = (await db.stories.add({
            chatId: charId,
            characterSlug: charSlug,
            title: parsed.title,
            characterName: targetChar.name,
            storyText: parsed.storyText,
            summary: parsed.summary,
            lastMessageCount: transcriptMessageCount,
            isEdited: false,
            updatedAt: now,
          })) as number;
        }

        await refreshStoriesState();
        setSelectedLibraryStoryId(savedId);
        setLibraryTitleDraft(parsed.title);
        setLibraryTextDraft(parsed.storyText);
        const msg = options.forceRegenerate
          ? `Regenerated "${parsed.title}" in Library.`
          : `Saved "${parsed.title}" to Library.`;
        setLibraryStatus(msg);
        showToast(msg);
        return;
      }

      const headers = formatStoryTranscriptHeadersOnly({
        character: targetChar,
        persona: charPersona,
        chatStyleLabel,
        settingName: resolvedSetting.name,
        settingDescription: resolvedSetting.description,
      });

      // Mode 2: Existing unedited story
      if (!existing.isEdited) {
        if (transcriptMessageCount <= existing.lastMessageCount) {
          const msg =
            'No new messages since the last story update. Use Regenerate to rewrite from the full transcript.';
          setLibraryStatus(msg);
          showToast(msg);
          return;
        }

        setLibraryGeneratingLabel('Continuing story from new messages...');
        const newMessages = charMessages.slice(existing.lastMessageCount);
        const newTranscript = formatStoryTranscriptMessagesOnly({
          character: targetChar,
          persona: charPersona,
          messages: newMessages,
          includeHistory: false,
        });
        const tailParagraphs = getLastParagraphs(existing.storyText, 3);
        const userContent = [
          headers,
          '',
          '## Rolling Summary So Far',
          '',
          existing.summary.trim() || '(No prior summary saved.)',
          '',
          '## Final Paragraphs of Existing Story',
          '',
          tailParagraphs,
          '',
          '## New Transcript Messages',
          '',
          newTranscript,
        ].join('\n');

        const rawResponse = await callStoryModel('continuation', userContent);
        const parsed = parseStoryEnvelopeResponse(rawResponse, targetChar.name, {
          extractTitle: false,
          fallbackSummary: existing.summary,
        });
        if (!parsed.storyText.trim()) {
          throw new Error('The model did not return continuation prose.');
        }

        const combinedStoryText = `${existing.storyText.trimEnd()}\n\n${parsed.storyText.trim()}`;
        const now = Date.now();
        await db.stories.update(existing.id!, {
          characterSlug: charSlug,
          characterName: targetChar.name,
          storyText: combinedStoryText,
          summary: parsed.summary || existing.summary,
          lastMessageCount: transcriptMessageCount,
          isEdited: false,
          updatedAt: now,
        });

        await refreshStoriesState();
        setSelectedLibraryStoryId(existing.id!);
        setLibraryTitleDraft(existing.title);
        setLibraryTextDraft(combinedStoryText);
        const msg = `Continued "${existing.title}" with ${newMessages.length} new message${newMessages.length === 1 ? '' : 's'}.`;
        setLibraryStatus(msg);
        showToast(msg);
        return;
      }

      // Mode 3: Existing edited story
      const newMessages = charMessages.slice(existing.lastMessageCount);
      const hasNewMessages = newMessages.length > 0;
      const newTranscript = hasNewMessages
        ? formatStoryTranscriptMessagesOnly({
            character: targetChar,
            persona: charPersona,
            messages: newMessages,
            includeHistory: false,
          })
        : '';

      if (existing.storyText.length <= STORY_EDITED_SUMMARIZE_THRESHOLD) {
        setLibraryGeneratingLabel(
          hasNewMessages
            ? 'Continuing from edited story...'
            : 'Refreshing edited story summary...'
        );
        const userParts = [
          headers,
          '',
          '## Edited Story (Canon)',
          '',
          existing.storyText.trim(),
        ];
        if (newTranscript) {
          userParts.push('', '## New Transcript Messages', '', newTranscript);
        }

        const rawResponse = await callStoryModel('edited-refresh', userParts.join('\n'));
        const parsed = parseStoryEnvelopeResponse(rawResponse, targetChar.name, {
          extractTitle: true,
          fallbackSummary: existing.summary,
        });
        if (!parsed.storyText.trim()) {
          throw new Error('The model did not return updated story prose.');
        }

        const defaultFallbackTitle = `${targetChar.name.trim() || 'Untitled'} — Story`;
        const nextTitle =
          parsed.title && parsed.title !== defaultFallbackTitle
            ? parsed.title
            : existing.title;
        const now = Date.now();
        await db.stories.update(existing.id!, {
          characterSlug: charSlug,
          characterName: targetChar.name,
          title: nextTitle,
          storyText: parsed.storyText,
          summary: parsed.summary || existing.summary,
          lastMessageCount: transcriptMessageCount,
          isEdited: false,
          updatedAt: now,
        });

        await refreshStoriesState();
        setSelectedLibraryStoryId(existing.id!);
        setLibraryTitleDraft(nextTitle);
        setLibraryTextDraft(parsed.storyText);
        const msg = hasNewMessages
          ? `Continued edited story "${nextTitle}" and refreshed summary.`
          : `Refreshed "${nextTitle}" and synced summary.`;
        setLibraryStatus(msg);
        showToast(msg);
        return;
      }

      // Mode 3b: Long edited story (> 15,000 chars) -> summarize via summaryModel first
      setLibraryGeneratingLabel('Summarizing edited story...');
      const freshSummary = await callSummaryModel(existing.storyText);

      if (!hasNewMessages) {
        const now = Date.now();
        await db.stories.update(existing.id!, {
          characterSlug: charSlug,
          characterName: targetChar.name,
          summary: freshSummary,
          lastMessageCount: transcriptMessageCount,
          isEdited: false,
          updatedAt: now,
        });
        await refreshStoriesState();
        setSelectedLibraryStoryId(existing.id!);
        setLibraryTitleDraft(existing.title);
        setLibraryTextDraft(existing.storyText);
        const msg = `Summarized edited story "${existing.title}" and synced it for future continuations.`;
        setLibraryStatus(msg);
        showToast(msg);
        return;
      }

      setLibraryGeneratingLabel('Continuing story from summary...');
      const tailParagraphs = getLastParagraphs(existing.storyText, 3);
      const userContent = [
        headers,
        '',
        '## Rolling Summary So Far',
        '',
        freshSummary,
        '',
        '## Final Paragraphs of Existing Story',
        '',
        tailParagraphs,
        '',
        '## New Transcript Messages',
        '',
        newTranscript,
      ].join('\n');

      const rawResponse = await callStoryModel('continuation', userContent);
      const parsed = parseStoryEnvelopeResponse(rawResponse, targetChar.name, {
        extractTitle: false,
        fallbackSummary: freshSummary,
      });
      if (!parsed.storyText.trim()) {
        throw new Error('The model did not return continuation prose.');
      }

      const combinedStoryText = `${existing.storyText.trimEnd()}\n\n${parsed.storyText.trim()}`;
      const now = Date.now();
      await db.stories.update(existing.id!, {
        characterSlug: charSlug,
        characterName: targetChar.name,
        storyText: combinedStoryText,
        summary: parsed.summary || freshSummary,
        lastMessageCount: transcriptMessageCount,
        isEdited: false,
        updatedAt: now,
      });

      await refreshStoriesState();
      setSelectedLibraryStoryId(existing.id!);
      setLibraryTitleDraft(existing.title);
      setLibraryTextDraft(combinedStoryText);
      const msg = `Summarized edited story and continued "${existing.title}" with ${newMessages.length} new message${newMessages.length === 1 ? '' : 's'}.`;
      setLibraryStatus(msg);
      showToast(msg);
    } catch (err: any) {
      const errMsg = err?.message || 'Failed to generate story.';
      setLibraryError(errMsg);
      showToast(errMsg);
    } finally {
      setIsGeneratingStory(false);
      setLibraryGeneratingLabel('');
      refreshLibraryChatStats().catch(() => {});
    }
  };


  const handleInspectImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setExportImportFeedback(null);
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!data || typeof data !== 'object' || !Array.isArray(data.characters)) {
        throw new Error('Invalid JSON file: missing characters array.');
      }

      const rawExportType = data.exportType;
      const isValidExportType =
        rawExportType === 'full-backup' ||
        rawExportType === 'characters-with-chats' ||
        rawExportType === 'characters-setup-only';
      const isLegacy = !isValidExportType;
      const resolvedExportType: ExportPayloadType = isValidExportType
        ? rawExportType
        : 'full-backup';

      if (resolvedExportType !== 'characters-setup-only' && !Array.isArray(data.messages)) {
        throw new Error('Invalid backup format: missing messages array.');
      }

      const chars: any[] = data.characters.filter(
        (c: unknown) => Boolean(c) && typeof c === 'object'
      );
      if (chars.length === 0) {
        throw new Error('This JSON file contains no valid character profiles.');
      }

      const msgs: any[] = Array.isArray(data.messages) ? data.messages : [];
      const personasList: any[] = Array.isArray(data.personas)
        ? data.personas
        : data.userPersona && typeof data.userPersona === 'object'
          ? [data.userPersona]
          : [];
      const presetsList = normalizeCustomSettingPresets(data.customSettingPresets);
      const customModelsCount = Array.isArray(data.customModels) ? data.customModels.length : 0;
      const storiesCount = Array.isArray(data.stories)
        ? data.stories.filter((s: unknown) => Boolean(s) && typeof s === 'object').length
        : 0;

      const messageCountsByCharIndex = chars.map((rawChar) => {
        if (resolvedExportType === 'characters-setup-only') return 0;
        if (typeof rawChar.id === 'number') {
          return msgs.filter((m) => m && m.characterId === rawChar.id).length;
        }
        return chars.length === 1 ? msgs.length : 0;
      });

      const preview: ParsedImportPreview = {
        fileName: file.name,
        exportType: resolvedExportType,
        isLegacy,
        exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : undefined,
        rawData: data,
        characters: chars,
        messages: msgs,
        personas: personasList,
        customSettingPresets: presetsList,
        customModelsCount,
        storiesCount,
        messageCountsByCharIndex,
      };

      setParsedImport(preview);
      setSelectedImportCharIndexes(chars.map((_, idx) => idx));
      setImportMode(
        resolvedExportType === 'characters-setup-only'
          ? 'characters-setup-only'
          : resolvedExportType === 'characters-with-chats'
            ? 'characters-with-chats'
            : 'full-backup'
      );
    } catch (err: any) {
      setParsedImport(null);
      setSelectedImportCharIndexes([]);
      setExportImportFeedback({
        kind: 'error',
        message: err?.message || 'Failed to read JSON file.',
      });
    }
  };

  const executeFullBackupImport = async (preview: ParsedImportPreview) => {
    const data = preview.rawData;
    setIsImporting(true);
    setExportImportFeedback(null);

    try {
      if (typeof data.suggestionsEnabled === 'boolean') {
        setSuggestionsEnabled(data.suggestionsEnabled);
      }
      if (typeof data.contextWindowSize === 'number' && data.contextWindowSize >= 0) {
        setContextWindowSize(data.contextWindowSize);
      }
      if (typeof data.autoJournalEnabled === 'boolean') {
        setAutoJournalEnabled(data.autoJournalEnabled);
      }
      if (typeof data.promptCachingEnabled === 'boolean') {
        setPromptCachingEnabled(data.promptCachingEnabled);
      }

      const importedPresets = preview.customSettingPresets;
      setCustomSettingPresets(importedPresets);

      const hasStoriesArray = Array.isArray(data.stories);

      await db.messages.clear();
      await db.characters.clear();
      await db.customModels.clear();
      await db.personas.clear();
      if (hasStoriesArray) {
        await db.stories.clear();
      }

      for (const key of Object.keys(localStorage)) {
        if (
          key.startsWith('dc_session_id_') ||
          key.startsWith('dc_journal_session_id_') ||
          key.startsWith('dc_story_session_id_')
        ) {
          localStorage.removeItem(key);
        }
      }

      const personaIdMap = new Map<number, number>();
      if (Array.isArray(data.personas)) {
        for (const rawPersona of data.personas) {
          if (!rawPersona || typeof rawPersona !== 'object') continue;
          const cleanName = typeof rawPersona.name === 'string' ? rawPersona.name.trim() : '';
          if (!cleanName) continue;
          const oldPersonaId = rawPersona.id;
          const shouldBeDefault = Boolean(rawPersona.isDefault) || personaIdMap.size === 0;
          const newPersonaId = (await db.personas.add({
            name: cleanName,
            gender: rawPersona.gender === 'Male' ? 'Male' : 'Female',
            personality:
              typeof rawPersona.personality === 'string' ? rawPersona.personality : '',
            appearance: typeof rawPersona.appearance === 'string' ? rawPersona.appearance : '',
            background: typeof rawPersona.background === 'string' ? rawPersona.background : '',
            isDefault: shouldBeDefault,
            createdAt: rawPersona.createdAt || Date.now(),
          })) as number;
          if (typeof oldPersonaId === 'number') {
            personaIdMap.set(oldPersonaId, newPersonaId);
          }
        }
      } else if (data.userPersona && typeof data.userPersona === 'object') {
        const cleanName =
          typeof data.userPersona.name === 'string' ? data.userPersona.name.trim() : '';
        if (cleanName) {
          await db.personas.add({
            name: cleanName,
            gender: data.userPersona.gender === 'Male' ? 'Male' : 'Female',
            personality:
              typeof data.userPersona.personality === 'string'
                ? data.userPersona.personality
                : '',
            appearance:
              typeof data.userPersona.appearance === 'string'
                ? data.userPersona.appearance
                : '',
            background:
              typeof data.userPersona.background === 'string'
                ? data.userPersona.background
                : '',
            isDefault: true,
            createdAt: Date.now(),
          });
        }
      }

      let refreshedPersonas = await db.personas.orderBy('createdAt').toArray();
      if (refreshedPersonas.length > 0) {
        const defaultMatches = refreshedPersonas.filter((p) => p.isDefault);
        if (defaultMatches.length !== 1) {
          const keeperId = (defaultMatches[0] || refreshedPersonas[0]).id;
          for (const p of refreshedPersonas) {
            if (p.id !== undefined) {
              const shouldBeDefault = p.id === keeperId;
              if (Boolean(p.isDefault) !== shouldBeDefault) {
                await db.personas.update(p.id, { isDefault: shouldBeDefault });
              }
            }
          }
          refreshedPersonas = await db.personas.orderBy('createdAt').toArray();
        }
      }
      setPersonas(refreshedPersonas);
      setPersonasLoaded(true);

      const importedDefaultPersonaId =
        (refreshedPersonas.find((p) => p.isDefault) || refreshedPersonas[0])?.id;

      if (Array.isArray(data.customModels)) {
        const existingSlugs = new Set<string>();
        for (const rawModel of data.customModels) {
          if (typeof rawModel?.slug === 'string' && rawModel.slug.trim()) {
            const cleanSlug = rawModel.slug.trim();
            if (
              !existingSlugs.has(cleanSlug) &&
              !FREE_MODELS.some((fm) => fm.id === cleanSlug) &&
              migrateRemovedModelId(cleanSlug) === cleanSlug
            ) {
              await db.customModels.add({
                slug: cleanSlug,
                ...(rawModel.label ? { label: String(rawModel.label).trim() } : {}),
                createdAt: rawModel.createdAt || Date.now(),
              });
              existingSlugs.add(cleanSlug);
            }
          }
        }
      }

      let refreshedModels = await db.customModels.orderBy('createdAt').toArray();
      setCustomModels(refreshedModels);

      const ensureModelAvailable = async (candidateSlug: string) => {
        const clean = candidateSlug.trim();
        if (!clean) return;
        const existsInFree = FREE_MODELS.some((m) => m.id === clean);
        const existsInCustom = refreshedModels.some((cm) => cm.slug === clean);
        if (!existsInFree && !existsInCustom) {
          await db.customModels.add({
            slug: clean,
            createdAt: Date.now(),
          });
          refreshedModels = await db.customModels.orderBy('createdAt').toArray();
          setCustomModels(refreshedModels);
        }
      };

      if (data.styleConfigs && typeof data.styleConfigs === 'object') {
        const importedConfigs: Partial<StyleConfigs> = {};
        for (const id of CHAT_STYLE_IDS) {
          const entry = data.styleConfigs[id];
          if (entry && typeof entry === 'object') {
            const rawImportedSlug = typeof entry.model === 'string' ? entry.model.trim() : '';
            const importedSlug = rawImportedSlug ? migrateRemovedModelId(rawImportedSlug) : '';
            if (importedSlug) {
              await ensureModelAvailable(importedSlug);
            }
            importedConfigs[id] = {
              model: importedSlug || styleConfigs[id].model,
              prompt:
                typeof entry.prompt === 'string' ? entry.prompt : styleConfigs[id].prompt,
            };
          }
        }
        setStyleConfigs((prev) => ({ ...prev, ...importedConfigs }));
      } else {
        const legacyPrompt =
          typeof data.customInstructions === 'string'
            ? data.customInstructions
            : typeof data.globalSystemPrompt === 'string'
              ? data.globalSystemPrompt
              : null;
        const rawLegacyModel = data.model ? String(data.model).trim() : '';
        const legacyModel = rawLegacyModel ? migrateRemovedModelId(rawLegacyModel) : '';
        if (legacyModel) {
          await ensureModelAvailable(legacyModel);
        }
        if (legacyPrompt !== null || legacyModel) {
          setStyleConfigs((prev) => {
            const next = { ...prev };
            for (const id of CHAT_STYLE_IDS) {
              next[id] = {
                model: legacyModel || next[id].model,
                prompt: legacyPrompt !== null ? legacyPrompt : next[id].prompt,
              };
            }
            return next;
          });
        }
      }

      const rawImportedSummaryCandidate = data.summaryModel ?? data.journalSummaryModel;
      if (rawImportedSummaryCandidate) {
        const rawImportedSummaryModel = String(rawImportedSummaryCandidate).trim();
        const importedSummaryModel = rawImportedSummaryModel
          ? migrateRemovedModelId(rawImportedSummaryModel)
          : '';
        await ensureModelAvailable(importedSummaryModel);
        if (importedSummaryModel) setSummaryModel(importedSummaryModel);
      }

      if (typeof data.fallbackSummaryModel === 'string') {
        const rawFallback = data.fallbackSummaryModel.trim();
        const importedFallbackModel = rawFallback ? migrateRemovedModelId(rawFallback) : '';
        if (importedFallbackModel) {
          await ensureModelAvailable(importedFallbackModel);
        }
        setFallbackSummaryModel(importedFallbackModel);
      }

      const rawImportedStoryCandidate =
        data.storyGenerationModel ?? data.storyModel ?? data.storyCreationModel;
      if (rawImportedStoryCandidate) {
        const rawImportedStoryModel = String(rawImportedStoryCandidate).trim();
        const importedStoryModel = rawImportedStoryModel
          ? migrateRemovedModelId(rawImportedStoryModel)
          : '';
        await ensureModelAvailable(importedStoryModel);
        if (importedStoryModel) setStoryGenerationModel(importedStoryModel);
      }

      const charIdMap = new Map<number, number>();
      const importedCharsMeta: Array<{
        newId: number;
        rawLastMsgId: unknown;
        journal: string;
        history: string;
      }> = [];

      for (const rawChar of preview.characters) {
        const oldId = rawChar.id;
        const { id: _ignored, ...charWithoutId } = rawChar;
        const charHistory = typeof charWithoutId.history === 'string' ? charWithoutId.history : '';
        const charJournal = hasRealStoryJournal({
          journal: typeof charWithoutId.journal === 'string' ? charWithoutId.journal : '',
          history: charHistory,
          journalLastMessageId:
            typeof charWithoutId.journalLastMessageId === 'number'
              ? charWithoutId.journalLastMessageId
              : 0,
        })
          ? await finalizeJournalText(charWithoutId.journal as string)
          : '';
        const resolvedImportedSetting = resolveCharacterSetting(
          {
            settingPresetId:
              typeof charWithoutId.settingPresetId === 'string'
                ? charWithoutId.settingPresetId
                : undefined,
            setting: typeof charWithoutId.setting === 'string' ? charWithoutId.setting : '',
          },
          importedPresets
        );
        const importedMemories = normalizeMemories(charWithoutId.memories, charWithoutId);
        const mappedPersonaId =
          typeof charWithoutId.personaId === 'number'
            ? (personaIdMap.get(charWithoutId.personaId) ?? importedDefaultPersonaId)
            : importedDefaultPersonaId;

        const newId = (await db.characters.add({
          gender: 'Male',
          personality: '',
          appearance: '',
          ...charWithoutId,
          settingPresetId: resolvedImportedSetting.id,
          setting: resolvedImportedSetting.description,
          chatStyle: resolveChatStyle(charWithoutId.chatStyle),
          history: charHistory,
          memories: importedMemories,
          ...(mappedPersonaId !== undefined ? { personaId: mappedPersonaId } : {}),
          journal: charJournal,
          journalLastMessageId: 0,
          journalUpdatedAt:
            typeof charWithoutId.journalUpdatedAt === 'number'
              ? charWithoutId.journalUpdatedAt
              : undefined,
          journalStatus: normalizeJournalStatus(charWithoutId.journalStatus, {
            coercePendingToOk: true,
          }),
          lastJournalError:
            charWithoutId.journalStatus === 'failed'
              ? sanitizeJournalErrorReason(charWithoutId.lastJournalError)
              : '',
          createdAt: charWithoutId.createdAt || Date.now(),
        })) as number;

        if (typeof oldId === 'number') {
          charIdMap.set(oldId, newId);
        }
        importedCharsMeta.push({
          newId,
          rawLastMsgId: rawChar.journalLastMessageId,
          journal: charJournal.trim(),
          history: charHistory.trim(),
        });
      }

      if (data.perCharacterSessionIds && typeof data.perCharacterSessionIds === 'object') {
        for (const [oldCharId, newCharId] of charIdMap.entries()) {
          const entry = data.perCharacterSessionIds[String(oldCharId)];
          if (entry && typeof entry === 'object') {
            if (typeof entry.chatSessionId === 'string' && entry.chatSessionId.trim()) {
              localStorage.setItem(`dc_session_id_${newCharId}`, entry.chatSessionId);
            }
            if (typeof entry.journalSessionId === 'string' && entry.journalSessionId.trim()) {
              localStorage.setItem(`dc_journal_session_id_${newCharId}`, entry.journalSessionId);
            }
            if (typeof entry.storySessionId === 'string' && entry.storySessionId.trim()) {
              localStorage.setItem(`dc_story_session_id_${newCharId}`, entry.storySessionId);
            }
          }
        }
      }

      const fallbackCharId = (await db.characters.toCollection().first())?.id;
      const msgIdMap = new Map<number, number>();
      const importedMsgPairsByChar = new Map<
        number,
        Array<{ oldId?: number; newId: number }>
      >();
      const importedCharMaxNewMsgId = new Map<number, number>();

      for (const rawMsg of preview.messages) {
        if (!rawMsg || typeof rawMsg !== 'object') continue;
        const { id: oldMsgId, ...msgWithoutId } = rawMsg;
        const mappedCharId = charIdMap.get(rawMsg.characterId) ?? fallbackCharId;
        if (mappedCharId !== undefined) {
          const newMsgId = (await db.messages.add({
            ...msgWithoutId,
            characterId: mappedCharId,
            type:
              rawMsg.type === 'thought' || rawMsg.type === 'event' ? rawMsg.type : 'normal',
          })) as number;

          if (typeof oldMsgId === 'number') {
            msgIdMap.set(oldMsgId, newMsgId);
          }
          const existingPairs = importedMsgPairsByChar.get(mappedCharId) || [];
          existingPairs.push({
            oldId: typeof oldMsgId === 'number' ? oldMsgId : undefined,
            newId: newMsgId,
          });
          importedMsgPairsByChar.set(mappedCharId, existingPairs);

          const prevMax = importedCharMaxNewMsgId.get(mappedCharId) ?? 0;
          if (newMsgId > prevMax) {
            importedCharMaxNewMsgId.set(mappedCharId, newMsgId);
          }
        }
      }

      for (const meta of importedCharsMeta) {
        const remappedLastId = remapImportedJournalLastMessageId(
          meta.rawLastMsgId,
          importedMsgPairsByChar.get(meta.newId) || [],
          msgIdMap,
          importedCharMaxNewMsgId.get(meta.newId) ?? 0,
          meta.journal,
          meta.history
        );
        if (remappedLastId > 0) {
          await db.characters.update(meta.newId, { journalLastMessageId: remappedLastId });
        }
      }

      let restoredStoriesCount = 0;
      if (hasStoriesArray) {
        const storiesToRestore: SavedStory[] = [];
        for (const rawStory of data.stories) {
          if (!rawStory || typeof rawStory !== 'object') continue;
          const mappedChatId =
            typeof rawStory.chatId === 'number'
              ? (charIdMap.get(rawStory.chatId) ?? fallbackCharId)
              : fallbackCharId;
          const rawImportedStoryText =
            typeof rawStory.storyText === 'string' ? rawStory.storyText : '';
          const rawImportedSummary =
            typeof rawStory.summary === 'string' ? rawStory.summary : '';
          const sanitizedImported = sanitizeStoredStoryFields(
            rawImportedStoryText,
            rawImportedSummary
          );
          if (mappedChatId === undefined || !sanitizedImported.storyText) continue;
          const characterName =
            typeof rawStory.characterName === 'string' && rawStory.characterName.trim()
              ? rawStory.characterName.trim()
              : 'Character';
          storiesToRestore.push({
            chatId: mappedChatId,
            characterSlug:
              typeof rawStory.characterSlug === 'string' && rawStory.characterSlug.trim()
                ? sanitizeExportFilename(rawStory.characterSlug)
                : sanitizeExportFilename(characterName),
            title:
              typeof rawStory.title === 'string' && rawStory.title.trim()
                ? rawStory.title.trim()
                : `${characterName} — Story`,
            characterName,
            storyText: sanitizedImported.storyText,
            summary: sanitizedImported.summary,
            lastMessageCount:
              typeof rawStory.lastMessageCount === 'number' &&
              Number.isFinite(rawStory.lastMessageCount)
                ? Math.max(0, Math.floor(rawStory.lastMessageCount))
                : 0,
            isEdited: rawStory.isEdited === true,
            updatedAt:
              typeof rawStory.updatedAt === 'number' && Number.isFinite(rawStory.updatedAt)
                ? rawStory.updatedAt
                : Date.now(),
          });
        }
        if (storiesToRestore.length > 0) {
          await db.stories.bulkAdd(storiesToRestore);
          restoredStoriesCount = storiesToRestore.length;
        }
      }
      await refreshStoriesState().catch(() => {});

      setEditingMessageId(null);
      setEditingMessageDraft('');
      setFailedTurn(null);
      setSuggestions([]);

      localStorage.setItem('dc_defaults_seeded', 'true');
      const refreshedChars = await db.characters.orderBy('createdAt').toArray();
      setCharacters(refreshedChars);
      const restoredActiveId =
        typeof data.activeCharId === 'number' && charIdMap.has(data.activeCharId)
          ? charIdMap.get(data.activeCharId)!
          : (refreshedChars[0]?.id ?? null);
      setActiveCharId(restoredActiveId);

      if (refreshedPersonas.length === 0) {
        openNewPersonaForm({ onboarding: true });
      } else {
        setIsPersonaOnboardingRequired(false);
      }

      setParsedImport(null);
      setSelectedImportCharIndexes([]);
      setExportImportFeedback(null);
      setIsExportImportModalOpen(false);
      showToast(
        `Backup restored (${refreshedChars.length} character${refreshedChars.length === 1 ? '' : 's'}, ${preview.messages.length} message${preview.messages.length === 1 ? '' : 's'}${hasStoriesArray ? `, ${restoredStoriesCount} stor${restoredStoriesCount === 1 ? 'y' : 'ies'}` : ''}).`
      );
    } catch (err: any) {
      setExportImportFeedback({
        kind: 'error',
        message: err?.message || 'Failed to restore full backup.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const executeSelectiveCharactersImport = async (
    preview: ParsedImportPreview,
    includeChats: boolean
  ) => {
    if (selectedImportCharIndexes.length === 0) {
      setExportImportFeedback({
        kind: 'error',
        message: 'Select at least one character to import.',
      });
      return;
    }

    setIsImporting(true);
    setExportImportFeedback(null);

    try {
      const selectedChars = selectedImportCharIndexes
        .map((idx) => preview.characters[idx])
        .filter((c) => Boolean(c) && typeof c === 'object');

      if (selectedChars.length === 0) {
        setExportImportFeedback({
          kind: 'error',
          message: 'No valid characters selected.',
        });
        return;
      }

      const referencedPresetIds = new Set(
        selectedChars
          .map((c) => c.settingPresetId)
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      );
      const presetsToMerge = preview.customSettingPresets.filter((p) =>
        referencedPresetIds.has(p.id)
      );
      let activePresetsPool = [...customSettingPresets];
      if (presetsToMerge.length > 0) {
        const existingPresetIds = new Set(activePresetsPool.map((p) => p.id));
        const addedPresets: SettingPreset[] = [];
        for (const preset of presetsToMerge) {
          if (!existingPresetIds.has(preset.id)) {
            addedPresets.push(preset);
            existingPresetIds.add(preset.id);
          }
        }
        if (addedPresets.length > 0) {
          activePresetsPool = [...activePresetsPool, ...addedPresets];
          setCustomSettingPresets(activePresetsPool);
        }
      }

      const existingPersonas = await db.personas.orderBy('createdAt').toArray();
      const hasDefaultPersonaAlready = existingPersonas.some((p) => p.isDefault);
      const personaIdMap = new Map<number, number>();
      const referencedPersonaIds = new Set(
        selectedChars
          .map((c) => c.personaId)
          .filter((id): id is number => typeof id === 'number')
      );

      for (const rawPersona of preview.personas) {
        if (!rawPersona || typeof rawPersona !== 'object') continue;
        const oldPersonaId = rawPersona.id;
        if (
          typeof oldPersonaId === 'number' &&
          referencedPersonaIds.size > 0 &&
          !referencedPersonaIds.has(oldPersonaId)
        ) {
          continue;
        }
        const cleanName = typeof rawPersona.name === 'string' ? rawPersona.name.trim() : '';
        if (!cleanName) continue;
        const normalizedGender: Gender = rawPersona.gender === 'Male' ? 'Male' : 'Female';

        const existingMatch =
          existingPersonas.find(
            (p) =>
              p.name.trim().toLowerCase() === cleanName.toLowerCase() &&
              p.gender === normalizedGender
          ) ||
          existingPersonas.find((p) => p.name.trim().toLowerCase() === cleanName.toLowerCase());

        if (existingMatch && existingMatch.id !== undefined) {
          if (typeof oldPersonaId === 'number') {
            personaIdMap.set(oldPersonaId, existingMatch.id);
          }
          continue;
        }

        const shouldBeDefault =
          !hasDefaultPersonaAlready &&
          existingPersonas.length === 0 &&
          personaIdMap.size === 0;
        const importedPersonaBackground =
          typeof rawPersona.background === 'string' ? rawPersona.background : '';
        const newPersonaId = (await db.personas.add({
          name: cleanName,
          gender: normalizedGender,
          personality:
            typeof rawPersona.personality === 'string' ? rawPersona.personality : '',
          appearance: typeof rawPersona.appearance === 'string' ? rawPersona.appearance : '',
          background: importedPersonaBackground,
          isDefault: shouldBeDefault,
          createdAt: rawPersona.createdAt || Date.now(),
        })) as number;

        existingPersonas.push({
          id: newPersonaId,
          name: cleanName,
          gender: normalizedGender,
          personality: typeof rawPersona.personality === 'string' ? rawPersona.personality : '',
          appearance: typeof rawPersona.appearance === 'string' ? rawPersona.appearance : '',
          background: importedPersonaBackground,
          isDefault: shouldBeDefault,
          createdAt: rawPersona.createdAt || Date.now(),
        });

        if (typeof oldPersonaId === 'number') {
          personaIdMap.set(oldPersonaId, newPersonaId);
        }
      }

      const refreshedPersonas = await db.personas.orderBy('createdAt').toArray();
      setPersonas(refreshedPersonas);
      setPersonasLoaded(true);
      const fallbackDefaultPersonaId =
        (refreshedPersonas.find((p) => p.isDefault) || refreshedPersonas[0])?.id;

      const msgIdMap = new Map<number, number>();
      const allPreviewCharIds = new Set(
        preview.characters
          .map((c) => c?.id)
          .filter((id): id is number => typeof id === 'number' && Number.isFinite(id))
      );
      const importedCharIdMap = new Map<number, number>();
      const importedCharMetaByNewId = new Map<number, { newId: number; name: string }>();
      const importedCharBySlug = new Map<string, Array<{ newId: number; name: string }>>();
      let firstNewCharId: number | null = null;
      let totalImportedMessages = 0;

      for (const rawChar of selectedChars) {
        const oldCharId = rawChar.id;
        const { id: _ignored, ...charWithoutId } = rawChar;
        const charHistory = typeof charWithoutId.history === 'string' ? charWithoutId.history : '';
        const charGreeting =
          typeof charWithoutId.greeting === 'string' ? charWithoutId.greeting : '';
        const charJournal =
          includeChats &&
          hasRealStoryJournal({
            journal: typeof charWithoutId.journal === 'string' ? charWithoutId.journal : '',
            history: charHistory,
            journalLastMessageId:
              typeof charWithoutId.journalLastMessageId === 'number'
                ? charWithoutId.journalLastMessageId
                : 0,
          })
            ? await finalizeJournalText(charWithoutId.journal as string)
            : '';

        const resolvedImportedSetting = resolveCharacterSetting(
          {
            settingPresetId:
              typeof charWithoutId.settingPresetId === 'string'
                ? charWithoutId.settingPresetId
                : undefined,
            setting: typeof charWithoutId.setting === 'string' ? charWithoutId.setting : '',
          },
          activePresetsPool
        );
        const importedMemories = normalizeMemories(charWithoutId.memories, charWithoutId);
        const mappedPersonaId =
          typeof charWithoutId.personaId === 'number'
            ? (personaIdMap.get(charWithoutId.personaId) ?? fallbackDefaultPersonaId)
            : fallbackDefaultPersonaId;

        const newCharId = (await db.characters.add({
          gender: 'Male',
          personality: '',
          appearance: '',
          ...charWithoutId,
          settingPresetId: resolvedImportedSetting.id,
          setting: resolvedImportedSetting.description,
          chatStyle: resolveChatStyle(charWithoutId.chatStyle),
          history: charHistory,
          memories: importedMemories,
          ...(mappedPersonaId !== undefined ? { personaId: mappedPersonaId } : {}),
          journal: charJournal,
          journalLastMessageId: 0,
          journalUpdatedAt:
            includeChats && typeof charWithoutId.journalUpdatedAt === 'number'
              ? charWithoutId.journalUpdatedAt
              : undefined,
          journalStatus: includeChats
            ? normalizeJournalStatus(charWithoutId.journalStatus, { coercePendingToOk: true })
            : 'ok',
          lastJournalError:
            includeChats && charWithoutId.journalStatus === 'failed'
              ? sanitizeJournalErrorReason(charWithoutId.lastJournalError)
              : '',
          createdAt: Date.now(),
        })) as number;

        if (firstNewCharId === null) {
          firstNewCharId = newCharId;
        }
        const importedCharName =
          typeof charWithoutId.name === 'string' && charWithoutId.name.trim()
            ? charWithoutId.name.trim()
            : 'Character';
        const importedCharMeta = { newId: newCharId, name: importedCharName };
        importedCharMetaByNewId.set(newCharId, importedCharMeta);
        if (typeof oldCharId === 'number' && Number.isFinite(oldCharId)) {
          importedCharIdMap.set(oldCharId, newCharId);
        }
        const importedCharSlug = sanitizeExportFilename(importedCharName);
        if (importedCharSlug) {
          const slugGroup = importedCharBySlug.get(importedCharSlug) ?? [];
          slugGroup.push(importedCharMeta);
          importedCharBySlug.set(importedCharSlug, slugGroup);
        }

        if (includeChats) {
          const charMsgs =
            typeof oldCharId === 'number'
              ? preview.messages.filter((m) => m && m.characterId === oldCharId)
              : preview.characters.length === 1
                ? preview.messages
                : [];

          const pairs: Array<{ oldId?: number; newId: number }> = [];
          let maxNewMsgId = 0;

          for (const rawMsg of charMsgs) {
            if (!rawMsg || typeof rawMsg !== 'object') continue;
            const { id: oldMsgId, ...msgWithoutId } = rawMsg;
            const newMsgId = (await db.messages.add({
              ...msgWithoutId,
              characterId: newCharId,
              type:
                rawMsg.type === 'thought' || rawMsg.type === 'event' ? rawMsg.type : 'normal',
            })) as number;

            totalImportedMessages += 1;
            if (typeof oldMsgId === 'number') {
              msgIdMap.set(oldMsgId, newMsgId);
            }
            pairs.push({
              oldId: typeof oldMsgId === 'number' ? oldMsgId : undefined,
              newId: newMsgId,
            });
            if (newMsgId > maxNewMsgId) {
              maxNewMsgId = newMsgId;
            }
          }

          const remappedLastId = remapImportedJournalLastMessageId(
            rawChar.journalLastMessageId,
            pairs,
            msgIdMap,
            maxNewMsgId,
            charJournal.trim(),
            charHistory.trim()
          );
          if (remappedLastId > 0) {
            await db.characters.update(newCharId, { journalLastMessageId: remappedLastId });
          }
        } else if (charGreeting.trim()) {
          await db.messages.add({
            characterId: newCharId,
            role: 'assistant',
            type: 'normal',
            content: charGreeting.trim(),
            timestamp: Date.now(),
          });
          totalImportedMessages += 1;
        }
      }

      let restoredStoriesCount = 0;
      if (includeChats && Array.isArray(preview.rawData.stories)) {
        const bestStoryByChatId = new Map<number, SavedStory>();
        for (const rawStory of preview.rawData.stories) {
          if (!rawStory || typeof rawStory !== 'object') continue;
          const hasValidChatId =
            typeof rawStory.chatId === 'number' && Number.isFinite(rawStory.chatId);
          const rawStorySlug = sanitizeExportFilename(
            typeof rawStory.characterSlug === 'string' && rawStory.characterSlug.trim()
              ? rawStory.characterSlug
              : typeof rawStory.characterName === 'string'
                ? rawStory.characterName
                : ''
          );

          let targetChar: { newId: number; name: string } | undefined;
          if (hasValidChatId && importedCharIdMap.has(rawStory.chatId)) {
            targetChar = importedCharMetaByNewId.get(importedCharIdMap.get(rawStory.chatId)!);
          } else if (!hasValidChatId || !allPreviewCharIds.has(rawStory.chatId)) {
            const slugMatches = rawStorySlug ? importedCharBySlug.get(rawStorySlug) : undefined;
            if (slugMatches && slugMatches.length === 1) {
              targetChar = slugMatches[0];
            } else if (
              !hasValidChatId &&
              !rawStorySlug &&
              preview.characters.length === 1 &&
              selectedChars.length === 1 &&
              firstNewCharId !== null
            ) {
              targetChar = importedCharMetaByNewId.get(firstNewCharId);
            }
          }
          if (!targetChar) continue;

          const sanitizedImported = sanitizeStoredStoryFields(
            typeof rawStory.storyText === 'string' ? rawStory.storyText : '',
            typeof rawStory.summary === 'string' ? rawStory.summary : ''
          );
          if (!sanitizedImported.storyText) continue;

          const characterName =
            typeof rawStory.characterName === 'string' && rawStory.characterName.trim()
              ? rawStory.characterName.trim()
              : targetChar.name;
          const updatedAt =
            typeof rawStory.updatedAt === 'number' && Number.isFinite(rawStory.updatedAt)
              ? rawStory.updatedAt
              : Date.now();
          const existingCandidate = bestStoryByChatId.get(targetChar.newId);
          if (existingCandidate && existingCandidate.updatedAt > updatedAt) {
            continue;
          }

          bestStoryByChatId.set(targetChar.newId, {
            chatId: targetChar.newId,
            characterSlug:
              typeof rawStory.characterSlug === 'string' && rawStory.characterSlug.trim()
                ? sanitizeExportFilename(rawStory.characterSlug)
                : sanitizeExportFilename(characterName),
            title:
              typeof rawStory.title === 'string' && rawStory.title.trim()
                ? rawStory.title.trim()
                : `${characterName} — Story`,
            characterName,
            storyText: sanitizedImported.storyText,
            summary: sanitizedImported.summary,
            lastMessageCount:
              typeof rawStory.lastMessageCount === 'number' &&
              Number.isFinite(rawStory.lastMessageCount)
                ? Math.max(0, Math.floor(rawStory.lastMessageCount))
                : 0,
            isEdited: rawStory.isEdited === true,
            updatedAt,
          });
        }

        for (const storyRecord of bestStoryByChatId.values()) {
          await upsertStoryForChat(storyRecord);
          restoredStoriesCount += 1;
        }
        if (restoredStoriesCount > 0) {
          await refreshStoriesState().catch(() => {});
          await refreshLibraryChatStats().catch(() => {});
        }
      }

      setEditingMessageId(null);
      setEditingMessageDraft('');
      setFailedTurn(null);
      setSuggestions([]);

      localStorage.setItem('dc_defaults_seeded', 'true');
      const refreshedChars = await db.characters.orderBy('createdAt').toArray();
      setCharacters(refreshedChars);
      if (firstNewCharId !== null) {
        setActiveCharId(firstNewCharId);
      }

      if (refreshedPersonas.length === 0) {
        openNewPersonaForm({ onboarding: true });
      } else {
        setIsPersonaOnboardingRequired(false);
      }

      const singleCharName =
        selectedChars.length === 1 && typeof selectedChars[0]?.name === 'string'
          ? selectedChars[0].name.trim()
          : '';
      const storiesSuffix =
        includeChats && restoredStoriesCount > 0
          ? `, ${restoredStoriesCount} stor${restoredStoriesCount === 1 ? 'y' : 'ies'}`
          : '';
      const importSuccessMessage =
        selectedChars.length === 1
          ? singleCharName
            ? `Imported "${singleCharName}" (${includeChats ? `${totalImportedMessages} message${totalImportedMessages === 1 ? '' : 's'}${storiesSuffix}` : 'ready for a fresh chat'}).`
            : `Character imported (${includeChats ? `${totalImportedMessages} message${totalImportedMessages === 1 ? '' : 's'}${storiesSuffix}` : 'ready for a fresh chat'}).`
          : includeChats
            ? `Imported ${selectedChars.length} characters with ${totalImportedMessages} message${totalImportedMessages === 1 ? '' : 's'}${storiesSuffix}.`
            : `Imported ${selectedChars.length} characters ready for fresh chats.`;

      setParsedImport(null);
      setSelectedImportCharIndexes([]);
      setExportImportFeedback(null);
      setIsExportImportModalOpen(false);
      showToast(importSuccessMessage);
    } catch (err: any) {
      setExportImportFeedback({
        kind: 'error',
        message: err?.message || 'Failed to import selected characters.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleRunSelectedImport = () => {
    if (!parsedImport) return;

    if (importMode === 'full-backup') {
      setConfirmDialog({
        title: 'Replace Entire Library?',
        message: `Restoring "${parsedImport.fileName}" as a full backup will permanently replace all current characters, chats, personas, models, and settings. Continue?`,
        confirmLabel: 'Replace Library',
        onConfirm: () => executeFullBackupImport(parsedImport),
      });
      return;
    }

    executeSelectiveCharactersImport(parsedImport, importMode === 'characters-with-chats');
  };

  const activeWindowCount =
    contextWindowSize === 0 ? messages.length : Math.min(messages.length, contextWindowSize);
  const activeCharHistory = getClampedCharacterHistory(activeChar?.history);
  const currentEffectiveJournal = getEffectiveStoryJournal(activeChar);
  const hasLoadedActiveMessages =
    activeChar?.id !== undefined &&
    messages.length > 0 &&
    messages.every((m) => m.characterId === activeChar.id);
  const activeChatMessageCount =
    activeChar?.id !== undefined
      ? hasLoadedActiveMessages
        ? messages.length
        : (charMessageCounts[activeChar.id] ?? messages.length)
      : 0;
  const effectiveJournalStatus = computeEffectiveJournalStatus({
    char: activeChar,
    messages,
    contextWindowSize,
    isUpdating: isUpdatingJournal && journalUpdatingCharId === activeChar?.id,
  });
  const activeJournalError =
    activeChar?.lastJournalError && effectiveJournalStatus === 'failed'
      ? sanitizeJournalErrorReason(activeChar.lastJournalError)
      : '';

  useEffect(() => {
    if (!isJournalModalOpen || !activeChar) return;
    console.debug('[Journal Rebuild Trace] (d) Journal modal render:', {
      charId: activeChar.id,
      isEditingJournal,
      effectiveLength: currentEffectiveJournal.length,
      effectiveTail: currentEffectiveJournal.slice(-40),
      draftLength: journalDraft.length,
      draftTail: journalDraft.slice(-40),
    });
  }, [isJournalModalOpen, activeChar, currentEffectiveJournal, isEditingJournal, journalDraft]);

  return (
    <div className="flex flex-col w-full max-w-full min-w-0 h-dvh bg-dc-bg text-dc-ink font-sans overflow-hidden overflow-x-clip selection:bg-dc-crimson selection:text-dc-gold">

      {/* Top Navigation Bar */}
      <header className="flex items-center justify-between w-full max-w-full min-w-0 px-2.5 sm:px-4 py-2 sm:py-2.5 bg-dc-surface border-b border-dc-burgundy/80 shrink-0 z-20 gap-1.5 sm:gap-2">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            aria-label="Characters"
            title="Characters"
            className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 bg-dc-bg hover:bg-dc-burgundy/40 text-dc-ink rounded-lg border border-dc-gold/35 hover:border-dc-gold/70 text-xs font-medium shrink-0 transition-colors"
          >
            <svg
              className="w-3.5 h-3.5 text-dc-gold sm:hidden"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
              />
            </svg>
            <span className="hidden sm:inline">Characters</span>
          </button>

          <button
            type="button"
            onClick={() => activeChar && openEditCharacterModal(activeChar)}
            disabled={!activeChar}
            title={activeChar ? `Open ${activeChar.name}'s Character Sheet` : undefined}
            className="min-w-0 flex items-center gap-1.5 px-1.5 py-1 -mx-1 rounded-lg hover:bg-dc-burgundy/30 disabled:opacity-60 text-left transition-colors"
          >
            <span className="text-[11px] font-bold uppercase tracking-widest text-dc-gold shrink-0 hidden sm:inline">
              Dark Chat
            </span>
            <span className="text-dc-crimson shrink-0 hidden sm:inline">•</span>
            <h1 className="font-semibold text-sm text-white min-w-0 flex-1 truncate">
              {activeChar?.name || 'Loading...'}
            </h1>
            {activeChar && (
              <>
                <span className="px-1.5 py-0.5 rounded bg-dc-burgundy/60 border border-dc-gold/30 text-[10px] font-medium text-dc-gold shrink-0">
                  {MODEL_PROMPTS.STYLE_PRESETS[activeStyleId].label}
                </span>
                <span
                  aria-label={`${activeChatMessageCount} ${activeChatMessageCount === 1 ? 'message' : 'messages'}`}
                  title={`${activeChatMessageCount} ${activeChatMessageCount === 1 ? 'message' : 'messages'} in this chat`}
                  className="px-1.5 py-0.5 rounded bg-dc-bg border border-dc-gold/30 text-[10px] font-semibold text-dc-ink/85 tabular-nums shrink-0"
                >
                  {activeChatMessageCount}
                </span>
              </>
            )}
          </button>
        </div>

        {/* Right Controls: Conditional Journal Status Badge + Hamburger Menu */}
        <div className="flex items-center gap-1.5 shrink-0">
          {activeChar && effectiveJournalStatus !== 'ok' && (
            <div className="flex items-center gap-1 shrink-0">
              {effectiveJournalStatus === 'failed' ? (
                <>
                  <button
                    type="button"
                    onClick={openJournalModal}
                    title={activeJournalError || 'Journal update failed. Open Journal to inspect.'}
                    aria-label="Journal update failed — open Journal"
                    className="px-2 py-1 rounded-lg bg-dc-burgundy/70 hover:bg-dc-burgundy border border-dc-crimson/80 text-[10px] font-medium text-dc-gold shrink-0 transition-colors"
                  >
                    <span className="sm:hidden">Journal!</span>
                    <span className="hidden sm:inline">Journal failed</span>
                  </button>
                  <button
                    type="button"
                    disabled={isUpdatingJournal || !apiKey.trim()}
                    onClick={() =>
                      generateOrUpdateJournal(activeChar, messages, { forceFull: false })
                    }
                    aria-label="Retry journal update"
                    title="Retry updating journal from new events"
                    className="px-2 py-1 rounded-lg bg-dc-bg hover:bg-dc-gold/15 disabled:opacity-40 border border-dc-gold/60 text-[10px] font-semibold text-dc-gold shrink-0 transition-colors"
                  >
                    Retry
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={openJournalModal}
                  aria-label={
                    effectiveJournalStatus === 'pending'
                      ? 'Journal updating — open Journal'
                      : 'Journal stale — open Journal'
                  }
                  title={
                    effectiveJournalStatus === 'pending'
                      ? 'Story Journal is updating…'
                      : 'Newer events are outside the context window. Open Journal to update.'
                  }
                  className="px-2 py-1 rounded-lg bg-dc-bg/90 hover:bg-dc-burgundy/40 border border-dc-gold/40 text-[10px] font-medium text-dc-gold/90 shrink-0 transition-colors"
                >
                  {effectiveJournalStatus === 'pending' ? 'Syncing…' : 'Stale'}
                </button>
              )}
            </div>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => setIsMenuOpen((prev) => !prev)}
              aria-label="Open menu"
              className="relative p-1.5 sm:p-2 bg-dc-bg hover:bg-dc-burgundy/40 text-dc-gold rounded-lg border border-dc-gold/35 hover:border-dc-gold/70 transition-colors"
            >
              <svg
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
              {!apiKey.trim() && (
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-dc-crimson rounded-full ring-2 ring-dc-surface" />
              )}
            </button>

            {isMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setIsMenuOpen(false)}
                />
                <div className="absolute right-0 mt-2 w-56 bg-dc-surface border border-dc-gold/35 rounded-xl shadow-2xl py-1.5 z-40 text-sm">
                  <button
                    type="button"
                    onClick={() => activeChar && openEditCharacterModal(activeChar)}
                    className="w-full text-left px-4 py-2.5 hover:bg-dc-burgundy/45 text-dc-ink flex items-center justify-between transition-colors"
                  >
                    <span>Character Sheet</span>
                    <span className="text-xs text-dc-gold/80">Edit</span>
                  </button>

                  <button
                    type="button"
                    onClick={openPersonaManagerModal}
                    className="w-full text-left px-4 py-2.5 hover:bg-dc-burgundy/45 text-dc-ink flex items-center justify-between transition-colors"
                  >
                    <span>My Personas</span>
                    <span className="text-xs text-dc-gold/80 truncate max-w-[85px]">
                      {personas.length > 0 ? activeChatPersona.name : 'Create'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={openLibraryModal}
                    className="w-full text-left px-4 py-2.5 hover:bg-dc-burgundy/45 text-dc-ink flex items-center justify-between transition-colors"
                  >
                    <span>Library</span>
                    <span className="text-xs text-dc-gold/80">
                      {savedStories.length > 0 ? savedStories.length : 'Empty'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={openJournalModal}
                    className="w-full text-left px-4 py-2.5 hover:bg-dc-burgundy/45 text-dc-ink flex items-center justify-between transition-colors"
                  >
                    <span>Journal</span>
                    <span className="text-xs text-dc-gold/80">
                      {currentEffectiveJournal ? 'Active' : 'Empty'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setEditingSettingsStyle(activeStyleId);
                      setIsSettingsModalOpen(true);
                      setIsMenuOpen(false);
                    }}
                    className="w-full text-left px-4 py-2.5 hover:bg-dc-burgundy/45 text-dc-ink transition-colors"
                  >
                    Settings
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setModelManagerError('');
                      setIsApiModalOpen(true);
                      setIsMenuOpen(false);
                    }}
                    className="w-full text-left px-4 py-2.5 hover:bg-dc-burgundy/45 text-dc-ink flex items-center justify-between transition-colors"
                  >
                    <span>Models</span>
                    {!apiKey.trim() && (
                      <span className="text-[10px] px-1.5 py-0.5 bg-dc-crimson/40 text-dc-gold border border-dc-crimson rounded">
                        Required
                      </span>
                    )}
                  </button>

                  <div className="my-1 border-t border-dc-burgundy/70" />

                  <button
                    type="button"
                    onClick={() => openExportImportModal('export')}
                    className="w-full text-left px-4 py-2.5 hover:bg-dc-burgundy/45 text-dc-ink flex items-center justify-between transition-colors"
                  >
                    <span>Export / Import</span>
                    <span className="text-xs text-dc-gold/80">Backup</span>
                  </button>

                  <div className="my-1 border-t border-dc-burgundy/70" />

                  <a
                    href="https://github.com/DreamchaserArtStudio/browser-openrouter-ai-chat"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setIsMenuOpen(false)}
                    className="w-full text-left px-4 py-1.5 text-xs hover:bg-dc-burgundy/40 text-dc-ink/70 hover:text-dc-ink flex items-center justify-between transition-colors"
                  >
                    <span>GitHub</span>
                    <span className="text-[11px] text-dc-gold/65">Open Source ↗</span>
                  </a>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Error Banner */}
      {error && (
        <div className="w-full max-w-full min-w-0 px-4 py-2 bg-dc-burgundy border-b border-dc-crimson text-dc-ink text-xs flex items-center justify-between gap-2 shrink-0">
          <span className="min-w-0 break-words [overflow-wrap:anywhere]">{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            className="text-dc-gold hover:text-white font-bold px-1.5 shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      {/* Main Chat Transcript */}
      <div className="relative flex-1 min-h-0 w-full max-w-full min-w-0 flex flex-col bg-dc-bg">
        <main
          ref={transcriptScrollRef}
          onScroll={handleTranscriptScroll}
          className="flex-1 min-h-0 w-full max-w-full min-w-0 overflow-y-auto overflow-x-clip px-3 sm:px-5 py-4 space-y-4 bg-dc-bg"
        >
          {activeCharHistory && (
            <div className="flex justify-center w-full max-w-full min-w-0">
              <div
                className={`dc-bubble-history ${
                  highlightFirstMessage ? 'dc-bubble-highlight' : ''
                }`}
              >
                <div className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-dc-gold/85">
                  Character History
                </div>
                <div className="dc-prose text-dc-ink/90 space-y-3">
                  {activeCharHistory
                    .split(/\r?\n[ \t]*\r?\n+/)
                    .map((p) => p.replace(/^\n+|\n+$/g, ''))
                    .filter((p) => p.length > 0)
                    .map((para, pIdx) => (
                      <p key={pIdx} className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                        {para}
                      </p>
                    ))}
                </div>
              </div>
            </div>
          )}

          {messages.map((msg, idx) => {
            if (msg.isHistory) return null;
            const isThought = msg.type === 'thought';
            const isEvent = msg.type === 'event';
            const isUser = msg.role === 'user';
            const msgKey = msg.id !== undefined ? String(msg.id) : `idx-${idx}`;
            const isCopied = copiedMessageKey === msgKey;
            const isFirstHighlighted = !activeCharHistory && idx === 0 && highlightFirstMessage;
            const isLatestAssistantMessage =
              idx === messages.length - 1 &&
              msg.role === 'assistant' &&
              msg.id !== undefined &&
              !isLoading;
            const isEditingThis =
              isLatestAssistantMessage && editingMessageId === msg.id;
            const isFailedUserBubble =
              isUser &&
              !isLoading &&
              failedTurn?.kind === 'normal' &&
              failedTurn.characterId === activeCharId &&
              ((msg.id !== undefined && msg.id === failedTurn.userMessageId) ||
                (msg.id === undefined && idx === failedTurn.messageIndex));
            const msgModelIsFree = msg.model ? isFreeModelId(msg.model) : false;

            if (isEvent) {
              return (
                <div key={msg.id ?? msgKey} className="flex justify-center w-full max-w-full min-w-0">
                  <div
                    className={`dc-bubble-event ${
                      isFirstHighlighted
                        ? 'dc-bubble-highlight'
                        : 'ring-1 ring-dc-crimson/40'
                    }`}
                  >
                    <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-2 gap-y-1.5 min-w-0 mb-2 pb-1.5 border-b border-dc-gold/25">
                      <div className="flex items-center gap-1.5 min-w-0 max-w-full">
                        <span className="px-2 py-0.5 rounded-md bg-dc-crimson/80 border border-dc-gold/55 text-[10px] font-bold uppercase tracking-widest text-dc-cream shrink-0 whitespace-nowrap">
                          ⚡ EVENT
                        </span>
                        {activeChar && (
                          <span className="text-[11px] font-medium text-dc-gold/80 truncate min-w-0 break-words [overflow-wrap:anywhere]">
                            {activeChar.name}
                          </span>
                        )}
                      </div>
                      {!isEditingThis && (
                        <div className="flex items-center gap-1 shrink-0 ml-auto whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleCopyMessageContent(msgKey, msg.content)}
                            aria-label={isCopied ? 'Copied event text' : 'Copy event text'}
                            title={isCopied ? 'Copied' : 'Copy event text'}
                            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors hover:bg-dc-burgundy/40 ${
                              isCopied
                                ? 'text-[#d5b35e]'
                                : 'text-dc-gold/60 hover:text-[#d5b35e]'
                            }`}
                          >
                            {isCopied ? (
                              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            ) : (
                              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                              </svg>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isLoading}
                            onClick={() => handleForkFromMessage(idx)}
                            aria-label="Fork chat from this message"
                            title="Fork chat into a new branch from this message"
                            className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors disabled:opacity-40 text-dc-gold/60 hover:text-[#d5b35e] hover:bg-dc-burgundy/40 text-sm leading-none"
                          >
                            <span aria-hidden="true">⑂</span>
                          </button>
                          {isLatestAssistantMessage && (
                            <>
                              <span
                                aria-hidden="true"
                                className="w-px h-3.5 bg-dc-gold/25 mx-0.5 shrink-0"
                              />
                              <button
                                type="button"
                                disabled={isLoading}
                                onClick={() => handleRegenerateLatestAssistantMessage(msg)}
                                aria-label="Regenerate story event"
                                title="Regenerate story event"
                                className="px-2 py-1 rounded-lg bg-[#d5b35e]/10 hover:bg-[#d5b35e]/20 border border-[#d5b35e]/45 hover:border-[#d5b35e] text-[11px] font-semibold text-[#d5b35e] flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors disabled:opacity-40"
                              >
                                <span aria-hidden="true">↻</span>
                                <span>Regenerate</span>
                              </button>
                              <button
                                type="button"
                                disabled={isLoading}
                                onClick={() => startEditingLatestAssistantMessage(msg)}
                                aria-label="Edit latest story event"
                                title="Edit latest story event"
                                className="px-2 py-1 rounded-lg bg-[#d5b35e]/10 hover:bg-[#d5b35e]/20 border border-[#d5b35e]/45 hover:border-[#d5b35e] text-[11px] font-semibold text-[#d5b35e] flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors disabled:opacity-40"
                              >
                                <span aria-hidden="true">✎</span>
                                <span>Edit</span>
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                    {isEditingThis ? (
                      <div className="space-y-2.5">
                        <textarea
                          rows={Math.min(
                            14,
                            Math.max(4, editingMessageDraft.split('\n').length + 1)
                          )}
                          value={editingMessageDraft}
                          onChange={(e) => setEditingMessageDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.preventDefault();
                              cancelEditingLatestAssistantMessage();
                            } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                              e.preventDefault();
                              saveEditedLatestAssistantMessage(msg);
                            }
                          }}
                          autoFocus
                          className="dc-edit-textarea"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={isSavingMessageEdit}
                            onClick={cancelEditingLatestAssistantMessage}
                            className="px-3 py-1.5 bg-dc-bg hover:bg-dc-burgundy/45 disabled:opacity-40 text-dc-ink/80 border border-dc-burgundy rounded-lg text-xs font-medium transition-colors"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isSavingMessageEdit || !editingMessageDraft.trim()}
                            onClick={() => saveEditedLatestAssistantMessage(msg)}
                            className="dc-btn-primary px-3.5 py-1.5 rounded-lg text-xs"
                          >
                            {isSavingMessageEdit ? 'Saving...' : 'Save'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="dc-prose">
                          <FormattedRoleplayText text={msg.content} />
                        </div>
                        {msg.model && (
                          <div className="mt-2 pt-1.5 border-t border-dc-gold/20 flex items-center justify-end gap-1.5 min-w-0 max-w-full text-[10px] text-dc-ink/50 font-sans">
                            <span className="font-mono truncate min-w-0 max-w-[220px]" title={msg.model}>
                              {msg.model}
                            </span>
                            <span className={msgModelIsFree ? 'dc-badge-free' : 'dc-badge-paid'}>
                              {msgModelIsFree ? 'Free' : 'Paid'}
                            </span>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            }

            if (isThought) {
              return (
                <div key={msg.id ?? msgKey} className="flex justify-start w-full max-w-full min-w-0">
                  <div
                    className={`dc-bubble-thought ${
                      isEditingThis ? 'w-full' : 'w-full sm:w-auto'
                    } ${isFirstHighlighted ? 'dc-bubble-highlight' : ''}`}
                  >
                    <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-2 gap-y-1.5 min-w-0 mb-2">
                      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-dc-gold min-w-0 max-w-full">
                        <span className="shrink-0 whitespace-nowrap">✦ INNER THOUGHTS</span>
                        {activeChar && (
                          <span className="text-dc-gold/70 font-normal truncate min-w-0 break-words [overflow-wrap:anywhere]">
                            — {activeChar.name}
                          </span>
                        )}
                      </div>
                      {!isEditingThis && (
                        <div className="flex items-center gap-1 shrink-0 ml-auto whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleCopyMessageContent(msgKey, msg.content)}
                            aria-label={isCopied ? 'Copied inner thoughts' : 'Copy inner thoughts'}
                            title={isCopied ? 'Copied' : 'Copy inner thoughts'}
                            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors hover:bg-dc-burgundy/40 ${
                              isCopied
                                ? 'text-[#d5b35e]'
                                : 'text-dc-gold/60 hover:text-[#d5b35e]'
                            }`}
                          >
                            {isCopied ? (
                              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            ) : (
                              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                              </svg>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isLoading}
                            onClick={() => handleForkFromMessage(idx)}
                            aria-label="Fork chat from this message"
                            title="Fork chat into a new branch from this message"
                            className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors disabled:opacity-40 text-dc-gold/60 hover:text-[#d5b35e] hover:bg-dc-burgundy/40 text-sm leading-none"
                          >
                            <span aria-hidden="true">⑂</span>
                          </button>
                          {isLatestAssistantMessage && (
                            <>
                              <span
                                aria-hidden="true"
                                className="w-px h-3.5 bg-dc-gold/25 mx-0.5 shrink-0"
                              />
                              <button
                                type="button"
                                disabled={isLoading}
                                onClick={() => handleRegenerateLatestAssistantMessage(msg)}
                                aria-label="Regenerate inner thoughts"
                                title="Regenerate inner thoughts"
                                className="px-2 py-1 rounded-lg bg-[#d5b35e]/10 hover:bg-[#d5b35e]/20 border border-[#d5b35e]/45 hover:border-[#d5b35e] text-[11px] font-semibold text-[#d5b35e] flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors disabled:opacity-40"
                              >
                                <span aria-hidden="true">↻</span>
                                <span>Regenerate</span>
                              </button>
                              <button
                                type="button"
                                disabled={isLoading}
                                onClick={() => startEditingLatestAssistantMessage(msg)}
                                aria-label="Edit latest inner thoughts"
                                title="Edit latest inner thoughts"
                                className="px-2 py-1 rounded-lg bg-[#d5b35e]/10 hover:bg-[#d5b35e]/20 border border-[#d5b35e]/45 hover:border-[#d5b35e] text-[11px] font-semibold text-[#d5b35e] flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors disabled:opacity-40"
                              >
                                <span aria-hidden="true">✎</span>
                                <span>Edit</span>
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                    {isEditingThis ? (
                      <div className="space-y-2.5">
                        <textarea
                          rows={Math.min(
                            14,
                            Math.max(4, editingMessageDraft.split('\n').length + 1)
                          )}
                          value={editingMessageDraft}
                          onChange={(e) => setEditingMessageDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.preventDefault();
                              cancelEditingLatestAssistantMessage();
                            } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                              e.preventDefault();
                              saveEditedLatestAssistantMessage(msg);
                            }
                          }}
                          autoFocus
                          className="dc-edit-textarea"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={isSavingMessageEdit}
                            onClick={cancelEditingLatestAssistantMessage}
                            className="px-3 py-1.5 bg-dc-bg hover:bg-dc-burgundy/45 disabled:opacity-40 text-dc-ink/80 border border-dc-burgundy rounded-lg text-xs font-medium transition-colors"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isSavingMessageEdit || !editingMessageDraft.trim()}
                            onClick={() => saveEditedLatestAssistantMessage(msg)}
                            className="dc-btn-primary px-3.5 py-1.5 rounded-lg text-xs"
                          >
                            {isSavingMessageEdit ? 'Saving...' : 'Save'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="dc-prose">
                          <FormattedRoleplayText text={msg.content} isThought />
                        </div>
                        {msg.model && (
                          <div className="mt-2 pt-1.5 border-t border-dc-gold/20 flex items-center justify-end gap-1.5 min-w-0 max-w-full text-[10px] text-dc-ink/50 font-sans">
                            <span className="font-mono truncate min-w-0 max-w-[220px]" title={msg.model}>
                              {msg.model}
                            </span>
                            <span className={msgModelIsFree ? 'dc-badge-free' : 'dc-badge-paid'}>
                              {msgModelIsFree ? 'Free' : 'Paid'}
                            </span>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            }

            return (
              <div
                key={msg.id ?? msgKey}
                className={`flex w-full max-w-full min-w-0 ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`${isUser ? 'dc-bubble-user' : 'dc-bubble-assistant'} ${
                    isEditingThis ? 'w-full' : ''
                  } ${isFirstHighlighted ? 'dc-bubble-highlight' : ''}`}
                >
                  <div
                    className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-2 gap-y-1.5 min-w-0 mb-1.5`}
                  >
                    <div
                      className={`text-[10px] font-bold uppercase tracking-widest min-w-0 truncate break-words [overflow-wrap:anywhere] ${
                        isUser ? 'text-dc-cream/85' : 'text-dc-gold/85'
                      }`}
                    >
                      {isUser ? activeChatPersona.name : activeChar?.name || 'Character'}
                    </div>
                    {!isEditingThis &&
                      (isUser ? (
                        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0 ml-auto">
                          <button
                            type="button"
                            onClick={() => handleCopyMessageContent(msgKey, msg.content)}
                            title="Copy message"
                            className="dc-bubble-action-user"
                          >
                            {isCopied ? '✓ Copied' : 'Copy'}
                          </button>
                          <button
                            type="button"
                            disabled={isLoading}
                            onClick={() => handleForkFromMessage(idx)}
                            title="Fork chat into a new branch from this message"
                            className="dc-bubble-action-user"
                          >
                            ⑂ Fork
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1 shrink-0 ml-auto whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleCopyMessageContent(msgKey, msg.content)}
                            aria-label={isCopied ? 'Copied message' : 'Copy message'}
                            title={isCopied ? 'Copied' : 'Copy message'}
                            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors hover:bg-dc-burgundy/40 ${
                              isCopied
                                ? 'text-[#d5b35e]'
                                : 'text-dc-gold/60 hover:text-[#d5b35e]'
                            }`}
                          >
                            {isCopied ? (
                              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            ) : (
                              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                              </svg>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isLoading}
                            onClick={() => handleForkFromMessage(idx)}
                            aria-label="Fork chat from this message"
                            title="Fork chat into a new branch from this message"
                            className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors disabled:opacity-40 text-dc-gold/60 hover:text-[#d5b35e] hover:bg-dc-burgundy/40 text-sm leading-none"
                          >
                            <span aria-hidden="true">⑂</span>
                          </button>
                          {isLatestAssistantMessage && (
                            <>
                              <span
                                aria-hidden="true"
                                className="w-px h-3.5 bg-dc-gold/25 mx-0.5 shrink-0"
                              />
                              <button
                                type="button"
                                disabled={isLoading}
                                onClick={() => handleRegenerateLatestAssistantMessage(msg)}
                                aria-label="Regenerate response"
                                title="Regenerate response"
                                className="px-2 py-1 rounded-lg bg-[#d5b35e]/10 hover:bg-[#d5b35e]/20 border border-[#d5b35e]/45 hover:border-[#d5b35e] text-[11px] font-semibold text-[#d5b35e] flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors disabled:opacity-40"
                              >
                                <span aria-hidden="true">↻</span>
                                <span>Regenerate</span>
                              </button>
                              <button
                                type="button"
                                disabled={isLoading}
                                onClick={() => startEditingLatestAssistantMessage(msg)}
                                aria-label="Edit latest response"
                                title="Edit latest response"
                                className="px-2 py-1 rounded-lg bg-[#d5b35e]/10 hover:bg-[#d5b35e]/20 border border-[#d5b35e]/45 hover:border-[#d5b35e] text-[11px] font-semibold text-[#d5b35e] flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors disabled:opacity-40"
                              >
                                <span aria-hidden="true">✎</span>
                                <span>Edit</span>
                              </button>
                            </>
                          )}
                        </div>
                      ))}
                  </div>
                  {isEditingThis ? (
                    <div className="space-y-2.5">
                      <textarea
                        rows={Math.min(
                          14,
                          Math.max(4, editingMessageDraft.split('\n').length + 1)
                        )}
                        value={editingMessageDraft}
                        onChange={(e) => setEditingMessageDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            cancelEditingLatestAssistantMessage();
                          } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                            e.preventDefault();
                            saveEditedLatestAssistantMessage(msg);
                          }
                        }}
                        autoFocus
                        className="dc-edit-textarea"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={isSavingMessageEdit}
                          onClick={cancelEditingLatestAssistantMessage}
                          className="px-3 py-1.5 bg-dc-bg hover:bg-dc-burgundy/45 disabled:opacity-40 text-dc-ink/80 border border-dc-burgundy rounded-lg text-xs font-medium transition-colors"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isSavingMessageEdit || !editingMessageDraft.trim()}
                          onClick={() => saveEditedLatestAssistantMessage(msg)}
                          className="dc-btn-primary px-3.5 py-1.5 rounded-lg text-xs"
                        >
                          {isSavingMessageEdit ? 'Saving...' : 'Save'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="dc-prose">
                        <FormattedRoleplayText text={msg.content} isUser={isUser} />
                      </div>
                      {!isUser && msg.model && (
                        <div className="mt-2 pt-1.5 border-t border-dc-burgundy/40 flex items-center justify-end gap-1.5 min-w-0 max-w-full text-[10px] text-dc-ink/50 font-sans">
                          <span className="font-mono truncate min-w-0 max-w-[220px]" title={msg.model}>
                            {msg.model}
                          </span>
                          <span className={msgModelIsFree ? 'dc-badge-free' : 'dc-badge-paid'}>
                            {msgModelIsFree ? 'Free' : 'Paid'}
                          </span>
                        </div>
                      )}
                      {isFailedUserBubble && (
                        <div className="mt-2.5 pt-2 border-t border-dc-gold/25 flex items-center justify-between gap-3">
                          <span className="text-[11px] text-dc-cream/85">
                            Response failed
                          </span>
                          <button
                            type="button"
                            onClick={handleResendFailedTurn}
                            title="Retry AI response for this message"
                            className="px-2.5 py-1 bg-dc-bg/65 hover:bg-dc-bg text-dc-gold hover:text-white border border-dc-gold/55 hover:border-dc-gold rounded-lg text-[11px] font-semibold transition-colors shrink-0"
                          >
                            ↻ Resend
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}

          {/* Immediate Loading / Streaming Response Bubble */}
          {(isLoading || streamingReply) && (
            <div
              className={`flex w-full max-w-full min-w-0 ${
                streamingType === 'event' ? 'justify-center' : 'justify-start'
              }`}
            >
              {streamingType === 'event' ? (
                <div className="dc-bubble-event ring-1 ring-dc-crimson/40">
                  <div className="flex items-center justify-between gap-2 min-w-0 mb-2 pb-1.5 border-b border-dc-gold/25">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-2 py-0.5 rounded-md bg-dc-crimson/80 border border-dc-gold/55 text-[10px] font-bold uppercase tracking-widest text-dc-cream shrink-0">
                        ⚡ EVENT
                      </span>
                      {activeChar && (
                        <span className="text-[11px] font-medium text-dc-gold/80 truncate min-w-0">
                          {activeChar.name}
                        </span>
                      )}
                    </div>
                    <span className={activeHeaderModelIsFree ? 'dc-badge-free' : 'dc-badge-paid'}>
                      {activeHeaderModelIsFree ? 'Free' : 'Paid'}
                    </span>
                  </div>
                  {streamingReply ? (
                    <div className="dc-prose">
                      <FormattedRoleplayText text={streamingReply} />
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 py-0.5 text-xs text-dc-gold/85 italic">
                      <span className="inline-flex items-center gap-1">
                        <span className="dc-typing-dot [animation-delay:-0.3s]" />
                        <span className="dc-typing-dot [animation-delay:-0.15s]" />
                        <span className="dc-typing-dot" />
                      </span>
                      <span>Introducing a story event...</span>
                    </div>
                  )}
                </div>
              ) : streamingType === 'thought' ? (
                <div className="dc-bubble-thought w-full sm:w-auto">
                  <div className="flex items-center justify-between gap-2 min-w-0 mb-2">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-dc-gold min-w-0">
                      <span className="shrink-0 whitespace-nowrap">✦ INNER THOUGHTS</span>
                      {activeChar && (
                        <span className="text-dc-gold/70 font-normal truncate min-w-0">
                          — {activeChar.name}
                        </span>
                      )}
                    </div>
                    <span className={activeHeaderModelIsFree ? 'dc-badge-free' : 'dc-badge-paid'}>
                      {activeHeaderModelIsFree ? 'Free' : 'Paid'}
                    </span>
                  </div>
                  {streamingReply ? (
                    <div className="dc-prose">
                      <FormattedRoleplayText text={streamingReply} isThought />
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 py-0.5 text-xs text-dc-gold/80 italic">
                      <span className="inline-flex items-center gap-1">
                        <span className="dc-typing-dot [animation-delay:-0.3s]" />
                        <span className="dc-typing-dot [animation-delay:-0.15s]" />
                        <span className="dc-typing-dot" />
                      </span>
                      <span className="min-w-0 break-words">Peeking into {activeChar?.name || 'character'}&apos;s thoughts...</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="dc-bubble-assistant">
                  <div className="flex items-center justify-between gap-2 min-w-0 mb-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-widest text-dc-gold/85 min-w-0 truncate">
                      {activeChar?.name || 'Character'}
                    </div>
                    <span className={activeHeaderModelIsFree ? 'dc-badge-free' : 'dc-badge-paid'}>
                      {activeHeaderModelIsFree ? 'Free' : 'Paid'}
                    </span>
                  </div>
                  {streamingReply ? (
                    <div className="dc-prose">
                      <FormattedRoleplayText text={streamingReply} />
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 py-0.5 text-xs text-dc-gold/80 italic">
                      <span className="inline-flex items-center gap-1">
                        <span className="dc-typing-dot [animation-delay:-0.3s]" />
                        <span className="dc-typing-dot [animation-delay:-0.15s]" />
                        <span className="dc-typing-dot" />
                      </span>
                      <span>{activeChar?.name || 'Character'} is responding...</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div ref={bottomRef} />
        </main>

        {/* Floating Jump to First / Last Message Controls */}
        {messages.length + (activeCharHistory ? 1 : 0) > 4 && (
          <div className="pointer-events-none absolute right-2.5 sm:right-5 bottom-3 flex flex-col gap-1.5 z-10">
            <button
              type="button"
              onClick={handleJumpToFirstMessage}
              aria-label="Jump to first message"
              title="Jump to first message"
              className="pointer-events-auto dc-jump-btn"
            >
              ↑
            </button>
            <button
              type="button"
              onClick={handleJumpToLastMessage}
              aria-label="Jump to latest message"
              title="Jump to latest message"
              aria-hidden={isNearTranscriptBottom}
              tabIndex={isNearTranscriptBottom ? -1 : 0}
              className={`dc-jump-btn ${
                isNearTranscriptBottom
                  ? 'opacity-0 pointer-events-none scale-90'
                  : 'opacity-100 pointer-events-auto scale-100'
              }`}
            >
              ↓
            </button>
          </div>
        )}
      </div>

      {/* Suggested Replies Bar (Above Input Box) */}
      {suggestionsEnabled &&
        !input.trim() &&
        (isGeneratingSuggestions || suggestions.length > 0) &&
        !isLoading && (
        <div className="w-full max-w-full min-w-0 overflow-x-clip px-3 sm:px-4 py-2 bg-dc-surface border-t border-dc-burgundy/70 shrink-0">
          {isGeneratingSuggestions ? (
            <div className="flex items-center gap-2 min-w-0 text-xs text-dc-gold/85 py-1">
              <span className="inline-block w-2 h-2 rounded-full bg-dc-gold animate-pulse shrink-0" />
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                Crafting suggested replies for {activeChatPersona.name}...
              </span>
            </div>
          ) : (
            <div className="space-y-2 min-w-0 max-w-full">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-dc-gold/85 truncate min-w-0">
                  Suggested Replies ({suggestions.length})
                </span>
                <button
                  type="button"
                  onClick={() => setAreSuggestionsCollapsed((prev) => !prev)}
                  aria-expanded={!areSuggestionsCollapsed}
                  className="px-2.5 py-0.5 rounded-full bg-dc-bg hover:bg-dc-burgundy/45 border border-dc-gold/40 hover:border-dc-gold text-[11px] font-medium text-dc-gold shrink-0 transition-colors"
                >
                  {areSuggestionsCollapsed ? 'Show' : 'Hide'}
                </button>
              </div>
              {!areSuggestionsCollapsed && (
                <div className="flex flex-col md:flex-row md:items-stretch gap-2 min-w-0 max-w-full">
                  {suggestions.map((suggestion, idx) => (
                    <div
                      key={idx}
                      className="w-full max-w-full md:w-auto md:flex-1 min-w-0 flex items-stretch rounded-xl bg-dc-bg border border-dc-gold/30 hover:border-dc-gold transition-colors overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => sendMessage(suggestion)}
                        className="flex-1 min-w-0 text-left px-3.5 py-2.5 hover:bg-dc-burgundy/35 font-serif text-[15px] sm:text-[14.5px] text-dc-ink leading-[1.62] break-words [overflow-wrap:anywhere] transition-colors"
                      >
                        <FormattedRoleplayText text={suggestion} isUser />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleEditSuggestion(suggestion);
                        }}
                        aria-label={`Edit suggested reply ${idx + 1}`}
                        title="Edit before sending"
                        className="w-11 min-h-[44px] shrink-0 flex items-center justify-center border-l border-dc-gold/20 text-dc-gold/75 hover:text-[#d5b35e] hover:bg-dc-burgundy/45 active:bg-dc-burgundy/65 transition-colors"
                      >
                        <span aria-hidden="true" className="text-sm leading-none">
                          ✎
                        </span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Non-Keyed Chat Readiness Strip */}
      {!apiKey.trim() &&
        !(isPersonaModalOpen && isPersonaOnboardingRequired) &&
        !isApiOnboardingOpen && (
          <div className="w-full max-w-full min-w-0 px-3 sm:px-4 py-2 bg-dc-surface border-t border-dc-gold/40 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 text-xs text-dc-cream/90 min-w-0">
              <span className="w-2 h-2 rounded-full bg-dc-crimson ring-1 ring-dc-gold shrink-0" />
              <span className="min-w-0 break-words">OpenRouter API key needed to send messages</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setModelManagerError('');
                  setIsModelsKeyGuideExpanded(true);
                  setIsApiModalOpen(true);
                }}
                className="px-2.5 py-1 bg-dc-bg hover:bg-dc-burgundy/45 text-dc-gold border border-dc-gold/45 rounded-lg text-[11px] font-semibold transition-colors"
              >
                Get Free Key
              </button>
              <button
                type="button"
                onClick={() => {
                  setModelManagerError('');
                  setIsApiModalOpen(true);
                }}
                className="dc-btn-primary px-2.5 py-1 rounded-lg text-[11px]"
              >
                Enter Key
              </button>
            </div>
          </div>
        )}

      {/* Bottom Input Area */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="w-full max-w-full min-w-0 overflow-x-clip bg-dc-surface border-t border-dc-burgundy/80 shrink-0 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="w-full max-w-full min-w-0 p-2.5 sm:p-3">
          {!isLoading &&
            failedTurn?.kind === 'thought' &&
            failedTurn.characterId === activeCharId && (
              <div className="mb-2 px-2.5 py-2 bg-dc-bg border border-dc-gold/45 rounded-xl flex items-center justify-between gap-2 text-xs">
                <span className="text-dc-cream/90 truncate min-w-0">
                  ✦ Inner thoughts request failed
                  {failedTurn.thoughtFocus ? ` (${failedTurn.thoughtFocus})` : ''}
                </span>
                <button
                  type="button"
                  onClick={handleResendFailedTurn}
                  className="px-2.5 py-1 bg-dc-burgundy hover:bg-dc-crimson text-dc-gold hover:text-white border border-dc-gold/50 rounded-lg text-[11px] font-semibold shrink-0 transition-colors"
                >
                  ✦ Resend /i
                </button>
              </div>
            )}

          {!isLoading &&
            failedTurn?.kind === 'event' &&
            failedTurn.characterId === activeCharId && (
              <div className="mb-2 px-2.5 py-2 bg-dc-bg border border-dc-gold/45 rounded-xl flex items-center justify-between gap-2 text-xs">
                <span className="text-dc-cream/90 truncate min-w-0">
                  ⚡ Story event request failed
                  {failedTurn.eventFocus ? ` (${failedTurn.eventFocus})` : ''}
                </span>
                <button
                  type="button"
                  onClick={handleResendFailedTurn}
                  className="px-2.5 py-1 bg-dc-burgundy hover:bg-dc-crimson text-dc-gold hover:text-white border border-dc-gold/50 rounded-lg text-[11px] font-semibold shrink-0 transition-colors"
                >
                  ⚡ Resend /e
                </button>
              </div>
            )}

          {isInnerThoughtCommand && (
            <div className="text-[11px] text-dc-gold mb-1.5 px-1 flex items-center justify-between">
              <span>
                ✦ Inner Thoughts mode — peeking into {activeChar?.name || 'character'}&apos;s mind
              </span>
            </div>
          )}

          {isEventCommand && (
            <div className="text-[11px] text-dc-gold mb-1.5 px-1 flex items-center justify-between">
              <span>
                ⚡ Story Event mode — introducing a concrete plot event into the scene
              </span>
            </div>
          )}

          {isDictating && (
            <div
              role="status"
              aria-live="polite"
              className="text-[11px] text-[#d5b35e] mb-1.5 px-1 flex items-center gap-1.5 min-w-0"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#d5b35e] animate-pulse shrink-0" />
              <span className="truncate">
                {dictationInterim ? `Listening: ${dictationInterim}` : 'Listening…'}
              </span>
            </div>
          )}

          {!isDictating && dictationError && (
            <div
              role="status"
              aria-live="polite"
              className="text-[11px] text-dc-ink/75 mb-1.5 px-1 flex items-center justify-between gap-2 min-w-0"
            >
              <span className="truncate">{dictationError}</span>
              <button
                type="button"
                onClick={() => showDictationError('')}
                aria-label="Dismiss dictation notice"
                className="text-dc-ink/55 hover:text-[#d5b35e] text-xs leading-none shrink-0"
              >
                ×
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 mb-1.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleQuickInnerThoughts}
                disabled={isLoading || !activeChar}
                title={`Peek into ${activeChar?.name || 'character'}'s inner thoughts (/i)`}
                className="px-2.5 py-1 bg-dc-bg hover:bg-dc-burgundy/45 disabled:opacity-40 text-dc-gold border border-dc-gold/40 hover:border-dc-gold rounded-lg text-xs font-semibold shrink-0 transition-colors"
              >
                ✦ /i
              </button>

              <button
                type="button"
                onClick={handleQuickEvent}
                disabled={isLoading || !activeChar}
                title="Introduce a story event matching the current scene (/e)"
                className="px-2.5 py-1 bg-dc-bg hover:bg-dc-burgundy/45 disabled:opacity-40 text-dc-gold border border-dc-gold/40 hover:border-dc-gold rounded-lg text-xs font-semibold shrink-0 transition-colors"
              >
                ⚡ /e
              </button>
            </div>

            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              className={`px-4 py-1 disabled:opacity-40 font-semibold rounded-lg text-xs shrink-0 transition-colors border ${
                isInnerThoughtCommand || isEventCommand
                  ? 'bg-dc-burgundy hover:bg-dc-crimson border-dc-gold/60 text-dc-gold'
                  : 'bg-dc-crimson hover:bg-dc-burgundy border-dc-gold/35 text-white'
              }`}
            >
              {isLoading
                ? '...'
                : isInnerThoughtCommand
                  ? 'Peek'
                  : isEventCommand
                    ? 'Event'
                    : 'Send'}
            </button>
          </div>

          <div className="flex items-end gap-1.5 w-full max-w-full min-w-0">
            {isDictationSupported && (
              <button
                type="button"
                onClick={handleToggleDictation}
                disabled={isLoading || !activeChar}
                aria-pressed={isDictating}
                aria-label={isDictating ? 'Stop voice dictation' : 'Start voice dictation'}
                title={isDictating ? 'Stop dictation' : 'Dictate message'}
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors disabled:opacity-40 ${
                  isDictating
                    ? 'bg-dc-burgundy/65 border-[#d5b35e] text-[#d5b35e] ring-1 ring-[#d5b35e]/45'
                    : 'bg-dc-bg border-dc-burgundy text-dc-ink/65 hover:text-[#d5b35e] hover:border-[#d5b35e]/55'
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  className="w-4 h-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                  <line x1="12" y1="19" x2="12" y2="22" />
                </svg>
              </button>
            )}

            <textarea
              ref={chatTextareaRef}
              rows={2}
              value={input}
              data-gramm="false"
              data-enable-grammarly="false"
              onChange={(e) => {
                setInput(e.target.value);
                if (dictationError) showDictationError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
              placeholder={`Reply as ${activeChatPersona.name}... (/i thoughts, /e event)`}
              className={`flex-1 min-w-0 px-3 py-2 bg-dc-bg border rounded-xl text-base sm:text-sm focus:outline-none resize-none transition-colors ${
                isInnerThoughtCommand || isEventCommand
                  ? 'border-dc-gold text-dc-cream'
                  : 'border-dc-burgundy focus:border-dc-gold text-dc-ink'
              }`}
            />
          </div>
        </div>
      </form>

      {/* Centered Characters Modal */}
      {isDrawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Characters"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            className="dc-backdrop"
            onClick={() => setIsDrawerOpen(false)}
          />
          <div className="relative z-10 w-[92vw] max-w-md max-h-[85vh] bg-dc-surface border border-dc-gold/40 rounded-2xl flex flex-col shadow-2xl overflow-hidden">
            {/* Sticky Header & Search */}
            <div className="shrink-0 bg-dc-surface border-b border-dc-burgundy/80">
              <div className="px-4 py-3.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="font-semibold text-sm text-dc-gold uppercase tracking-wider">
                    Characters
                  </h2>
                  <span
                    aria-label={`${characters.length} ${characters.length === 1 ? 'character' : 'characters'}`}
                    className="px-1.5 py-px bg-dc-burgundy text-dc-gold border border-dc-gold/30 rounded text-[10px] font-semibold tabular-nums shrink-0"
                  >
                    {characters.length}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={openNewCharacterModal}
                    className="dc-btn-primary px-3 py-1.5 text-xs font-medium rounded-lg"
                  >
                    + New
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsDrawerOpen(false)}
                    aria-label="Close Characters"
                    title="Close"
                    className="w-8 h-8 flex items-center justify-center rounded-lg text-dc-gold/80 hover:text-white hover:bg-dc-burgundy/45 text-base transition-colors"
                  >
                    ×
                  </button>
                </div>
              </div>

              <div className="px-3 pb-3">
                <div className="relative flex items-center">
                  <input
                    type="text"
                    value={charSearchQuery}
                    onChange={(e) => setCharSearchQuery(e.target.value)}
                    placeholder="Search characters..."
                    aria-label="Search characters"
                    className="w-full pl-3 pr-8 py-2 bg-dc-bg border border-dc-burgundy focus:border-dc-gold rounded-xl text-xs text-white placeholder-dc-ink/45 focus:outline-none"
                  />
                  {charSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setCharSearchQuery('')}
                      aria-label="Clear search"
                      title="Clear search"
                      className="absolute right-2 p-1 text-dc-gold/75 hover:text-white text-xs"
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Scrollable Character Card List */}
            <div className="flex-1 min-h-0 rounded-b-2xl dc-modal-scroll px-3 pt-3 pb-3.5 space-y-2.5">
              {filteredCharacters.length === 0 ? (
                <div className="px-3 py-8 text-center space-y-2">
                  <p className="text-xs text-dc-ink/70">
                    No characters match &quot;{charSearchQuery.trim()}&quot;.
                  </p>
                  <button
                    type="button"
                    onClick={() => setCharSearchQuery('')}
                    className="dc-btn-secondary px-3 py-1.5 rounded-lg text-xs"
                  >
                    Clear search
                  </button>
                </div>
              ) : (
                filteredCharacters.map((char) => {
                  const isSelected = char.id === activeCharId;
                  const charStyleLabel =
                    MODEL_PROMPTS.STYLE_PRESETS[resolveChatStyle(char.chatStyle)].label;
                  const charPersonaName =
                    (char.personaId !== undefined
                      ? personas.find((p) => p.id === char.personaId)?.name
                      : undefined) || defaultPersona?.name;
                  const msgCount =
                    char.id !== undefined
                      ? (charMessageCounts[char.id] ??
                        (char.id === activeCharId ? messages.length : 0))
                      : 0;
                  const hasEditedJournal = hasRealStoryJournal(char);
                  const isActiveStory = msgCount > 1 || hasEditedJournal;
                  const turnCount = Math.max(1, msgCount - 1);
                  const statusLabel = isActiveStory
                    ? msgCount > 1
                      ? `Active Story · ${turnCount} ${turnCount === 1 ? 'turn' : 'turns'}`
                      : 'Active Story · Journal'
                    : 'Fresh Setup';

                  return (
                    <div
                      key={char.id}
                      ref={isSelected ? activeCharCardRef : undefined}
                      className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border transition-colors ${
                        isSelected
                          ? 'bg-dc-burgundy/45 border-dc-gold/75 text-white'
                          : 'bg-dc-bg/80 border-dc-burgundy/55 hover:border-dc-gold/40 text-dc-ink'
                      }`}
                    >
                      {/* Left Column: 3-Line Card Text */}
                      <button
                        type="button"
                        onClick={() => {
                          if (char.id !== undefined) setActiveCharId(char.id);
                          setIsDrawerOpen(false);
                        }}
                        className="flex-1 text-left min-w-0 space-y-1.5"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-semibold text-sm truncate text-white">
                            {char.name}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-dc-surface border border-dc-gold/30 text-[10px] font-medium text-dc-gold shrink-0">
                            {charStyleLabel}
                          </span>
                        </div>
                        <div className="text-xs text-dc-ink/75 truncate">
                          {charPersonaName || 'No persona'}
                        </div>
                        <div className="flex items-center">
                          <span className={isActiveStory ? 'dc-status-active' : 'dc-status-fresh'}>
                            {statusLabel}
                          </span>
                        </div>
                      </button>

                      {/* Right Column: Large Edit Button + Spaced Secondary Controls */}
                      <div className="flex flex-col items-end gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditCharacterModal(char)}
                          title="Edit character sheet"
                          aria-label={`Edit ${char.name}`}
                          className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-dc-gold/60 bg-dc-gold/10 hover:bg-dc-gold/25 text-dc-gold hover:text-white text-lg transition-colors"
                        >
                          ✎
                        </button>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => duplicateCharacterFreshSetup(char)}
                            title="Duplicate character (fresh setup)"
                            aria-label={`Duplicate ${char.name}`}
                            className="w-7 h-7 flex items-center justify-center rounded-lg border border-dc-burgundy/75 bg-dc-surface hover:bg-dc-burgundy/55 text-dc-gold/75 hover:text-dc-gold text-xs transition-colors"
                          >
                            ⎘
                          </button>
                          {characters.length > 1 && char.id !== undefined && (
                            <button
                              type="button"
                              onClick={() => handleDeleteCharacter(char.id!)}
                              title="Delete character"
                              aria-label={`Delete ${char.name}`}
                              className="w-7 h-7 flex items-center justify-center rounded-lg border border-dc-burgundy/75 bg-dc-surface hover:bg-dc-crimson/40 text-dc-ink/60 hover:text-dc-gold text-sm leading-none transition-colors"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Journal Modal */}
      {isJournalModalOpen && activeChar && (
        <div className="dc-modal-screen">
          <div className="dc-modal-header">
            <div className="min-w-0">
              <h2 className="font-semibold text-base text-dc-gold truncate flex items-center gap-2">
                <span className="truncate">Journal — {activeChar.name}</span>
                <span
                  aria-label={`Journal status: ${effectiveJournalStatus}`}
                  className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide border ${
                    effectiveJournalStatus === 'failed'
                      ? 'bg-dc-burgundy/80 border-dc-crimson text-dc-gold'
                      : effectiveJournalStatus === 'pending'
                        ? 'bg-dc-gold/15 border-dc-gold/60 text-dc-gold'
                        : effectiveJournalStatus === 'stale'
                          ? 'bg-dc-bg border-dc-gold/40 text-dc-gold/85'
                          : 'bg-dc-bg border-dc-gold/30 text-dc-ink/80'
                  }`}
                >
                  {effectiveJournalStatus === 'failed'
                    ? 'Failed'
                    : effectiveJournalStatus === 'pending'
                      ? 'Updating'
                      : effectiveJournalStatus === 'stale'
                        ? 'Stale'
                        : 'Synced'}
                </span>
              </h2>
              <p className="text-[11px] text-dc-ink/70 truncate">
                Summary model: <span className="text-dc-gold">{summaryModel}</span> • Window:{' '}
                {activeWindowCount} of {messages.length} msgs • Watermark:{' '}
                {(activeChar.journalLastMessageId ?? 0) > 0
                  ? `msg #${activeChar.journalLastMessageId}`
                  : 'none'}{' '}
                • Journal:{' '}
                <FieldCharCounter
                  length={currentEffectiveJournal.length}
                  max={FIELD_LIMITS.storyJournal}
                />
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsJournalModalOpen(false)}
              className="dc-modal-close-btn"
            >
              Close
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 pb-6 space-y-4 max-w-2xl w-full mx-auto">
            {effectiveJournalStatus === 'failed' && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-dc-burgundy/60 border border-dc-crimson rounded-xl text-xs text-dc-ink"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="font-semibold text-dc-gold">Last journal update failed</p>
                  <p className="text-[11px] text-dc-ink/85 break-words [overflow-wrap:anywhere]">
                    {activeJournalError || 'The previous journal update did not complete.'}{' '}
                    Existing journal text and watermark were preserved.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isUpdatingJournal || !apiKey.trim()}
                  onClick={() =>
                    generateOrUpdateJournal(activeChar, messages, { forceFull: false })
                  }
                  className="dc-btn-primary px-3 py-1.5 text-xs font-semibold shrink-0"
                >
                  {isUpdatingJournal ? 'Updating...' : 'Retry Update'}
                </button>
              </div>
            )}

            {/* 1. Journal Display or Editor */}
            {isEditingJournal ? (
              <div className="space-y-3">
                <div className="dc-card rounded-2xl border-dc-burgundy focus-within:border-dc-gold overflow-hidden">
                  <textarea
                    rows={14}
                    maxLength={FIELD_LIMITS.storyJournal}
                    value={journalDraft}
                    onChange={(e) =>
                      setJournalDraft(e.target.value.slice(0, FIELD_LIMITS.storyJournal))
                    }
                    placeholder="Write or refine the paragraphs of your story so far..."
                    className="w-full px-3.5 pt-3 pb-2 bg-transparent text-base sm:text-sm text-dc-ink leading-relaxed focus:outline-none resize-y block"
                  />
                  <div className="flex justify-end px-3.5 pb-2.5">
                    <FieldCharCounter
                      length={journalDraft.length}
                      max={FIELD_LIMITS.storyJournal}
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleSaveManualJournal}
                    className="dc-btn-primary flex-1 py-3 text-sm"
                  >
                    Save Journal
                  </button>
                </div>
              </div>
            ) : (
              <div className="dc-card p-5 min-h-[240px] flex flex-col justify-between gap-4">
                {currentEffectiveJournal ? (
                  <div className="space-y-4 text-sm text-dc-ink leading-relaxed">
                    {currentEffectiveJournal
                      .split(/\n\s*\n/)
                      .map((para) => para.trim())
                      .filter(Boolean)
                      .map((paragraph, idx) => (
                        <p key={idx} className="whitespace-pre-wrap">
                          {paragraph}
                        </p>
                      ))}
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center px-4 py-6">
                    <p className="text-sm text-dc-gold font-medium">No journal recorded yet</p>
                    <p className="text-xs text-dc-ink/65 mt-1 max-w-sm">
                      Key events from your chat—together with the character&apos;s{' '}
                      <span className="text-dc-gold">History</span>—will summarize here automatically
                      as your story unfolds, or you can edit it manually.
                    </p>
                  </div>
                )}
                <div className="flex justify-end pt-1">
                  <FieldCharCounter
                    length={currentEffectiveJournal.length}
                    max={FIELD_LIMITS.storyJournal}
                  />
                </div>
              </div>
            )}

            {/* 2. Action Toolbar */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isUpdatingJournal || !apiKey.trim()}
                onClick={() =>
                  generateOrUpdateJournal(activeChar, messages, { forceFull: false })
                }
                className="dc-btn-primary px-3.5 py-2 font-medium text-xs"
              >
                {isUpdatingJournal ? 'Updating...' : 'Update from New Events'}
              </button>

              <button
                type="button"
                disabled={isUpdatingJournal || !apiKey.trim() || messages.length === 0}
                onClick={() => {
                  setConfirmDialog({
                    title: 'Rebuild Full Journal',
                    message:
                      'Rebuild the entire journal from scratch using the character history and all messages in this chat?',
                    confirmLabel: 'Rebuild',
                    onConfirm: () => generateOrUpdateJournal(activeChar, messages, { forceFull: true }),
                  });
                }}
                className="px-3.5 py-2 bg-dc-surface hover:bg-dc-burgundy/40 disabled:opacity-40 text-dc-gold border border-dc-gold/35 rounded-xl text-xs font-medium transition-colors"
              >
                Rebuild Full Journal
              </button>

              <button
                type="button"
                onClick={() => {
                  if (isEditingJournal) {
                    setJournalDraft(currentEffectiveJournal);
                    setIsEditingJournal(false);
                  } else {
                    setJournalDraft(currentEffectiveJournal);
                    setIsEditingJournal(true);
                  }
                }}
                className="dc-btn-ghost px-3.5 py-2 text-xs ml-auto"
              >
                {isEditingJournal ? 'Cancel Edit' : 'Edit Manually'}
              </button>
            </div>

            {journalStatus && (
              <div className="px-3 py-2 bg-dc-surface border border-dc-gold/40 rounded-xl text-xs text-dc-gold">
                {journalStatus}
              </div>
            )}

            {/* 3. Explanation / Info Card */}
            <div className="dc-card p-3.5 rounded-xl text-xs text-dc-ink/80 leading-relaxed space-y-1.5">
              <p>
                This journal captures key facts, promises, locations, and turning points
                (incorporating <span className="text-dc-gold font-medium">{activeChar.name}&apos;s History</span>{' '}
                once summarization begins). It is injected into every prompt so older messages do not
                need to be resent in full.
              </p>
              <p className="text-[11px] text-dc-ink/60">
                Using summary model:{' '}
                <span className="font-mono text-dc-gold">
                  {getModelDisplayName(summaryModel, customModels)}
                </span>
                {fallbackSummaryModel && fallbackSummaryModel !== summaryModel ? (
                  <>
                    {' '}
                    (fallback:{' '}
                    <span className="font-mono text-dc-gold">
                      {getModelDisplayName(fallbackSummaryModel, customModels)}
                    </span>
                    )
                  </>
                ) : null}{' '}
                (changeable in Models or Settings).
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Character Sheet Modal (Create & Edit) */}
      {isCharModalOpen && (
        <div className="dc-modal-screen">
          <div className="dc-modal-header">
            <h2 className="font-semibold text-base text-dc-gold">
              {isCreatingNewChar ? 'Create New Character' : 'Character Sheet'}
            </h2>
            <button
              type="button"
              onClick={() => setIsCharModalOpen(false)}
              className="dc-modal-close-btn"
            >
              {isCreatingNewChar ? 'Cancel' : 'Close'}
            </button>
          </div>

          <form
            onSubmit={handleSaveCharacter}
            className="flex-1 overflow-y-auto p-4 space-y-4 max-w-2xl w-full mx-auto"
          >
            {/* 1. Name */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-medium text-dc-gold">Name</label>
                <FieldCharCounter
                  length={editName.length}
                  max={FIELD_LIMITS.characterName}
                />
              </div>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.characterName}
                value={editName}
                onChange={(e) =>
                  setEditName(e.target.value.slice(0, FIELD_LIMITS.characterName))
                }
                placeholder="Character's name..."
                className="dc-input"
              />
            </div>

            {/* 2. Gender */}
            <div>
              <label className="block text-xs font-medium text-dc-gold mb-1">Gender</label>
              <div className="grid grid-cols-2 gap-2">
                {(['Male', 'Female'] as Gender[]).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setEditGender(g)}
                    className={`py-2.5 rounded-xl text-sm font-medium border transition-colors ${
                      editGender === g
                        ? 'bg-dc-crimson border-dc-gold text-white'
                        : 'bg-dc-surface border-dc-burgundy text-dc-ink/70 hover:text-dc-gold'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Appearance */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-medium text-dc-gold">Appearance</label>
                <FieldCharCounter
                  length={editAppearance.length}
                  max={FIELD_LIMITS.characterAppearance}
                />
              </div>
              <AutoResizeTextarea
                rows={3}
                maxLength={FIELD_LIMITS.characterAppearance}
                value={editAppearance}
                onChange={(e) =>
                  setEditAppearance(e.target.value.slice(0, FIELD_LIMITS.characterAppearance))
                }
                placeholder="Build, hair, eyes, clothing, notable details..."
                className="dc-input"
              />
            </div>

            {/* 4. Personality */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-medium text-dc-gold">Personality</label>
                <FieldCharCounter
                  length={editPersonality.length}
                  max={FIELD_LIMITS.characterPersonality}
                />
              </div>
              <AutoResizeTextarea
                rows={3}
                maxLength={FIELD_LIMITS.characterPersonality}
                value={editPersonality}
                onChange={(e) =>
                  setEditPersonality(e.target.value.slice(0, FIELD_LIMITS.characterPersonality))
                }
                placeholder="Traits, demeanor, flaws, speech style..."
                className="dc-input"
              />
            </div>

            {/* 5. History */}
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 mb-1">
                <label className="block text-xs font-medium text-dc-gold shrink-0">History</label>
                <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 min-w-0 ml-auto">
                  <span className="text-[11px] text-dc-ink/55 leading-tight">
                    Shown first in chat before the opening scene
                  </span>
                  <FieldCharCounter
                    length={editHistory.length}
                    max={FIELD_LIMITS.characterHistory}
                  />
                </div>
              </div>
              <AutoResizeTextarea
                rows={3}
                maxLength={FIELD_LIMITS.characterHistory}
                value={editHistory}
                onChange={(e) =>
                  setEditHistory(e.target.value.slice(0, FIELD_LIMITS.characterHistory))
                }
                placeholder="Backstory, past events, and established facts before the chat begins..."
                className="dc-input"
              />
            </div>

            {/* 6. Setting (World Preset Selector & Custom Preset Creator) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-dc-gold">Setting</label>
                <button
                  type="button"
                  onClick={() => handleOpenPresetCreator('new')}
                  className="text-[11px] font-medium text-dc-gold hover:text-white transition-colors"
                >
                  + Create New Preset
                </button>
              </div>

              <select
                value={editSettingPresetId}
                onChange={(e) => handleSelectSettingPreset(e.target.value)}
                className="dc-input"
              >
                {editSettingPresetId === '' && (
                  <option value="">Custom (Character-specific)</option>
                )}
                <optgroup label="Built-in World Presets">
                  {MODEL_PROMPTS.SETTING_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                    </option>
                  ))}
                </optgroup>
                {customSettingPresets.length > 0 && (
                  <optgroup label="Custom Presets">
                    {customSettingPresets.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-dc-ink/55 leading-tight">Setting description</span>
                  <FieldCharCounter
                    length={editSetting.length}
                    max={FIELD_LIMITS.settingDescription}
                  />
                </div>
                <AutoResizeTextarea
                  rows={3}
                  maxLength={FIELD_LIMITS.settingDescription}
                  value={editSetting}
                  onChange={(e) =>
                    setEditSetting(e.target.value.slice(0, FIELD_LIMITS.settingDescription))
                  }
                  placeholder="World setting, era, atmosphere, and rules..."
                  className="dc-input"
                />
              </div>

              {(() => {
                const selectedCustomPreset = customSettingPresets.find(
                  (p) => p.id === editSettingPresetId
                );
                const isCustomModified =
                  Boolean(selectedCustomPreset) &&
                  editSetting.trim() !== (selectedCustomPreset?.description.trim() || '');

                return (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleOpenPresetCreator('clone')}
                      className="px-2.5 py-1 bg-dc-surface hover:bg-dc-burgundy/45 text-dc-gold border border-dc-gold/35 hover:border-dc-gold rounded-lg text-[11px] font-medium transition-colors"
                    >
                      + Save as Custom Preset
                    </button>

                    {isCustomModified && (
                      <button
                        type="button"
                        onClick={handleUpdateSelectedCustomPreset}
                        className="dc-btn-primary px-2.5 py-1 rounded-lg text-[11px] font-medium"
                      >
                        Save Preset Changes
                      </button>
                    )}

                    {selectedCustomPreset && (
                      <button
                        type="button"
                        onClick={handleDeleteSelectedCustomPreset}
                        className="px-2.5 py-1 bg-dc-surface hover:bg-dc-burgundy/60 text-dc-ink/75 hover:text-dc-gold border border-dc-burgundy rounded-lg text-[11px] font-medium transition-colors ml-auto"
                      >
                        Delete Preset
                      </button>
                    )}
                  </div>
                );
              })()}

              {isPresetCreatorOpen && (
                <div className="p-3 bg-dc-surface border border-dc-gold/45 rounded-xl space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-dc-gold">
                      {presetCreatorTitle}
                    </span>
                    <button
                      type="button"
                      onClick={resetPresetCreatorState}
                      className="text-xs text-dc-gold/75 hover:text-white"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-dc-gold/80">Preset Name</span>
                      <FieldCharCounter
                        length={newPresetName.length}
                        max={FIELD_LIMITS.settingPresetName}
                      />
                    </div>
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.settingPresetName}
                      value={newPresetName}
                      onChange={(e) =>
                        setNewPresetName(
                          e.target.value.slice(0, FIELD_LIMITS.settingPresetName)
                        )
                      }
                      placeholder="Preset name (e.g., Gothic Academy, Space Noir)..."
                      className="dc-input-dark py-2 rounded-lg"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-dc-gold/80">World Description</span>
                      <FieldCharCounter
                        length={newPresetDescription.length}
                        max={FIELD_LIMITS.settingDescription}
                      />
                    </div>
                    <AutoResizeTextarea
                      rows={3}
                      maxLength={FIELD_LIMITS.settingDescription}
                      value={newPresetDescription}
                      onChange={(e) =>
                        setNewPresetDescription(
                          e.target.value.slice(0, FIELD_LIMITS.settingDescription)
                        )
                      }
                      placeholder="Concise, evocative world description for prompts..."
                      className="dc-input-dark py-2 rounded-lg"
                    />
                  </div>

                  {presetCreatorError && (
                    <p className="text-xs text-dc-gold bg-dc-burgundy/50 border border-dc-crimson rounded-lg px-2.5 py-1.5">
                      {presetCreatorError}
                    </p>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSaveCustomSettingPreset}
                      className="dc-btn-primary flex-1 py-2 rounded-lg text-xs"
                    >
                      Save Preset
                    </button>
                    <button
                      type="button"
                      onClick={resetPresetCreatorState}
                      className="px-3 py-2 bg-dc-bg hover:bg-dc-burgundy/40 text-dc-ink/80 border border-dc-burgundy rounded-lg text-xs font-medium transition-colors"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* 7. Opening Scene */}
            <div>
              <div className="flex flex-wrap items-baseline justify-between mb-1 gap-x-2 gap-y-0.5">
                <label className="block text-xs font-medium text-dc-gold shrink-0">
                  Opening Scene
                </label>
                <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 min-w-0 ml-auto">
                  <span className="text-[11px] text-dc-ink/55 leading-tight">
                    Message #1 on start or reset
                  </span>
                  <FieldCharCounter
                    length={editGreeting.length}
                    max={FIELD_LIMITS.characterGreeting}
                  />
                </div>
              </div>
              <AutoResizeTextarea
                rows={4}
                maxLength={FIELD_LIMITS.characterGreeting}
                value={editGreeting}
                onChange={(e) =>
                  setEditGreeting(e.target.value.slice(0, FIELD_LIMITS.characterGreeting))
                }
                placeholder="Sets the initial meeting scene and optional first lines of dialogue — inserted as message #1 when starting or resetting the chat (use *asterisks* for actions and &quot;quotes&quot; for dialogue)..."
                className="dc-input"
              />
            </div>

            {/* Persistent Memories (Up to 3) */}
            <div className="pt-1 border-t border-dc-burgundy/60 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-dc-gold">
                  Persistent Memories (Up to 3)
                </label>
                <span className="text-[11px] text-dc-ink/55">Optional canon anchors</span>
              </div>
              <p className="text-[11px] text-dc-ink/65 leading-relaxed">
                Short, high-importance canon events or decisions (e.g., marriage, betrayal, a war
                starting in the world) that remain anchored in every prompt without needing repeated
                chat turns or journal rewrites.
              </p>
              <div className="space-y-2">
                {([0, 1, 2] as const).map((slotIndex) => (
                  <div key={slotIndex} className="space-y-1">
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.persistentMemory}
                      value={editMemories[slotIndex]}
                      onChange={(e) => {
                        const val = e.target.value.slice(0, FIELD_LIMITS.persistentMemory);
                        setEditMemories((prev) => {
                          const next: [string, string, string] = [...prev] as [
                            string,
                            string,
                            string,
                          ];
                          next[slotIndex] = val;
                          return next;
                        });
                      }}
                      placeholder={`Memory ${slotIndex + 1} (optional)...`}
                      className="dc-input py-2"
                    />
                    <div className="flex justify-end pr-0.5">
                      <FieldCharCounter
                        length={editMemories[slotIndex].length}
                        max={FIELD_LIMITS.persistentMemory}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Player Persona Assignment */}
            <div className="pt-1 border-t border-dc-burgundy/60 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-dc-gold">
                  Player Persona
                </label>
                <button
                  type="button"
                  onClick={() => openNewPersonaForm({ returnToChar: true })}
                  className="text-[11px] font-medium text-dc-gold hover:text-white transition-colors"
                >
                  + New Persona
                </button>
              </div>
              {personas.length > 0 ? (
                <select
                  value={editPersonaId ?? defaultPersona?.id ?? ''}
                  onChange={(e) =>
                    setEditPersonaId(e.target.value ? Number(e.target.value) : undefined)
                  }
                  className="dc-input"
                >
                  {personas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.gender}){p.isDefault ? ' — Default' : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="text-xs text-dc-ink/70">
                  No persona created yet. Tap &quot;+ New Persona&quot; to create one.
                </p>
              )}
            </div>

            {/* Compact Chat Style Selector */}
            <div className="pt-1 border-t border-dc-burgundy/60">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-medium text-dc-gold">Chat Style</label>
                <button
                  type="button"
                  onClick={() => {
                    setModelManagerError('');
                    setIsApiModalOpen(true);
                  }}
                  className="text-[11px] font-medium text-dc-gold hover:text-white transition-colors"
                >
                  Configure style models →
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {CHAT_STYLE_IDS.map((styleId) => {
                  const preset = MODEL_PROMPTS.STYLE_PRESETS[styleId];
                  const assignedModelName = getModelDisplayName(
                    styleConfigs[styleId].model,
                    customModels
                  );
                  const isSelected = editChatStyle === styleId;
                  return (
                    <button
                      key={styleId}
                      type="button"
                      onClick={() => setEditChatStyle(styleId)}
                      className={`px-2.5 py-2 rounded-xl text-left border transition-colors ${
                        isSelected
                          ? 'bg-dc-crimson border-dc-gold text-white'
                          : 'bg-dc-surface border-dc-burgundy text-dc-ink/80 hover:border-dc-gold/50'
                      }`}
                    >
                      <div className="text-xs font-semibold">{preset.label}</div>
                      <div
                        className={`text-[10px] truncate mt-0.5 ${
                          isSelected ? 'text-dc-cream' : 'text-dc-gold/75'
                        }`}
                      >
                        {assignedModelName}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 pb-6 flex flex-col sm:flex-row flex-wrap gap-3">
              <button
                type="submit"
                className="dc-btn-primary flex-1 py-3 px-4 text-sm"
              >
                {isCreatingNewChar ? 'Save & Start Chat' : 'Save & Return to Chat'}
              </button>
              {!isCreatingNewChar && (
                <button
                  type="button"
                  onClick={handleDuplicateFromCharacterSheet}
                  className="py-3 px-4 bg-dc-surface hover:bg-dc-burgundy/50 text-dc-gold hover:text-white border border-dc-gold/40 rounded-xl text-sm font-medium transition-colors"
                >
                  Duplicate Character
                </button>
              )}
              {!isCreatingNewChar && (
                <button
                  type="button"
                  onClick={handleResetChat}
                  className="py-3 px-4 bg-dc-surface hover:bg-dc-burgundy/60 text-dc-gold border border-dc-burgundy rounded-xl text-sm font-medium transition-colors"
                >
                  Reset Chat &amp; Journal
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* Full-Screen My Personas & Onboarding Modal */}
      {isPersonaModalOpen && (
        <div className="dc-modal-screen overflow-hidden">
          <div className="dc-modal-header">
            <div>
              {isPersonaOnboardingRequired && !apiKey.trim() && (
                <div className="text-[10px] font-bold uppercase tracking-widest text-dc-gold/80">
                  Step 1 of 2
                </div>
              )}
              <h2 className="font-semibold text-base text-dc-gold">
                {isPersonaOnboardingRequired
                  ? 'Create Your Persona'
                  : editingPersonaId === null
                    ? 'Create New Persona'
                    : 'My Personas'}
              </h2>
            </div>
            {(!isPersonaOnboardingRequired || personas.length > 0) && (
              <button
                type="button"
                onClick={closePersonaModal}
                className="dc-modal-close-btn"
              >
                {personaReturnToCharModal ? 'Back' : 'Close'}
              </button>
            )}
          </div>

          <div className="flex-1 min-h-0 dc-modal-scroll p-4 space-y-4 max-w-2xl w-full mx-auto">
            {isPersonaOnboardingRequired && (
              <div className="dc-card p-3.5 border-dc-gold/50 rounded-xl text-xs text-dc-ink/85 leading-relaxed">
                <p className="font-semibold text-dc-gold mb-1">Welcome to Dark Chat</p>
                <p>
                  Create your Player Persona first so characters know who you are, how you look,
                  and how to react to you. You can create additional personas anytime and assign
                  different personas to each character.
                </p>
              </div>
            )}

            {!isPersonaOnboardingRequired &&
              editingPersonaId !== null &&
              personas.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-dc-gold">
                      Saved Personas ({personas.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => openNewPersonaForm()}
                      className="dc-btn-primary px-2.5 py-1 rounded-lg text-xs font-medium"
                    >
                      + New Persona
                    </button>
                  </div>

                  <div className="space-y-2">
                    {personas.map((persona) => {
                      const isEditingThis = editingPersonaId === persona.id;
                      return (
                        <div
                          key={persona.id}
                          className={`p-3 rounded-xl border flex items-center justify-between gap-2 transition-colors ${
                            isEditingThis
                              ? 'bg-dc-burgundy/40 border-dc-gold/70'
                              : 'bg-dc-surface border-dc-burgundy/75'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => openEditPersonaForm(persona)}
                            className="flex-1 text-left min-w-0"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-medium text-sm text-white truncate">
                                {persona.name}
                              </span>
                              <span className="text-[11px] text-dc-gold/80 shrink-0">
                                {persona.gender}
                              </span>
                              {persona.isDefault && (
                                <span className="px-1.5 py-0.5 rounded bg-dc-crimson/50 border border-dc-gold/35 text-[10px] text-dc-cream shrink-0">
                                  Default
                                </span>
                              )}
                            </div>
                            {persona.personality && (
                              <p className="text-xs text-dc-ink/70 truncate mt-0.5">
                                {persona.personality}
                              </p>
                            )}
                          </button>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {!persona.isDefault && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSetDefaultPersona(persona);
                                }}
                                className="px-2 py-1 bg-dc-bg hover:bg-dc-burgundy/45 text-dc-gold border border-dc-gold/30 rounded-lg text-[11px] transition-colors"
                              >
                                Set Default
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDuplicatePersona(persona);
                              }}
                              title="Duplicate persona"
                              aria-label={`Duplicate ${persona.name}`}
                              className="p-1.5 text-dc-gold/80 hover:text-white rounded-lg hover:bg-dc-burgundy/50 border border-transparent hover:border-dc-gold/30 text-xs transition-colors"
                            >
                              ⎘
                            </button>
                            {personas.length > 1 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeletePersona(persona);
                                }}
                                title="Delete persona"
                                aria-label={`Delete ${persona.name}`}
                                className="p-1.5 text-dc-ink/55 hover:text-dc-gold rounded-lg hover:bg-dc-burgundy/50 text-xs"
                              >
                                ✕
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

            <form onSubmit={handleSavePersona} className="space-y-4 pt-1">
              {editingPersonaId !== null && (
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-dc-gold">
                    Edit Persona Details
                  </h3>
                </div>
              )}

              {!isPersonaOnboardingRequired &&
                editingPersonaId === null &&
                personas.length > 0 && (
                  <div className="dc-card p-3 space-y-1.5">
                    <label
                      htmlFor="persona-starter-select"
                      className="block text-xs font-medium text-dc-gold"
                    >
                      Start from existing
                    </label>
                    <select
                      id="persona-starter-select"
                      value={personaStarterId}
                      onChange={(e) => handleSelectPersonaStarter(e.target.value)}
                      className="dc-input-dark py-2 text-xs"
                    >
                      <option value="">Blank (start from scratch)</option>
                      {personas.map((p) => (
                        <option key={p.id ?? p.name} value={p.id !== undefined ? String(p.id) : ''}>
                          {p.name} ({p.gender}
                          {p.isDefault ? ' · Default' : ''})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-medium text-dc-gold">Your Name</label>
                  <FieldCharCounter
                    length={personaFormName.length}
                    max={FIELD_LIMITS.personaName}
                  />
                </div>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.personaName}
                  value={personaFormName}
                  onChange={(e) =>
                    setPersonaFormName(e.target.value.slice(0, FIELD_LIMITS.personaName))
                  }
                  placeholder="Enter your character name..."
                  className="dc-input"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-dc-gold mb-1">Gender</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['Female', 'Male'] as Gender[]).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setPersonaFormGender(g)}
                      className={`py-2.5 rounded-xl text-sm font-medium border transition-colors ${
                        personaFormGender === g
                          ? 'bg-dc-crimson border-dc-gold text-white'
                          : 'bg-dc-surface border-dc-burgundy text-dc-ink/70 hover:text-dc-gold'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-medium text-dc-gold">
                    Personality
                  </label>
                  <FieldCharCounter
                    length={personaFormPersonality.length}
                    max={FIELD_LIMITS.personaPersonality}
                  />
                </div>
                <AutoResizeTextarea
                  rows={3}
                  maxLength={FIELD_LIMITS.personaPersonality}
                  value={personaFormPersonality}
                  onChange={(e) =>
                    setPersonaFormPersonality(
                      e.target.value.slice(0, FIELD_LIMITS.personaPersonality)
                    )
                  }
                  placeholder="How you act, speak, and carry yourself..."
                  className="dc-input dc-textarea-autoresize resize-none overflow-hidden"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-medium text-dc-gold">
                    Appearance
                  </label>
                  <FieldCharCounter
                    length={personaFormAppearance.length}
                    max={FIELD_LIMITS.personaAppearance}
                  />
                </div>
                <AutoResizeTextarea
                  rows={3}
                  maxLength={FIELD_LIMITS.personaAppearance}
                  value={personaFormAppearance}
                  onChange={(e) =>
                    setPersonaFormAppearance(
                      e.target.value.slice(0, FIELD_LIMITS.personaAppearance)
                    )
                  }
                  placeholder="Your physical features, style, and outfit..."
                  className="dc-input dc-textarea-autoresize resize-none overflow-hidden"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-medium text-dc-gold">
                    Background
                  </label>
                  <FieldCharCounter
                    length={personaFormBackground.length}
                    max={FIELD_LIMITS.personaBackground}
                  />
                </div>
                <AutoResizeTextarea
                  rows={3}
                  maxLength={FIELD_LIMITS.personaBackground}
                  value={personaFormBackground}
                  onChange={(e) =>
                    setPersonaFormBackground(
                      e.target.value.slice(0, FIELD_LIMITS.personaBackground)
                    )
                  }
                  placeholder="Past history, social position, titles, reputation, or role in the world..."
                  className="dc-input dc-textarea-autoresize resize-none overflow-hidden"
                />
              </div>

              {personas.length > 0 && (
                <label className="flex items-center gap-2.5 text-xs text-dc-ink/85 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={personaFormIsDefault}
                    disabled={
                      editingPersonaId !== null &&
                      personas.length <= 1
                    }
                    onChange={(e) => setPersonaFormIsDefault(e.target.checked)}
                    className="accent-dc-crimson w-4 h-4 rounded"
                  />
                  <span>Set as default persona for new characters</span>
                </label>
              )}

              {personaFormError && (
                <p className="text-xs text-dc-gold bg-dc-burgundy/50 border border-dc-crimson rounded-xl px-3 py-2">
                  {personaFormError}
                </p>
              )}

              <div className="pt-2 pb-6 flex gap-3">
                <button
                  type="submit"
                  className="dc-btn-primary flex-1 py-3 text-sm"
                >
                  {isPersonaOnboardingRequired
                    ? 'Save Persona & Continue'
                    : editingPersonaId === null
                      ? 'Create Persona'
                      : 'Save Persona'}
                </button>
                {(!isPersonaOnboardingRequired || personas.length > 0) && (
                  <button
                    type="button"
                    onClick={handleCancelPersonaForm}
                    className="px-4 py-3 bg-dc-surface hover:bg-dc-burgundy/50 text-dc-gold border border-dc-burgundy rounded-xl text-sm font-medium transition-colors"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Full-Screen Settings Modal */}
      {isSettingsModalOpen && (
        <div className="dc-modal-screen">
          <div className="dc-modal-header">
            <h2 className="font-semibold text-base text-dc-gold">Settings</h2>
            <button
              type="button"
              onClick={() => setIsSettingsModalOpen(false)}
              className="dc-modal-close-btn"
            >
              Done
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-5 max-w-2xl w-full mx-auto">
            {/* Summary / Journal Model Selector Card */}
            <div className="dc-card p-4 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-dc-gold">Summary Model</h3>
                <p className="text-xs text-dc-ink/75 mt-1">
                  Choose which model builds and updates the Journal and summarizes edited stories
                  before continuation. Use a fast free model here while keeping your uncensored or
                  paid model for main chat turns.
                </p>
              </div>
              <select
                value={summaryModel}
                onChange={(e) => setSummaryModel(e.target.value)}
                className="dc-input-dark"
              >
                <optgroup label="Built-in Free Models">
                  {FREE_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </optgroup>
                {customModels.length > 0 && (
                  <optgroup label="My Custom Models">
                    {customModels.map((cm) => (
                      <option key={cm.id ?? cm.slug} value={cm.slug}>
                        {cm.label ? `${cm.label} (${cm.slug})` : cm.slug}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>

            {/* Sliding Context Window Card */}
            <div className="dc-card p-4 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-dc-gold">
                  Context Window (Payload Control)
                </h3>
                <p className="text-xs text-dc-ink/75 mt-1">
                  Send only the Journal plus the most recent messages on each turn to keep
                  API payloads fast and lightweight.
                </p>
              </div>
              <select
                value={contextWindowSize}
                onChange={(e) => setContextWindowSize(Number(e.target.value))}
                className="dc-input-dark"
              >
                {WINDOW_SIZE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Auto-Journal Toggle Card */}
            <div className="dc-card p-4 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-dc-gold">Auto-Update Journal</h3>
                <p className="text-xs text-dc-ink/75 mt-1">
                  Automatically fold older messages into the character&apos;s journal every{' '}
                  {JOURNAL_BATCH_THRESHOLD} turns outside the active window.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoJournalEnabled}
                onClick={() => setAutoJournalEnabled((prev) => !prev)}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 ease-in-out focus:outline-none ${
                  autoJournalEnabled
                    ? 'bg-dc-crimson border-dc-gold/70'
                    : 'bg-dc-bg border-dc-burgundy'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full shadow-md transition duration-200 ease-in-out ${
                    autoJournalEnabled
                      ? 'translate-x-5 bg-dc-gold'
                      : 'translate-x-0 bg-dc-ink/70'
                  }`}
                />
              </button>
            </div>

            {/* Suggested Replies Toggle Card */}
            <div className="dc-card p-4 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-dc-gold">Suggested Replies</h3>
                <p className="text-xs text-dc-ink/75 mt-1">
                  Generate 2 persona-tailored reply options above the input box after each AI
                  response.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={suggestionsEnabled}
                onClick={() => setSuggestionsEnabled((prev) => !prev)}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 ease-in-out focus:outline-none ${
                  suggestionsEnabled
                    ? 'bg-dc-crimson border-dc-gold/70'
                    : 'bg-dc-bg border-dc-burgundy'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full shadow-md transition duration-200 ease-in-out ${
                    suggestionsEnabled
                      ? 'translate-x-5 bg-dc-gold'
                      : 'translate-x-0 bg-dc-ink/70'
                  }`}
                />
              </button>
            </div>

            {/* Explicit Prompt Caching Toggle Card */}
            <div className="dc-card p-4 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-dc-gold">
                  Explicit Prompt Caching (cache_control)
                </h3>
                <p className="text-xs text-dc-ink/75 mt-1">
                  Adds{' '}
                  <code className="text-dc-gold font-mono text-[11px]">
                    cache_control: &#123; type: &quot;ephemeral&quot; &#125;
                  </code>{' '}
                  breakpoints to static and slow-changing prompt blocks for models that require
                  explicit caching (such as Anthropic and Alibaba Qwen), while working alongside
                  automatic caching on other models.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={promptCachingEnabled}
                onClick={() => setPromptCachingEnabled((prev) => !prev)}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 ease-in-out focus:outline-none ${
                  promptCachingEnabled
                    ? 'bg-dc-crimson border-dc-gold/70'
                    : 'bg-dc-bg border-dc-burgundy'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full shadow-md transition duration-200 ease-in-out ${
                    promptCachingEnabled
                      ? 'translate-x-5 bg-dc-gold'
                      : 'translate-x-0 bg-dc-ink/70'
                  }`}
                />
              </button>
            </div>

            {/* Style Preset Prompts Editor */}
            <div className="dc-card p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-dc-gold">
                    Chat Style Prompts
                  </h3>
                  <p className="text-[11px] text-dc-ink/70 mt-0.5">
                    Edit tone &amp; pacing instructions for each preset.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setStyleConfigs((prev) => ({
                      ...prev,
                      [editingSettingsStyle]: {
                        ...prev[editingSettingsStyle],
                        prompt: MODEL_PROMPTS.STYLE_PRESETS[editingSettingsStyle].defaultPrompt,
                      },
                    }))
                  }
                  className="text-xs text-dc-gold/80 hover:text-dc-gold shrink-0"
                >
                  Restore Default
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {CHAT_STYLE_IDS.map((styleId) => {
                  const preset = MODEL_PROMPTS.STYLE_PRESETS[styleId];
                  const isActiveTab = editingSettingsStyle === styleId;
                  return (
                    <button
                      key={styleId}
                      type="button"
                      onClick={() => setEditingSettingsStyle(styleId)}
                      className={`py-2 px-2 rounded-xl text-xs font-medium border transition-colors ${
                        isActiveTab
                          ? 'bg-dc-crimson border-dc-gold text-white'
                          : 'bg-dc-bg border-dc-burgundy text-dc-ink/75 hover:text-dc-gold'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="text-[11px] text-dc-gold/80 flex items-center justify-between gap-2">
                <span className="shrink-0">
                  Editing:{' '}
                  <strong className="text-white">
                    {MODEL_PROMPTS.STYLE_PRESETS[editingSettingsStyle].label}
                  </strong>
                </span>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="truncate font-mono text-[10px] text-dc-ink/65">
                    Model: {getModelDisplayName(styleConfigs[editingSettingsStyle].model, customModels)}
                  </span>
                  <FieldCharCounter
                    length={styleConfigs[editingSettingsStyle].prompt.length}
                    max={FIELD_LIMITS.chatStylePrompt}
                  />
                </div>
              </div>

              <textarea
                rows={6}
                maxLength={FIELD_LIMITS.chatStylePrompt}
                value={styleConfigs[editingSettingsStyle].prompt}
                onChange={(e) => {
                  const value = e.target.value.slice(0, FIELD_LIMITS.chatStylePrompt);
                  setStyleConfigs((prev) => ({
                    ...prev,
                    [editingSettingsStyle]: {
                      ...prev[editingSettingsStyle],
                      prompt: value,
                    },
                  }));
                }}
                placeholder={`Enter custom instructions for ${MODEL_PROMPTS.STYLE_PRESETS[editingSettingsStyle].label} style...`}
                className="w-full px-3 py-2.5 bg-dc-bg border border-dc-burgundy focus:border-dc-gold rounded-xl font-mono text-xs text-dc-ink leading-relaxed focus:outline-none"
              />
            </div>

            {/* Restore Defaults Card */}
            <div className="dc-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-dc-gold">Restore Defaults</h3>
                <p className="text-xs text-dc-ink/75 mt-1">
                  Reset app settings and custom setting presets to defaults, with an option to
                  re-seed original characters. Your OpenRouter API key and personas are never
                  deleted.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const restoreSettingsOnlyDefaults = async (): Promise<SettingPreset[]> => {
                    setStyleConfigs(buildDefaultStyleConfigs(FREE_MODELS[0].id));
                    setSummaryModel(FREE_MODELS[0].id);
                    setStoryGenerationModel(FREE_MODELS[0].id);
                    setContextWindowSize(12);
                    setAutoJournalEnabled(true);
                    setSuggestionsEnabled(true);
                    setPromptCachingEnabled(true);
                    return loadDefaultSettingPresets({ replaceExisting: true });
                  };

                  setConfirmDialog({
                    title: 'Restore Defaults',
                    message:
                      'Reset chat style prompts, models, context window, toggles, and custom setting presets back to defaults? Your OpenRouter API key and personas are preserved. Choosing "Settings + Original Characters" will also re-seed the default characters alongside your existing ones without deleting your current stories.',
                    confirmLabel: 'Restore Settings Only',
                    secondaryLabel: 'Settings + Original Characters',
                    onConfirm: async () => {
                      await restoreSettingsOnlyDefaults();
                    },
                    onSecondary: async () => {
                      const reloadedPresets = await restoreSettingsOnlyDefaults();
                      const { firstCharId } = await seedDefaultCharactersFromConfig({
                        basePresets: reloadedPresets,
                        defaultPersonaId: defaultPersona?.id,
                      });
                      localStorage.setItem('dc_defaults_seeded', 'true');
                      const refreshedChars = await refreshCharactersState();
                      if (firstCharId !== null) {
                        setActiveCharId(firstCharId);
                      } else if (refreshedChars[0]?.id !== undefined) {
                        setActiveCharId(refreshedChars[0].id);
                      }
                    },
                  });
                }}
                className="px-3.5 py-2 bg-dc-bg hover:bg-dc-burgundy/45 text-dc-gold hover:text-white border border-dc-gold/45 rounded-xl text-xs font-semibold transition-colors shrink-0 self-start sm:self-center"
              >
                Restore Defaults
              </button>
            </div>

            <div className="space-y-1.5 text-center">
              {isPersisted !== null && (
                <p className="text-[11px] text-dc-ink/55">
                  {isPersisted
                    ? 'Browser persistent storage is active for your local stories.'
                    : 'Use Export / Import in the menu regularly to back up your stories.'}
                </p>
              )}
              <p className="text-[11px] text-dc-ink/60">
                Dark Chat is open source —{' '}
                <a
                  href="https://github.com/MariannaJan/browser-openrouter-ai-chat"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-dc-gold hover:text-white underline underline-offset-2 transition-colors"
                >
                  View source on GitHub ↗
                </a>
              </p>
            </div>

            <div className="pb-6">
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(false)}
                className="dc-btn-primary w-full py-3 text-sm"
              >
                Save Settings
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Models & API Key Modal */}
      {isApiModalOpen && (
        <div className="fixed inset-0 z-[55] flex items-center justify-center p-4">
          <div
            className="dc-backdrop"
            onClick={() => setIsApiModalOpen(false)}
          />
          <div className="dc-card relative w-full max-w-md max-h-[90dvh] overflow-y-auto border-dc-gold/40 p-5 space-y-4 z-10 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-base text-dc-gold">Models &amp; API Key</h2>
              <button
                type="button"
                onClick={() => setIsApiModalOpen(false)}
                className="text-dc-gold/75 hover:text-white text-sm"
              >
                ✕
              </button>
            </div>

            {/* 1. OpenRouter API Key */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs text-dc-gold">OpenRouter API Key</label>
                {apiKey.trim() && (
                  <button
                    type="button"
                    onClick={() => setIsModelsKeyGuideExpanded((prev) => !prev)}
                    className="text-[11px] font-medium text-dc-gold/85 hover:text-white transition-colors"
                  >
                    {isModelsKeyGuideExpanded ? 'Hide free key guide' : 'Get a free key?'}
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  type={showModelsApiKeyText ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="sk-or-v1-..."
                  className="dc-input-dark pl-3 pr-14"
                />
                <button
                  type="button"
                  onClick={() => setShowModelsApiKeyText((prev) => !prev)}
                  aria-label={showModelsApiKeyText ? 'Hide API key' : 'Show API key'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg bg-dc-surface hover:bg-dc-burgundy/45 border border-dc-burgundy text-[11px] font-medium text-dc-gold transition-colors"
                >
                  {showModelsApiKeyText ? 'Hide' : 'Show'}
                </button>
              </div>
              <p className="text-[11px] text-dc-ink/60">
                Stored locally in your browser only. Never sent to any third-party server.
              </p>
              {(!apiKey.trim() || isModelsKeyGuideExpanded) && <OpenRouterFreeKeyGuide />}
            </div>

            {/* 2. Add Custom Model / @preset */}
            <div className="pt-3 border-t border-dc-burgundy/70 space-y-3">
              <form onSubmit={handleAddCustomModel} className="space-y-2.5">
                <div className="text-xs font-semibold text-dc-gold">
                  Add Custom Model / @preset
                </div>

                <input
                  type="text"
                  value={newModelSlug}
                  onChange={(e) => setNewModelSlug(e.target.value)}
                  placeholder="e.g., anthropic/claude-sonnet-4 or @preset/roleplay"
                  className="dc-input-dark py-2"
                />

                <input
                  type="text"
                  value={newModelLabel}
                  onChange={(e) => setNewModelLabel(e.target.value)}
                  placeholder="Optional label..."
                  className="dc-input-dark py-2"
                />

                {modelManagerError && (
                  <p className="text-xs text-dc-gold bg-dc-burgundy/50 border border-dc-crimson rounded-lg px-2.5 py-1.5">
                    {modelManagerError}
                  </p>
                )}

                <button
                  type="submit"
                  className="w-full py-2 bg-dc-burgundy hover:bg-dc-crimson text-dc-ink border border-dc-gold/35 rounded-xl text-xs font-semibold transition-colors"
                >
                  Add Custom Model
                </button>
              </form>

              {customModels.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-medium text-dc-gold/85">
                    Saved Custom Models
                  </div>
                  <div className="space-y-1.5">
                    {customModels.map((cm) => (
                      <div
                        key={cm.id ?? cm.slug}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-dc-bg border border-dc-burgundy/80"
                      >
                        <div className="min-w-0">
                          {cm.label ? (
                            <>
                              <div className="text-xs font-medium text-white truncate">
                                {cm.label}
                              </div>
                              <div className="text-[11px] font-mono text-dc-ink/60 truncate">
                                {cm.slug}
                              </div>
                            </>
                          ) : (
                            <div className="text-xs font-mono text-white truncate">{cm.slug}</div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomModel(cm)}
                          className="px-2.5 py-1 rounded-lg bg-dc-surface hover:bg-dc-crimson text-dc-gold hover:text-white border border-dc-burgundy text-[11px] font-medium shrink-0 transition-colors"
                        >
                          Delete
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 3. Model Dropdowns (Chat Style Models, Summary Model & Story Generation Model) */}
            <div className="space-y-3 pt-3 border-t border-dc-burgundy/70">
              <div className="text-xs font-semibold text-dc-gold">Chat Style Models</div>
              {CHAT_STYLE_IDS.map((styleId) => {
                const preset = MODEL_PROMPTS.STYLE_PRESETS[styleId];
                const currentSlug = styleConfigs[styleId].model;
                const matchedCustom = customModels.find((cm) => cm.slug === currentSlug) || null;
                const isActiveCharStyle = activeChar && activeStyleId === styleId;

                return (
                  <div key={styleId}>
                    <div className="flex items-center justify-between mb-1">
                      <label className="flex items-center gap-1.5 text-xs text-dc-gold">
                        <span>{preset.label} Model</span>
                        {isActiveCharStyle && (
                          <span className="text-[10px] px-1.5 py-px rounded bg-dc-crimson/50 text-dc-cream border border-dc-gold/30">
                            Active
                          </span>
                        )}
                      </label>
                      {matchedCustom && (
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomModel(matchedCustom)}
                          className="text-[11px] text-dc-gold hover:text-white font-medium"
                        >
                          Remove Custom
                        </button>
                      )}
                    </div>
                    <select
                      value={currentSlug}
                      onChange={(e) => assignModelToStyle(styleId, e.target.value)}
                      className="dc-input-dark"
                    >
                      <optgroup label="Built-in Free Models">
                        {FREE_MODELS.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </optgroup>
                      {customModels.length > 0 && (
                        <optgroup label="My Custom Models">
                          {customModels.map((cm) => (
                            <option key={cm.id ?? cm.slug} value={cm.slug}>
                              {cm.label ? `${cm.label} (${cm.slug})` : cm.slug}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>
                );
              })}

              {/* Summary Model Selector */}
              <div className="pt-2 border-t border-dc-burgundy/60">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-dc-gold">Summary Model</label>
                  {selectedCustomSummaryModel && (
                    <button
                      type="button"
                      onClick={() => handleRemoveCustomModel(selectedCustomSummaryModel)}
                      className="text-[11px] text-dc-gold hover:text-white font-medium"
                    >
                      Remove Custom
                    </button>
                  )}
                </div>
                <select
                  value={summaryModel}
                  onChange={(e) => setSummaryModel(e.target.value)}
                  className="dc-input-dark"
                >
                  <optgroup label="Built-in Free Models">
                    {FREE_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </optgroup>
                  {customModels.length > 0 && (
                    <optgroup label="My Custom Models">
                      {customModels.map((cm) => (
                        <option key={cm.id ?? cm.slug} value={cm.slug}>
                          {cm.label ? `${cm.label} (${cm.slug})` : cm.slug}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>

                <div className="mt-3">
                  <label
                    htmlFor="dc-fallback-summary-model"
                    className="block text-xs text-dc-ink/80 mb-1"
                  >
                    Fallback Summary Model (Optional)
                  </label>
                  <select
                    id="dc-fallback-summary-model"
                    value={fallbackSummaryModel}
                    onChange={(e) => setFallbackSummaryModel(e.target.value)}
                    className="dc-input-dark"
                  >
                    <option value="">None (use Summary Model only)</option>
                    <optgroup label="Built-in Free Models">
                      {FREE_MODELS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </optgroup>
                    {customModels.length > 0 && (
                      <optgroup label="My Custom Models">
                        {customModels.map((cm) => (
                          <option key={cm.id ?? cm.slug} value={cm.slug}>
                            {cm.label ? `${cm.label} (${cm.slug})` : cm.slug}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              </div>

              {/* Story Generation Model Selector */}
              <div className="pt-2 border-t border-dc-burgundy/60">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-dc-gold">Story Generation Model</label>
                  {selectedCustomStoryGenerationModel && (
                    <button
                      type="button"
                      onClick={() => handleRemoveCustomModel(selectedCustomStoryGenerationModel)}
                      className="text-[11px] text-dc-gold hover:text-white font-medium"
                    >
                      Remove Custom
                    </button>
                  )}
                </div>
                <select
                  value={storyGenerationModel}
                  onChange={(e) => setStoryGenerationModel(e.target.value)}
                  className="dc-input-dark"
                >
                  <optgroup label="Built-in Free Models">
                    {FREE_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </optgroup>
                  {customModels.length > 0 && (
                    <optgroup label="My Custom Models">
                      {customModels.map((cm) => (
                        <option key={cm.id ?? cm.slug} value={cm.slug}>
                          {cm.label ? `${cm.label} (${cm.slug})` : cm.slug}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
            </div>

            {isPersisted !== null && (
              <p className="text-[11px] text-dc-ink/55 text-center">
                {isPersisted
                  ? 'Browser persistent storage is active for your local stories.'
                  : 'Use Export / Import in the menu regularly to back up your stories.'}
              </p>
            )}

            <button
              type="button"
              onClick={() => setIsApiModalOpen(false)}
              className="dc-btn-primary w-full py-2.5 text-sm"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Step 2 Onboarding Modal: Connect OpenRouter API Key */}
      {isApiOnboardingOpen && (
        <div className="dc-modal-screen">
          <div className="dc-modal-header">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-dc-gold/80">
                Step 2 of 2
              </div>
              <h2 className="font-semibold text-base text-dc-gold">
                Connect OpenRouter API Key
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setApiOnboardingError('');
                setIsApiOnboardingOpen(false);
              }}
              className="dc-modal-close-btn"
            >
              Skip for now
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 max-w-2xl w-full mx-auto">
            <div className="dc-card p-3.5 border-dc-gold/50 rounded-xl text-xs text-dc-ink/85 leading-relaxed">
              <p className="font-semibold text-dc-gold mb-1">One last step before chatting</p>
              <p>
                Dark Chat connects directly from your browser to OpenRouter using your personal API
                key. Your key stays in local browser storage only and is never shared elsewhere.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const trimmedKey = apiOnboardingKeyDraft.trim();
                if (!trimmedKey) {
                  setApiOnboardingError(
                    'Paste your OpenRouter API key (sk-or-v1-...) or tap Skip for now.'
                  );
                  return;
                }
                setApiKey(trimmedKey);
                setError('');
                setApiOnboardingError('');
                setIsApiOnboardingOpen(false);
              }}
              className="dc-card p-4 border-dc-burgundy/80 space-y-3"
            >
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-dc-gold mb-1">
                  Already have a key?
                </div>
                <label className="block text-xs text-dc-ink/75 mb-1.5">
                  Paste your OpenRouter API key below
                </label>
                <div className="relative">
                  <input
                    type={showApiOnboardingKeyText ? 'text' : 'password'}
                    value={apiOnboardingKeyDraft}
                    onChange={(e) => {
                      setApiOnboardingKeyDraft(e.target.value);
                      if (apiOnboardingError) setApiOnboardingError('');
                    }}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="sk-or-v1-..."
                    className="dc-input-dark pl-3 pr-14"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiOnboardingKeyText((prev) => !prev)}
                    aria-label={showApiOnboardingKeyText ? 'Hide API key' : 'Show API key'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg bg-dc-surface hover:bg-dc-burgundy/45 border border-dc-burgundy text-[11px] font-medium text-dc-gold transition-colors"
                  >
                    {showApiOnboardingKeyText ? 'Hide' : 'Show'}
                  </button>
                </div>
                <p className="text-[11px] text-dc-ink/60 mt-1.5">
                  Stored locally in your browser only. Never uploaded or sent to any third-party
                  server.
                </p>
              </div>

              {apiOnboardingError && (
                <p className="text-xs text-dc-gold bg-dc-burgundy/50 border border-dc-crimson rounded-xl px-3 py-2">
                  {apiOnboardingError}
                </p>
              )}

              <div className="pt-1 flex flex-col sm:flex-row gap-2.5">
                <button
                  type="submit"
                  className="dc-btn-primary flex-1 py-3 text-sm"
                >
                  Save Key &amp; Start Chatting
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setApiOnboardingError('');
                    setIsApiOnboardingOpen(false);
                  }}
                  className="px-4 py-3 bg-dc-bg hover:bg-dc-burgundy/45 text-dc-gold border border-dc-burgundy rounded-xl text-sm font-medium transition-colors"
                >
                  Skip for now
                </button>
              </div>
            </form>

            <OpenRouterFreeKeyGuide />
          </div>
        </div>
      )}

      {/* Full-Screen Export & Import Modal */}
      {isExportImportModalOpen && (
        <div className="dc-modal-screen">
          <div className="dc-modal-header">
            <div>
              <h2 className="font-semibold text-base text-dc-gold">Export &amp; Import</h2>
              <p className="text-[11px] text-dc-ink/60">
                Back up your full setup, share character profiles, or save chat transcripts
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsExportImportModalOpen(false)}
              className="dc-modal-close-btn"
            >
              Close
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 max-w-2xl w-full mx-auto">
            {/* Tab Switcher */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-dc-surface border border-dc-burgundy/80 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setExportImportTab('export');
                  setExportImportFeedback(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors ${
                  exportImportTab === 'export'
                    ? 'bg-dc-crimson text-white border border-dc-gold/45'
                    : 'text-dc-ink/75 hover:text-dc-gold'
                }`}
              >
                Export
              </button>
              <button
                type="button"
                onClick={() => {
                  setExportImportTab('import');
                  setExportImportFeedback(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors ${
                  exportImportTab === 'import'
                    ? 'bg-dc-crimson text-white border border-dc-gold/45'
                    : 'text-dc-ink/75 hover:text-dc-gold'
                }`}
              >
                Import
              </button>
            </div>

            {/* In-Modal Status / Validation Feedback */}
            {exportImportFeedback && (
              <div
                className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
                  exportImportFeedback.kind === 'error'
                    ? 'bg-dc-burgundy/55 border-dc-crimson text-dc-ink'
                    : 'bg-dc-surface border-dc-gold/60 text-dc-gold'
                }`}
              >
                <span>{exportImportFeedback.message}</span>
                <button
                  type="button"
                  onClick={() => setExportImportFeedback(null)}
                  className="text-[11px] opacity-75 hover:opacity-100 shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Security Note */}
            <div className="px-3.5 py-2.5 rounded-xl bg-dc-surface border border-dc-gold/30 text-[11px] text-dc-ink/75 leading-relaxed">
              <strong className="text-dc-gold">Security note:</strong> For your safety,
              OpenRouter API keys are never included in exported JSON backups. Restoring on a new
              browser or device only requires re-entering your API key.
            </div>

            {exportImportTab === 'export' ? (
              <div className="space-y-4 pb-6">
                {/* 1. Full Backup */}
                <section className="dc-card p-4 border-dc-burgundy/80 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-dc-gold">
                        Full Backup (JSON)
                      </h3>
                      <p className="text-xs text-dc-ink/70 mt-1 leading-relaxed">
                        Exports everything needed to resume on another machine: all{' '}
                        {characters.length} character{characters.length === 1 ? '' : 's'}, chat
                        histories, journals, {savedStories.length} saved{' '}
                        {savedStories.length === 1 ? 'story' : 'stories'}, personas, custom world
                        presets, custom models, prompt caching &amp; style settings.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportFullBackup}
                    className="dc-btn-primary w-full py-2.5 px-4 text-xs"
                  >
                    Download Full Backup (.json)
                  </button>
                </section>

                {/* 2. Export Chosen Characters */}
                <section className="dc-card p-4 border-dc-burgundy/80 space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-dc-gold">
                      Export Chosen Characters (JSON)
                    </h3>
                    <p className="text-xs text-dc-ink/70 mt-1 leading-relaxed">
                      Pick specific characters to share or archive, either with their full chat
                      history &amp; journal or as clean character setups ready for a fresh
                      start.
                    </p>
                  </div>

                  {/* Mode Toggle */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setExportCharactersMode('characters-with-chats')}
                      className={`p-2.5 rounded-xl border text-left transition-colors ${
                        exportCharactersMode === 'characters-with-chats'
                          ? 'bg-dc-burgundy/55 border-dc-gold text-white'
                          : 'bg-dc-bg border-dc-burgundy/70 text-dc-ink/75 hover:border-dc-gold/45'
                      }`}
                    >
                      <div className="text-xs font-semibold text-dc-gold">
                        Characters + Chats &amp; Journal
                      </div>
                      <div className="text-[11px] text-dc-ink/65 mt-0.5">
                        Includes messages, Journal, saved stories, linked personas &amp; custom presets
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setExportCharactersMode('characters-setup-only')}
                      className={`p-2.5 rounded-xl border text-left transition-colors ${
                        exportCharactersMode === 'characters-setup-only'
                          ? 'bg-dc-burgundy/55 border-dc-gold text-white'
                          : 'bg-dc-bg border-dc-burgundy/70 text-dc-ink/75 hover:border-dc-gold/45'
                      }`}
                    >
                      <div className="text-xs font-semibold text-dc-gold">
                        Character Setups Only
                      </div>
                      <div className="text-[11px] text-dc-ink/65 mt-0.5">
                        Sheet, memories, greeting &amp; initial history only (no chat messages)
                      </div>
                    </button>
                  </div>

                  {/* Select All / Deselect All */}
                  <div className="flex items-center justify-between text-xs pt-1">
                    <span className="text-dc-ink/75">
                      Selected {selectedExportCharIds.length} of {characters.length}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedExportCharIds(
                            characters
                              .map((c) => c.id)
                              .filter((id): id is number => typeof id === 'number')
                          )
                        }
                        className="text-[11px] font-medium text-dc-gold hover:text-white"
                      >
                        Select All
                      </button>
                      <span className="text-dc-burgundy">•</span>
                      <button
                        type="button"
                        onClick={() => setSelectedExportCharIds([])}
                        className="text-[11px] font-medium text-dc-ink/65 hover:text-white"
                      >
                        Deselect All
                      </button>
                    </div>
                  </div>

                  {/* Checklist */}
                  <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                    {characters.map((char) => {
                      const charId = char.id;
                      if (charId === undefined) return null;
                      const isChecked = selectedExportCharIds.includes(charId);
                      const msgCount = exportCharMessageCounts[charId] ?? 0;
                      const styleLabel =
                        MODEL_PROMPTS.STYLE_PRESETS[resolveChatStyle(char.chatStyle)].label;

                      return (
                        <label
                          key={charId}
                          className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl border cursor-pointer transition-colors ${
                            isChecked
                              ? 'bg-dc-burgundy/35 border-dc-gold/60'
                              : 'bg-dc-bg border-dc-burgundy/60 hover:border-dc-gold/35'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() =>
                                setSelectedExportCharIds((prev) =>
                                  prev.includes(charId)
                                    ? prev.filter((id) => id !== charId)
                                    : [...prev, charId]
                                )
                              }
                              className="w-4 h-4 accent-dc-crimson shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-white truncate">
                                {char.name}
                              </div>
                              <div className="text-[10px] text-dc-ink/55">
                                {styleLabel} • {msgCount} message{msgCount === 1 ? '' : 's'}
                              </div>
                            </div>
                          </div>
                          {char.id === activeCharId && (
                            <span className="text-[10px] px-1.5 py-0.5 bg-dc-bg border border-dc-gold/40 text-dc-gold rounded shrink-0">
                              Active
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    disabled={selectedExportCharIds.length === 0}
                    onClick={handleExportChosenCharacters}
                    className="w-full py-2.5 px-4 bg-dc-bg hover:bg-dc-burgundy/55 disabled:opacity-45 text-dc-gold border border-dc-gold/45 rounded-xl text-xs font-semibold transition-colors"
                  >
                    Export Selected ({selectedExportCharIds.length}) as JSON
                  </button>
                </section>

                {/* 3. Export Active Chat Transcript (.txt / .md) */}
                <section className="dc-card p-4 border-dc-burgundy/80 space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-dc-gold">
                      Export Active Chat Transcript
                    </h3>
                    <p className="text-xs text-dc-ink/70 mt-1 leading-relaxed">
                      {activeChar
                        ? `Save ${activeChar.name}'s current conversation (${messages.length} message${messages.length === 1 ? '' : 's'}) with World Setting and character profiles in a readable story format.`
                        : 'Select an active character to export their story transcript.'}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={!activeChar}
                      onClick={handleExportActiveChatTxt}
                      className="py-2.5 px-3 bg-dc-bg hover:bg-dc-burgundy/45 disabled:opacity-45 text-dc-ink border border-dc-gold/40 rounded-xl text-xs font-semibold transition-colors"
                    >
                      Export .txt
                    </button>
                    <button
                      type="button"
                      disabled={!activeChar}
                      onClick={handleExportActiveChatMd}
                      className="dc-btn-secondary py-2.5 px-3 text-xs font-semibold"
                    >
                      Export .md
                    </button>
                  </div>
                </section>
              </div>
            ) : (
              <div className="space-y-4 pb-6">
                {/* 1. File Picker */}
                <section className="dc-card p-4 border-dc-burgundy/80 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-dc-gold">
                        Choose JSON File
                      </h3>
                      <p className="text-xs text-dc-ink/70 mt-0.5">
                        Supports Dark Chat full backups, character exports, and legacy v11 backups.
                      </p>
                    </div>
                    {parsedImport && (
                      <button
                        type="button"
                        onClick={() => {
                          setParsedImport(null);
                          setSelectedImportCharIndexes([]);
                          setExportImportFeedback(null);
                        }}
                        className="text-xs text-dc-ink/65 hover:text-white shrink-0"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  <input
                    ref={importFileInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleInspectImportFile}
                    className="hidden"
                  />

                  <button
                    type="button"
                    onClick={() => importFileInputRef.current?.click()}
                    className="w-full py-3 px-4 bg-dc-bg hover:bg-dc-burgundy/40 text-dc-gold border border-dashed border-dc-gold/55 rounded-xl text-xs font-semibold transition-colors"
                  >
                    {parsedImport
                      ? `Loaded: ${parsedImport.fileName} (Choose Another File)`
                      : 'Select .json File to Inspect'}
                  </button>
                </section>

                {/* 2. File Summary & Import Workflows */}
                {parsedImport && (
                  <>
                    <section className="dc-card p-4 border-dc-burgundy/80 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-dc-gold">File Summary</h3>
                        <span className="px-2 py-0.5 rounded bg-dc-burgundy border border-dc-gold/35 text-[10px] font-semibold text-dc-gold">
                          {parsedImport.isLegacy
                            ? 'Legacy v11 Backup'
                            : parsedImport.exportType === 'full-backup'
                              ? 'Full Backup'
                              : parsedImport.exportType === 'characters-with-chats'
                                ? 'Characters + Chats'
                                : 'Character Setups Only'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                        <div className="p-2 bg-dc-bg border border-dc-burgundy/60 rounded-xl">
                          <div className="text-sm font-bold text-white">
                            {parsedImport.characters.length}
                          </div>
                          <div className="text-[10px] text-dc-ink/60">Characters</div>
                        </div>
                        <div className="p-2 bg-dc-bg border border-dc-burgundy/60 rounded-xl">
                          <div className="text-sm font-bold text-white">
                            {parsedImport.messages.length}
                          </div>
                          <div className="text-[10px] text-dc-ink/60">Messages</div>
                        </div>
                        <div className="p-2 bg-dc-bg border border-dc-burgundy/60 rounded-xl">
                          <div className="text-sm font-bold text-white">
                            {parsedImport.personas.length}
                          </div>
                          <div className="text-[10px] text-dc-ink/60">Personas</div>
                        </div>
                        <div className="p-2 bg-dc-bg border border-dc-burgundy/60 rounded-xl">
                          <div className="text-sm font-bold text-white">
                            {parsedImport.customSettingPresets.length}
                          </div>
                          <div className="text-[10px] text-dc-ink/60">World Presets</div>
                        </div>
                      </div>

                      {(parsedImport.exportedAt ||
                        parsedImport.customModelsCount > 0 ||
                        parsedImport.storiesCount > 0) && (
                        <p className="text-[11px] text-dc-ink/55">
                          {[
                            parsedImport.exportedAt
                              ? `Exported: ${new Date(parsedImport.exportedAt).toLocaleString()}`
                              : null,
                            parsedImport.storiesCount > 0
                              ? `Stories: ${parsedImport.storiesCount}`
                              : null,
                            parsedImport.customModelsCount > 0
                              ? `Custom Models: ${parsedImport.customModelsCount}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' • ')}
                        </p>
                      )}
                    </section>

                    <section className="dc-card p-4 border-dc-burgundy/80 space-y-3">
                      <h3 className="text-sm font-semibold text-dc-gold">Import Action</h3>

                      <div className="space-y-2">
                        {parsedImport.exportType === 'full-backup' && (
                          <button
                            type="button"
                            onClick={() => setImportMode('full-backup')}
                            className={`w-full p-3 rounded-xl border text-left transition-colors ${
                              importMode === 'full-backup'
                                ? 'bg-dc-burgundy/55 border-dc-gold text-white'
                                : 'bg-dc-bg border-dc-burgundy/70 text-dc-ink/80 hover:border-dc-gold/45'
                            }`}
                          >
                            <div className="text-xs font-semibold text-dc-gold">
                              Import Full Backup (Replaces Current Library)
                            </div>
                            <div className="text-[11px] text-dc-ink/65 mt-0.5">
                              Restores all characters, chats, journals, personas, models,
                              world presets, and settings. Requires confirmation.
                            </div>
                          </button>
                        )}

                        {parsedImport.exportType !== 'characters-setup-only' && (
                          <button
                            type="button"
                            onClick={() => setImportMode('characters-with-chats')}
                            className={`w-full p-3 rounded-xl border text-left transition-colors ${
                              importMode === 'characters-with-chats'
                                ? 'bg-dc-burgundy/55 border-dc-gold text-white'
                                : 'bg-dc-bg border-dc-burgundy/70 text-dc-ink/80 hover:border-dc-gold/45'
                            }`}
                          >
                            <div className="text-xs font-semibold text-dc-gold">
                              Import Chosen Characters with Chats
                            </div>
                            <div className="text-[11px] text-dc-ink/65 mt-0.5">
                              Adds selected characters, their messages, journals, and saved stories
                              to your existing library without deleting current characters.
                            </div>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setImportMode('characters-setup-only')}
                          className={`w-full p-3 rounded-xl border text-left transition-colors ${
                            importMode === 'characters-setup-only'
                              ? 'bg-dc-burgundy/55 border-dc-gold text-white'
                              : 'bg-dc-bg border-dc-burgundy/70 text-dc-ink/80 hover:border-dc-gold/45'
                          }`}
                        >
                          <div className="text-xs font-semibold text-dc-gold">
                            Import Chosen Characters as Available Characters (Start Fresh)
                          </div>
                          <div className="text-[11px] text-dc-ink/65 mt-0.5">
                            Imports character sheets, memories, initial history, and opening
                            greeting only — ignoring saved chat history and stories.
                          </div>
                        </button>
                      </div>

                      {importMode !== 'full-backup' && (
                        <div className="space-y-2 pt-1 border-t border-dc-burgundy/60">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-dc-ink/75">
                              Select characters ({selectedImportCharIndexes.length} of{' '}
                              {parsedImport.characters.length})
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedImportCharIndexes(
                                    parsedImport.characters.map((_, idx) => idx)
                                  )
                                }
                                className="text-[11px] font-medium text-dc-gold hover:text-white"
                              >
                                Select All
                              </button>
                              <span className="text-dc-burgundy">•</span>
                              <button
                                type="button"
                                onClick={() => setSelectedImportCharIndexes([])}
                                className="text-[11px] font-medium text-dc-ink/65 hover:text-white"
                              >
                                Deselect All
                              </button>
                            </div>
                          </div>

                          <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                            {parsedImport.characters.map((rawChar, idx) => {
                              const isChecked = selectedImportCharIndexes.includes(idx);
                              const msgCount = parsedImport.messageCountsByCharIndex[idx] ?? 0;
                              const charName =
                                typeof rawChar?.name === 'string' && rawChar.name.trim()
                                  ? rawChar.name.trim()
                                  : `Character ${idx + 1}`;
                              const hasJournal = hasRealStoryJournal({
                                journal:
                                  typeof rawChar?.journal === 'string' ? rawChar.journal : '',
                                history:
                                  typeof rawChar?.history === 'string' ? rawChar.history : '',
                                journalLastMessageId:
                                  typeof rawChar?.journalLastMessageId === 'number'
                                    ? rawChar.journalLastMessageId
                                    : 0,
                              });

                              return (
                                <label
                                  key={idx}
                                  className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl border cursor-pointer transition-colors ${
                                    isChecked
                                      ? 'bg-dc-burgundy/35 border-dc-gold/60'
                                      : 'bg-dc-bg border-dc-burgundy/60 hover:border-dc-gold/35'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={() =>
                                        setSelectedImportCharIndexes((prev) =>
                                          prev.includes(idx)
                                            ? prev.filter((i) => i !== idx)
                                            : [...prev, idx]
                                        )
                                      }
                                      className="w-4 h-4 accent-dc-crimson shrink-0"
                                    />
                                    <div className="min-w-0">
                                      <div className="text-xs font-medium text-white truncate">
                                        {charName}
                                      </div>
                                      <div className="text-[10px] text-dc-ink/55">
                                        {importMode === 'characters-with-chats'
                                          ? `${msgCount} message${msgCount === 1 ? '' : 's'}${hasJournal ? ' • Has Journal' : ''}`
                                          : rawChar?.greeting?.trim()
                                            ? 'Starts fresh with opening greeting'
                                            : 'Starts fresh (blank chat)'}
                                      </div>
                                    </div>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={
                          isImporting ||
                          (importMode !== 'full-backup' && selectedImportCharIndexes.length === 0)
                        }
                        onClick={handleRunSelectedImport}
                        className="dc-btn-primary w-full py-2.5 px-4 text-xs"
                      >
                        {isImporting
                          ? 'Importing...'
                          : importMode === 'full-backup'
                            ? 'Restore Full Backup'
                            : importMode === 'characters-with-chats'
                              ? `Import ${selectedImportCharIndexes.length} Character${selectedImportCharIndexes.length === 1 ? '' : 's'} with Chats`
                              : `Import ${selectedImportCharIndexes.length} Character Setup${selectedImportCharIndexes.length === 1 ? '' : 's'}`}
                      </button>
                    </section>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* In-App Confirmation Modal (Replaces blocked iframe confirm/alert) */}
      {confirmDialog && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div
            className="dc-backdrop"
            onClick={() => {
              if (!isConfirmBusy) setConfirmDialog(null);
            }}
          />
          <div className="dc-card relative w-full max-w-sm border-dc-gold/45 p-5 space-y-4 z-10 shadow-2xl">
            <h3 className="font-semibold text-base text-dc-gold">{confirmDialog.title}</h3>
            <p className="text-xs text-dc-ink/85 leading-relaxed">{confirmDialog.message}</p>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isConfirmBusy}
                onClick={() => setConfirmDialog(null)}
                className="px-3.5 py-2 bg-dc-bg hover:bg-dc-burgundy/45 disabled:opacity-50 text-dc-ink/85 border border-dc-burgundy rounded-xl text-xs font-medium transition-colors"
              >
                Cancel
              </button>
              {confirmDialog.secondaryLabel && confirmDialog.onSecondary && (
                <button
                  type="button"
                  disabled={isConfirmBusy}
                  onClick={async () => {
                    const action = confirmDialog.onSecondary;
                    if (!action) return;
                    setIsConfirmBusy(true);
                    try {
                      await action();
                    } finally {
                      setIsConfirmBusy(false);
                      setConfirmDialog(null);
                    }
                  }}
                  className="dc-btn-secondary px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  {confirmDialog.secondaryLabel}
                </button>
              )}
              <button
                type="button"
                disabled={isConfirmBusy}
                onClick={async () => {
                  const action = confirmDialog.onConfirm;
                  setIsConfirmBusy(true);
                  try {
                    await action();
                  } finally {
                    setIsConfirmBusy(false);
                    setConfirmDialog(null);
                  }
                }}
                className="dc-btn-primary px-4 py-2 text-xs disabled:opacity-50"
              >
                {isConfirmBusy ? 'Working...' : confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Library Modal (Local-First Saved Stories & Incremental Generation) */}
      {isLibraryModalOpen && (() => {
        const selectedStory =
          selectedLibraryStoryId !== null
            ? savedStories.find((s) => s.id === selectedLibraryStoryId) || null
            : null;
        const effectiveLibraryChatId =
          selectedLibraryChatId !== null &&
          characters.some((c) => c.id === selectedLibraryChatId)
            ? selectedLibraryChatId
            : (activeChar?.id ?? characters[0]?.id ?? null);
        const selectedLibraryChar =
          effectiveLibraryChatId !== null
            ? characters.find((c) => c.id === effectiveLibraryChatId) || null
            : null;
        const isSelectedLibraryChatActive =
          selectedLibraryChar?.id !== undefined &&
          selectedLibraryChar.id === activeChar?.id;
        const selectedLibraryChatStory =
          selectedLibraryChar?.id !== undefined
            ? savedStories.find((s) => s.chatId === selectedLibraryChar.id) || null
            : null;
        const selectedLibraryStats =
          selectedLibraryChar?.id !== undefined
            ? libraryChatStats[selectedLibraryChar.id]
            : undefined;
        const selectedTranscriptCount = selectedLibraryStats
          ? selectedLibraryStats.count
          : isSelectedLibraryChatActive
            ? messages.filter((m) => !m.isHistory).length
            : 0;
        const newMessagesForSelected = selectedLibraryChatStory
          ? Math.max(0, selectedTranscriptCount - selectedLibraryChatStory.lastMessageCount)
          : selectedTranscriptCount;
        const selectedStoryCharacter = selectedStory
          ? characters.find((c) => c.id === selectedStory.chatId) || null
          : null;
        const isDraftDirty = selectedStory
          ? libraryTitleDraft !== selectedStory.title ||
            libraryTextDraft !== selectedStory.storyText
          : false;
        const formatStoryDate = (ts: number) =>
          new Date(ts).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          });
        const pickerChats = [...characters].sort((a, b) => {
          const aUpdated =
            (a.id !== undefined ? libraryChatStats[a.id]?.lastUpdatedAt : null) ??
            a.createdAt ??
            0;
          const bUpdated =
            (b.id !== undefined ? libraryChatStats[b.id]?.lastUpdatedAt : null) ??
            b.createdAt ??
            0;
          return bUpdated - aUpdated;
        });

        return (
          <div className="dc-modal-screen">
            <div className="dc-modal-header gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {selectedStory && (
                  <button
                    type="button"
                    disabled={isGeneratingStory}
                    onClick={() => {
                      setSelectedLibraryStoryId(null);
                      setLibraryError('');
                      setLibraryStatus('');
                    }}
                    className="dc-btn-ghost px-2.5 py-1.5 text-xs shrink-0"
                  >
                    ← Back
                  </button>
                )}
                <h2 className="font-semibold text-base text-dc-gold truncate">
                  {selectedStory ? 'Story Editor' : 'Library'}
                </h2>
                {selectedStory?.isEdited && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded border border-dc-gold/55 bg-dc-gold/15 text-dc-gold uppercase tracking-wide font-semibold shrink-0">
                    Edited
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsLibraryChatPickerOpen(false);
                  setIsLibraryModalOpen(false);
                }}
                className="dc-modal-close-btn"
              >
                Done
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 max-w-3xl w-full mx-auto space-y-4">
              {libraryError && (
                <div className="px-3.5 py-2.5 rounded-xl border border-dc-crimson bg-dc-crimson/20 text-xs text-dc-ink flex items-center justify-between gap-2">
                  <span className="leading-relaxed">{libraryError}</span>
                  <button
                    type="button"
                    onClick={() => setLibraryError('')}
                    className="text-dc-gold hover:text-white shrink-0 font-semibold"
                  >
                    ✕
                  </button>
                </div>
              )}

              {libraryStatus && !libraryError && (
                <div className="px-3.5 py-2.5 rounded-xl border border-dc-gold/40 bg-dc-surface text-xs text-dc-gold flex items-center justify-between gap-2">
                  <span className="leading-relaxed">{libraryStatus}</span>
                  <button
                    type="button"
                    onClick={() => setLibraryStatus('')}
                    className="text-dc-ink/70 hover:text-dc-gold shrink-0"
                  >
                    ✕
                  </button>
                </div>
              )}

              {!selectedStory ? (
                <>
                  {/* Selected Chat Generation Card */}
                  <section className="dc-card p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-dc-gold truncate">
                            {selectedLibraryChar
                              ? isSelectedLibraryChatActive
                                ? `Active Chat: ${selectedLibraryChar.name}`
                                : `Selected Chat: ${selectedLibraryChar.name}`
                              : 'Active Chat'}
                          </h3>
                          {selectedLibraryChar && !isSelectedLibraryChatActive && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded border border-dc-burgundy bg-dc-bg text-dc-ink/80 shrink-0">
                              Different from open chat
                            </span>
                          )}
                          {selectedLibraryChatStory?.isEdited && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded border border-dc-gold/55 bg-dc-gold/15 text-dc-gold uppercase tracking-wide font-semibold shrink-0">
                              Edited
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-dc-ink/75 mt-1 leading-relaxed">
                          {!selectedLibraryChar
                            ? 'Select a character chat to generate or continue a story.'
                            : !selectedLibraryChatStory
                              ? `${selectedTranscriptCount} transcript message${selectedTranscriptCount === 1 ? '' : 's'}. No saved story yet.`
                              : selectedLibraryChatStory.isEdited
                                ? selectedLibraryChatStory.storyText.length >
                                  STORY_EDITED_SUMMARIZE_THRESHOLD
                                  ? `${selectedTranscriptCount} transcript message${selectedTranscriptCount === 1 ? '' : 's'}. Edited story exceeds ${STORY_EDITED_SUMMARIZE_THRESHOLD.toLocaleString()} chars — will summarize with ${getModelDisplayName(summaryModel, customModels)} before continuing.`
                                  : `${selectedTranscriptCount} transcript message${selectedTranscriptCount === 1 ? '' : 's'}. Edited story saved locally — continue/refresh will preserve your edits and refresh the rolling summary.`
                                : newMessagesForSelected > 0
                                  ? `${selectedTranscriptCount} transcript message${selectedTranscriptCount === 1 ? '' : 's'} (${newMessagesForSelected} new) ready to continue "${selectedLibraryChatStory.title}".`
                                  : `${selectedTranscriptCount} transcript message${selectedTranscriptCount === 1 ? '' : 's'}. Up to date with "${selectedLibraryChatStory.title}".`}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={characters.length === 0 || isGeneratingStory}
                        onClick={openLibraryChatPicker}
                        className="dc-modal-close-btn disabled:opacity-45"
                      >
                        Choose Chat
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        disabled={!selectedLibraryChar || isGeneratingStory}
                        onClick={() =>
                          selectedLibraryChar && generateOrContinueStory(selectedLibraryChar)
                        }
                        className="dc-btn-primary px-4 py-2 text-xs"
                      >
                        {isGeneratingStory
                          ? libraryGeneratingLabel || 'Generating...'
                          : !selectedLibraryChatStory
                            ? 'Generate Story'
                            : selectedLibraryChatStory.isEdited
                              ? 'Continue / Refresh Story'
                              : newMessagesForSelected > 0
                                ? `Continue Story (+${newMessagesForSelected})`
                                : 'Continue Story'}
                      </button>

                      {selectedLibraryChatStory && (
                        <>
                          <button
                            type="button"
                            disabled={isGeneratingStory}
                            onClick={() => openLibraryStory(selectedLibraryChatStory)}
                            className="dc-btn-secondary px-3.5 py-2 text-xs"
                          >
                            Open Story
                          </button>
                          <button
                            type="button"
                            disabled={!selectedLibraryChar || isGeneratingStory}
                            onClick={() => {
                              if (!selectedLibraryChar) return;
                              setConfirmDialog({
                                title: 'Regenerate Story',
                                message: `Rewrite "${selectedLibraryChatStory.title}" from the full transcript? Any manual edits will be replaced.`,
                                confirmLabel: 'Regenerate',
                                onConfirm: () =>
                                  generateOrContinueStory(selectedLibraryChar, {
                                    forceRegenerate: true,
                                  }),
                              });
                            }}
                            className="dc-btn-ghost px-3.5 py-2 text-xs"
                          >
                            Regenerate
                          </button>
                        </>
                      )}
                    </div>

                    <p className="text-[11px] text-dc-ink/55">
                      Story model:{' '}
                      <span className="text-dc-gold/85">
                        {getModelDisplayName(storyGenerationModel, customModels)}
                      </span>
                      {' · '}
                      Summary model:{' '}
                      <span className="text-dc-gold/85">
                        {getModelDisplayName(summaryModel, customModels)}
                      </span>
                    </p>
                  </section>

                  {/* Chat Picker Modal (Overlays Library without mutating open chat) */}
                  {isLibraryChatPickerOpen && (
                    <div
                      role="dialog"
                      aria-modal="true"
                      aria-label="Choose Chat"
                      className="fixed inset-0 z-[60] flex items-center justify-center p-4"
                    >
                      <div
                        className="dc-backdrop"
                        onClick={() => setIsLibraryChatPickerOpen(false)}
                      />
                      <div className="relative z-10 w-full max-w-md max-h-[80vh] flex flex-col bg-dc-surface border border-dc-gold/45 rounded-2xl shadow-2xl overflow-hidden">
                        <div className="px-4 py-3 border-b border-dc-burgundy/80 flex items-center justify-between gap-2 shrink-0">
                          <h3 className="text-sm font-semibold text-dc-gold">Choose Chat</h3>
                          <button
                            type="button"
                            onClick={() => setIsLibraryChatPickerOpen(false)}
                            className="dc-modal-close-btn"
                          >
                            Close
                          </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-3 space-y-2">
                          {pickerChats.length === 0 ? (
                            <p className="text-xs text-dc-ink/65 text-center py-6">
                              No chats available yet.
                            </p>
                          ) : (
                            pickerChats.map((char) => {
                              if (char.id === undefined) return null;
                              const chatId = char.id;
                              const stats = libraryChatStats[chatId];
                              const msgCount =
                                stats?.count ??
                                (chatId === activeChar?.id
                                  ? messages.filter((m) => !m.isHistory).length
                                  : 0);
                              const lastUpdated = stats?.lastUpdatedAt ?? char.createdAt ?? null;
                              const isActive = chatId === activeChar?.id;
                              const isSelected = chatId === selectedLibraryChar?.id;
                              const existingStory =
                                savedStories.find((s) => s.chatId === chatId) || null;

                              return (
                                <button
                                  key={chatId}
                                  type="button"
                                  onClick={() => handleSelectLibraryChat(chatId)}
                                  className={`w-full text-left p-3 rounded-xl border transition-colors space-y-1 ${
                                    isSelected
                                      ? 'bg-dc-burgundy/40 border-dc-gold'
                                      : 'bg-dc-bg border-dc-burgundy/75 hover:border-dc-gold/55 hover:bg-dc-burgundy/25'
                                  }`}
                                >
                                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                    <span className="text-sm font-semibold text-dc-gold truncate">
                                      {char.name}
                                    </span>
                                    {isActive && (
                                      <span className="dc-status-active">Active</span>
                                    )}
                                    {existingStory && (
                                      <span className="dc-status-fresh">Saved Story</span>
                                    )}
                                    {existingStory?.isEdited && (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded border border-dc-gold/55 bg-dc-gold/15 text-dc-gold uppercase tracking-wide font-semibold shrink-0">
                                        Edited
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-dc-ink/70 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                    <span>
                                      {msgCount} msg{msgCount === 1 ? '' : 's'}
                                    </span>
                                    {lastUpdated && (
                                      <>
                                        <span className="text-dc-ink/40">·</span>
                                        <span>Updated {formatStoryDate(lastUpdated)}</span>
                                      </>
                                    )}
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>

                        <div className="px-4 py-2.5 border-t border-dc-burgundy/80 flex justify-end shrink-0">
                          <button
                            type="button"
                            onClick={() => setIsLibraryChatPickerOpen(false)}
                            className="dc-btn-ghost px-3.5 py-1.5 text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Saved Stories List */}
                  <section className="space-y-2.5 pb-6">
                    <div className="flex items-center justify-between px-0.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-dc-gold/85">
                        Saved Stories ({savedStories.length})
                      </h3>
                    </div>

                    {savedStories.length === 0 ? (
                      <div className="dc-card p-6 text-center space-y-2">
                        <p className="text-sm font-medium text-dc-ink/85">
                          Your Library is empty
                        </p>
                        <p className="text-xs text-dc-ink/60 leading-relaxed">
                          Generate a story from your active chat above. Stories stay stored locally
                          in your browser where you can edit, continue, and export them anytime.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {savedStories.map((story) => (
                          <div
                            key={story.id ?? `${story.chatId}-${story.updatedAt}`}
                            className="dc-card p-4 hover:border-dc-gold/55 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <button
                              type="button"
                              onClick={() => openLibraryStory(story)}
                              className="text-left flex-1 min-w-0 space-y-1"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-sm font-semibold text-dc-gold truncate">
                                  {story.title}
                                </span>
                                {story.isEdited && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded border border-dc-gold/55 bg-dc-gold/15 text-dc-gold uppercase tracking-wide font-semibold shrink-0">
                                    Edited
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-dc-ink/70 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span>{story.characterName}</span>
                                <span className="text-dc-ink/40">·</span>
                                <span>{formatStoryDate(story.updatedAt)}</span>
                                <span className="text-dc-ink/40">·</span>
                                <span>{story.storyText.length.toLocaleString()} chars</span>
                                <span className="text-dc-ink/40">·</span>
                                <span>
                                  {story.lastMessageCount} msg{story.lastMessageCount === 1 ? '' : 's'}
                                </span>
                              </div>
                            </button>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleExportLibraryStoryTxt(story)}
                                className="dc-btn-secondary px-3 py-1.5 text-xs"
                              >
                                Export .txt
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteLibraryStory(story)}
                                className="dc-btn-ghost px-3 py-1.5 text-xs hover:text-red-300"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </>
              ) : (
                /* In-App Story Reader / Auto-Resizing Editor */
                <div className="space-y-4 pb-8">
                  <div className="dc-card p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-dc-ink/70">
                      <span>
                        <strong className="text-dc-gold">{selectedStory.characterName}</strong>
                        {' · '}
                        Updated {formatStoryDate(selectedStory.updatedAt)}
                        {' · '}
                        {libraryTextDraft.length.toLocaleString()} chars
                      </span>
                      <span>
                        Synced through {selectedStory.lastMessageCount} message
                        {selectedStory.lastMessageCount === 1 ? '' : 's'}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="library-story-title"
                        className="block text-[11px] font-semibold uppercase tracking-wide text-dc-gold/80"
                      >
                        Title
                      </label>
                      <input
                        id="library-story-title"
                        type="text"
                        value={libraryTitleDraft}
                        onChange={(e) => setLibraryTitleDraft(e.target.value)}
                        className="dc-input-dark font-semibold text-dc-gold"
                        placeholder="Story title"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={!isDraftDirty || isGeneratingStory}
                        onClick={handleSaveLibraryStory}
                        className="dc-btn-primary px-4 py-2 text-xs"
                      >
                        {isDraftDirty ? 'Save' : 'Saved'}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handleExportLibraryStoryTxt({
                            ...selectedStory,
                            title: libraryTitleDraft,
                            storyText: libraryTextDraft,
                          })
                        }
                        className="dc-btn-secondary px-3.5 py-2 text-xs"
                      >
                        Export .txt
                      </button>

                      {selectedStoryCharacter && (
                        <>
                          <button
                            type="button"
                            disabled={isGeneratingStory || isDraftDirty}
                            onClick={() => generateOrContinueStory(selectedStoryCharacter)}
                            className="dc-btn-secondary px-3.5 py-2 text-xs"
                            title={
                              isDraftDirty
                                ? 'Save your edits before continuing the story'
                                : undefined
                            }
                          >
                            {isGeneratingStory
                              ? libraryGeneratingLabel || 'Generating...'
                              : selectedStory.isEdited
                                ? 'Continue / Refresh'
                                : 'Continue Story'}
                          </button>

                          <button
                            type="button"
                            disabled={isGeneratingStory}
                            onClick={() =>
                              setConfirmDialog({
                                title: 'Regenerate Story',
                                message: `Rewrite "${selectedStory.title}" from the full transcript? Any manual edits will be replaced.`,
                                confirmLabel: 'Regenerate',
                                onConfirm: () =>
                                  generateOrContinueStory(selectedStoryCharacter, {
                                    forceRegenerate: true,
                                  }),
                              })
                            }
                            className="dc-btn-ghost px-3.5 py-2 text-xs"
                          >
                            Regenerate
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        disabled={isGeneratingStory}
                        onClick={() => handleDeleteLibraryStory(selectedStory)}
                        className="dc-btn-ghost px-3.5 py-2 text-xs ml-auto hover:text-red-300"
                      >
                        Delete
                      </button>
                    </div>
                  </div>

                  <div className="dc-card p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="library-story-body"
                        className="text-[11px] font-semibold uppercase tracking-wide text-dc-gold/80"
                      >
                        Story
                      </label>
                      {isDraftDirty && (
                        <span className="text-[11px] text-dc-gold">Unsaved changes</span>
                      )}
                    </div>
                    <AutoResizeTextarea
                      id="library-story-body"
                      value={libraryTextDraft}
                      onChange={(e) => setLibraryTextDraft(e.target.value)}
                      rows={12}
                      className="dc-input-dark dc-textarea-autoresize font-serif text-base sm:text-[15.5px] leading-[1.72] text-dc-ink"
                      placeholder="Write or edit your story here..."
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Non-Blocking Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-14 sm:top-16 left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-1.5rem)] max-w-md pointer-events-none"
        >
          <div className="dc-toast pointer-events-auto">
            <span className="leading-relaxed">{toastMessage}</span>
            <button
              type="button"
              onClick={dismissToast}
              className="text-[11px] text-dc-ink/75 hover:text-dc-gold shrink-0 transition-colors"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </div>
  );
}