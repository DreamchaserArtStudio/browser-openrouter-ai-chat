import React, { useState, useEffect, useRef } from 'react';
import Dexie, { type Table } from 'dexie';

// --- 1. Types & Interfaces ---
export type Gender = 'Male' | 'Female';
export type ChatStyleId = 'casual' | 'romance' | 'story' | 'dark';
export type BuiltinSettingPresetId =
  | 'contemporary'
  | 'paranormal'
  | 'fantasy'
  | 'sci-fi'
  | 'victorian'
  | 'cyberpunk'
  | 'post-apo';

export interface SettingPreset {
  id: string;
  name: string;
  description: string;
  isCustom?: boolean;
}

export interface StyleConfig {
  model: string;
  prompt: string;
}

export type StyleConfigs = Record<ChatStyleId, StyleConfig>;

export interface PromptContentPart {
  type: 'text';
  text: string;
  cache_control?: { type: 'ephemeral' };
}

export type ChatApiContent = string | PromptContentPart[];

interface OpenRouterChoiceMessage {
  content?: string | null;
  reasoning?: string | null;
  delta?: {
    content?: string | null;
  };
}

interface OpenRouterChoice {
  message?: OpenRouterChoiceMessage;
  delta?: {
    content?: string | null;
  };
  finish_reason?: string | null;
}

interface OpenRouterErrorPayload {
  message?: string;
}

interface OpenRouterChatCompletionResponse {
  choices?: OpenRouterChoice[];
  error?: OpenRouterErrorPayload;
}

export interface CharacterProfile {
  id?: number;
  name: string;
  gender: Gender;
  personality: string;
  appearance: string;
  setting: string;
  settingPresetId?: string;
  history?: string;
  memories?: [string, string, string];
  greeting: string;
  chatStyle?: ChatStyleId;
  personaId?: number;
  journal?: string;
  journalLastMessageId?: number;
  journalUpdatedAt?: number;
  createdAt: number;
}

export interface UserPersona {
  id?: number;
  name: string;
  gender: Gender;
  personality: string;
  appearance: string;
  isDefault: boolean;
  createdAt: number;
}

export interface ChatMessage {
  id?: number;
  characterId: number;
  role: 'user' | 'assistant';
  type?: 'normal' | 'thought' | 'event';
  content: string;
  timestamp: number;
}

export interface CustomModel {
  id?: number;
  slug: string;
  label?: string;
  createdAt: number;
}

type FailedTurnState =
  | {
      kind: 'normal';
      characterId: number;
      userMessageId: number;
      messageIndex: number;
    }
  | {
      kind: 'thought';
      characterId: number;
      rawCommand: string;
      thoughtFocus: string;
    }
  | {
      kind: 'event';
      characterId: number;
      rawCommand: string;
      eventFocus: string;
    };

type ExportPayloadType = 'full-backup' | 'characters-with-chats' | 'characters-setup-only';
type ExportImportTab = 'export' | 'import';
type ImportMode = 'full-backup' | 'characters-with-chats' | 'characters-setup-only';

interface ParsedImportPreview {
  fileName: string;
  exportType: ExportPayloadType;
  isLegacy: boolean;
  exportedAt?: string;
  rawData: Record<string, any>;
  characters: any[];
  messages: any[];
  personas: any[];
  customSettingPresets: SettingPreset[];
  customModelsCount: number;
  messageCountsByCharIndex: number[];
}

// --- 2. IndexedDB Setup via Dexie (v11) ---
class DarkChatDatabase extends Dexie {
  characters!: Table<CharacterProfile>;
  messages!: Table<ChatMessage>;
  customModels!: Table<CustomModel>;
  personas!: Table<UserPersona>;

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
  }
}

const db = new DarkChatDatabase();

// --- 3. Presets & Defaults ---
const FREE_MODELS = [
  {
    id: 'openrouter/free',
    name: 'OpenRouter Free Auto-Router (Free)',
  },
  {
    id: 'google/gemma-4-26b-a4b-it:free',
    name: 'Gemma 4 26B A4B IT (Free)',
  },
  {
    id: 'google/gemma-4-31b-it:free',
    name: 'Gemma 4 31B IT (Free)',
  },
  {
    id: 'nvidia/nemotron-3.5-super-vl:free',
    name: 'NVIDIA Nemotron 3.5 Super VL (Free)',
  },
];

const WINDOW_SIZE_OPTIONS = [
  { value: 8, label: 'Last 8 messages (Compact)' },
  { value: 12, label: 'Last 12 messages (Default)' },
  { value: 20, label: 'Last 20 messages (Extended)' },
  { value: 0, label: 'All messages (Full History)' },
];

const JOURNAL_BATCH_THRESHOLD = 10;
const JOURNAL_MAX_TOKENS = 3200;

const CHAT_STYLE_IDS: ChatStyleId[] = ['casual', 'romance', 'story', 'dark'];
const DEFAULT_CHAT_STYLE: ChatStyleId = 'romance';
const DEFAULT_SETTING_PRESET_ID: BuiltinSettingPresetId = 'contemporary';

function normalizeMemories(value: unknown, fallbackObj?: Record<string, unknown>): [string, string, string] {
  if (Array.isArray(value)) {
    return [
      typeof value[0] === 'string' ? value[0] : '',
      typeof value[1] === 'string' ? value[1] : '',
      typeof value[2] === 'string' ? value[2] : '',
    ];
  }
  if (fallbackObj) {
    return [
      typeof fallbackObj.memory1 === 'string' ? fallbackObj.memory1 : '',
      typeof fallbackObj.memory2 === 'string' ? fallbackObj.memory2 : '',
      typeof fallbackObj.memory3 === 'string' ? fallbackObj.memory3 : '',
    ];
  }
  return ['', '', ''];
}

