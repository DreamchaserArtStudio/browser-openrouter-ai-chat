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
  type?: 'normal' | 'thought';
  content: string;
  timestamp: number;
}

export interface CustomModel {
  id?: number;
  slug: string;
  label?: string;
  createdAt: number;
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
  // Block 1: static base + active chat style + world setting
  // Block 2: character sheet + user persona + non-empty persistent memories + Story Journal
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

    const nonEmptyMemories = normalizeMemories(char.memories)
      .map((m) => m.trim())
      .filter(Boolean);
    const memoriesSection = nonEmptyMemories.length
      ? `\n\n--- KEY / PERSISTENT MEMORIES ---\n${nonEmptyMemories
          .map((m, idx) => `${idx + 1}. ${m}`)
          .join('\n')}`
      : '';

    const effectiveJournal = (char.journal || char.history || '').trim();
    const journalSection = effectiveJournal
      ? `\n\n--- STORY JOURNAL (BACKGROUND & KEY EVENTS SO FAR) ---\n${effectiveJournal}`
      : '';

    const characterAndJournalBlock = `--- ACTIVE CHARACTER SHEET ---
Name: ${char.name}
Gender: ${char.gender}
Appearance: ${char.appearance}
Personality: ${char.personality}

--- USER / PLAYER PERSONA ---
Name: ${persona.name}
Gender: ${persona.gender}
Personality: ${persona.personality}
Appearance: ${persona.appearance}${memoriesSection}${journalSection}`;

    return [
      {
        type: 'text',
        text: staticAndSettingBlock,
        cache_control: { type: 'ephemeral' },
      },
      {
        type: 'text',
        text: characterAndJournalBlock,
        cache_control: { type: 'ephemeral' },
      },
    ];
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

  // System instruction for Story Journal creation, incremental updates, and full rebuilds
  buildJournalSystemInstruction(charName: string, personaName: string): string {
    return `You are a concise story chronicler maintaining a compact canon memory log for an interactive roleplay between ${personaName} (player) and ${charName} (character).

Output & Length Rules:
- Write 2 to 4 short, dense paragraphs (target 140–240 words total; never exceed 280 words).
- Write in third-person past tense using ${personaName} and ${charName} by name.
- Output ONLY the narrative paragraphs. No title, headers, bullet points, word counts, or intro/outro remarks.

What to Preserve & Merge:
- Keep core backstory facts from the existing journal/history, established relationship status, emotional turning points, promises, secrets revealed, injuries, locations, key items, and unresolved plot threads.
- Fold new events chronologically into the existing chronicle, compressing older resolved details so the total length stays compact.

What to Omit:
- Cut small talk, moment-by-moment choreography, sensory filler, inner monologue nuances already reflected in actions, and verbatim dialogue quotes.`;
  },

  // User prompt payload for Story Journal generation
  buildJournalUserPrompt(existingJournal: string, formattedTranscript: string): string {
    return existingJournal
      ? `EXISTING JOURNAL (PRESERVE CORE CANON & COMPRESS):\n${existingJournal}\n\n---\nNEW EVENTS TO MERGE:\n${formattedTranscript}\n\nWrite the updated, compact Story Journal (2–4 short paragraphs, max 280 words):`
      : `STORY EVENTS TO SUMMARIZE:\n${formattedTranscript}\n\nWrite the compact Story Journal (2–4 short paragraphs, max 280 words):`;
  },

  // Minimal, single-purpose system message for suggested replies
  SUGGESTED_REPLIES_SYSTEM_PROMPT:
    'You are a creative fiction assistant. Output only the requested <option1> and <option2> tags.',

