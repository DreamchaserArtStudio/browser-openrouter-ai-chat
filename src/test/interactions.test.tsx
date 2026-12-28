import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../App';
import { createJsonResponse } from './setup';
import { resetDarkChatDb, withTestDb } from './testDb';

class MockSpeechRecognition {
  static instances: MockSpeechRecognition[] = [];
  lang = '';
  continuous = false;
  interimResults = false;
  onresult: ((event: any) => void) | null = null;
  onerror: ((event: any) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
  abort = vi.fn();

  constructor() {
    MockSpeechRecognition.instances.push(this);
  }
}

async function seedTwoChats() {
  localStorage.setItem('dc_defaults_seeded', 'true');
  localStorage.setItem('dc_api_key', 'sk-test-local-only');
  localStorage.setItem('dc_suggestions_enabled', 'true');
  return withTestDb(async (db) => {
    const personaId = (await db.personas.add({
      name: 'Clara',
      gender: 'Female',
      personality: 'Bold',
      appearance: 'Coat',
      isDefault: true,
      createdAt: 1000,
    })) as number;

    const charAId = (await db.characters.add({
      name: 'Vesper',
      gender: 'Male',
      personality: 'Brooding',
      appearance: 'Tall',
      setting: 'Harbor',
      greeting: 'Welcome back.',
      chatStyle: 'dark',
      personaId,
      createdAt: 1000,
    })) as number;

    const charBId = (await db.characters.add({
      name: 'Noctis',
      gender: 'Male',
      personality: 'Quiet',
      appearance: 'Silver hair',
      setting: 'Tower',
      greeting: 'The moon is high.',
      chatStyle: 'story',
      personaId,
      createdAt: 2000,
    })) as number;

    await db.messages.add({
      characterId: charAId,
      role: 'assistant',
      type: 'normal',
      content: 'Welcome back.',
      timestamp: 1100,
    });
    await db.messages.add({
      characterId: charBId,
      role: 'assistant',
      type: 'normal',
      content: 'The moon is high.',
      timestamp: 2100,
    });

    return { personaId, charAId, charBId };
  });
}

function mockOpenRouterChatAndSuggestions(replyText: string, suggestions: [string, string]) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('default-setting-presets.json') || url.includes('default-characters.json')) {
        return createJsonResponse([]);
      }
      if (url === 'https://openrouter.ai/api/v1/chat/completions') {
        const body = JSON.parse(String(init?.body || '{}'));
        if (body.stream === true) {
          const sse =
            `data: ${JSON.stringify({ choices: [{ delta: { content: replyText } }] })}\n\n` +
            `data: [DONE]\n\n`;
          return new Response(sse, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }
        return createJsonResponse({
          choices: [
            {
              message: {
                content: `<option1>${suggestions[0]}</option1>\n<option2>${suggestions[1]}</option2>`,
              },
            },
          ],
        });
      }
      throw new Error(`Unexpected live network call blocked in tests: ${url}`);
    })
  );
}

