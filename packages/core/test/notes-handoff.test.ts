import { expect, it } from 'vitest';
import { splitNote, NOTE_HEADING } from '../src/execution/memory/notes';
import { handoffOf } from '../src';

it('[R136.1] entrega tras notas largas conserva los campos del agente', () => {
  const note = 'x'.repeat(1600);
  const out = splitNote([NOTE_HEADING, note, '<handoff>{"outputs":{"ruta":"a.txt"}}</handoff>'].join('\n'));
  expect(handoffOf(out.text)?.['outputs']).toEqual({ ruta: 'a.txt' });
  expect(out.note).toBe(note);
});