  // Cache-optimized Suggested Replies assembly (least mutable -> most mutable):
  // Part 1 (cache_control breakpoint): concise tag instructions + style + setting + player persona & brief character anchor
  // Part 2 (dynamic tail): non-empty persistent memories + last 2-3 non-thought messages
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
      `Write 2 contrasting, in-character first-person ("I") replies for ${persona.name} reacting to ${char.name}'s latest message (1-3 sentences each). Use *asterisks* for physical actions and "quotes" for spoken dialogue. Wrap strictly in <option1>...</option1> and <option2>...</option2> with no intro or outro text.`,
      `Chat Style (${stylePreset.label}): ${effectiveStylePrompt}`,
      ...(settingDesc ? [`Setting (${setting.name || 'Custom Setting'}): ${settingDesc}`] : []),
      `Player Persona: ${persona.name} (${persona.gender}; Personality: ${persona.personality}; Appearance: ${persona.appearance})\nCharacter: ${char.name} (Personality: ${char.personality})`,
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
                : sub.replace(/^\*+|\*+$/g, '');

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
  const [input, setInput] = useState('');
  const [streamingReply, setStreamingReply] = useState('');
  const [streamingType, setStreamingType] = useState<'normal' | 'thought'>('normal');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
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
  const fileInputRef = useRef<HTMLInputElement>(null);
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
  const isInnerThoughtCommand = input.trimStart().toLowerCase().startsWith('/i');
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
    setJournalStatus('');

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
        return `${speaker}: ${m.content}`;
      })
      .join('\n\n');

    const journalSystemInstruction = MODEL_PROMPTS.buildJournalSystemInstruction(
      char.name,
      charPersona.name
    );
    const userPromptContent = MODEL_PROMPTS.buildJournalUserPrompt(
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
            { role: 'system', content: journalSystemInstruction },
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
        speaker: m.role === 'user' ? charPersona.name : char.name,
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

  // --- Send Message or /i Inner Thoughts ---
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
    suggestionAbortRef.current?.abort();
    setSuggestions([]);
    setIsGeneratingSuggestions(false);

    const trimmed = rawText.trim();
    const isThought = trimmed.toLowerCase().startsWith('/i');
    const thoughtFocus = isThought ? trimmed.replace(/^\/i\s*/i, '').trim() : '';

    const charStyleId = resolveChatStyle(activeChar.chatStyle);
    const activeStyleConfig = styleConfigs[charStyleId];
    const activeChatModel = activeStyleConfig.model || FREE_MODELS[0].id;

    // Immediately show the loading response bubble and clear the input
    setInput('');
    setIsLoading(true);
    setStreamingReply('');
    setStreamingType(isThought ? 'thought' : 'normal');

    let updatedHistory = [...messages];

    if (!isThought) {
      const userMsg: ChatMessage = {
        characterId: activeCharId,
        role: 'user',
        type: 'normal',
        content: trimmed,
        timestamp: Date.now(),
      };
      const savedId = await db.messages.add(userMsg);
      updatedHistory = [...updatedHistory, { ...userMsg, id: savedId }];
      setMessages(updatedHistory);
    }

    const windowedMessages = getSlidingContextMessages(updatedHistory);
    const activeSetting = resolveCharacterSetting(activeChar, customSettingPresets);

    const systemContent: ChatApiContent = promptCachingEnabled
      ? MODEL_PROMPTS.buildMainChatSystemPromptParts(
          charStyleId,
          activeStyleConfig.prompt,
          activeSetting,
          activeChar,
          activeChatPersona
        )
      : MODEL_PROMPTS.buildMainChatSystemPrompt(
          charStyleId,
          activeStyleConfig.prompt,
          activeSetting,
          activeChar,
          activeChatPersona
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
            ? MODEL_PROMPTS.formatPastInnerThought(activeChar.name, m.content)
            : m.content,
      })),
    ];

    if (isThought) {
      apiMessages.push({
        role: 'user',
        content: MODEL_PROMPTS.buildInnerThoughtDirection(
          activeChar.name,
          activeChatPersona.name,
          thoughtFocus
        ),
      });
    }

    const sessionId = getOrCreateCharacterSessionId(activeCharId);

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

      if (fullText.trim()) {
        const assistantMsg: ChatMessage = {
          characterId: activeCharId,
          role: 'assistant',
          type: isThought ? 'thought' : 'normal',
          content: fullText.trim(),
          timestamp: Date.now(),
        };
        const aiId = await db.messages.add(assistantMsg);
        const finalHistory = [...updatedHistory, { ...assistantMsg, id: aiId }];
        setMessages(finalHistory);

        if (autoJournalEnabled && contextWindowSize > 0) {
          const cutoffIndex = Math.max(0, finalHistory.length - contextWindowSize);
          const outsideWindow = finalHistory.slice(0, cutoffIndex);
          const lastSummarizedId = activeChar.journalLastMessageId || 0;
          const unsummarizedOutsideCount = outsideWindow.filter(
            (m) => (m.id ?? 0) > lastSummarizedId
          ).length;

          if (unsummarizedOutsideCount >= JOURNAL_BATCH_THRESHOLD) {
            generateOrUpdateJournal(activeChar, finalHistory, { silent: true });
          }
        }

        if (!isThought && suggestionsEnabled) {
          fetchSuggestedReplies(activeChar, finalHistory, activeChatModel);
        }
      }
    } catch (err: any) {
      setError(err.message || 'Failed to generate response.');
    } finally {
      setStreamingReply('');
      setIsLoading(false);
    }
  };

  const handleQuickInnerThoughts = () => {
    if (isLoading || !activeChar) return;
    const currentInput = input.trim();
    if (!currentInput) {
      sendMessage('/i');
    } else if (currentInput.toLowerCase().startsWith('/i')) {
      sendMessage(currentInput);
    } else {
      sendMessage(`/i ${currentInput}`);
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

  // --- Backup Export & Import ---
  const handleExportBackup = async () => {
    setIsMenuOpen(false);
    const allChars = await db.characters.toArray();
    const allMsgs = await db.messages.toArray();
    const allCustomModels = await db.customModels.toArray();
    const allPersonas = await db.personas.orderBy('createdAt').toArray();
    const payload = {
      app: 'Dark Chat',
      version: 11,
      exportedAt: new Date().toISOString(),
      styleConfigs,
      summaryModel,
      suggestionsEnabled,
      contextWindowSize,
      autoJournalEnabled,
      promptCachingEnabled,
      personas: allPersonas,
      customSettingPresets,
      customModels: allCustomModels,
      characters: allChars.map((c) => ({
        ...c,
        memories: normalizeMemories(c.memories),
      })),
      messages: allMsgs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dark-chat-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const executeImportBackup = async (data: any, replaceAll: boolean) => {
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

      const importedPresets = normalizeCustomSettingPresets(data.customSettingPresets);
      if (replaceAll) {
        setCustomSettingPresets(importedPresets);
      } else if (importedPresets.length > 0) {
        setCustomSettingPresets((prev) => {
          const existingIds = new Set(prev.map((p) => p.id));
          const merged = [...prev];
          for (const preset of importedPresets) {
            if (!existingIds.has(preset.id)) {
              merged.push(preset);
              existingIds.add(preset.id);
            }
          }
          return merged;
        });
      }

      if (replaceAll) {
        await db.messages.clear();
        await db.characters.clear();
        await db.customModels.clear();
        await db.personas.clear();
      }

      const personaIdMap = new Map<number, number>();
      if (Array.isArray(data.personas)) {
        const existingPersonasBeforeImport = await db.personas.orderBy('createdAt').toArray();
        const hasDefaultAlready = existingPersonasBeforeImport.some((p) => p.isDefault);

        for (const rawPersona of data.personas) {
          if (!rawPersona || typeof rawPersona !== 'object') continue;
          const cleanName = typeof rawPersona.name === 'string' ? rawPersona.name.trim() : '';
          if (!cleanName) continue;
          const oldPersonaId = rawPersona.id;
          const shouldBeDefault =
            !hasDefaultAlready &&
            (Boolean(rawPersona.isDefault) || personaIdMap.size === 0);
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
          const existingPersonasBeforeImport = await db.personas.orderBy('createdAt').toArray();
          const alreadyExists = existingPersonasBeforeImport.find(
            (p) => p.name.toLowerCase() === cleanName.toLowerCase()
          );
          if (!alreadyExists) {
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
              isDefault: existingPersonasBeforeImport.length === 0,
              createdAt: Date.now(),
            });
          }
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
        const existingModels = await db.customModels.toArray();
        const existingSlugs = new Set(existingModels.map((m) => m.slug));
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

      const idMap = new Map<number, number>();
      const importedCharMaxNewMsgId = new Map<number, number>();

      const activePresetsPool = replaceAll
        ? importedPresets
        : (() => {
            const existingIds = new Set(customSettingPresets.map((p) => p.id));
            const merged = [...customSettingPresets];
            for (const preset of importedPresets) {
              if (!existingIds.has(preset.id)) {
                merged.push(preset);
                existingIds.add(preset.id);
              }
            }
            return merged;
          })();

      for (const rawChar of data.characters) {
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
          activePresetsPool
        );
        const importedMemories = normalizeMemories(charWithoutId.memories, charWithoutId);
        const mappedPersonaId =
          typeof charWithoutId.personaId === 'number'
            ? (personaIdMap.get(charWithoutId.personaId) ?? importedDefaultPersonaId)
            : importedDefaultPersonaId;

        const newId = await db.characters.add({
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
          createdAt: charWithoutId.createdAt || Date.now(),
        });
        if (typeof oldId === 'number') {
          idMap.set(oldId, newId);
        }
      }

      const fallbackCharId = (await db.characters.toCollection().first())?.id;
      for (const rawMsg of data.messages) {
        const { id: _ignored, ...msgWithoutId } = rawMsg;
        const mappedCharId = idMap.get(rawMsg.characterId) ?? fallbackCharId;
        if (mappedCharId !== undefined) {
          const newMsgId = await db.messages.add({
            ...msgWithoutId,
            characterId: mappedCharId,
            type: rawMsg.type || 'normal',
          });
          const prevMax = importedCharMaxNewMsgId.get(mappedCharId) ?? 0;
          if (newMsgId > prevMax) {
            importedCharMaxNewMsgId.set(mappedCharId, newMsgId);
          }
        }
      }

      for (const [, newCharId] of idMap.entries()) {
        const importedChar = await db.characters.get(newCharId);
        const importedJournal = (importedChar?.journal || '').trim();
        const importedHistory = (importedChar?.history || '').trim();
        if (importedJournal && importedJournal !== importedHistory) {
          const maxId = importedCharMaxNewMsgId.get(newCharId) ?? 0;
          await db.characters.update(newCharId, { journalLastMessageId: maxId });
        }
      }

      const refreshedChars = await db.characters.orderBy('createdAt').toArray();
      setCharacters(refreshedChars);
      if (refreshedChars.length > 0) {
        setActiveCharId(refreshedChars[0].id ?? null);
      }

      if (refreshedPersonas.length === 0) {
        openNewPersonaForm({ onboarding: true });
      } else {
        setIsPersonaOnboardingRequired(false);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to import JSON backup.');
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setIsMenuOpen(false);
    if (!file) return;

    try {
      const text = await file.text();
      const data = JSON.parse(text);

      if (!Array.isArray(data.characters) || !Array.isArray(data.messages)) {
        throw new Error('Invalid backup format: missing characters or messages array.');
      }

      setConfirmDialog({
        title: 'Import JSON Backup',
        message:
          'Choose whether to replace your entire current library with this backup, or merge it with your existing characters.',
        confirmLabel: 'Replace Library',
        secondaryLabel: 'Merge',
        onConfirm: () => executeImportBackup(data, true),
        onSecondary: () => executeImportBackup(data, false),
      });
    } catch (err: any) {
      setError(err.message || 'Failed to import JSON backup.');
    }
  };

  const activeWindowCount =
    contextWindowSize === 0 ? messages.length : Math.min(messages.length, contextWindowSize);
  const currentEffectiveJournal = (activeChar?.journal || activeChar?.history || '').trim();

  return (
    <div className="flex flex-col h-dvh bg-[#000000] text-[#f4efe6] font-sans overflow-hidden selection:bg-[#9d0812] selection:text-[#d5b35e]">
      {/* Hidden file input for JSON import */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleImportBackup}
        className="hidden"
      />

      {/* Top Navigation Bar */}
      <header className="flex items-center justify-between px-3 sm:px-4 py-2.5 bg-[#171717] border-b border-[#63050b]/80 shrink-0 z-20 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#000000] hover:bg-[#63050b]/40 text-[#f4efe6] rounded-lg border border-[#d5b35e]/35 hover:border-[#d5b35e]/70 text-xs font-medium shrink-0 transition-colors"
          >
            <span>Characters</span>
            <span className="px-1.5 py-0.2 bg-[#63050b] text-[#d5b35e] rounded text-[10px] font-semibold">
              {characters.length}
            </span>
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-widest text-[#d5b35e] shrink-0 hidden sm:inline">
                Dark Chat
              </span>
              <span className="text-[#9d0812] hidden sm:inline">•</span>
              <h1 className="font-semibold text-sm text-white truncate">
                {activeChar?.name || 'Loading...'}
              </h1>
              {activeChar && (
                <span className="px-1.5 py-0.5 rounded bg-[#63050b]/60 border border-[#d5b35e]/30 text-[10px] font-medium text-[#d5b35e] shrink-0">
                  {MODEL_PROMPTS.STYLE_PRESETS[activeStyleId].label}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right Controls: Journal Quick Button + Hamburger Menu */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openJournalModal}
            disabled={!activeChar}
            title="Open Story Journal"
            className="relative flex items-center gap-1.5 px-2.5 py-1.5 bg-[#000000] hover:bg-[#63050b]/40 disabled:opacity-40 text-[#d5b35e] rounded-lg border border-[#d5b35e]/35 hover:border-[#d5b35e]/70 text-xs font-medium transition-colors"
          >
            <span>Journal</span>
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
              className="relative p-2 bg-[#000000] hover:bg-[#63050b]/40 text-[#d5b35e] rounded-lg border border-[#d5b35e]/35 hover:border-[#d5b35e]/70 transition-colors"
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
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#63050b]/45 text-[#f4efe6] transition-colors"
                  >
                    Import JSON
                  </button>

                  <button
                    type="button"
                    onClick={handleExportBackup}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#63050b]/45 text-[#f4efe6] transition-colors"
                  >
                    Export JSON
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
        {messages.map((msg) => {
          const isThought = msg.type === 'thought';
          const isUser = msg.role === 'user';

          if (isThought) {
            return (
              <div key={msg.id} className="flex justify-start">
                <div className="max-w-2xl w-full sm:w-auto px-4 py-3 rounded-2xl rounded-bl-sm bg-[#171717] border border-[#d5b35e]/50 text-[#f4efe6] text-sm leading-relaxed whitespace-pre-wrap shadow-lg">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#d5b35e] mb-1.5">
                    <span>✦ INNER THOUGHTS</span>
                    {activeChar && (
                      <span className="text-[#d5b35e]/70 font-normal">
                        — {activeChar.name}
                      </span>
                    )}
                  </div>
                  <FormattedRoleplayText text={msg.content} isThought />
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
                className={`max-w-2xl px-4 py-3 rounded-2xl whitespace-pre-wrap leading-relaxed text-sm ${
                  isUser
                    ? 'bg-gradient-to-br from-[#9d0812] to-[#63050b] text-white border border-[#d5b35e]/30 rounded-br-sm shadow-md'
                    : 'bg-[#171717] border border-[#63050b]/75 text-[#f4efe6] rounded-bl-sm shadow-md'
                }`}
              >
                <FormattedRoleplayText text={msg.content} isUser={isUser} />
              </div>
            </div>
          );
        })}

        {/* Immediate Loading / Streaming Response Bubble */}
        {(isLoading || streamingReply) && (
          <div className="flex justify-start">
            {streamingType === 'thought' ? (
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
            <div className="flex items-center gap-2 text-xs text-[#d5b35e]/85 py-1.5">
              <span className="inline-block w-2 h-2 rounded-full bg-[#d5b35e] animate-pulse" />
              <span>Crafting suggested replies for {activeChatPersona.name}...</span>
            </div>
          ) : (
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

      {/* Bottom Input Area */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="p-2.5 sm:p-3 bg-[#171717] border-t border-[#63050b]/80 shrink-0"
      >
        {isInnerThoughtCommand && (
          <div className="text-[11px] text-[#d5b35e] mb-1.5 px-1 flex items-center justify-between">
            <span>
              ✦ Inner Thoughts mode — peeking into {activeChar?.name || 'character'}&apos;s mind
            </span>
          </div>
        )}

        <div className="flex items-end gap-2">
          <button
            type="button"
            onClick={handleQuickInnerThoughts}
            disabled={isLoading || !activeChar}
            title={`Peek into ${activeChar?.name || 'character'}'s inner thoughts (/i)`}
            className="px-3 py-2.5 bg-[#000000] hover:bg-[#63050b]/45 disabled:opacity-40 text-[#d5b35e] border border-[#d5b35e]/40 hover:border-[#d5b35e] rounded-xl text-xs font-semibold shrink-0 transition-colors"
          >
            ✦ /i
          </button>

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
            placeholder={`Reply as ${activeChatPersona.name}... (or tap ✦ /i for thoughts)`}
            className={`flex-1 px-3 py-2 bg-[#000000] border rounded-xl text-base sm:text-sm focus:outline-none resize-none transition-colors ${
              isInnerThoughtCommand
                ? 'border-[#d5b35e] text-[#f5e7be]'
                : 'border-[#63050b] focus:border-[#d5b35e] text-[#f4efe6]'
            }`}
          />

          <button
            type="submit"
            disabled={isLoading || !input.trim()}
            className={`px-4 sm:px-5 py-2.5 disabled:opacity-40 text-white font-semibold rounded-xl text-sm shrink-0 transition-colors border ${
              isInnerThoughtCommand
                ? 'bg-[#63050b] hover:bg-[#9d0812] border-[#d5b35e]/60 text-[#d5b35e]'
                : 'bg-[#9d0812] hover:bg-[#63050b] border-[#d5b35e]/35'
            }`}
          >
            {isLoading ? '...' : isInnerThoughtCommand ? 'Peek' : 'Send'}
          </button>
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
                  : 'Use Export JSON in the menu regularly to back up your stories.'}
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
                  : 'Use Export JSON in the menu regularly to back up your stories.'}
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