describe('UI component interactions', () => {
  beforeEach(async () => {
    MockSpeechRecognition.instances = [];
    delete (window as any).SpeechRecognition;
    delete (window as any).webkitSpeechRecognition;
    await resetDarkChatDb();
  });

  it('renders prominent Regenerate/Edit labels and icon-only Copy/Fork with accessible labels on AI headers', async () => {
    await seedTwoChats();
    render(<App />);
    await screen.findByText('Welcome back.');

    const copyBtn = screen.getByRole('button', { name: 'Copy message' });
    const forkBtn = screen.getByRole('button', { name: 'Fork chat from this message' });
    const regenBtn = screen.getByRole('button', { name: 'Regenerate response' });
    const editBtn = screen.getByRole('button', { name: 'Edit latest response' });

    // Copy & Fork are icon-only (no "Copy" / "Fork" visible text)
    expect(copyBtn.textContent?.trim()).toBe('');
    expect(forkBtn.textContent?.trim()).toBe('⑂');
    expect(copyBtn).toHaveAttribute('title', 'Copy message');
    expect(forkBtn).toHaveAttribute('title', 'Fork chat into a new branch from this message');

    // Regenerate & Edit remain prominent with visible labels
    expect(regenBtn).toHaveTextContent('Regenerate');
    expect(editBtn).toHaveTextContent('Edit');
  });

  it('loads suggested reply into composer on Edit without sending, and sends immediately on card click', async () => {
    await seedTwoChats();
    mockOpenRouterChatAndSuggestions('A fair question.', [
      'I never stopped looking for you.',
      'Tell me what happened first.',
    ]);

    render(<App />);
    await screen.findByText('Welcome back.');

    const composer = screen.getByPlaceholderText(/Reply as Clara/i) as HTMLTextAreaElement;
    fireEvent.change(composer, { target: { value: 'I came back.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await screen.findByText('I never stopped looking for you.');
    await screen.findByText('Tell me what happened first.');

    // Click Edit on suggestion 1 -> populates & focuses composer without sending
    const countBeforeEdit = await withTestDb((db) => db.messages.count());
    expect(countBeforeEdit).toBe(4);
    fireEvent.click(screen.getByRole('button', { name: 'Edit suggested reply 1' }));
    expect(composer.value).toBe('I never stopped looking for you.');
    await waitFor(() => {
      expect(document.activeElement).toBe(composer);
    });
    expect(await withTestDb((db) => db.messages.count())).toBe(countBeforeEdit);

    // Clear draft so suggestion cards reappear, then click suggestion 2 body -> sends immediately
    fireEvent.change(composer, { target: { value: '' } });
    const secondCard = await screen.findByText('Tell me what happened first.');
    fireEvent.click(secondCard);

    await waitFor(async () => {
      const msgs = await withTestDb((db) => db.messages.toArray());
      expect(msgs.some((m) => m.role === 'user' && m.content === 'Tell me what happened first.')).toBe(
        true
      );
      expect(msgs.filter((m) => m.role === 'assistant' && m.content === 'A fair question.')).toHaveLength(
        2
      );
    });
    await screen.findByText('I never stopped looking for you.');
  });

  it('hides the mic button when Web Speech API is unsupported', async () => {
    await seedTwoChats();
    render(<App />);
    await screen.findByText('Welcome back.');

    expect(
      screen.queryByRole('button', { name: /voice dictation/i })
    ).not.toBeInTheDocument();
  });

  it('inserts finalized dictation without auto-sending and aborts recognition on chat switch and unmount', async () => {
    (window as any).webkitSpeechRecognition = MockSpeechRecognition;
    await seedTwoChats();

    const { unmount } = render(<App />);
    await screen.findByText('Welcome back.');

    const micBtn = await screen.findByRole('button', { name: 'Start voice dictation' });
    fireEvent.click(micBtn);
    expect(MockSpeechRecognition.instances).toHaveLength(1);
    const rec1 = MockSpeechRecognition.instances[0];
    expect(rec1.start).toHaveBeenCalledTimes(1);

    act(() => {
      rec1.onresult?.({
        resultIndex: 0,
        results: [
          Object.assign([{ transcript: 'Spoken line', confidence: 0.9 }], {
            isFinal: true,
            length: 1,
          }),
        ],
      });
    });

    const composer = screen.getByPlaceholderText(/Reply as Clara/i) as HTMLTextAreaElement;
    expect(composer.value).toBe('Spoken line');
    expect(await withTestDb((db) => db.messages.count())).toBe(2);

    // Switching chats must abort the active recognition instance
    fireEvent.click(screen.getByRole('button', { name: /Characters/i }));
    fireEvent.click(screen.getByText('Noctis'));
    await screen.findByText('The moon is high.');
    expect(rec1.abort).toHaveBeenCalledTimes(1);

    // Start a fresh dictation session and verify unmount aborts it
    fireEvent.click(screen.getByRole('button', { name: 'Start voice dictation' }));
    expect(MockSpeechRecognition.instances).toHaveLength(2);
    const rec2 = MockSpeechRecognition.instances[1];
    unmount();
    expect(rec2.abort).toHaveBeenCalledTimes(1);
  });

  it('renders failed journal badge and retry indicator, retries via Update from New Events, and exposes Rebuild Full Journal', async () => {
    localStorage.setItem('dc_defaults_seeded', 'true');
    localStorage.setItem('dc_api_key', 'sk-test-local-only');
    localStorage.setItem('dc_context_window_size', '0');

    const { charId } = await withTestDb(async (db) => {
      const personaId = (await db.personas.add({
        name: 'Clara',
        gender: 'Female',
        personality: 'Bold',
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
        greeting: 'Welcome back.',
        journal: 'Prior canon summary.',
        journalLastMessageId: 1,
        journalUpdatedAt: 1000,
        journalStatus: 'failed',
        lastJournalError: 'Rate limited by provider (HTTP 429).',
        chatStyle: 'dark',
        personaId,
        createdAt: 1000,
      })) as number;

      await db.messages.add({
        id: 1,
        characterId: charId,
        role: 'assistant',
        type: 'normal',
        content: 'Welcome back.',
        timestamp: 1100,
      });
      await db.messages.add({
        id: 2,
        characterId: charId,
        role: 'user',
        type: 'normal',
        content: 'I brought the ledger.',
        timestamp: 1200,
      });

      return { charId };
    });

    const journalRequests: any[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (url === 'https://openrouter.ai/api/v1/chat/completions') {
          journalRequests.push(JSON.parse(String(init?.body || '{}')));
          return createJsonResponse({
            choices: [
              {
                message: { content: 'Clara delivered the ledger to Vesper at the harbor.' },
                finish_reason: 'stop',
              },
            ],
          });
        }
        throw new Error(`Unexpected live network call blocked in tests: ${url}`);
      })
    );

    render(<App />);
    await screen.findByText('Welcome back.');

    // Header shows compact failed indicator and Retry button
    const failedBadge = screen.getByRole('button', { name: 'Journal update failed — open Journal' });
    const headerRetryBtn = screen.getByRole('button', { name: 'Retry journal update' });
    expect(failedBadge).toBeInTheDocument();
    expect(headerRetryBtn).toBeInTheDocument();

    // Open Journal modal -> shows Failed pill, sanitized error alert, Retry Update, Update from New Events, and Rebuild Full Journal
    fireEvent.click(failedBadge);
    expect(await screen.findByLabelText('Journal status: failed')).toHaveTextContent(/Failed/i);
    expect(screen.getByText(/Rate limited by provider \(HTTP 429\)\./i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Update from New Events' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rebuild Full Journal' })).toBeInTheDocument();

    // Trigger retry from the Journal modal alert
    fireEvent.click(screen.getByRole('button', { name: 'Retry Update' }));

    await waitFor(async () => {
      const char = await withTestDb((db) => db.characters.get(charId));
      expect(char?.journalStatus).toBe('ok');
      expect(char?.lastJournalError).toBe('');
      expect(char?.journalLastMessageId).toBe(2);
      expect(char?.journal).toBe('Clara delivered the ledger to Vesper at the harbor.');
    });

    expect(journalRequests).toHaveLength(1);
    expect(screen.getByLabelText('Journal status: ok')).toHaveTextContent(/Synced/i);
    expect(
      screen.queryByRole('button', { name: 'Retry journal update' })
    ).not.toBeInTheDocument();
  });

  it('moves total character count into Characters modal and shows active message count next to style pill', async () => {
    await seedTwoChats();
    render(<App />);
    await screen.findByText('Welcome back.');

    const charsBtn = screen.getByRole('button', { name: 'Characters' });
    expect(charsBtn.textContent?.trim()).toBe('Characters');
    expect(screen.getByLabelText('1 message')).toHaveTextContent('1');

    fireEvent.click(charsBtn);
    const dialog = await screen.findByRole('dialog', { name: 'Characters' });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByLabelText('2 characters')).toHaveTextContent('2');
  });

  it('auto-scrolls the active character card into center view when Characters modal opens without focusing search or re-scrolling on typing', async () => {
    await seedTwoChats();
    const origScrollIntoView = HTMLElement.prototype.scrollIntoView;
    const scrollSpy = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollSpy;

    try {
      render(<App />);
      await screen.findByText('Welcome back.');
      scrollSpy.mockClear();

      fireEvent.click(screen.getByRole('button', { name: 'Characters' }));
      await screen.findByRole('dialog', { name: 'Characters' });

      expect(scrollSpy).toHaveBeenCalledTimes(1);
      expect(scrollSpy).toHaveBeenCalledWith({ block: 'center', behavior: 'auto' });
      const scrolledEl = scrollSpy.mock.instances[0] as HTMLElement;
      expect(scrolledEl.textContent).toContain('Vesper');

      const searchInput = screen.getByLabelText('Search characters');
      expect(document.activeElement).not.toBe(searchInput);

      fireEvent.change(searchInput, { target: { value: 'Ves' } });
      expect(scrollSpy).toHaveBeenCalledTimes(1);
    } finally {
      HTMLElement.prototype.scrollIntoView = origScrollIntoView;
    }
  });
});
