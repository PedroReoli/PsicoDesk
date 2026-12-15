import { it, expect } from 'vitest';
import { consultationXML, tissExample, tissInput } from './tiss.js';
import { createHash } from 'node:crypto';
it('preserva centavos, ordem do hash e horário de Brasília na guia', () => {
  const xml = consultationXML(tissInput.parse(tissExample), 1099, new Date('2026-01-02T01:15:00Z'));
  expect(xml).toContain('>10.99<');
  expect(xml).toContain('>2026-01-01</ans:dataRegistroTransacao>');
  expect(xml).toContain('>22:15:00<');
  const values = xml.split('<ans:epilogo>')[0]!.replace(/<[^>]+>/g, '');
  expect(xml).toContain(
    '<ans:hash>' + createHash('md5').update(values).digest('hex') + '</ans:hash>',
  );
  expect(() => tissInput.parse({ ...tissExample, numeroCarteira: '<script>' })).toThrow();
});
