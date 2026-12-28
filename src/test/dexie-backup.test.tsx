import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../App';
import { resetDarkChatDb, withTestDb } from './testDb';

async function captureDownloadedJson(trigger: () => Promise<void> | void): Promise<Record<string, any>> {
  let capturedBlob: Blob | null = null;
  const origCreateObjectURL = URL.createObjectURL;
  const origRevokeObjectURL = URL.revokeObjectURL;
  const clickSpy = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => {});

  URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
    capturedBlob = blob as Blob;
    return 'blob:test-export';
  });
  URL.revokeObjectURL = vi.fn();

  try {
    await trigger();
    await waitFor(() => {
      expect(capturedBlob).not.toBeNull();
    });
    const text = await (capturedBlob as unknown as Blob).text();
    return JSON.parse(text);
  } finally {
    clickSpy.mockRestore();
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  }
}

function attachMockFile(input: HTMLInputElement, name: string, payload: Record<string, any>) {
  const json = JSON.stringify(payload);
  const file = new File([json], name, { type: 'application/json' });
  if (typeof file.text !== 'function') {
    Object.defineProperty(file, 'text', {
      value: async () => json,
    });
  }
  fireEvent.change(input, { target: { files: [file] } });
}

async function seedSampleData() {
  localStorage.setItem('dc_defaults_seeded', 'true');
  localStorage.setItem('dc_api_key', 'sk-test-local-only');
  return withTestDb(async (db) => {
    const personaId = (await db.personas.add({
      name: 'Clara',
      gender: 'Female',
      personality: 'Sharp',
      appearance: 'Dark coat',
      background: 'Archivist',
      isDefault: true,
      createdAt: 1000,
    })) as number;

    const charAId = (await db.characters.add({
      name: 'Vesper',
      gender: 'Male',
      personality: 'Brooding',
      appearance: 'Tall',
      setting: 'Harbor city',
      settingPresetId: 'victorian',
      history: 'Long history.',
      memories: ['Met at midnight', '', ''],
      greeting: 'You are late.',
      chatStyle: 'dark',
      personaId,
      createdAt: 1000,
    })) as number;

    const charBId = (await db.characters.add({
      name: 'Noctis',
      gender: 'Male',
      personality: 'Calm',
      appearance: 'Silver hair',
      setting: 'Modern city',
      settingPresetId: 'contemporary',
      history: '',
      memories: ['', '', ''],
      greeting: 'Evening.',
      chatStyle: 'story',
      personaId,
      createdAt: 2000,
    })) as number;

    await db.messages.add({
      characterId: charAId,
      role: 'assistant',
      type: 'normal',
      content: 'You are late.',
      timestamp: 1100,
    });
    await db.messages.add({
      characterId: charAId,
      role: 'user',
      type: 'normal',
      content: 'I brought the key.',
      timestamp: 1200,
    });
    await db.messages.add({
      characterId: charBId,
      role: 'assistant',
      type: 'normal',
      content: 'Evening.',
      timestamp: 2100,
    });

    await db.stories.add({
      chatId: charAId,
      characterSlug: 'vesper',
      characterName: 'Vesper',
      title: 'The Midnight Key',
      storyText: 'Rain tapped the stone.\n<<<END_STORY>>>\n<<<SUMMARY>>>\nBrought the key.\n<<<END_SUMMARY>>>',
      summary: '',
      lastMessageCount: 2,
      isEdited: undefined as unknown as boolean,
      updatedAt: 1500,
    });
    await db.stories.add({
      chatId: charBId,
      characterSlug: 'noctis',
      characterName: 'Noctis',
      title: 'Evening Glass',
      storyText: 'A quiet glass rested on the table.',
      summary: 'Quiet evening.',
      lastMessageCount: 1,
      isEdited: true,
      updatedAt: 2500,
    });

    return { personaId, charAId, charBId };
  });
}

async function openExportImportModal(tab: 'export' | 'import') {
  fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
  fireEvent.click(screen.getByRole('button', { name: /Export \/ Import/i }));
  if (tab === 'import') {
    fireEvent.click(screen.getByRole('button', { name: /^Import$/i }));
  }
}

