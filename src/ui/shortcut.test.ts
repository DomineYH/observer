import { expect, test } from 'vitest';
import { ignoreShortcut } from './shortcut';
import { talkKey } from './talk';

const key = (over: Partial<Parameters<typeof ignoreShortcut>[0]> = {}) => ({
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  target: { tagName: 'BODY' } as unknown as EventTarget,
  ...over,
});
const on = (tagName: string) => key({ target: { tagName } as unknown as EventTarget });

function withDocument(doc: Pick<Document, 'querySelector'> | undefined, fn: () => void) {
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'document');
  if (doc === undefined) Reflect.deleteProperty(globalThis, 'document');
  else Object.defineProperty(globalThis, 'document', { value: doc, configurable: true, writable: true });
  try {
    fn();
  } finally {
    if (prev) Object.defineProperty(globalThis, 'document', prev);
    else Reflect.deleteProperty(globalThis, 'document');
  }
}

test('B7: 단축키 무시 판정', () => {
  expect(ignoreShortcut(key())).toBe(false);
  expect(ignoreShortcut(key({ ctrlKey: true }))).toBe(true);
  expect(ignoreShortcut(key({ altKey: true }))).toBe(true);
  expect(ignoreShortcut(key({ metaKey: true }))).toBe(true);
  // Shift is the ×10/×5 multiplier, not a reason to ignore.
  expect(ignoreShortcut(Object.assign(key(), { shiftKey: true }))).toBe(false);
  for (const field of ['INPUT', 'SELECT', 'TEXTAREA']) expect(ignoreShortcut(on(field))).toBe(true);
  for (const other of ['BUTTON', 'CANVAS', 'BODY']) expect(ignoreShortcut(on(other))).toBe(false);
  expect(ignoreShortcut(key({ target: null }))).toBe(false);
});

test('열린 dialog가 있으면 단축키와 음성 키를 무시한다 (Node 환경 안전)', () => {
  withDocument(undefined, () => {
    expect(ignoreShortcut(key())).toBe(false);
    expect(talkKey({ ...key(), key: 'v', code: 'KeyV' })).toBe('talk');
  });

  const seen: string[] = [];
  const openDialog = { tagName: 'DIALOG' } as Element;
  withDocument(
    {
      querySelector: ((selector: string) => {
        seen.push(selector);
        return selector === 'dialog[open]' ? openDialog : null;
      }) as Document['querySelector'],
    },
    () => {
      for (const other of ['BUTTON', 'CANVAS', 'BODY']) expect(ignoreShortcut(on(other))).toBe(true);
      expect(ignoreShortcut(key({ target: null }))).toBe(true);
      expect(talkKey({ ...key(), key: 'v', code: 'KeyV' })).toBeNull();
      expect(talkKey({ ...key(), key: 'Enter', code: 'Enter' })).toBeNull();
    },
  );
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.every((s) => s === 'dialog[open]')).toBe(true);

  withDocument(
    {
      querySelector: (() => null) as Document['querySelector'],
    },
    () => {
      expect(ignoreShortcut(key())).toBe(false);
      expect(ignoreShortcut(on('BUTTON'))).toBe(false);
      expect(talkKey({ ...key(), key: 'v', code: 'KeyV' })).toBe('talk');
    },
  );
});