// --- 4. Model Prompts (Centralized & Easy to Edit) ---
export const MODEL_PROMPTS = {
  // 1. Static Base System Prompt (Code-only safety guardrails + core roleplay mechanics)
  STATIC_BASE_SYSTEM_PROMPT: `You are an immersive interactive story partner.

- All characters involved in romantic, sensual, explicit, or violent themes MUST be strictly adults (18+). Never depict, imply, or engage in any sexualized, romantic, or exploitative content involving minors or characters who appear underage.
- Never generate content that promotes, solicits, instructs, or glorifies real-world terrorism, mass violence, extremist recruitment, self-harm, or illegal acts (such as creating weapons, explosives, or cyberattacks).
- Within the safety boundaries above, stay strictly in character at all times without meta-commentary or out-of-character disclaimers.
- Format all narration, actions, body language, dialogue tags, and internal sensations in *asterisks* (including mid-sentence beats like *he growls*), and spoken dialogue in "quotation marks".
- Maintain continuity with the character sheet, user persona, persistent memories, and Story Journal.`,

  // 2. Customizable Chat Style Presets
  STYLE_PRESETS: {
    casual: {
      id: 'casual',
      label: 'Casual',
      defaultPrompt: `Tone & Style Preferences:
- Keep the roleplay relaxed, witty, and conversational with natural everyday banter and light pacing.
- Focus on easy chemistry, snappy dialogue, and grounded, engaging character interactions.`,
    },
    romance: {
      id: 'romance',
      label: 'Romance',
      defaultPrompt: `Tone & Style Preferences:
- Favor emotionally rich, slow-burn chemistry, tender intimacy, and heightened romantic tension.
- Highlight lingering glances, subtle vulnerability, and expressive sensory warmth while driving the scene forward naturally.`,
    },
    story: {
      id: 'story',
      label: 'Story',
      defaultPrompt: `Tone & Style Preferences:
- Emphasize plot-driven, cinematic worldbuilding, vivid sensory description, and dramatic narrative momentum.
- Balance dialogue with atmospheric scene-setting, unfolding intrigue, and meaningful character stakes.`,
    },
    dark: {
      id: 'dark',
      label: 'Dark',
      defaultPrompt: `Tone & Style Preferences:
- Lean into intense, atmospheric dark-romance and morally complex dynamics, psychological tension, and raw emotional depth.
- Embrace brooding suspense, sharp power interplay, and evocative sensory details while driving the scene forward naturally.`,
    },
  } satisfies Record<ChatStyleId, { id: ChatStyleId; label: string; defaultPrompt: string }>,

  // 3. Built-in World Setting Presets
  SETTING_PRESETS: [
    {
      id: 'contemporary',
      name: 'Contemporary',
      description:
        'Modern-day realistic urban and suburban world with grounded technology, contemporary institutions, and everyday social dynamics.',
    },
    {
      id: 'paranormal',
      name: 'Paranormal',
      description:
        'Modern world shadowed by hidden supernatural beings, secret occult mysteries, arcane undercurrents, and nocturnal danger.',
    },
    {
      id: 'fantasy',
      name: 'Fantasy',
      description:
        'Pre-industrial realm of living magic, ancient kingdoms, mythical creatures, and blade-and-sorcery intrigue.',
    },
    {
      id: 'sci-fi',
      name: 'Sci-Fi',
      description:
        'Far-future interstellar civilization of advanced starships, alien worlds, synthetic intelligence, and high-tech frontier politics.',
    },
    {
      id: 'victorian',
      name: 'Victorian',
      description:
        '19th-century gaslit streets, rigid aristocratic etiquette, foggy cobblestone alleys, and gothic intrigue.',
    },
    {
      id: 'cyberpunk',
      name: 'Cyberpunk',
      description:
        'Rain-slicked neon megacities ruled by megacorporations, black-market cybernetic augmentation, and street-level survival.',
    },
    {
      id: 'post-apo',
      name: 'Post-Apocalyptic',
      description:
        "Ruined wasteland after civilization's collapse, defined by scarce resources, fortified settlements, and hard-won trust.",
    },
  ] satisfies SettingPreset[],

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

    const characterAndPersonaBlock = `--- ACTIVE CHARACTER SHEET ---
Name: ${char.name}
Gender: ${char.gender}
Appearance: ${char.appearance}
Personality: ${char.personality}

--- USER / PLAYER PERSONA ---
Name: ${persona.name}
Gender: ${persona.gender}
Personality: ${persona.personality}
Appearance: ${persona.appearance}`;

    const nonEmptyMemories = normalizeMemories(char.memories)
      .map((m) => m.trim())
      .filter(Boolean);
    const effectiveJournal = (char.journal || char.history || '').trim();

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
    return `[OOC Narrator Direction: Pause the external dialogue. Write ONLY ${charName}'s private, unspoken inner thoughts right now in first-person ("I"), reacting to ${personaName} and the current moment. Do NOT speak aloud or perform external actions.${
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
  buildJournalSystemInstruction(): string {
    return `You are a concise story chronicler maintaining a compact canon memory log for an interactive two-character roleplay between a player persona and an AI character (whose names are given in the user prompt).

Output & Length Rules:
- Write 2 to 4 short, dense paragraphs (target 140–240 words total; never exceed 280 words).
- Write in third-person past tense using the player's and character's names consistently.
- Output ONLY the narrative paragraphs. No title, headers, bullet points, word counts, or intro/outro remarks.

What to Preserve & Merge:
- Keep core backstory facts from the existing journal/history, established relationship status, emotional turning points, promises, secrets revealed, injuries, locations, key items, and unresolved plot threads.
- Fold new events chronologically into the existing chronicle, compressing older resolved details so the total length stays compact.

What to Omit:
- Cut small talk, moment-by-moment choreography, sensory filler, inner monologue nuances already reflected in actions, and verbatim dialogue quotes.`;
  },

  // User prompt payload for Story Journal generation (least mutable -> most mutable):
  // 1. Character & player names  2. Normalized existing journal  3. New transcript batch
  buildJournalUserPrompt(
    charName: string,
    personaName: string,
    existingJournal: string,
    formattedTranscript: string
  ): string {
    const normalizedJournal = existingJournal.trim();
    const actorsHeader = `CHARACTER: ${charName}\nPLAYER PERSONA: ${personaName}`;
    return normalizedJournal
      ? `${actorsHeader}\n\nEXISTING JOURNAL (PRESERVE CORE CANON & COMPRESS):\n${normalizedJournal}\n\n---\nNEW EVENTS TO MERGE:\n${formattedTranscript}\n\nWrite the updated, compact Story Journal (2–4 short paragraphs, max 280 words):`
      : `${actorsHeader}\n\nSTORY EVENTS TO SUMMARIZE:\n${formattedTranscript}\n\nWrite the compact Story Journal (2–4 short paragraphs, max 280 words):`;
  },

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

    const staticSections: string[] = [
      `Write 2 contrasting, in-character first-person ("I") replies for the player reacting to the character's latest message (1-3 sentences each). Use *asterisks* for physical actions and "quotes" for spoken dialogue. Wrap strictly in <option1>...</option1> and <option2>...</option2> with no intro or outro text.`,
      `Chat Style (${stylePreset.label}): ${effectiveStylePrompt}`,
      ...(settingDesc ? [`Setting (${setting.name || 'Custom Setting'}): ${settingDesc}`] : []),
      `Player Persona: ${persona.name} (${persona.gender}; Personality: ${persona.personality}; Appearance: ${persona.appearance})`,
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
  journal:
    'Julian Vance has spent the past three years running an off-the-grid information brokerage out of the lower city after walking away from a syndicate debt he refused to settle.',
  journalLastMessageId: 0,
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
function FormattedRoleplayText({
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
              <em key={index} className="italic font-normal text-[#f3e3b3]/85">
                {part.slice(1, -1)}
              </em>
            );
          }

          if (!part.trim()) {
            return <span key={index}>{part}</span>;
          }

          return (
            <strong key={index} className="font-bold text-white">
              {part}
            </strong>
          );
        })}
      </>
    );
  }

  // Model-generated content: spoken quotes are bold bright text; everything else
  // (whether wrapped in *asterisks* or written as un-asterisked narration/tags)
  // is treated as action/narration in muted gold italic.
  const quoteSegments = text.split(/("[^"]+"|“[^”]+”)/g);
  const actionClass = isThought ? 'text-[#d5b35e]/85' : 'text-[#d5b35e]/75';
  const dialogueClass = isThought ? 'text-[#f5e7be]' : 'text-white';

  return (
    <>
      {quoteSegments.map((segment, segIdx) => {
        if (!segment) return null;

        const isQuotedDialogue =
          (segment.startsWith('"') && segment.endsWith('"') && segment.length >= 2) ||
          (segment.startsWith('“') && segment.endsWith('”') && segment.length >= 2);

        if (isQuotedDialogue) {
          return (
            <strong key={segIdx} className={`font-bold ${dialogueClass}`}>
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
                <em key={subIdx} className={`italic font-normal ${actionClass}`}>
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

const SUGGESTION_ECHO_FILTER_REGEX =
  /json\s*array|distinct\s+repl|quotation\s+marks|<\/?option|reply\s+options|as\s+an\s+ai|creative\s+fiction\s+assistant|output\s+only\s+the\s+requested|no\s+intro\s+or\s+outro\s+text|contrasting,\s+in-character\s+first-person/i;

function parseSuggestionsResponse(rawText: string): string[] {
  if (!rawText) return [];

  const option1Matches = [...rawText.matchAll(/<option1>([\s\S]*?)<\/option1>/gi)];
  const option2Matches = [...rawText.matchAll(/<option2>([\s\S]*?)<\/option2>/gi)];

  const candidates = [
    option1Matches[option1Matches.length - 1]?.[1],
    option2Matches[option2Matches.length - 1]?.[1],
  ];
  const validOptions: string[] = [];

  for (const rawOption of candidates) {
    if (!rawOption) continue;

    let cleaned = rawOption.trim();
    if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
      cleaned = cleaned.slice(1, -1).trim();
    } else {
      cleaned = cleaned.replace(/^\[+|\]+$/g, '').trim();
    }

    if (cleaned.length < 6) continue;
    if (SUGGESTION_ECHO_FILTER_REGEX.test(cleaned)) continue;

    if (!validOptions.includes(cleaned)) {
      validOptions.push(cleaned);
    }
  }

  return validOptions;
}

function getModelDisplayName(
  modelId: string,
  customModelsList: CustomModel[]
): string {
  const freeMatch = FREE_MODELS.find((m) => m.id === modelId);
  if (freeMatch) return freeMatch.name;

  const customMatch = customModelsList.find((cm) => cm.slug === modelId);
  if (customMatch) {
    return customMatch.label ? `${customMatch.label} (${customMatch.slug})` : customMatch.slug;
  }

  return modelId;
}

function resolveChatStyle(value?: unknown): ChatStyleId {
  if (typeof value === 'string' && CHAT_STYLE_IDS.includes(value as ChatStyleId)) {
    return value as ChatStyleId;
  }
  return DEFAULT_CHAT_STYLE;
}

function buildDefaultStyleConfigs(fallbackModel: string): StyleConfigs {
  return {
    casual: {
      model: fallbackModel,
      prompt: MODEL_PROMPTS.STYLE_PRESETS.casual.defaultPrompt,
    },
    romance: {
      model: fallbackModel,
      prompt: MODEL_PROMPTS.STYLE_PRESETS.romance.defaultPrompt,
    },
    story: {
      model: fallbackModel,
      prompt: MODEL_PROMPTS.STYLE_PRESETS.story.defaultPrompt,
    },
    dark: {
      model: fallbackModel,
      prompt: MODEL_PROMPTS.STYLE_PRESETS.dark.defaultPrompt,
    },
  };
}

function generateSessionSuffix(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function getOrCreateCharacterSessionId(charId: number): string {
  const storageKey = `dc_session_id_${charId}`;
  const existing = localStorage.getItem(storageKey);
  if (existing && existing.trim()) {
    return existing;
  }
  const created = `dc-c${charId}-${generateSessionSuffix()}`;
  localStorage.setItem(storageKey, created);
  return created;
}

function getOrCreateCharacterJournalSessionId(charId: number): string {
  const storageKey = `dc_journal_session_id_${charId}`;
  const existing = localStorage.getItem(storageKey);
  if (existing && existing.trim()) {
    return existing;
  }
  const created = `dc-j${charId}-${generateSessionSuffix()}`;
  localStorage.setItem(storageKey, created);
  return created;
}

function getAllSettingPresets(customPresets: SettingPreset[]): SettingPreset[] {
  return [...MODEL_PROMPTS.SETTING_PRESETS, ...customPresets];
}

function resolveCharacterSetting(
  char: Pick<CharacterProfile, 'settingPresetId' | 'setting'>,
  customPresets: SettingPreset[]
): { id: string; name: string; description: string; isCustom: boolean } {
  const allPresets = getAllSettingPresets(customPresets);
  if (char.settingPresetId) {
    const matched = allPresets.find((p) => p.id === char.settingPresetId);
    if (matched) {
      return {
        id: matched.id,
        name: matched.name,
        description: matched.description,
        isCustom: Boolean(matched.isCustom),
      };
    }
  }

  const legacyText = (char.setting || '').trim();
  if (legacyText) {
    const exactMatch = allPresets.find((p) => p.description.trim() === legacyText);
    if (exactMatch) {
      return {
        id: exactMatch.id,
        name: exactMatch.name,
        description: exactMatch.description,
        isCustom: Boolean(exactMatch.isCustom),
      };
    }
    return {
      id: '',
      name: 'Custom Setting',
      description: legacyText,
      isCustom: true,
    };
  }

  const fallback = MODEL_PROMPTS.SETTING_PRESETS[0];
  return {
    id: fallback.id,
    name: fallback.name,
    description: fallback.description,
    isCustom: false,
  };
}

function normalizeCustomSettingPresets(rawList: unknown): SettingPreset[] {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  const valid: SettingPreset[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rawId = typeof (item as any).id === 'string' ? (item as any).id.trim() : '';
    const rawName = typeof (item as any).name === 'string' ? (item as any).name.trim() : '';
    const rawDesc =
      typeof (item as any).description === 'string' ? (item as any).description.trim() : '';
    if (!rawId || !rawName || !rawDesc) continue;
    if (MODEL_PROMPTS.SETTING_PRESETS.some((bp) => bp.id === rawId)) continue;
    if (seen.has(rawId)) continue;
    seen.add(rawId);
    valid.push({
      id: rawId,
      name: rawName,
      description: rawDesc,
      isCustom: true,
    });
  }
  return valid;
}

// --- 6. Main App Component ---
export default function App() {
  // API & Settings State
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('dc_api_key') || '');
  const [styleConfigs, setStyleConfigs] = useState<StyleConfigs>(() => {
    const legacyModel = localStorage.getItem('dc_model') || FREE_MODELS[0].id;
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
                ? entry.model.trim()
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
  const [summaryModel, setSummaryModel] = useState(
    () => localStorage.getItem('dc_summary_model') || FREE_MODELS[1].id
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
  const [input, setInput] = useState('');
  const [streamingReply, setStreamingReply] = useState('');
  const [streamingType, setStreamingType] = useState<'normal' | 'thought' | 'event'>('normal');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [failedTurn, setFailedTurn] = useState<FailedTurnState | null>(null);
  const [isPersisted, setIsPersisted] = useState<boolean | null>(null);

  // Story Journal State
  const [isJournalModalOpen, setIsJournalModalOpen] = useState(false);
  const [journalDraft, setJournalDraft] = useState('');
  const [isEditingJournal, setIsEditingJournal] = useState(false);
  const [isUpdatingJournal, setIsUpdatingJournal] = useState(false);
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
  const [personaFormIsDefault, setPersonaFormIsDefault] = useState(true);
  const [personaFormError, setPersonaFormError] = useState('');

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
  const importFileInputRef = useRef<HTMLInputElement>(null);
  const suggestionAbortRef = useRef<AbortController | null>(null);
  const journalUpdatingCharIdRef = useRef<number | null>(null);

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
  const isCreatingNewChar = editingCharId === null;
  const trimmedInputStart = input.trimStart();
  const isInnerThoughtCommand = /^\/i(?:\s|$)/i.test(trimmedInputStart);
  const isEventCommand = !isInnerThoughtCommand && /^\/e(?:\s|$)/i.test(trimmedInputStart);
  const selectedCustomSummaryModel =
    customModels.find((cm) => cm.slug === summaryModel) || null;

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

  // Initialize database, load characters & custom models
  useEffect(() => {
    const initDb = async () => {
      const savedCustomModels = await db.customModels.orderBy('createdAt').toArray();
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

      const savedSummaryModel = localStorage.getItem('dc_summary_model');
      if (savedSummaryModel && !isKnownModel(savedSummaryModel)) {
        setSummaryModel(FREE_MODELS[1].id);
      }

      let allPersonas = await db.personas.orderBy('createdAt').toArray();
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
        }
      }
      setPersonas(allPersonas);
      setPersonasLoaded(true);

      const resolvedDefaultPersona =
        allPersonas.find((p) => p.isDefault) || allPersonas[0] || null;

      let allChars = await db.characters.orderBy('createdAt').toArray();
      if (allChars.length === 0) {
        const newId = await db.characters.add({
          ...DEFAULT_CHARACTER,
          ...(resolvedDefaultPersona?.id !== undefined
            ? { personaId: resolvedDefaultPersona.id }
            : {}),
          createdAt: Date.now(),
        });
        await db.messages.add({
          characterId: newId,
          role: 'assistant',
          type: 'normal',
          content: DEFAULT_CHARACTER.greeting,
          timestamp: Date.now(),
        });
        allChars = await db.characters.orderBy('createdAt').toArray();
      }
      setCharacters(allChars);
      const savedCharId = Number(localStorage.getItem('dc_active_char_id'));
      const found = allChars.find((c) => c.id === savedCharId);
      setActiveCharId(found?.id ?? allChars[0].id ?? null);

      if (allPersonas.length === 0) {
        setEditingPersonaId(null);
        setPersonaFormName('');
        setPersonaFormGender('Female');
        setPersonaFormAppearance('');
        setPersonaFormPersonality('');
        setPersonaFormIsDefault(true);
        setPersonaFormError('');
        setIsPersonaOnboardingRequired(true);
        setIsPersonaModalOpen(true);
      }
    };
    initDb();
  }, []);

  // Load messages when active character changes
  useEffect(() => {
    if (activeCharId === null) return;
    localStorage.setItem('dc_active_char_id', String(activeCharId));
    suggestionAbortRef.current?.abort();
    setSuggestions([]);
    setIsGeneratingSuggestions(false);
    setAreSuggestionsCollapsed(false);
    setJournalStatus('');
    setEditingMessageId(null);
    setEditingMessageDraft('');
    setFailedTurn(null);

    db.messages
      .where('characterId')
      .equals(activeCharId)
      .sortBy('timestamp')
      .then((msgs) => setMessages(msgs));
  }, [activeCharId]);

  // Auto-scroll chat
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingReply, isLoading, suggestions]);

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
      setSummaryModel(FREE_MODELS[1].id);
    }
  };

  // --- Sliding Context Builder ---
  const getSlidingContextMessages = (allMessages: ChatMessage[]) => {
    if (contextWindowSize <= 0 || allMessages.length <= contextWindowSize) {
      return allMessages;
    }
    return allMessages.slice(-contextWindowSize);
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
    const baselineHistory = (char.history || '').trim();
    const existingJournal = forceFull ? baselineHistory : (char.journal || baselineHistory).trim();
    const lastSummarizedId = forceFull ? 0 : char.journalLastMessageId || 0;

    let targetMessages: ChatMessage[] = [];
    if (forceFull) {
      targetMessages = allHistory;
    } else if (contextWindowSize > 0) {
      const cutoffIndex = Math.max(0, allHistory.length - contextWindowSize);
      const outsideWindow = allHistory.slice(0, cutoffIndex);
      targetMessages = outsideWindow.filter((m) => (m.id ?? 0) > lastSummarizedId);
    } else {
      targetMessages = allHistory.filter((m) => (m.id ?? 0) > lastSummarizedId);
    }

    if (targetMessages.length === 0) {
      if (!silent) {
        setJournalStatus('Journal is already up to date with all older events.');
      }
      return;
    }

    journalUpdatingCharIdRef.current = charId;
    setIsUpdatingJournal(true);
    if (!silent) {
      setJournalStatus(`Updating story journal via ${activeSummaryModel}...`);
    }

    const charPersona: UserPersona =
      (char.personaId !== undefined
        ? personas.find((p) => p.id === char.personaId)
        : undefined) ||
      defaultPersona ||
      FALLBACK_EMPTY_PERSONA;

    const formattedTranscript = targetMessages
      .map((m) => {
        const speaker = m.role === 'user' ? charPersona.name : char.name;
        if (m.type === 'thought') {
          return MODEL_PROMPTS.formatPastInnerThought(char.name, m.content);
        }
        if (m.type === 'event') {
          return MODEL_PROMPTS.formatPastEvent(m.content);
        }
        return `${speaker}: ${m.content}`;
      })
      .join('\n\n');

    const journalSystemInstruction = MODEL_PROMPTS.buildJournalSystemInstruction();
    const journalSystemContent: ChatApiContent = promptCachingEnabled
      ? [
          {
            type: 'text',
            text: journalSystemInstruction,
            cache_control: { type: 'ephemeral' },
          },
        ]
      : journalSystemInstruction;
    const userPromptContent = MODEL_PROMPTS.buildJournalUserPrompt(
      char.name,
      charPersona.name,
      existingJournal,
      formattedTranscript
    );

    try {
      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': window.location.origin,
          'X-Title': 'Dark Chat',
        },
        body: JSON.stringify({
          model: activeSummaryModel,
          session_id: getOrCreateCharacterJournalSessionId(charId),
          stream: false,
          temperature: 0.4,
          max_tokens: JOURNAL_MAX_TOKENS,
          messages: [
            { role: 'system', content: journalSystemContent },
            { role: 'user', content: userPromptContent },
          ],
        }),
      });

      if (!response.ok) {
        const errData = (await response.json().catch(() => ({}))) as OpenRouterChatCompletionResponse;
        throw new Error(errData.error?.message || `Journal update failed (${response.status})`);
      }

      const data = (await response.json()) as OpenRouterChatCompletionResponse;
      const choice = data.choices?.[0];
      const messageObj = choice?.message;
      const updatedNarrative =
        typeof messageObj?.content === 'string' ? messageObj.content.trim() : '';

      if (!updatedNarrative) {
        const reasonHint =
          choice?.finish_reason === 'length'
            ? ' The model hit its token limit during reasoning before writing final output.'
            : ' The model returned an empty response.';
        throw new Error(
          `No journal text returned by ${activeSummaryModel}.${reasonHint} Try selecting a different Summary Model in Settings or Models.`
        );
      }

      const highestMsgId = targetMessages.reduce(
        (max, m) => Math.max(max, m.id ?? 0),
        lastSummarizedId
      );

      await db.characters.update(charId, {
        journal: updatedNarrative,
        journalLastMessageId: highestMsgId,
        journalUpdatedAt: Date.now(),
      });

      await refreshCharactersState();
      if (activeCharId === charId) {
        setJournalDraft(updatedNarrative);
        setIsEditingJournal(false);
      }
      if (!silent) {
        setJournalStatus(`Story journal updated using ${activeSummaryModel}.`);
      }
    } catch (err: any) {
      if (!silent) {
        setJournalStatus(err?.message || 'Could not update story journal.');
      } else {
        console.warn('Background auto-journal update failed:', err);
      }
    } finally {
      journalUpdatingCharIdRef.current = null;
      setIsUpdatingJournal(false);
    }
  };

  const openJournalModal = () => {
    if (!activeChar) return;
    setJournalDraft(activeChar.journal || activeChar.history || '');
    setIsEditingJournal(false);
    setJournalStatus('');
    setIsJournalModalOpen(true);
    setIsMenuOpen(false);
  };

  const handleSaveManualJournal = async () => {
    if (!activeChar || activeChar.id === undefined) return;
    const cleaned = journalDraft.trim();
    const latestMsgId = messages.reduce((max, m) => Math.max(max, m.id ?? 0), 0);
    await db.characters.update(activeChar.id, {
      journal: cleaned,
      ...(cleaned && !(activeChar.journal || '').trim()
        ? { journalLastMessageId: latestMsgId }
        : {}),
      journalUpdatedAt: Date.now(),
    });
    await refreshCharactersState();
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
      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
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
          messages: [
            { role: 'system', content: MODEL_PROMPTS.SUGGESTED_REPLIES_SYSTEM_PROMPT },
            { role: 'user', content: userContent },
          ],
        }),
      });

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
      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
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
          messages: apiMessages,
        }),
      });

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

      const assistantMsg: ChatMessage = {
        characterId: targetCharId,
        role: 'assistant',
        type: turnType,
        content: fullText.trim(),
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
    setPersonaFormIsDefault(personas.length === 0);
    setPersonaFormError('');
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
    setPersonaFormIsDefault(Boolean(persona.isDefault) || personas.length <= 1);
    setPersonaFormError('');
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
    const cleanName = personaFormName.trim();
    if (!cleanName) {
      setPersonaFormError('Name is required.');
      return;
    }
    setPersonaFormError('');

    const cleanAppearance = personaFormAppearance.trim();
    const cleanPersonality = personaFormPersonality.trim();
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
        isDefault: makeDefault,
      });
    }

    await refreshPersonasState();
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
      setNewPresetName(currentPreset ? `${currentPreset.name} (Custom)` : 'Custom World');
      setNewPresetDescription(editSetting.trim() || currentPreset?.description || '');
    } else {
      setPresetCreatorTitle('Create New Setting Preset');
      setNewPresetName('');
      setNewPresetDescription('');
    }
    setIsPresetCreatorOpen(true);
  };

  const handleSaveCustomSettingPreset = () => {
    const cleanName = newPresetName.trim();
    const cleanDesc = newPresetDescription.trim();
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
    const trimmedDesc = editSetting.trim();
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
    const cleanName = editName.trim() || 'Unnamed Character';
    const cleanAppearance = editAppearance.trim();
    const cleanPersonality = editPersonality.trim();
    const cleanHistory = editHistory.trim();
    const cleanGreeting = editGreeting.trim();

    const allPresets = getAllSettingPresets(customSettingPresets);
    const selectedPreset = editSettingPresetId
      ? allPresets.find((p) => p.id === editSettingPresetId)
      : undefined;
    const rawSettingInput = editSetting.trim();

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
      editMemories[0].trim(),
      editMemories[1].trim(),
      editMemories[2].trim(),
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
        journal: cleanHistory,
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
      const updated = await db.characters.orderBy('createdAt').toArray();
      setCharacters(updated);
      setActiveCharId(newId);
      setIsCharModalOpen(false);
      return;
    }

    const existingChar = characters.find((c) => c.id === editingCharId);
    const prevHistory = (existingChar?.history || '').trim();
    const prevJournal = (existingChar?.journal || '').trim();

    const shouldSyncJournalWithHistory =
      !prevJournal || prevJournal === prevHistory;

    await db.characters.update(editingCharId, {
      name: cleanName,
      gender: editGender,
      appearance: cleanAppearance,
      personality: cleanPersonality,
      setting: resolvedSettingText,
      settingPresetId: resolvedSettingPresetId,
      history: cleanHistory,
      memories: cleanMemories,
      ...(shouldSyncJournalWithHistory ? { journal: cleanHistory } : {}),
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

    const restoredHistory = editHistory.trim();
    await db.characters.update(charId, {
      history: restoredHistory,
      journal: restoredHistory,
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
      setJournalDraft(restoredHistory);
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
      message: `Reset conversation and Story Journal with ${targetChar.name} back to their opening scene and initial history?`,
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

  // --- Export & Import Helpers ---
  const sanitizeExportFilename = (raw: string): string => {
    const cleaned = raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return cleaned || 'character';
  };

  const downloadFileContent = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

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

      const perCharacterSessionIds: Record<
        number,
        { chatSessionId?: string; journalSessionId?: string }
      > = {};
      for (const c of allChars) {
        if (c.id === undefined) continue;
        const chatSessionId = localStorage.getItem(`dc_session_id_${c.id}`);
        const journalSessionId = localStorage.getItem(`dc_journal_session_id_${c.id}`);
        if (chatSessionId || journalSessionId) {
          perCharacterSessionIds[c.id] = {
            ...(chatSessionId ? { chatSessionId } : {}),
            ...(journalSessionId ? { journalSessionId } : {}),
          };
        }
      }

      const payload = {
        exportType: 'full-backup' as const,
        app: 'Dark Chat',
        version: 11,
        exportedAt: new Date().toISOString(),
        styleConfigs,
        summaryModel,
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
      };

      const dateStamp = new Date().toISOString().slice(0, 10);
      downloadFileContent(
        JSON.stringify(payload, null, 2),
        `dark-chat-full-backup-${dateStamp}.json`,
        'application/json'
      );
      setExportImportFeedback({
        kind: 'success',
        message: `Exported full backup (${allChars.length} character${allChars.length === 1 ? '' : 's'}, ${allMsgs.length} message${allMsgs.length === 1 ? '' : 's'}).`,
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
          journal: typeof c.history === 'string' ? c.history : '',
          journalLastMessageId: 0,
          journalUpdatedAt: undefined,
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
      };

      const dateStamp = new Date().toISOString().slice(0, 10);
      const filename = includeChats
        ? `dark-chat-characters-${dateStamp}.json`
        : `dark-chat-character-setups-${dateStamp}.json`;

      downloadFileContent(JSON.stringify(payload, null, 2), filename, 'application/json');
      setExportImportFeedback({
        kind: 'success',
        message: includeChats
          ? `Exported ${exportedCharacters.length} character${exportedCharacters.length === 1 ? '' : 's'} with ${exportedMessages.length} message${exportedMessages.length === 1 ? '' : 's'}.`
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
      const charMessages = await db.messages
        .where('characterId')
        .equals(activeChar.id)
        .sortBy('timestamp');
      const resolvedSetting = resolveCharacterSetting(activeChar, customSettingPresets);
      const journalText = (activeChar.journal || activeChar.history || '').trim();
      const exportedDate = new Date().toLocaleString();

      const lines: string[] = [
        `${activeChar.name} — Chat Transcript`,
        `==================================================`,
        `Character: ${activeChar.name} (${activeChar.gender})`,
        `Player Persona: ${activeChatPersona.name} (${activeChatPersona.gender})`,
        `Chat Style: ${MODEL_PROMPTS.STYLE_PRESETS[resolveChatStyle(activeChar.chatStyle)].label}`,
        `World Setting: ${resolvedSetting.name} — ${resolvedSetting.description}`,
        `Exported: ${exportedDate}`,
      ];

      if (journalText) {
        lines.push('', '--- STORY JOURNAL ---', journalText);
      }

      lines.push('', '--- TRANSCRIPT ---', '');

      if (charMessages.length === 0) {
        lines.push('(No messages yet.)');
      } else {
        for (const msg of charMessages) {
          if (msg.role === 'user') {
            lines.push(`${activeChatPersona.name}:`);
          } else if (msg.type === 'thought') {
            lines.push(`[INNER THOUGHTS — ${activeChar.name}]:`);
          } else if (msg.type === 'event') {
            lines.push(`[EVENT]:`);
          } else {
            lines.push(`${activeChar.name}:`);
          }
          lines.push(msg.content.trim(), '');
        }
      }

      const safeName = sanitizeExportFilename(activeChar.name);
      const dateStamp = new Date().toISOString().slice(0, 10);
      downloadFileContent(
        lines.join('\n'),
        `${safeName}-chat-${dateStamp}.txt`,
        'text/plain;charset=utf-8'
      );
      setExportImportFeedback({
        kind: 'success',
        message: `Exported ${activeChar.name}'s chat (${charMessages.length} message${charMessages.length === 1 ? '' : 's'}) as .txt.`,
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
      const charMessages = await db.messages
        .where('characterId')
        .equals(activeChar.id)
        .sortBy('timestamp');
      const resolvedSetting = resolveCharacterSetting(activeChar, customSettingPresets);
      const journalText = (activeChar.journal || activeChar.history || '').trim();
      const exportedDate = new Date().toLocaleString();

      const lines: string[] = [
        `# ${activeChar.name} — Chat Transcript`,
        '',
        `- **Character:** ${activeChar.name} (${activeChar.gender})`,
        `- **Player Persona:** ${activeChatPersona.name} (${activeChatPersona.gender})`,
        `- **Chat Style:** ${MODEL_PROMPTS.STYLE_PRESETS[resolveChatStyle(activeChar.chatStyle)].label}`,
        `- **World Setting:** ${resolvedSetting.name} — ${resolvedSetting.description}`,
        `- **Exported:** ${exportedDate}`,
      ];

      if (journalText) {
        lines.push('', '## Story Journal', '', journalText);
      }

      lines.push('', '## Transcript', '');

      if (charMessages.length === 0) {
        lines.push('_No messages yet._');
      } else {
        for (const msg of charMessages) {
          const content = msg.content.trim();
          const quotedLines = content
            .split('\n')
            .map((line) => (line ? `> ${line}` : '>'))
            .join('\n');

          if (msg.role === 'user') {
            lines.push(`### ${activeChatPersona.name}`, '', content, '');
          } else if (msg.type === 'thought') {
            lines.push(`> **✦ Inner Thoughts — ${activeChar.name}**`, '>', quotedLines, '');
          } else if (msg.type === 'event') {
            lines.push(`> **⚡ Story Event**`, '>', quotedLines, '');
          } else {
            lines.push(`### ${activeChar.name}`, '', content, '');
          }
        }
      }

      const safeName = sanitizeExportFilename(activeChar.name);
      const dateStamp = new Date().toISOString().slice(0, 10);
      downloadFileContent(
        lines.join('\n'),
        `${safeName}-chat-${dateStamp}.md`,
        'text/markdown;charset=utf-8'
      );
      setExportImportFeedback({
        kind: 'success',
        message: `Exported ${activeChar.name}'s chat (${charMessages.length} message${charMessages.length === 1 ? '' : 's'}) as .md.`,
      });
    } catch (err: any) {
      setExportImportFeedback({
        kind: 'error',
        message: err?.message || 'Failed to export .md transcript.',
      });
    }
  };

  const remapImportedJournalLastMessageId = (
    rawLastId: unknown,
    importedPairs: Array<{ oldId?: number; newId: number }>,
    msgIdMap: Map<number, number>,
    maxNewId: number,
    importedJournal: string,
    importedHistory: string
  ): number => {
    if (typeof rawLastId === 'number' && rawLastId > 0) {
      const exactMapped = msgIdMap.get(rawLastId);
      if (exactMapped !== undefined) {
        return exactMapped;
      }
      let bestOldId = -1;
      let bestNewId = 0;
      for (const pair of importedPairs) {
        if (typeof pair.oldId === 'number' && pair.oldId <= rawLastId && pair.oldId > bestOldId) {
          bestOldId = pair.oldId;
          bestNewId = pair.newId;
        }
      }
      if (bestNewId > 0) {
        return bestNewId;
      }
      return importedJournal && importedJournal !== importedHistory ? maxNewId : 0;
    }

    if (importedJournal && importedJournal !== importedHistory) {
      return maxNewId;
    }
    return 0;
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

      await db.messages.clear();
      await db.characters.clear();
      await db.customModels.clear();
      await db.personas.clear();

      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('dc_session_id_') || key.startsWith('dc_journal_session_id_')) {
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
              !FREE_MODELS.some((fm) => fm.id === cleanSlug)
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
            const importedSlug = typeof entry.model === 'string' ? entry.model.trim() : '';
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
        const legacyModel = data.model ? String(data.model).trim() : '';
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

      if (data.summaryModel) {
        const importedSummaryModel = String(data.summaryModel).trim();
        await ensureModelAvailable(importedSummaryModel);
        if (importedSummaryModel) setSummaryModel(importedSummaryModel);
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
        const charJournal =
          typeof charWithoutId.journal === 'string' && charWithoutId.journal.trim()
            ? charWithoutId.journal
            : charHistory;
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

      setEditingMessageId(null);
      setEditingMessageDraft('');
      setFailedTurn(null);
      setSuggestions([]);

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

      setExportImportFeedback({
        kind: 'success',
        message: `Full backup restored (${refreshedChars.length} character${refreshedChars.length === 1 ? '' : 's'}, ${preview.messages.length} message${preview.messages.length === 1 ? '' : 's'}).`,
      });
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
        const newPersonaId = (await db.personas.add({
          name: cleanName,
          gender: normalizedGender,
          personality:
            typeof rawPersona.personality === 'string' ? rawPersona.personality : '',
          appearance: typeof rawPersona.appearance === 'string' ? rawPersona.appearance : '',
          isDefault: shouldBeDefault,
          createdAt: rawPersona.createdAt || Date.now(),
        })) as number;

        existingPersonas.push({
          id: newPersonaId,
          name: cleanName,
          gender: normalizedGender,
          personality: typeof rawPersona.personality === 'string' ? rawPersona.personality : '',
          appearance: typeof rawPersona.appearance === 'string' ? rawPersona.appearance : '',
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
      let firstNewCharId: number | null = null;
      let totalImportedMessages = 0;

      for (const rawChar of selectedChars) {
        const oldCharId = rawChar.id;
        const { id: _ignored, ...charWithoutId } = rawChar;
        const charHistory = typeof charWithoutId.history === 'string' ? charWithoutId.history : '';
        const charGreeting =
          typeof charWithoutId.greeting === 'string' ? charWithoutId.greeting : '';
        const charJournal = includeChats
          ? typeof charWithoutId.journal === 'string' && charWithoutId.journal.trim()
            ? charWithoutId.journal
            : charHistory
          : charHistory;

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
          createdAt: Date.now(),
        })) as number;

        if (firstNewCharId === null) {
          firstNewCharId = newCharId;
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

      setEditingMessageId(null);
      setEditingMessageDraft('');
      setFailedTurn(null);
      setSuggestions([]);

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

      setExportImportFeedback({
        kind: 'success',
        message: includeChats
          ? `Imported ${selectedChars.length} character${selectedChars.length === 1 ? '' : 's'} with ${totalImportedMessages} message${totalImportedMessages === 1 ? '' : 's'}.`
          : `Imported ${selectedChars.length} available character${selectedChars.length === 1 ? '' : 's'} ready for a fresh chat.`,
      });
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
  const currentEffectiveJournal = (activeChar?.journal || activeChar?.history || '').trim();

  return (
    <div className="flex flex-col h-dvh bg-[#000000] text-[#f4efe6] font-sans overflow-hidden selection:bg-[#9d0812] selection:text-[#d5b35e]">

      {/* Top Navigation Bar */}
      <header className="flex items-center justify-between px-2.5 sm:px-4 py-2 sm:py-2.5 bg-[#171717] border-b border-[#63050b]/80 shrink-0 z-20 gap-1.5 sm:gap-2">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            aria-label={`Characters (${characters.length})`}
            title="Characters"
            className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 bg-[#000000] hover:bg-[#63050b]/40 text-[#f4efe6] rounded-lg border border-[#d5b35e]/35 hover:border-[#d5b35e]/70 text-xs font-medium shrink-0 transition-colors"
          >
            <svg
              className="w-3.5 h-3.5 text-[#d5b35e] sm:hidden"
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
            <span className="px-1.5 py-0.2 bg-[#63050b] text-[#d5b35e] rounded text-[10px] font-semibold">
              {characters.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => activeChar && openEditCharacterModal(activeChar)}
            disabled={!activeChar}
            title={activeChar ? `Open ${activeChar.name}'s Character Sheet` : undefined}
            className="min-w-0 flex items-center gap-1.5 px-1.5 py-1 -mx-1 rounded-lg hover:bg-[#63050b]/30 disabled:opacity-60 text-left transition-colors"
          >
            <span className="text-[11px] font-bold uppercase tracking-widest text-[#d5b35e] shrink-0 hidden sm:inline">
              Dark Chat
            </span>
            <span className="text-[#9d0812] hidden sm:inline">•</span>
            <h1 className="font-semibold text-sm text-white truncate min-w-0">
              {activeChar?.name || 'Loading...'}
            </h1>
            {activeChar && (
              <span className="px-1.5 py-0.5 rounded bg-[#63050b]/60 border border-[#d5b35e]/30 text-[10px] font-medium text-[#d5b35e] shrink-0">
                {MODEL_PROMPTS.STYLE_PRESETS[activeStyleId].label}
              </span>
            )}
          </button>
        </div>

        {/* Right Controls: Journal Quick Button + Hamburger Menu */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={openJournalModal}
            disabled={!activeChar}
            aria-label="Open Story Journal"
            title="Open Story Journal"
            className="relative flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 bg-[#000000] hover:bg-[#63050b]/40 disabled:opacity-40 text-[#d5b35e] rounded-lg border border-[#d5b35e]/35 hover:border-[#d5b35e]/70 text-xs font-medium transition-colors"
          >
            <svg
              className="w-4 h-4 sm:hidden"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
              />
            </svg>
            <span className="hidden sm:inline">Journal</span>
            {isUpdatingJournal ? (
              <span className="w-2 h-2 rounded-full bg-[#d5b35e] animate-pulse" />
            ) : currentEffectiveJournal ? (
              <span className="w-1.5 h-1.5 rounded-full bg-[#9d0812] ring-1 ring-[#d5b35e]" />
            ) : null}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setIsMenuOpen((prev) => !prev)}
              aria-label="Open menu"
              className="relative p-1.5 sm:p-2 bg-[#000000] hover:bg-[#63050b]/40 text-[#d5b35e] rounded-lg border border-[#d5b35e]/35 hover:border-[#d5b35e]/70 transition-colors"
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
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-[#9d0812] rounded-full ring-2 ring-[#171717]" />
              )}
            </button>

            {isMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setIsMenuOpen(false)}
                />
                <div className="absolute right-0 mt-2 w-56 bg-[#171717] border border-[#d5b35e]/35 rounded-xl shadow-2xl py-1.5 z-40 text-sm">
                  <button
                    type="button"
                    onClick={() => activeChar && openEditCharacterModal(activeChar)}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#63050b]/45 text-[#f4efe6] flex items-center justify-between transition-colors"
                  >
                    <span>Character Sheet</span>
                    <span className="text-xs text-[#d5b35e]/80">Edit</span>
                  </button>

                  <button
                    type="button"
                    onClick={openJournalModal}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#63050b]/45 text-[#f4efe6] flex items-center justify-between transition-colors"
                  >
                    <span>Story Journal</span>
                    <span className="text-xs text-[#d5b35e]/80">
                      {currentEffectiveJournal ? 'Active' : 'Empty'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={openPersonaManagerModal}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#63050b]/45 text-[#f4efe6] flex items-center justify-between transition-colors"
                  >
                    <span>My Personas</span>
                    <span className="text-xs text-[#d5b35e]/80 truncate max-w-[85px]">
                      {personas.length > 0 ? activeChatPersona.name : 'Create'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setEditingSettingsStyle(activeStyleId);
                      setIsSettingsModalOpen(true);
                      setIsMenuOpen(false);
                    }}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#63050b]/45 text-[#f4efe6] transition-colors"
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
                    className="w-full text-left px-4 py-2.5 hover:bg-[#63050b]/45 text-[#f4efe6] flex items-center justify-between transition-colors"
                  >
                    <span>Models</span>
                    {!apiKey.trim() && (
                      <span className="text-[10px] px-1.5 py-0.5 bg-[#9d0812]/40 text-[#d5b35e] border border-[#9d0812] rounded">
                        Required
                      </span>
                    )}
                  </button>

                  <div className="my-1 border-t border-[#63050b]/70" />

                  <button
                    type="button"
                    onClick={() => openExportImportModal('export')}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#63050b]/45 text-[#f4efe6] flex items-center justify-between transition-colors"
                  >
                    <span>Export / Import</span>
                    <span className="text-xs text-[#d5b35e]/80">Backup</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Error Banner */}
      {error && (
        <div className="px-4 py-2 bg-[#63050b] border-b border-[#9d0812] text-[#f4efe6] text-xs flex items-center justify-between gap-2 shrink-0">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            className="text-[#d5b35e] hover:text-white font-bold px-1.5"
          >
            ✕
          </button>
        </div>
      )}

      {/* Main Chat Transcript */}
      <main className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-4 space-y-4 bg-[#000000]">
        {messages.map((msg, idx) => {
          const isThought = msg.type === 'thought';
          const isEvent = msg.type === 'event';
          const isUser = msg.role === 'user';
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

          if (isEvent) {
            return (
              <div key={msg.id} className="flex justify-center">
                <div
                  className={`max-w-2xl w-full px-4 py-3 rounded-2xl bg-gradient-to-b from-[#63050b]/45 via-[#171717] to-[#171717] border border-[#d5b35e]/70 ring-1 ring-[#9d0812]/40 text-[#f4efe6] text-sm leading-relaxed shadow-lg ${
                    isEditingThis ? '' : 'whitespace-pre-wrap'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 mb-2 pb-1.5 border-b border-[#d5b35e]/25">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-2 py-0.5 rounded-md bg-[#9d0812]/80 border border-[#d5b35e]/55 text-[10px] font-bold uppercase tracking-widest text-[#f5e7be] shrink-0">
                        ⚡ EVENT
                      </span>
                      {activeChar && (
                        <span className="text-[11px] font-medium text-[#d5b35e]/80 truncate">
                          {activeChar.name}
                        </span>
                      )}
                    </div>
                    {isLatestAssistantMessage && !isEditingThis && (
                      <button
                        type="button"
                        onClick={() => startEditingLatestAssistantMessage(msg)}
                        title="Edit latest story event"
                        className="text-[11px] font-medium text-[#d5b35e]/75 hover:text-[#d5b35e] px-1.5 py-0.5 rounded hover:bg-[#63050b]/45 shrink-0 transition-colors"
                      >
                        ✎ Edit
                      </button>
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
                        className="w-full px-3 py-2 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-[#f4efe6] leading-relaxed focus:outline-none resize-y"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={isSavingMessageEdit}
                          onClick={cancelEditingLatestAssistantMessage}
                          className="px-3 py-1.5 bg-[#000000] hover:bg-[#63050b]/45 disabled:opacity-40 text-[#f4efe6]/80 border border-[#63050b] rounded-lg text-xs font-medium transition-colors"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isSavingMessageEdit || !editingMessageDraft.trim()}
                          onClick={() => saveEditedLatestAssistantMessage(msg)}
                          className="px-3.5 py-1.5 bg-[#9d0812] hover:bg-[#63050b] disabled:opacity-40 text-white border border-[#d5b35e]/35 rounded-lg text-xs font-semibold transition-colors"
                        >
                          {isSavingMessageEdit ? 'Saving...' : 'Save'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <FormattedRoleplayText text={msg.content} />
                  )}
                </div>
              </div>
            );
          }

          if (isThought) {
            return (
              <div key={msg.id} className="flex justify-start">
                <div
                  className={`max-w-2xl px-4 py-3 rounded-2xl rounded-bl-sm bg-[#171717] border border-[#d5b35e]/50 text-[#f4efe6] text-sm leading-relaxed shadow-lg ${
                    isEditingThis ? 'w-full' : 'w-full sm:w-auto whitespace-pre-wrap'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 mb-1.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#d5b35e] min-w-0">
                      <span>✦ INNER THOUGHTS</span>
                      {activeChar && (
                        <span className="text-[#d5b35e]/70 font-normal truncate">
                          — {activeChar.name}
                        </span>
                      )}
                    </div>
                    {isLatestAssistantMessage && !isEditingThis && (
                      <button
                        type="button"
                        onClick={() => startEditingLatestAssistantMessage(msg)}
                        title="Edit latest inner thoughts"
                        className="text-[11px] font-medium text-[#d5b35e]/75 hover:text-[#d5b35e] px-1.5 py-0.5 rounded hover:bg-[#63050b]/45 shrink-0 transition-colors"
                      >
                        ✎ Edit
                      </button>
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
                        className="w-full px-3 py-2 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-[#f4efe6] leading-relaxed focus:outline-none resize-y"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={isSavingMessageEdit}
                          onClick={cancelEditingLatestAssistantMessage}
                          className="px-3 py-1.5 bg-[#000000] hover:bg-[#63050b]/45 disabled:opacity-40 text-[#f4efe6]/80 border border-[#63050b] rounded-lg text-xs font-medium transition-colors"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isSavingMessageEdit || !editingMessageDraft.trim()}
                          onClick={() => saveEditedLatestAssistantMessage(msg)}
                          className="px-3.5 py-1.5 bg-[#9d0812] hover:bg-[#63050b] disabled:opacity-40 text-white border border-[#d5b35e]/35 rounded-lg text-xs font-semibold transition-colors"
                        >
                          {isSavingMessageEdit ? 'Saving...' : 'Save'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <FormattedRoleplayText text={msg.content} isThought />
                  )}
                </div>
              </div>
            );
          }

          return (
            <div
              key={msg.id}
              className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-2xl px-4 py-3 rounded-2xl leading-relaxed text-sm ${
                  isEditingThis ? 'w-full' : 'whitespace-pre-wrap'
                } ${
                  isUser
                    ? 'bg-gradient-to-br from-[#9d0812] to-[#63050b] text-white border border-[#d5b35e]/30 rounded-br-sm shadow-md'
                    : 'bg-[#171717] border border-[#63050b]/75 text-[#f4efe6] rounded-bl-sm shadow-md'
                }`}
              >
                <div className="flex items-center justify-between gap-3 mb-1">
                  <div
                    className={`text-[10px] font-bold uppercase tracking-widest min-w-0 truncate ${
                      isUser ? 'text-[#f5e7be]/85' : 'text-[#d5b35e]/85'
                    }`}
                  >
                    {isUser ? activeChatPersona.name : activeChar?.name || 'Character'}
                  </div>
                  {isLatestAssistantMessage && !isEditingThis && (
                    <button
                      type="button"
                      onClick={() => startEditingLatestAssistantMessage(msg)}
                      title="Edit latest response"
                      className="text-[11px] font-medium text-[#d5b35e]/75 hover:text-[#d5b35e] px-1.5 py-0.5 rounded hover:bg-[#63050b]/45 shrink-0 transition-colors"
                    >
                      ✎ Edit
                    </button>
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
                      className="w-full px-3 py-2 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-[#f4efe6] leading-relaxed focus:outline-none resize-y"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={isSavingMessageEdit}
                        onClick={cancelEditingLatestAssistantMessage}
                        className="px-3 py-1.5 bg-[#000000] hover:bg-[#63050b]/45 disabled:opacity-40 text-[#f4efe6]/80 border border-[#63050b] rounded-lg text-xs font-medium transition-colors"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isSavingMessageEdit || !editingMessageDraft.trim()}
                        onClick={() => saveEditedLatestAssistantMessage(msg)}
                        className="px-3.5 py-1.5 bg-[#9d0812] hover:bg-[#63050b] disabled:opacity-40 text-white border border-[#d5b35e]/35 rounded-lg text-xs font-semibold transition-colors"
                      >
                        {isSavingMessageEdit ? 'Saving...' : 'Save'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <FormattedRoleplayText text={msg.content} isUser={isUser} />
                    {isFailedUserBubble && (
                      <div className="mt-2 pt-2 border-t border-[#d5b35e]/25 flex items-center justify-between gap-3">
                        <span className="text-[11px] text-[#f5e7be]/85">
                          Response failed
                        </span>
                        <button
                          type="button"
                          onClick={handleResendFailedTurn}
                          title="Retry AI response for this message"
                          className="px-2.5 py-1 bg-[#000000]/65 hover:bg-[#000000] text-[#d5b35e] hover:text-white border border-[#d5b35e]/55 hover:border-[#d5b35e] rounded-lg text-[11px] font-semibold transition-colors shrink-0"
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
          <div className={`flex ${streamingType === 'event' ? 'justify-center' : 'justify-start'}`}>
            {streamingType === 'event' ? (
              <div className="max-w-2xl w-full px-4 py-3 rounded-2xl bg-gradient-to-b from-[#63050b]/45 via-[#171717] to-[#171717] border border-[#d5b35e]/70 ring-1 ring-[#9d0812]/40 text-[#f4efe6] text-sm leading-relaxed whitespace-pre-wrap shadow-lg">
                <div className="flex items-center gap-2 mb-2 pb-1.5 border-b border-[#d5b35e]/25">
                  <span className="px-2 py-0.5 rounded-md bg-[#9d0812]/80 border border-[#d5b35e]/55 text-[10px] font-bold uppercase tracking-widest text-[#f5e7be] shrink-0">
                    ⚡ EVENT
                  </span>
                  {activeChar && (
                    <span className="text-[11px] font-medium text-[#d5b35e]/80 truncate">
                      {activeChar.name}
                    </span>
                  )}
                </div>
                {streamingReply ? (
                  <FormattedRoleplayText text={streamingReply} />
                ) : (
                  <div className="flex items-center gap-2 py-0.5 text-xs text-[#d5b35e]/85 italic">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#d5b35e] animate-bounce [animation-delay:-0.3s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#d5b35e] animate-bounce [animation-delay:-0.15s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#d5b35e] animate-bounce" />
                    </span>
                    <span>Introducing a story event...</span>
                  </div>
                )}
              </div>
            ) : streamingType === 'thought' ? (
              <div className="max-w-2xl w-full sm:w-auto px-4 py-3 rounded-2xl rounded-bl-sm bg-[#171717] border border-[#d5b35e]/50 text-[#f4efe6] text-sm leading-relaxed whitespace-pre-wrap shadow-lg">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#d5b35e] mb-1.5">
                  <span>✦ INNER THOUGHTS</span>
                  {activeChar && (
                    <span className="text-[#d5b35e]/70 font-normal">
                      — {activeChar.name}
                    </span>
                  )}
                </div>
                {streamingReply ? (
                  <FormattedRoleplayText text={streamingReply} isThought />
                ) : (
                  <div className="flex items-center gap-2 py-0.5 text-xs text-[#d5b35e]/80 italic">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#d5b35e] animate-bounce [animation-delay:-0.3s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#d5b35e] animate-bounce [animation-delay:-0.15s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#d5b35e] animate-bounce" />
                    </span>
                    <span>Peeking into {activeChar?.name || 'character'}&apos;s thoughts...</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="max-w-2xl px-4 py-3 rounded-2xl rounded-bl-sm bg-[#171717] border border-[#63050b]/75 text-[#f4efe6] text-sm leading-relaxed whitespace-pre-wrap shadow-md">
                <div className="text-[10px] font-bold uppercase tracking-widest text-[#d5b35e]/85 mb-1">
                  {activeChar?.name || 'Character'}
                </div>
                {streamingReply ? (
                  <FormattedRoleplayText text={streamingReply} />
                ) : (
                  <div className="flex items-center gap-2 py-0.5 text-xs text-[#d5b35e]/80 italic">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#d5b35e] animate-bounce [animation-delay:-0.3s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#d5b35e] animate-bounce [animation-delay:-0.15s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#d5b35e] animate-bounce" />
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

      {/* Suggested Replies Bar (Above Input Box) */}
      {suggestionsEnabled && (isGeneratingSuggestions || suggestions.length > 0) && !isLoading && (
        <div className="px-3 sm:px-4 py-2 bg-[#171717] border-t border-[#63050b]/70 shrink-0">
          {isGeneratingSuggestions ? (
            <div className="flex items-center gap-2 text-xs text-[#d5b35e]/85 py-1">
              <span className="inline-block w-2 h-2 rounded-full bg-[#d5b35e] animate-pulse" />
              <span>Crafting suggested replies for {activeChatPersona.name}...</span>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#d5b35e]/85">
                  Suggested Replies ({suggestions.length})
                </span>
                <button
                  type="button"
                  onClick={() => setAreSuggestionsCollapsed((prev) => !prev)}
                  aria-expanded={!areSuggestionsCollapsed}
                  className="px-2.5 py-0.5 rounded-full bg-[#000000] hover:bg-[#63050b]/45 border border-[#d5b35e]/40 hover:border-[#d5b35e] text-[11px] font-medium text-[#d5b35e] transition-colors"
                >
                  {areSuggestionsCollapsed ? 'Show' : 'Hide'}
                </button>
              </div>
              {!areSuggestionsCollapsed && (
                <div className="flex flex-col md:flex-row md:items-stretch gap-2">
                  {suggestions.map((suggestion, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => sendMessage(suggestion)}
                      className="w-full md:w-auto md:flex-1 min-w-0 text-left px-3 py-2.5 rounded-xl bg-[#000000] hover:bg-[#63050b]/35 border border-[#d5b35e]/30 hover:border-[#d5b35e] text-xs text-[#f4efe6] leading-relaxed whitespace-pre-wrap break-words transition-colors"
                    >
                      <FormattedRoleplayText text={suggestion} isUser />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Bottom Input Area */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="bg-[#171717] border-t border-[#63050b]/80 shrink-0 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="p-2.5 sm:p-3">
          {!isLoading &&
            failedTurn?.kind === 'thought' &&
            failedTurn.characterId === activeCharId && (
              <div className="mb-2 px-2.5 py-2 bg-[#000000] border border-[#d5b35e]/45 rounded-xl flex items-center justify-between gap-2 text-xs">
                <span className="text-[#f5e7be]/90 truncate min-w-0">
                  ✦ Inner thoughts request failed
                  {failedTurn.thoughtFocus ? ` (${failedTurn.thoughtFocus})` : ''}
                </span>
                <button
                  type="button"
                  onClick={handleResendFailedTurn}
                  className="px-2.5 py-1 bg-[#63050b] hover:bg-[#9d0812] text-[#d5b35e] hover:text-white border border-[#d5b35e]/50 rounded-lg text-[11px] font-semibold shrink-0 transition-colors"
                >
                  ✦ Resend /i
                </button>
              </div>
            )}

          {!isLoading &&
            failedTurn?.kind === 'event' &&
            failedTurn.characterId === activeCharId && (
              <div className="mb-2 px-2.5 py-2 bg-[#000000] border border-[#d5b35e]/45 rounded-xl flex items-center justify-between gap-2 text-xs">
                <span className="text-[#f5e7be]/90 truncate min-w-0">
                  ⚡ Story event request failed
                  {failedTurn.eventFocus ? ` (${failedTurn.eventFocus})` : ''}
                </span>
                <button
                  type="button"
                  onClick={handleResendFailedTurn}
                  className="px-2.5 py-1 bg-[#63050b] hover:bg-[#9d0812] text-[#d5b35e] hover:text-white border border-[#d5b35e]/50 rounded-lg text-[11px] font-semibold shrink-0 transition-colors"
                >
                  ⚡ Resend /e
                </button>
              </div>
            )}

          {isInnerThoughtCommand && (
            <div className="text-[11px] text-[#d5b35e] mb-1.5 px-1 flex items-center justify-between">
              <span>
                ✦ Inner Thoughts mode — peeking into {activeChar?.name || 'character'}&apos;s mind
              </span>
            </div>
          )}

          {isEventCommand && (
            <div className="text-[11px] text-[#d5b35e] mb-1.5 px-1 flex items-center justify-between">
              <span>
                ⚡ Story Event mode — introducing a concrete plot event into the scene
              </span>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 mb-1.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleQuickInnerThoughts}
                disabled={isLoading || !activeChar}
                title={`Peek into ${activeChar?.name || 'character'}'s inner thoughts (/i)`}
                className="px-2.5 py-1 bg-[#000000] hover:bg-[#63050b]/45 disabled:opacity-40 text-[#d5b35e] border border-[#d5b35e]/40 hover:border-[#d5b35e] rounded-lg text-xs font-semibold shrink-0 transition-colors"
              >
                ✦ /i
              </button>

              <button
                type="button"
                onClick={handleQuickEvent}
                disabled={isLoading || !activeChar}
                title="Introduce a story event matching the current scene (/e)"
                className="px-2.5 py-1 bg-[#000000] hover:bg-[#63050b]/45 disabled:opacity-40 text-[#d5b35e] border border-[#d5b35e]/40 hover:border-[#d5b35e] rounded-lg text-xs font-semibold shrink-0 transition-colors"
              >
                ⚡ /e
              </button>
            </div>

            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              className={`px-4 py-1 disabled:opacity-40 text-white font-semibold rounded-lg text-xs shrink-0 transition-colors border ${
                isInnerThoughtCommand || isEventCommand
                  ? 'bg-[#63050b] hover:bg-[#9d0812] border-[#d5b35e]/60 text-[#d5b35e]'
                  : 'bg-[#9d0812] hover:bg-[#63050b] border-[#d5b35e]/35'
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

          <textarea
            rows={2}
            value={input}
            data-gramm="false"
            data-enable-grammarly="false"
            onChange={(e) => {
              const val = e.target.value;
              setInput(val);
              if (val.trim().length > 0 && (suggestions.length > 0 || isGeneratingSuggestions)) {
                suggestionAbortRef.current?.abort();
                setSuggestions([]);
                setIsGeneratingSuggestions(false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
              }
            }}
            placeholder={`Reply as ${activeChatPersona.name}... (/i thoughts, /e event)`}
            className={`w-full px-3 py-2 bg-[#000000] border rounded-xl text-base sm:text-sm focus:outline-none resize-none transition-colors ${
              isInnerThoughtCommand || isEventCommand
                ? 'border-[#d5b35e] text-[#f5e7be]'
                : 'border-[#63050b] focus:border-[#d5b35e] text-[#f4efe6]'
            }`}
          />
        </div>
      </form>

      {/* Slide-Over Character Drawer */}
      {isDrawerOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-[#000000]/80 backdrop-blur-xs"
            onClick={() => setIsDrawerOpen(false)}
          />
          <aside className="relative w-72 max-w-[82vw] bg-[#171717] border-r border-[#d5b35e]/35 h-full flex flex-col z-10 shadow-2xl">
            <div className="p-4 border-b border-[#63050b]/80 flex items-center justify-between">
              <h2 className="font-semibold text-sm text-[#d5b35e] uppercase tracking-wider">
                Characters
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={openNewCharacterModal}
                  className="px-2.5 py-1 bg-[#9d0812] hover:bg-[#63050b] text-white border border-[#d5b35e]/35 text-xs font-medium rounded-lg transition-colors"
                >
                  + New
                </button>
                <button
                  type="button"
                  onClick={() => setIsDrawerOpen(false)}
                  className="p-1 text-[#d5b35e]/75 hover:text-white"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
              {characters.map((char) => {
                const isSelected = char.id === activeCharId;
                const charStyleLabel =
                  MODEL_PROMPTS.STYLE_PRESETS[resolveChatStyle(char.chatStyle)].label;
                const charPersonaName =
                  (char.personaId !== undefined
                    ? personas.find((p) => p.id === char.personaId)?.name
                    : undefined) || defaultPersona?.name;
                return (
                  <div
                    key={char.id}
                    className={`group flex items-center justify-between p-3 rounded-xl border transition-colors ${
                      isSelected
                        ? 'bg-[#63050b]/45 border-[#d5b35e]/70 text-white'
                        : 'bg-[#000000]/75 border-[#63050b]/50 hover:border-[#d5b35e]/40 text-[#f4efe6]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (char.id !== undefined) setActiveCharId(char.id);
                        setIsDrawerOpen(false);
                      }}
                      className="flex-1 text-left min-w-0 pr-2"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-medium text-sm truncate text-white">{char.name}</span>
                        <span className="px-1.5 py-0.5 rounded bg-[#171717] border border-[#d5b35e]/30 text-[10px] font-medium text-[#d5b35e] shrink-0">
                          {charStyleLabel}
                        </span>
                      </div>
                      <div className="text-xs text-[#d5b35e]/75 truncate mt-0.5">
                        {char.gender}
                        {charPersonaName ? ` • w/ ${charPersonaName}` : ''} • {char.personality}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditCharacterModal(char)}
                        title="Edit character sheet"
                        className="p-1.5 text-[#d5b35e]/80 hover:text-white rounded-lg hover:bg-[#63050b]/60 text-xs"
                      >
                        ✎
                      </button>
                      {characters.length > 1 && char.id !== undefined && (
                        <button
                          type="button"
                          onClick={() => handleDeleteCharacter(char.id!)}
                          title="Delete character"
                          className="p-1.5 text-[#f4efe6]/50 hover:text-[#d5b35e] rounded-lg hover:bg-[#63050b]/60 text-xs"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        </div>
      )}

      {/* Full-Screen Story Journal Modal */}
      {isJournalModalOpen && activeChar && (
        <div className="fixed inset-0 z-50 bg-[#000000] flex flex-col">
          <div className="px-4 py-3 bg-[#171717] border-b border-[#63050b]/80 flex items-center justify-between shrink-0">
            <div className="min-w-0">
              <h2 className="font-semibold text-base text-[#d5b35e] truncate">
                Story Journal — {activeChar.name}
              </h2>
              <p className="text-[11px] text-[#f4efe6]/70 truncate">
                Summary model: <span className="text-[#d5b35e]">{summaryModel}</span> • Window:{' '}
                {activeWindowCount} of {messages.length} msgs
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsJournalModalOpen(false)}
              className="px-3 py-1.5 text-xs bg-[#000000] hover:bg-[#63050b]/45 text-[#d5b35e] border border-[#d5b35e]/35 rounded-lg shrink-0"
            >
              Close
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 max-w-2xl w-full mx-auto">
            <div className="p-3.5 bg-[#171717] border border-[#63050b]/75 rounded-xl text-xs text-[#f4efe6]/80 leading-relaxed space-y-1.5">
              <p>
                This narrative chronicle starts with{' '}
                <span className="text-[#d5b35e] font-medium">{activeChar.name}&apos;s History</span>{' '}
                and captures key facts, promises, locations, and turning points as your story
                unfolds. It is injected into every prompt so older messages do not need to be resent
                in full.
              </p>
              <p className="text-[11px] text-[#f4efe6]/60">
                Using summary model:{' '}
                <span className="font-mono text-[#d5b35e]">
                  {getModelDisplayName(summaryModel, customModels)}
                </span>{' '}
                (changeable in Models or Settings).
              </p>
            </div>

            {/* Action Toolbar */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isUpdatingJournal || !apiKey.trim()}
                onClick={() =>
                  generateOrUpdateJournal(activeChar, messages, { forceFull: false })
                }
                className="px-3.5 py-2 bg-[#9d0812] hover:bg-[#63050b] disabled:opacity-40 text-white border border-[#d5b35e]/35 font-medium rounded-xl text-xs transition-colors"
              >
                {isUpdatingJournal ? 'Updating...' : 'Update from New Events'}
              </button>

              <button
                type="button"
                disabled={isUpdatingJournal || !apiKey.trim() || messages.length === 0}
                onClick={() => {
                  setConfirmDialog({
                    title: 'Rebuild Full Chronicle',
                    message:
                      'Rebuild the entire Story Journal from scratch using the character history and all messages in this chat?',
                    confirmLabel: 'Rebuild',
                    onConfirm: () => generateOrUpdateJournal(activeChar, messages, { forceFull: true }),
                  });
                }}
                className="px-3.5 py-2 bg-[#171717] hover:bg-[#63050b]/40 disabled:opacity-40 text-[#d5b35e] border border-[#d5b35e]/35 rounded-xl text-xs font-medium transition-colors"
              >
                Rebuild Full Chronicle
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
                className="px-3.5 py-2 bg-[#171717] hover:bg-[#63050b]/40 text-[#f4efe6] border border-[#63050b] rounded-xl text-xs font-medium transition-colors ml-auto"
              >
                {isEditingJournal ? 'Cancel Edit' : 'Edit Manually'}
              </button>
            </div>

            {journalStatus && (
              <div className="px-3 py-2 bg-[#171717] border border-[#d5b35e]/40 rounded-xl text-xs text-[#d5b35e]">
                {journalStatus}
              </div>
            )}

            {/* Narrative Display or Editor */}
            {isEditingJournal ? (
              <div className="space-y-3">
                <textarea
                  rows={14}
                  value={journalDraft}
                  onChange={(e) => setJournalDraft(e.target.value)}
                  placeholder="Write or refine the narrative paragraphs of your story so far..."
                  className="w-full px-3.5 py-3 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-2xl text-base sm:text-sm text-[#f4efe6] leading-relaxed focus:outline-none"
                />
                <div className="flex gap-2 pb-6">
                  <button
                    type="button"
                    onClick={handleSaveManualJournal}
                    className="flex-1 py-3 bg-[#9d0812] hover:bg-[#63050b] text-white border border-[#d5b35e]/35 font-semibold rounded-xl text-sm"
                  >
                    Save Journal
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-5 bg-[#171717] border border-[#63050b]/75 rounded-2xl min-h-[240px]">
                {currentEffectiveJournal ? (
                  <div className="space-y-4 text-sm text-[#f4efe6] leading-relaxed">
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
                  <div className="h-48 flex flex-col items-center justify-center text-center px-4">
                    <p className="text-sm text-[#d5b35e] font-medium">No journal recorded yet</p>
                    <p className="text-xs text-[#f4efe6]/65 mt-1 max-w-sm">
                      Add backstory in the character&apos;s <span className="text-[#d5b35e]">History</span>{' '}
                      field, or let key events summarize here automatically as your story unfolds.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Full-Screen Character Sheet Modal (Create & Edit) */}
      {isCharModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#000000] flex flex-col">
          <div className="px-4 py-3 bg-[#171717] border-b border-[#63050b]/80 flex items-center justify-between shrink-0">
            <h2 className="font-semibold text-base text-[#d5b35e]">
              {isCreatingNewChar ? 'Create New Character' : 'Character Sheet'}
            </h2>
            <button
              type="button"
              onClick={() => setIsCharModalOpen(false)}
              className="px-3 py-1.5 text-xs bg-[#000000] hover:bg-[#63050b]/45 text-[#d5b35e] border border-[#d5b35e]/35 rounded-lg"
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
              <label className="block text-xs font-medium text-[#d5b35e] mb-1">Name</label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="Character's name..."
                className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />
            </div>

            {/* 2. Gender */}
            <div>
              <label className="block text-xs font-medium text-[#d5b35e] mb-1">Gender</label>
              <div className="grid grid-cols-2 gap-2">
                {(['Male', 'Female'] as Gender[]).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setEditGender(g)}
                    className={`py-2.5 rounded-xl text-sm font-medium border transition-colors ${
                      editGender === g
                        ? 'bg-[#9d0812] border-[#d5b35e] text-white'
                        : 'bg-[#171717] border-[#63050b] text-[#f4efe6]/70 hover:text-[#d5b35e]'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Appearance */}
            <div>
              <label className="block text-xs font-medium text-[#d5b35e] mb-1">Appearance</label>
              <textarea
                rows={3}
                value={editAppearance}
                onChange={(e) => setEditAppearance(e.target.value)}
                placeholder="Build, hair, eyes, clothing, notable details..."
                className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />
            </div>

            {/* 4. Personality */}
            <div>
              <label className="block text-xs font-medium text-[#d5b35e] mb-1">Personality</label>
              <textarea
                rows={3}
                value={editPersonality}
                onChange={(e) => setEditPersonality(e.target.value)}
                placeholder="Traits, demeanor, flaws, speech style..."
                className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />
            </div>

            {/* 5. History */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-[#d5b35e]">History</label>
                <span className="text-[11px] text-[#f4efe6]/55">
                  Seeds the first entry of the Story Journal
                </span>
              </div>
              <textarea
                rows={3}
                value={editHistory}
                onChange={(e) => setEditHistory(e.target.value)}
                placeholder="Backstory, past events, and established facts before the chat begins..."
                className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />
            </div>

            {/* 6. Setting (World Preset Selector & Custom Preset Creator) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-[#d5b35e]">Setting</label>
                <button
                  type="button"
                  onClick={() => handleOpenPresetCreator('new')}
                  className="text-[11px] font-medium text-[#d5b35e] hover:text-white transition-colors"
                >
                  + Create New Preset
                </button>
              </div>

              <select
                value={editSettingPresetId}
                onChange={(e) => handleSelectSettingPreset(e.target.value)}
                className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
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

              <textarea
                rows={3}
                value={editSetting}
                onChange={(e) => setEditSetting(e.target.value)}
                placeholder="World setting, era, atmosphere, and rules..."
                className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />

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
                      className="px-2.5 py-1 bg-[#171717] hover:bg-[#63050b]/45 text-[#d5b35e] border border-[#d5b35e]/35 hover:border-[#d5b35e] rounded-lg text-[11px] font-medium transition-colors"
                    >
                      + Save as Custom Preset
                    </button>

                    {isCustomModified && (
                      <button
                        type="button"
                        onClick={handleUpdateSelectedCustomPreset}
                        className="px-2.5 py-1 bg-[#9d0812] hover:bg-[#63050b] text-white border border-[#d5b35e]/35 rounded-lg text-[11px] font-medium transition-colors"
                      >
                        Save Preset Changes
                      </button>
                    )}

                    {selectedCustomPreset && (
                      <button
                        type="button"
                        onClick={handleDeleteSelectedCustomPreset}
                        className="px-2.5 py-1 bg-[#171717] hover:bg-[#63050b]/60 text-[#f4efe6]/75 hover:text-[#d5b35e] border border-[#63050b] rounded-lg text-[11px] font-medium transition-colors ml-auto"
                      >
                        Delete Preset
                      </button>
                    )}
                  </div>
                );
              })()}

              {isPresetCreatorOpen && (
                <div className="p-3 bg-[#171717] border border-[#d5b35e]/45 rounded-xl space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#d5b35e]">
                      {presetCreatorTitle}
                    </span>
                    <button
                      type="button"
                      onClick={resetPresetCreatorState}
                      className="text-xs text-[#d5b35e]/75 hover:text-white"
                    >
                      ✕
                    </button>
                  </div>

                  <input
                    type="text"
                    value={newPresetName}
                    onChange={(e) => setNewPresetName(e.target.value)}
                    placeholder="Preset name (e.g., Gothic Academy, Space Noir)..."
                    className="w-full px-3 py-2 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-lg text-base sm:text-sm text-white focus:outline-none"
                  />

                  <textarea
                    rows={3}
                    value={newPresetDescription}
                    onChange={(e) => setNewPresetDescription(e.target.value)}
                    placeholder="Concise, evocative world description for prompts..."
                    className="w-full px-3 py-2 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-lg text-base sm:text-sm text-white focus:outline-none"
                  />

                  {presetCreatorError && (
                    <p className="text-xs text-[#d5b35e] bg-[#63050b]/50 border border-[#9d0812] rounded-lg px-2.5 py-1.5">
                      {presetCreatorError}
                    </p>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSaveCustomSettingPreset}
                      className="flex-1 py-2 bg-[#9d0812] hover:bg-[#63050b] text-white border border-[#d5b35e]/35 rounded-lg text-xs font-semibold transition-colors"
                    >
                      Save Preset
                    </button>
                    <button
                      type="button"
                      onClick={resetPresetCreatorState}
                      className="px-3 py-2 bg-[#000000] hover:bg-[#63050b]/40 text-[#f4efe6]/80 border border-[#63050b] rounded-lg text-xs font-medium transition-colors"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* 7. Opening Scene */}
            <div>
              <div className="flex items-center justify-between mb-1 gap-2">
                <label className="block text-xs font-medium text-[#d5b35e]">
                  Opening Scene
                </label>
                <span className="text-[11px] text-[#f4efe6]/55">
                  Message #1 on start or reset
                </span>
              </div>
              <textarea
                rows={4}
                value={editGreeting}
                onChange={(e) => setEditGreeting(e.target.value)}
                placeholder="Sets the initial meeting scene and optional first lines of dialogue — inserted as message #1 when starting or resetting the chat (use *asterisks* for actions and &quot;quotes&quot; for dialogue)..."
                className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />
            </div>

            {/* Persistent Memories (Up to 3) */}
            <div className="pt-1 border-t border-[#63050b]/60 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-[#d5b35e]">
                  Persistent Memories (Up to 3)
                </label>
                <span className="text-[11px] text-[#f4efe6]/55">Optional canon anchors</span>
              </div>
              <p className="text-[11px] text-[#f4efe6]/65 leading-relaxed">
                Short, high-importance canon events or decisions (e.g., marriage, betrayal, a war
                starting in the world) that remain anchored in every prompt without needing repeated
                chat turns or journal rewrites.
              </p>
              <div className="space-y-2">
                {([0, 1, 2] as const).map((slotIndex) => (
                  <input
                    key={slotIndex}
                    type="text"
                    value={editMemories[slotIndex]}
                    onChange={(e) => {
                      const val = e.target.value;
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
                    className="w-full px-3 py-2 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
                  />
                ))}
              </div>
            </div>

            {/* Player Persona Assignment */}
            <div className="pt-1 border-t border-[#63050b]/60 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-[#d5b35e]">
                  Player Persona
                </label>
                <button
                  type="button"
                  onClick={() => openNewPersonaForm({ returnToChar: true })}
                  className="text-[11px] font-medium text-[#d5b35e] hover:text-white transition-colors"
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
                  className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
                >
                  {personas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.gender}){p.isDefault ? ' — Default' : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="text-xs text-[#f4efe6]/70">
                  No persona created yet. Tap &quot;+ New Persona&quot; to create one.
                </p>
              )}
            </div>

            {/* Compact Chat Style Selector */}
            <div className="pt-1 border-t border-[#63050b]/60">
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-medium text-[#d5b35e]">Chat Style</label>
                <span className="text-[11px] text-[#f4efe6]/55">Tone &amp; model</span>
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
                          ? 'bg-[#9d0812] border-[#d5b35e] text-white'
                          : 'bg-[#171717] border-[#63050b] text-[#f4efe6]/80 hover:border-[#d5b35e]/50'
                      }`}
                    >
                      <div className="text-xs font-semibold">{preset.label}</div>
                      <div
                        className={`text-[10px] truncate mt-0.5 ${
                          isSelected ? 'text-[#f5e7be]' : 'text-[#d5b35e]/75'
                        }`}
                      >
                        {assignedModelName}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 pb-6 flex flex-col sm:flex-row gap-3">
              <button
                type="submit"
                className="flex-1 py-3 bg-[#9d0812] hover:bg-[#63050b] text-white border border-[#d5b35e]/35 font-semibold rounded-xl text-sm transition-colors"
              >
                {isCreatingNewChar ? 'Save & Start Chat' : 'Save & Return to Chat'}
              </button>
              {!isCreatingNewChar && (
                <button
                  type="button"
                  onClick={handleResetChat}
                  className="py-3 px-4 bg-[#171717] hover:bg-[#63050b]/60 text-[#d5b35e] border border-[#63050b] rounded-xl text-sm font-medium transition-colors"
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
        <div className="fixed inset-0 z-50 bg-[#000000] flex flex-col">
          <div className="px-4 py-3 bg-[#171717] border-b border-[#63050b]/80 flex items-center justify-between shrink-0">
            <h2 className="font-semibold text-base text-[#d5b35e]">
              {isPersonaOnboardingRequired ? 'Create Your Persona' : 'My Personas'}
            </h2>
            {(!isPersonaOnboardingRequired || personas.length > 0) && (
              <button
                type="button"
                onClick={closePersonaModal}
                className="px-3 py-1.5 text-xs bg-[#000000] hover:bg-[#63050b]/45 text-[#d5b35e] border border-[#d5b35e]/35 rounded-lg"
              >
                {personaReturnToCharModal ? 'Back' : 'Close'}
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 max-w-2xl w-full mx-auto">
            {isPersonaOnboardingRequired && (
              <div className="p-3.5 bg-[#171717] border border-[#d5b35e]/50 rounded-xl text-xs text-[#f4efe6]/85 leading-relaxed">
                <p className="font-semibold text-[#d5b35e] mb-1">Welcome to Dark Chat</p>
                <p>
                  Create your Player Persona first so characters know who you are, how you look,
                  and how to react to you. You can create additional personas anytime and assign
                  different personas to each character.
                </p>
              </div>
            )}

            {!isPersonaOnboardingRequired && personas.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#d5b35e]">
                    Saved Personas ({personas.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => openNewPersonaForm()}
                    className="px-2.5 py-1 bg-[#9d0812] hover:bg-[#63050b] text-white border border-[#d5b35e]/35 rounded-lg text-xs font-medium transition-colors"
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
                            ? 'bg-[#63050b]/40 border-[#d5b35e]/70'
                            : 'bg-[#171717] border-[#63050b]/75'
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
                            <span className="text-[11px] text-[#d5b35e]/80 shrink-0">
                              {persona.gender}
                            </span>
                            {persona.isDefault && (
                              <span className="px-1.5 py-0.5 rounded bg-[#9d0812]/50 border border-[#d5b35e]/35 text-[10px] text-[#f5e7be] shrink-0">
                                Default
                              </span>
                            )}
                          </div>
                          {persona.personality && (
                            <p className="text-xs text-[#f4efe6]/70 truncate mt-0.5">
                              {persona.personality}
                            </p>
                          )}
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {!persona.isDefault && (
                            <button
                              type="button"
                              onClick={() => handleSetDefaultPersona(persona)}
                              className="px-2 py-1 bg-[#000000] hover:bg-[#63050b]/45 text-[#d5b35e] border border-[#d5b35e]/30 rounded-lg text-[11px] transition-colors"
                            >
                              Set Default
                            </button>
                          )}
                          {personas.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleDeletePersona(persona)}
                              title="Delete persona"
                              className="p-1.5 text-[#f4efe6]/55 hover:text-[#d5b35e] rounded-lg hover:bg-[#63050b]/50 text-xs"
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
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#d5b35e]">
                  {editingPersonaId === null ? 'New Persona Details' : 'Edit Persona Details'}
                </h3>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#d5b35e] mb-1">Your Name</label>
                <input
                  type="text"
                  required
                  value={personaFormName}
                  onChange={(e) => setPersonaFormName(e.target.value)}
                  placeholder="Enter your character name..."
                  className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#d5b35e] mb-1">Gender</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['Female', 'Male'] as Gender[]).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setPersonaFormGender(g)}
                      className={`py-2.5 rounded-xl text-sm font-medium border transition-colors ${
                        personaFormGender === g
                          ? 'bg-[#9d0812] border-[#d5b35e] text-white'
                          : 'bg-[#171717] border-[#63050b] text-[#f4efe6]/70 hover:text-[#d5b35e]'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#d5b35e] mb-1">
                  Personality
                </label>
                <textarea
                  rows={3}
                  value={personaFormPersonality}
                  onChange={(e) => setPersonaFormPersonality(e.target.value)}
                  placeholder="How you act, speak, and carry yourself..."
                  className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#d5b35e] mb-1">
                  Appearance
                </label>
                <textarea
                  rows={3}
                  value={personaFormAppearance}
                  onChange={(e) => setPersonaFormAppearance(e.target.value)}
                  placeholder="Your physical features, style, and outfit..."
                  className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
                />
              </div>

              {personas.length > 0 && (
                <label className="flex items-center gap-2.5 text-xs text-[#f4efe6]/85 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={personaFormIsDefault}
                    disabled={
                      editingPersonaId !== null &&
                      personas.length <= 1
                    }
                    onChange={(e) => setPersonaFormIsDefault(e.target.checked)}
                    className="accent-[#9d0812] w-4 h-4 rounded"
                  />
                  <span>Set as default persona for new characters</span>
                </label>
              )}

              {personaFormError && (
                <p className="text-xs text-[#d5b35e] bg-[#63050b]/50 border border-[#9d0812] rounded-xl px-3 py-2">
                  {personaFormError}
                </p>
              )}

              <div className="pt-2 pb-6 flex gap-3">
                <button
                  type="submit"
                  className="flex-1 py-3 bg-[#9d0812] hover:bg-[#63050b] text-white border border-[#d5b35e]/35 font-semibold rounded-xl text-sm transition-colors"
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
                    onClick={closePersonaModal}
                    className="px-4 py-3 bg-[#171717] hover:bg-[#63050b]/50 text-[#d5b35e] border border-[#63050b] rounded-xl text-sm font-medium transition-colors"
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
        <div className="fixed inset-0 z-50 bg-[#000000] flex flex-col">
          <div className="px-4 py-3 bg-[#171717] border-b border-[#63050b]/80 flex items-center justify-between shrink-0">
            <h2 className="font-semibold text-base text-[#d5b35e]">Settings</h2>
            <button
              type="button"
              onClick={() => setIsSettingsModalOpen(false)}
              className="px-3 py-1.5 text-xs bg-[#000000] hover:bg-[#63050b]/45 text-[#d5b35e] border border-[#d5b35e]/35 rounded-lg"
            >
              Done
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-5 max-w-2xl w-full mx-auto">
            {/* Summary / Journal Model Selector Card */}
            <div className="p-4 bg-[#171717] border border-[#63050b]/75 rounded-2xl space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-[#d5b35e]">Journal Summary Model</h3>
                <p className="text-xs text-[#f4efe6]/75 mt-1">
                  Choose which model builds and updates the Story Journal. Use a fast free model
                  here while keeping your uncensored or paid model for main chat turns.
                </p>
              </div>
              <select
                value={summaryModel}
                onChange={(e) => setSummaryModel(e.target.value)}
                className="w-full px-3 py-2.5 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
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
            <div className="p-4 bg-[#171717] border border-[#63050b]/75 rounded-2xl space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-[#d5b35e]">
                  Context Window (Payload Control)
                </h3>
                <p className="text-xs text-[#f4efe6]/75 mt-1">
                  Send only the Story Journal plus the most recent messages on each turn to keep
                  API payloads fast and lightweight.
                </p>
              </div>
              <select
                value={contextWindowSize}
                onChange={(e) => setContextWindowSize(Number(e.target.value))}
                className="w-full px-3 py-2.5 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              >
                {WINDOW_SIZE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Auto-Journal Toggle Card */}
            <div className="p-4 bg-[#171717] border border-[#63050b]/75 rounded-2xl flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-[#d5b35e]">Auto-Update Story Journal</h3>
                <p className="text-xs text-[#f4efe6]/75 mt-1">
                  Automatically fold older messages into the character&apos;s Story Journal every{' '}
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
                    ? 'bg-[#9d0812] border-[#d5b35e]/70'
                    : 'bg-[#000000] border-[#63050b]'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full shadow-md transition duration-200 ease-in-out ${
                    autoJournalEnabled
                      ? 'translate-x-5 bg-[#d5b35e]'
                      : 'translate-x-0 bg-[#f4efe6]/70'
                  }`}
                />
              </button>
            </div>

            {/* Suggested Replies Toggle Card */}
            <div className="p-4 bg-[#171717] border border-[#63050b]/75 rounded-2xl flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-[#d5b35e]">Suggested Replies</h3>
                <p className="text-xs text-[#f4efe6]/75 mt-1">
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
                    ? 'bg-[#9d0812] border-[#d5b35e]/70'
                    : 'bg-[#000000] border-[#63050b]'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full shadow-md transition duration-200 ease-in-out ${
                    suggestionsEnabled
                      ? 'translate-x-5 bg-[#d5b35e]'
                      : 'translate-x-0 bg-[#f4efe6]/70'
                  }`}
                />
              </button>
            </div>

            {/* Explicit Prompt Caching Toggle Card */}
            <div className="p-4 bg-[#171717] border border-[#63050b]/75 rounded-2xl flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-[#d5b35e]">
                  Explicit Prompt Caching (cache_control)
                </h3>
                <p className="text-xs text-[#f4efe6]/75 mt-1">
                  Adds{' '}
                  <code className="text-[#d5b35e] font-mono text-[11px]">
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
                    ? 'bg-[#9d0812] border-[#d5b35e]/70'
                    : 'bg-[#000000] border-[#63050b]'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full shadow-md transition duration-200 ease-in-out ${
                    promptCachingEnabled
                      ? 'translate-x-5 bg-[#d5b35e]'
                      : 'translate-x-0 bg-[#f4efe6]/70'
                  }`}
                />
              </button>
            </div>

            {/* Style Preset Prompts Editor */}
            <div className="p-4 bg-[#171717] border border-[#63050b]/75 rounded-2xl space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#d5b35e]">
                    Chat Style Prompts
                  </h3>
                  <p className="text-[11px] text-[#f4efe6]/70 mt-0.5">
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
                  className="text-xs text-[#d5b35e]/80 hover:text-[#d5b35e] shrink-0"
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
                          ? 'bg-[#9d0812] border-[#d5b35e] text-white'
                          : 'bg-[#000000] border-[#63050b] text-[#f4efe6]/75 hover:text-[#d5b35e]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="text-[11px] text-[#d5b35e]/80 flex items-center justify-between gap-2">
                <span>
                  Editing:{' '}
                  <strong className="text-white">
                    {MODEL_PROMPTS.STYLE_PRESETS[editingSettingsStyle].label}
                  </strong>
                </span>
                <span className="truncate font-mono text-[10px] text-[#f4efe6]/65">
                  Model: {getModelDisplayName(styleConfigs[editingSettingsStyle].model, customModels)}
                </span>
              </div>

              <textarea
                rows={6}
                value={styleConfigs[editingSettingsStyle].prompt}
                onChange={(e) => {
                  const value = e.target.value;
                  setStyleConfigs((prev) => ({
                    ...prev,
                    [editingSettingsStyle]: {
                      ...prev[editingSettingsStyle],
                      prompt: value,
                    },
                  }));
                }}
                placeholder={`Enter custom instructions for ${MODEL_PROMPTS.STYLE_PRESETS[editingSettingsStyle].label} style...`}
                className="w-full px-3 py-2.5 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl font-mono text-xs text-[#f4efe6] leading-relaxed focus:outline-none"
              />
            </div>

            {isPersisted !== null && (
              <p className="text-[11px] text-[#f4efe6]/55 text-center">
                {isPersisted
                  ? 'Browser persistent storage is active for your local stories.'
                  : 'Use Export / Import in the menu regularly to back up your stories.'}
              </p>
            )}

            <div className="pb-6">
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(false)}
                className="w-full py-3 bg-[#9d0812] hover:bg-[#63050b] text-white border border-[#d5b35e]/35 font-semibold rounded-xl text-sm transition-colors"
              >
                Save Settings
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Models & API Key Modal */}
      {isApiModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#000000]/80 backdrop-blur-xs"
            onClick={() => setIsApiModalOpen(false)}
          />
          <div className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto bg-[#171717] border border-[#d5b35e]/40 rounded-2xl p-5 space-y-4 z-10 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-base text-[#d5b35e]">Models &amp; API Key</h2>
              <button
                type="button"
                onClick={() => setIsApiModalOpen(false)}
                className="text-[#d5b35e]/75 hover:text-white text-sm"
              >
                ✕
              </button>
            </div>

            {/* 1. OpenRouter API Key */}
            <div>
              <label className="block text-xs text-[#d5b35e] mb-1">OpenRouter API Key</label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk-or-v1-..."
                className="w-full px-3 py-2.5 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />
              <p className="text-[11px] text-[#f4efe6]/60 mt-1">
                Stored locally in your browser only. Never sent to any third-party server.
              </p>
            </div>

            {/* 2. Add Custom Model / @preset */}
            <div className="pt-3 border-t border-[#63050b]/70 space-y-3">
              <form onSubmit={handleAddCustomModel} className="space-y-2.5">
                <div className="text-xs font-semibold text-[#d5b35e]">
                  Add Custom Model / @preset
                </div>

                <input
                  type="text"
                  value={newModelSlug}
                  onChange={(e) => setNewModelSlug(e.target.value)}
                  placeholder="e.g., anthropic/claude-sonnet-4 or @preset/roleplay"
                  className="w-full px-3 py-2 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
                />

                <input
                  type="text"
                  value={newModelLabel}
                  onChange={(e) => setNewModelLabel(e.target.value)}
                  placeholder="Optional label..."
                  className="w-full px-3 py-2 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
                />

                {modelManagerError && (
                  <p className="text-xs text-[#d5b35e] bg-[#63050b]/50 border border-[#9d0812] rounded-lg px-2.5 py-1.5">
                    {modelManagerError}
                  </p>
                )}

                <button
                  type="submit"
                  className="w-full py-2 bg-[#63050b] hover:bg-[#9d0812] text-[#f4efe6] border border-[#d5b35e]/35 rounded-xl text-xs font-semibold transition-colors"
                >
                  Add Custom Model
                </button>
              </form>

              {customModels.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-medium text-[#d5b35e]/85">
                    Saved Custom Models
                  </div>
                  <div className="space-y-1.5">
                    {customModels.map((cm) => (
                      <div
                        key={cm.id ?? cm.slug}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#000000] border border-[#63050b]/80"
                      >
                        <div className="min-w-0">
                          {cm.label ? (
                            <>
                              <div className="text-xs font-medium text-white truncate">
                                {cm.label}
                              </div>
                              <div className="text-[11px] font-mono text-[#f4efe6]/60 truncate">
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
                          className="px-2.5 py-1 rounded-lg bg-[#171717] hover:bg-[#9d0812] text-[#d5b35e] hover:text-white border border-[#63050b] text-[11px] font-medium shrink-0 transition-colors"
                        >
                          Delete
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 3. Model Dropdowns (Chat Style Models & Journal Summary Model) */}
            <div className="space-y-3 pt-3 border-t border-[#63050b]/70">
              <div className="text-xs font-semibold text-[#d5b35e]">Chat Style Models</div>
              {CHAT_STYLE_IDS.map((styleId) => {
                const preset = MODEL_PROMPTS.STYLE_PRESETS[styleId];
                const currentSlug = styleConfigs[styleId].model;
                const matchedCustom = customModels.find((cm) => cm.slug === currentSlug) || null;
                const isActiveCharStyle = activeChar && activeStyleId === styleId;

                return (
                  <div key={styleId}>
                    <div className="flex items-center justify-between mb-1">
                      <label className="flex items-center gap-1.5 text-xs text-[#d5b35e]">
                        <span>{preset.label} Model</span>
                        {isActiveCharStyle && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#9d0812]/50 text-[#f5e7be] border border-[#d5b35e]/30">
                            Active
                          </span>
                        )}
                      </label>
                      {matchedCustom && (
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomModel(matchedCustom)}
                          className="text-[11px] text-[#d5b35e] hover:text-white font-medium"
                        >
                          Remove Custom
                        </button>
                      )}
                    </div>
                    <select
                      value={currentSlug}
                      onChange={(e) => assignModelToStyle(styleId, e.target.value)}
                      className="w-full px-3 py-2.5 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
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

              {/* Journal Summary Model Selector */}
              <div className="pt-2 border-t border-[#63050b]/60">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-[#d5b35e]">Journal Summary Model</label>
                  {selectedCustomSummaryModel && (
                    <button
                      type="button"
                      onClick={() => handleRemoveCustomModel(selectedCustomSummaryModel)}
                      className="text-[11px] text-[#d5b35e] hover:text-white font-medium"
                    >
                      Remove Custom
                    </button>
                  )}
                </div>
                <select
                  value={summaryModel}
                  onChange={(e) => setSummaryModel(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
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
              <p className="text-[11px] text-[#f4efe6]/55 text-center">
                {isPersisted
                  ? 'Browser persistent storage is active for your local stories.'
                  : 'Use Export / Import in the menu regularly to back up your stories.'}
              </p>
            )}

            <button
              type="button"
              onClick={() => setIsApiModalOpen(false)}
              className="w-full py-2.5 bg-[#9d0812] hover:bg-[#63050b] text-white border border-[#d5b35e]/35 font-semibold rounded-xl text-sm transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Full-Screen Export & Import Modal */}
      {isExportImportModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#000000] flex flex-col">
          <div className="px-4 py-3 bg-[#171717] border-b border-[#63050b]/80 flex items-center justify-between shrink-0">
            <div>
              <h2 className="font-semibold text-base text-[#d5b35e]">Export &amp; Import</h2>
              <p className="text-[11px] text-[#f4efe6]/60">
                Back up your full setup, share character profiles, or save chat transcripts
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsExportImportModalOpen(false)}
              className="px-3 py-1.5 text-xs bg-[#000000] hover:bg-[#63050b]/45 text-[#d5b35e] border border-[#d5b35e]/35 rounded-lg"
            >
              Close
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 max-w-2xl w-full mx-auto">
            {/* Tab Switcher */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#171717] border border-[#63050b]/80 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setExportImportTab('export');
                  setExportImportFeedback(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors ${
                  exportImportTab === 'export'
                    ? 'bg-[#9d0812] text-white border border-[#d5b35e]/45'
                    : 'text-[#f4efe6]/75 hover:text-[#d5b35e]'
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
                    ? 'bg-[#9d0812] text-white border border-[#d5b35e]/45'
                    : 'text-[#f4efe6]/75 hover:text-[#d5b35e]'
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
                    ? 'bg-[#63050b]/55 border-[#9d0812] text-[#f4efe6]'
                    : 'bg-[#171717] border-[#d5b35e]/60 text-[#d5b35e]'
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

            {exportImportTab === 'export' ? (
              <div className="space-y-4 pb-6">
                {/* 1. Full Backup */}
                <section className="p-4 bg-[#171717] border border-[#63050b]/80 rounded-2xl space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[#d5b35e]">
                        Full Backup (JSON)
                      </h3>
                      <p className="text-xs text-[#f4efe6]/70 mt-1 leading-relaxed">
                        Exports everything needed to resume on another machine: all{' '}
                        {characters.length} character{characters.length === 1 ? '' : 's'}, chat
                        histories, Story Journals, personas, custom world presets, custom models,
                        prompt caching &amp; style settings.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportFullBackup}
                    className="w-full py-2.5 px-4 bg-[#9d0812] hover:bg-[#63050b] text-white border border-[#d5b35e]/35 rounded-xl text-xs font-semibold transition-colors"
                  >
                    Download Full Backup (.json)
                  </button>
                </section>

                {/* 2. Export Chosen Characters */}
                <section className="p-4 bg-[#171717] border border-[#63050b]/80 rounded-2xl space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#d5b35e]">
                      Export Chosen Characters (JSON)
                    </h3>
                    <p className="text-xs text-[#f4efe6]/70 mt-1 leading-relaxed">
                      Pick specific characters to share or archive, either with their full chat
                      history &amp; Story Journal or as clean character setups ready for a fresh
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
                          ? 'bg-[#63050b]/55 border-[#d5b35e] text-white'
                          : 'bg-[#000000] border-[#63050b]/70 text-[#f4efe6]/75 hover:border-[#d5b35e]/45'
                      }`}
                    >
                      <div className="text-xs font-semibold text-[#d5b35e]">
                        Characters + Chats &amp; Journal
                      </div>
                      <div className="text-[11px] text-[#f4efe6]/65 mt-0.5">
                        Includes messages, Story Journal, linked personas &amp; custom presets
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setExportCharactersMode('characters-setup-only')}
                      className={`p-2.5 rounded-xl border text-left transition-colors ${
                        exportCharactersMode === 'characters-setup-only'
                          ? 'bg-[#63050b]/55 border-[#d5b35e] text-white'
                          : 'bg-[#000000] border-[#63050b]/70 text-[#f4efe6]/75 hover:border-[#d5b35e]/45'
                      }`}
                    >
                      <div className="text-xs font-semibold text-[#d5b35e]">
                        Character Setups Only
                      </div>
                      <div className="text-[11px] text-[#f4efe6]/65 mt-0.5">
                        Sheet, memories, greeting &amp; initial history only (no chat messages)
                      </div>
                    </button>
                  </div>

                  {/* Select All / Deselect All */}
                  <div className="flex items-center justify-between text-xs pt-1">
                    <span className="text-[#f4efe6]/75">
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
                        className="text-[11px] font-medium text-[#d5b35e] hover:text-white"
                      >
                        Select All
                      </button>
                      <span className="text-[#63050b]">•</span>
                      <button
                        type="button"
                        onClick={() => setSelectedExportCharIds([])}
                        className="text-[11px] font-medium text-[#f4efe6]/65 hover:text-white"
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
                              ? 'bg-[#63050b]/35 border-[#d5b35e]/60'
                              : 'bg-[#000000] border-[#63050b]/60 hover:border-[#d5b35e]/35'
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
                              className="w-4 h-4 accent-[#9d0812] shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-white truncate">
                                {char.name}
                              </div>
                              <div className="text-[10px] text-[#f4efe6]/55">
                                {styleLabel} • {msgCount} message{msgCount === 1 ? '' : 's'}
                              </div>
                            </div>
                          </div>
                          {char.id === activeCharId && (
                            <span className="text-[10px] px-1.5 py-0.5 bg-[#000000] border border-[#d5b35e]/40 text-[#d5b35e] rounded shrink-0">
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
                    className="w-full py-2.5 px-4 bg-[#000000] hover:bg-[#63050b]/55 disabled:opacity-45 text-[#d5b35e] border border-[#d5b35e]/45 rounded-xl text-xs font-semibold transition-colors"
                  >
                    Export Selected ({selectedExportCharIds.length}) as JSON
                  </button>
                </section>

                {/* 3. Export Active Chat Transcript (.txt / .md) */}
                <section className="p-4 bg-[#171717] border border-[#63050b]/80 rounded-2xl space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#d5b35e]">
                      Export Active Chat Transcript
                    </h3>
                    <p className="text-xs text-[#f4efe6]/70 mt-1 leading-relaxed">
                      {activeChar
                        ? `Save ${activeChar.name}'s current conversation (${messages.length} message${messages.length === 1 ? '' : 's'}) and Story Journal in a readable format.`
                        : 'Select an active character to export their chat transcript.'}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={!activeChar}
                      onClick={handleExportActiveChatTxt}
                      className="py-2.5 px-3 bg-[#000000] hover:bg-[#63050b]/45 disabled:opacity-45 text-[#f4efe6] border border-[#d5b35e]/40 rounded-xl text-xs font-semibold transition-colors"
                    >
                      Export .txt
                    </button>
                    <button
                      type="button"
                      disabled={!activeChar}
                      onClick={handleExportActiveChatMd}
                      className="py-2.5 px-3 bg-[#000000] hover:bg-[#63050b]/45 disabled:opacity-45 text-[#d5b35e] border border-[#d5b35e]/40 rounded-xl text-xs font-semibold transition-colors"
                    >
                      Export .md
                    </button>
                  </div>
                </section>
              </div>
            ) : (
              <div className="space-y-4 pb-6">
                {/* 1. File Picker */}
                <section className="p-4 bg-[#171717] border border-[#63050b]/80 rounded-2xl space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-[#d5b35e]">
                        Choose JSON File
                      </h3>
                      <p className="text-xs text-[#f4efe6]/70 mt-0.5">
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
                        className="text-xs text-[#f4efe6]/65 hover:text-white shrink-0"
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
                    className="w-full py-3 px-4 bg-[#000000] hover:bg-[#63050b]/40 text-[#d5b35e] border border-dashed border-[#d5b35e]/55 rounded-xl text-xs font-semibold transition-colors"
                  >
                    {parsedImport
                      ? `Loaded: ${parsedImport.fileName} (Choose Another File)`
                      : 'Select .json File to Inspect'}
                  </button>
                </section>

                {/* 2. File Summary & Import Workflows */}
                {parsedImport && (
                  <>
                    <section className="p-4 bg-[#171717] border border-[#63050b]/80 rounded-2xl space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-[#d5b35e]">File Summary</h3>
                        <span className="px-2 py-0.5 rounded bg-[#63050b] border border-[#d5b35e]/35 text-[10px] font-semibold text-[#d5b35e]">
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
                        <div className="p-2 bg-[#000000] border border-[#63050b]/60 rounded-xl">
                          <div className="text-sm font-bold text-white">
                            {parsedImport.characters.length}
                          </div>
                          <div className="text-[10px] text-[#f4efe6]/60">Characters</div>
                        </div>
                        <div className="p-2 bg-[#000000] border border-[#63050b]/60 rounded-xl">
                          <div className="text-sm font-bold text-white">
                            {parsedImport.messages.length}
                          </div>
                          <div className="text-[10px] text-[#f4efe6]/60">Messages</div>
                        </div>
                        <div className="p-2 bg-[#000000] border border-[#63050b]/60 rounded-xl">
                          <div className="text-sm font-bold text-white">
                            {parsedImport.personas.length}
                          </div>
                          <div className="text-[10px] text-[#f4efe6]/60">Personas</div>
                        </div>
                        <div className="p-2 bg-[#000000] border border-[#63050b]/60 rounded-xl">
                          <div className="text-sm font-bold text-white">
                            {parsedImport.customSettingPresets.length}
                          </div>
                          <div className="text-[10px] text-[#f4efe6]/60">World Presets</div>
                        </div>
                      </div>

                      {parsedImport.exportedAt && (
                        <p className="text-[11px] text-[#f4efe6]/55">
                          Exported: {new Date(parsedImport.exportedAt).toLocaleString()}
                          {parsedImport.customModelsCount > 0
                            ? ` • Custom Models: ${parsedImport.customModelsCount}`
                            : ''}
                        </p>
                      )}
                    </section>

                    <section className="p-4 bg-[#171717] border border-[#63050b]/80 rounded-2xl space-y-3">
                      <h3 className="text-sm font-semibold text-[#d5b35e]">Import Action</h3>

                      <div className="space-y-2">
                        {parsedImport.exportType === 'full-backup' && (
                          <button
                            type="button"
                            onClick={() => setImportMode('full-backup')}
                            className={`w-full p-3 rounded-xl border text-left transition-colors ${
                              importMode === 'full-backup'
                                ? 'bg-[#63050b]/55 border-[#d5b35e] text-white'
                                : 'bg-[#000000] border-[#63050b]/70 text-[#f4efe6]/80 hover:border-[#d5b35e]/45'
                            }`}
                          >
                            <div className="text-xs font-semibold text-[#d5b35e]">
                              Import Full Backup (Replaces Current Library)
                            </div>
                            <div className="text-[11px] text-[#f4efe6]/65 mt-0.5">
                              Restores all characters, chats, Story Journals, personas, models,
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
                                ? 'bg-[#63050b]/55 border-[#d5b35e] text-white'
                                : 'bg-[#000000] border-[#63050b]/70 text-[#f4efe6]/80 hover:border-[#d5b35e]/45'
                            }`}
                          >
                            <div className="text-xs font-semibold text-[#d5b35e]">
                              Import Chosen Characters with Chats
                            </div>
                            <div className="text-[11px] text-[#f4efe6]/65 mt-0.5">
                              Adds selected characters, their messages, and Story Journals to your
                              existing library without deleting current characters.
                            </div>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setImportMode('characters-setup-only')}
                          className={`w-full p-3 rounded-xl border text-left transition-colors ${
                            importMode === 'characters-setup-only'
                              ? 'bg-[#63050b]/55 border-[#d5b35e] text-white'
                              : 'bg-[#000000] border-[#63050b]/70 text-[#f4efe6]/80 hover:border-[#d5b35e]/45'
                          }`}
                        >
                          <div className="text-xs font-semibold text-[#d5b35e]">
                            Import Chosen Characters as Available Characters (Start Fresh)
                          </div>
                          <div className="text-[11px] text-[#f4efe6]/65 mt-0.5">
                            Imports character sheets, memories, initial history, and opening
                            greeting only — ignoring saved chat history.
                          </div>
                        </button>
                      </div>

                      {importMode !== 'full-backup' && (
                        <div className="space-y-2 pt-1 border-t border-[#63050b]/60">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[#f4efe6]/75">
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
                                className="text-[11px] font-medium text-[#d5b35e] hover:text-white"
                              >
                                Select All
                              </button>
                              <span className="text-[#63050b]">•</span>
                              <button
                                type="button"
                                onClick={() => setSelectedImportCharIndexes([])}
                                className="text-[11px] font-medium text-[#f4efe6]/65 hover:text-white"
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
                              const hasJournal =
                                typeof rawChar?.journal === 'string' &&
                                rawChar.journal.trim().length > 0 &&
                                rawChar.journal.trim() !==
                                  (typeof rawChar?.history === 'string'
                                    ? rawChar.history.trim()
                                    : '');

                              return (
                                <label
                                  key={idx}
                                  className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl border cursor-pointer transition-colors ${
                                    isChecked
                                      ? 'bg-[#63050b]/35 border-[#d5b35e]/60'
                                      : 'bg-[#000000] border-[#63050b]/60 hover:border-[#d5b35e]/35'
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
                                      className="w-4 h-4 accent-[#9d0812] shrink-0"
                                    />
                                    <div className="min-w-0">
                                      <div className="text-xs font-medium text-white truncate">
                                        {charName}
                                      </div>
                                      <div className="text-[10px] text-[#f4efe6]/55">
                                        {importMode === 'characters-with-chats'
                                          ? `${msgCount} message${msgCount === 1 ? '' : 's'}${hasJournal ? ' • Has Story Journal' : ''}`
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
                        className="w-full py-2.5 px-4 bg-[#9d0812] hover:bg-[#63050b] disabled:opacity-45 text-white border border-[#d5b35e]/35 rounded-xl text-xs font-semibold transition-colors"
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
            className="fixed inset-0 bg-[#000000]/80 backdrop-blur-xs"
            onClick={() => {
              if (!isConfirmBusy) setConfirmDialog(null);
            }}
          />
          <div className="relative w-full max-w-sm bg-[#171717] border border-[#d5b35e]/45 rounded-2xl p-5 space-y-4 z-10 shadow-2xl">
            <h3 className="font-semibold text-base text-[#d5b35e]">{confirmDialog.title}</h3>
            <p className="text-xs text-[#f4efe6]/85 leading-relaxed">{confirmDialog.message}</p>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isConfirmBusy}
                onClick={() => setConfirmDialog(null)}
                className="px-3.5 py-2 bg-[#000000] hover:bg-[#63050b]/45 disabled:opacity-50 text-[#f4efe6]/85 border border-[#63050b] rounded-xl text-xs font-medium transition-colors"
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
                  className="px-3.5 py-2 bg-[#000000] hover:bg-[#63050b]/45 disabled:opacity-50 text-[#d5b35e] border border-[#d5b35e]/45 rounded-xl text-xs font-semibold transition-colors"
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
                className="px-4 py-2 bg-[#9d0812] hover:bg-[#63050b] disabled:opacity-50 text-white border border-[#d5b35e]/35 rounded-xl text-xs font-semibold transition-colors"
              >
                {isConfirmBusy ? 'Working...' : confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}