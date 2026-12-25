export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

export interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionResultListLike {
  readonly length: number;
  [index: number]: SpeechRecognitionResultLike;
}

export interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultListLike;
}

export interface SpeechRecognitionErrorEventLike {
  readonly error: string;
  readonly message?: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export type SpeechRecognitionConstructorLike = new () => SpeechRecognitionLike;

interface SpeechWindowLike extends Window {
  SpeechRecognition?: SpeechRecognitionConstructorLike;
  webkitSpeechRecognition?: SpeechRecognitionConstructorLike;
}

export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructorLike | null {
  if (typeof window === 'undefined') return null;
  const speechWindow = window as SpeechWindowLike;
  const Ctor = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
  return typeof Ctor === 'function' ? Ctor : null;
}

export function getDictationLanguage(): string {
  if (typeof document !== 'undefined' && document.documentElement?.lang?.trim()) {
    return document.documentElement.lang.trim();
  }
  if (typeof navigator !== 'undefined' && navigator.language?.trim()) {
    return navigator.language.trim();
  }
  return 'en-US';
}

export function mapSpeechRecognitionError(errorCode: string): string {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission denied. Allow microphone access in your browser to dictate.';
    case 'no-speech':
      return 'No speech detected. Tap the mic to try again.';
    case 'audio-capture':
      return 'No microphone detected or audio capture failed.';
    case 'aborted':
      return '';
    case 'network':
      return 'Dictation requires a network connection in this browser.';
    default:
      return 'Dictation stopped unexpectedly. You can keep typing.';
  }
}

export function insertDictationTranscript(
  currentText: string,
  transcript: string,
  selectionStart?: number | null,
  selectionEnd?: number | null
): { nextText: string; nextCursor: number } {
  const clean = transcript.trim();
  const len = currentText.length;
  const rawStart =
    typeof selectionStart === 'number' && Number.isFinite(selectionStart) ? selectionStart : len;
  const rawEnd =
    typeof selectionEnd === 'number' && Number.isFinite(selectionEnd) ? selectionEnd : rawStart;
  const start = Math.max(0, Math.min(len, Math.min(rawStart, rawEnd)));
  const end = Math.max(0, Math.min(len, Math.max(rawStart, rawEnd)));

  if (!clean) {
    return { nextText: currentText, nextCursor: end };
  }

  const before = currentText.slice(0, start);
  const after = currentText.slice(end);
  const startsWithPunct = /^[,.;:!?\])]/.test(clean);
  const leadingSpace =
    before.length > 0 && !/\s$/.test(before) && !startsWithPunct ? ' ' : '';
  const trailingSpace =
    after.length > 0 && !/^\s/.test(after) && !/^[,.;:!?\])]/.test(after) ? ' ' : '';

  const nextText = `${before}${leadingSpace}${clean}${trailingSpace}${after}`;
  const nextCursor = before.length + leadingSpace.length + clean.length;
  return { nextText, nextCursor };
}
