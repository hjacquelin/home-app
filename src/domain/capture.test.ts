import { describe, expect, it } from 'vitest';
import { captureText } from './capture.ts';

describe('Capture wording', () => {
  it('accepts a fragment and retains its wording and whitespace', () => {
    const wording = '  Hill after the rain?\nlook again  ';
    expect(captureText(wording)).toBe(wording);
  });

  it.each(['', ' \t\n ', null, 42])('rejects a missing thought (%j)', (value) => {
    expect(captureText(value)).toBeNull();
  });
});