describe('Dexie stories backup export and import flows', () => {
  beforeEach(async () => {
    await resetDarkChatDb();
  });

  it('round-trips stories in full JSON backup, strips stray delimiters, and defaults isEdited to false', async () => {
    await seedSampleData();
    render(<App />);
    await screen.findByText('You are late.');

    await openExportImportModal('export');
    const exported = await captureDownloadedJson(() => {
      fireEvent.click(screen.getByRole('button', { name: /Download Full Backup/i }));
    });

    expect(Array.isArray(exported.stories)).toBe(true);
    expect(exported.stories).toHaveLength(2);
    const vesperStory = exported.stories.find((s: any) => s.characterName === 'Vesper');
    expect(vesperStory.storyText).toBe('Rain tapped the stone.');
    expect(vesperStory.summary).toBe('Brought the key.');
    expect(vesperStory.isEdited).toBe(false);

    // Clear DB completely and restore via Import Full Backup
    await resetDarkChatDb();
    fireEvent.click(screen.getByRole('button', { name: /^Import$/i }));
    const fileInput = document.querySelector('input[type="file"][accept*=".json"]') as HTMLInputElement;
    attachMockFile(fileInput, 'full-backup.json', {
      ...exported,
      stories: exported.stories.map((s: any) =>
        s.characterName === 'Vesper'
          ? { ...s, isEdited: undefined, storyText: `${s.storyText}\n<<<END_STORY>>>` }
          : s
      ),
    });

    await screen.findByText(/Stories: 2/i);
    fireEvent.click(screen.getByRole('button', { name: /Import Full Backup/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Restore Full Backup' }));
    const confirmBtn = await screen.findByRole('button', { name: 'Replace Library' });
    fireEvent.click(confirmBtn);

    await waitFor(async () => {
      const stories = await withTestDb((db) => db.stories.toArray());
      expect(stories).toHaveLength(2);
      const restoredVesper = stories.find((s) => s.characterName === 'Vesper');
      expect(restoredVesper?.isEdited).toBe(false);
      expect(restoredVesper?.storyText).toBe('Rain tapped the stone.');
    });
  });

  it('preserves existing Dexie stories when restoring an older full backup without stories', async () => {
    await seedSampleData();
    render(<App />);
    await screen.findByText('You are late.');

    const legacyBackup = {
      exportType: 'full-backup',
      app: 'Dark Chat',
      version: 11,
      characters: [
        {
          id: 99,
          name: 'LegacyChar',
          gender: 'Female',
          personality: 'Kind',
          appearance: 'Blue dress',
          setting: 'Village',
          greeting: 'Hello.',
          createdAt: 1000,
        },
      ],
      messages: [
        {
          id: 1,
          characterId: 99,
          role: 'assistant',
          type: 'normal',
          content: 'Hello.',
          timestamp: 1000,
        },
      ],
      personas: [
        {
          id: 1,
          name: 'Clara',
          gender: 'Female',
          personality: 'Sharp',
          appearance: 'Coat',
          isDefault: true,
          createdAt: 1000,
        },
      ],
    };

    await openExportImportModal('import');
    const fileInput = document.querySelector('input[type="file"][accept*=".json"]') as HTMLInputElement;
    attachMockFile(fileInput, 'legacy-backup.json', legacyBackup);

    await screen.findByText('File Summary');
    fireEvent.click(screen.getByRole('button', { name: 'Restore Full Backup' }));
    const confirmBtn = await screen.findByRole('button', { name: 'Replace Library' });
    fireEvent.click(confirmBtn);

    await screen.findByText('Hello.');
    await waitFor(async () => {
      const stories = await withTestDb((db) => db.stories.toArray());
      expect(stories).toHaveLength(2);
    });
  });

  it('includes matching stories on character-with-chats export/import and skips stories on setup-only', async () => {
    await seedSampleData();
    render(<App />);
    await screen.findByText('You are late.');

    await openExportImportModal('export');
    // Uncheck Noctis so only Vesper is exported
    const noctisLabel = screen.getByText('Noctis').closest('label');
    const noctisCheckbox = noctisLabel?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    if (noctisCheckbox.checked) {
      fireEvent.click(noctisCheckbox);
    }

    const withChatsExport = await captureDownloadedJson(() => {
      fireEvent.click(screen.getByRole('button', { name: /Export Selected \(1\) as JSON/i }));
    });
    expect(withChatsExport.stories).toHaveLength(1);
    expect(withChatsExport.stories[0].characterName).toBe('Vesper');

    // Switch export mode to Character Setups Only -> stories must be omitted
    fireEvent.click(screen.getByRole('button', { name: /Character Setups Only/i }));
    const setupOnlyExport = await captureDownloadedJson(() => {
      fireEvent.click(screen.getByRole('button', { name: /Export Selected \(1\) as JSON/i }));
    });
    expect(setupOnlyExport.stories).toBeUndefined();

    // Import Vesper with chats (with a detached slug-only story to verify remapping fallback)
    fireEvent.click(screen.getByRole('button', { name: /^Import$/i }));
    const fileInput = document.querySelector('input[type="file"][accept*=".json"]') as HTMLInputElement;
    attachMockFile(fileInput, 'vesper-with-chats.json', {
      ...withChatsExport,
      stories: [
        {
          characterSlug: 'vesper',
          characterName: 'Vesper',
          title: 'Slug Fallback Story',
          storyText: 'Imported via slug fallback.\n<<<END_STORY>>>',
          summary: 'Fallback summary.',
          lastMessageCount: 2,
          updatedAt: 5000,
        },
      ],
    });

    await screen.findByText(/Stories: 1/i);
    fireEvent.click(screen.getByRole('button', { name: /Import Chosen Characters with Chats/i }));
    fireEvent.click(screen.getByRole('button', { name: /Import 1 Character/i }));

    await waitFor(async () => {
      const stories = await withTestDb((db) => db.stories.toArray());
      const chars = await withTestDb((db) => db.characters.toArray());
      expect(stories).toHaveLength(3);
      const imported = stories.find((s) => s.title === 'Slug Fallback Story');
      expect(imported).toBeDefined();
      expect(imported?.isEdited).toBe(false);
      expect(imported?.storyText).toBe('Imported via slug fallback.');
      expect(chars.some((c) => c.id === imported?.chatId)).toBe(true);
    });

    // Character-setup-only import from a backup containing stories must NOT modify db.stories
    const beforeSetupOnly = await withTestDb((db) => db.stories.toArray());
    await openExportImportModal('import');
    const fileInput2 = document.querySelector('input[type="file"][accept*=".json"]') as HTMLInputElement;
    attachMockFile(fileInput2, 'vesper-setup.json', withChatsExport);

    await screen.findByText('File Summary');
    fireEvent.click(screen.getByRole('button', { name: /Available Characters \(Start Fresh\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Import 1 Character/i }));

    await waitFor(async () => {
      const chars = await withTestDb((db) => db.characters.toArray());
      expect(chars.length).toBeGreaterThanOrEqual(4);
    });
    const afterSetupOnly = await withTestDb((db) => db.stories.toArray());
    expect(afterSetupOnly).toEqual(beforeSetupOnly);
  });

  it('preserves prior journal text and watermark in Dexie when a journal update fails', async () => {
    localStorage.setItem('dc_defaults_seeded', 'true');
    localStorage.setItem('dc_api_key', 'sk-test-local-only');
    localStorage.setItem('dc_context_window_size', '0');

    const { charId, existingJournal } = await withTestDb(async (db) => {
      const personaId = (await db.personas.add({
        name: 'Clara',
        gender: 'Female',
        personality: 'Sharp',
        appearance: 'Coat',
        isDefault: true,
        createdAt: 1000,
      })) as number;

      const text = 'Existing canon journal entry before failure.';
      const charId = (await db.characters.add({
        name: 'Vesper',
        gender: 'Male',
        personality: 'Brooding',
        appearance: 'Tall',
        setting: 'Harbor',
        greeting: 'First line.',
        journal: text,
        journalLastMessageId: 1,
        journalUpdatedAt: 1500,
        journalStatus: 'ok',
        lastJournalError: '',
        chatStyle: 'dark',
        personaId,
        createdAt: 1000,
      })) as number;

      await db.messages.add({
        id: 1,
        characterId: charId,
        role: 'assistant',
        type: 'normal',
        content: 'First line.',
        timestamp: 1100,
      });
      await db.messages.add({
        id: 2,
        characterId: charId,
        role: 'user',
        type: 'normal',
        content: 'Second line to summarize.',
        timestamp: 1200,
      });

      return { charId, existingJournal: text };
    });

    let openRouterCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('default-setting-presets.json') || url.includes('default-characters.json')) {
        return new Response('[]', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://openrouter.ai/api/v1/chat/completions') {
        openRouterCalls += 1;
        return new Response(
          JSON.stringify({ error: { message: 'Upstream 503 with sk-1234567890abcdef' } }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected network call: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    await screen.findByText('First line.');

    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    fireEvent.click(screen.getByRole('button', { name: /Journal/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Update from New Events' }));

    await screen.findByText(/Last journal update failed/i, {}, { timeout: 4000 });
    expect(openRouterCalls).toBe(3);
    await waitFor(async () => {
      const char = await withTestDb((db) => db.characters.get(charId));
      expect(char?.journal).toBe(existingJournal);
      expect(char?.journalLastMessageId).toBe(1);
      expect(char?.journalUpdatedAt).toBe(1500);
      expect(char?.journalStatus).toBe('failed');
      expect(char?.lastJournalError).toContain('Upstream 503');
      expect(char?.lastJournalError).not.toContain('sk-1234567890abcdef');
    });
  });

  it('round-trips journal status metadata and fallbackSummaryModel safely while defaulting legacy backups', async () => {
    localStorage.setItem('dc_defaults_seeded', 'true');
    localStorage.setItem('dc_api_key', 'sk-test-local-only');
    localStorage.setItem('dc_fallback_summary_model', 'openrouter/free');

    await withTestDb(async (db) => {
      const personaId = (await db.personas.add({
        name: 'Clara',
        gender: 'Female',
        personality: 'Sharp',
        appearance: 'Coat',
        isDefault: true,
        createdAt: 1000,
      })) as number;

      const charId = (await db.characters.add({
        name: 'Vesper',
        gender: 'Male',
        personality: 'Brooding',
        appearance: 'Tall',
        setting: 'Harbor',
        greeting: 'Still here.',
        journal: 'Canon summary.',
        journalLastMessageId: 1,
        journalUpdatedAt: 2000,
        journalStatus: 'failed',
        lastJournalError: 'Rate limited Bearer mySecretTok',
        chatStyle: 'dark',
        personaId,
        createdAt: 1000,
      })) as number;

      await db.messages.add({
        id: 1,
        characterId: charId,
        role: 'assistant',
        type: 'normal',
        content: 'Still here.',
        timestamp: 1100,
      });
    });

    render(<App />);
    await screen.findByText('Still here.');

    await openExportImportModal('export');
    const exported = await captureDownloadedJson(() => {
      fireEvent.click(screen.getByRole('button', { name: /Download Full Backup/i }));
    });
    expect(exported.fallbackSummaryModel).toBe('openrouter/free');

    // Restore a backup containing a failed character (sanitizing secret) and a pending character (coerced to ok)
    fireEvent.click(screen.getByRole('button', { name: /^Import$/i }));
    const fileInput = document.querySelector('input[type="file"][accept*=".json"]') as HTMLInputElement;
    attachMockFile(fileInput, 'journal-status-backup.json', {
      ...exported,
      characters: [
        exported.characters[0],
        {
          ...exported.characters[0],
          id: 777,
          name: 'PendingChar',
          journalStatus: 'pending',
          lastJournalError: 'should clear',
        },
        {
          id: 888,
          name: 'LegacyNoStatus',
          gender: 'Female',
          personality: 'Calm',
          appearance: 'Cloak',
          setting: 'Inn',
          greeting: 'Welcome.',
          createdAt: 3000,
        },
      ],
    });

    await screen.findByText('File Summary');
    fireEvent.click(screen.getByRole('button', { name: 'Restore Full Backup' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Replace Library' }));

    await waitFor(async () => {
      const chars = await withTestDb((db) => db.characters.toArray());
      const vesper = chars.find((c) => c.name === 'Vesper');
      const pending = chars.find((c) => c.name === 'PendingChar');
      const legacy = chars.find((c) => c.name === 'LegacyNoStatus');

      expect(vesper?.journalStatus).toBe('failed');
      expect(vesper?.lastJournalError).toBe('Rate limited Bearer [redacted]');
      expect(vesper?.journal).toBe('Canon summary.');

      expect(pending?.journalStatus).toBe('ok');
      expect(pending?.lastJournalError).toBe('');

      expect(legacy?.journalStatus).toBe('ok');
      expect(legacy?.lastJournalError).toBe('');
    });
  });
});
