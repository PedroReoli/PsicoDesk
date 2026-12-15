import { expect, it } from 'vitest';
import { careEditor, catalog, encounterIssue } from '../../../../../api/clinic-web/care.js';

it('conserva os rascunhos por etapa e exclui dentes ocultos do texto e da API', () => {
  const root = document.createElement('div');
  const save = careEditor(root, 'Odontologia', 'CRO de teste');
  const choose = (name: string, value: string) => {
    const control = [...root.querySelectorAll('select')].find((input) =>
      input.parentElement?.firstChild?.textContent?.startsWith(name),
    );
    if (!control) throw new Error(name);
    control.value = value;
    control.dispatchEvent(new Event('change'));
  };
  const click = (name: string) => {
    const target = [...root.querySelectorAll('button')].find((el) => el.textContent === name);
    if (!target) throw new Error(name);
    target.click();
  };
  const write = (note: string) => {
    const input = root.querySelector<HTMLInputElement>('.hl-teeth input[type=text]');
    if (!input) throw new Error('Descrição ausente');
    input.value = note;
    input.dispatchEvent(new Event('input'));
  };
  choose('Modelo clínico', 'Exame odontológico');
  choose('Local do registro', 'Dentes');
  for (const input of root.querySelectorAll('textarea')) input.value = 'Exame fictício';
  expect(() => save('')).toThrow('Odontograma');
  click('16');
  click('Oclusal');
  expect(() => save('')).toThrow('16');
  write('Descrição reservada');
  click('81');
  write('Outro achado');
  expect(save('')).toContain('81 | Elemento inteiro | Outro achado');
  click('Remover do registro');
  expect(save('')).not.toContain('Outro achado');
  choose('Modelo clínico', 'Plano de tratamento odontológico');
  expect(root.textContent).not.toContain('Descrição reservada');
  choose('Modelo clínico', 'Exame odontológico');
  expect(save('', true).fields.Odontograma).toBe('16 | Oclusal | Descrição reservada');
  choose('Local do registro', 'Região bucal');
  expect(save('', true).fields).not.toHaveProperty('Odontograma');
  expect(save('')).not.toContain('Descrição reservada');
  expect(catalog('Medicina').some((m) => m.title === 'Exame odontológico')).toBe(false);
});

it('valida as decisões parciais, justificativas e combinações de faces', () => {
  const title = 'Plano de tratamento odontológico';
  const fields = {
    'Local do registro': 'Dentes',
    Odontograma: '11 | Palatina, Incisal | Teste',
    'Alternativas discutidas, benefícios, riscos e limitações': 'Teste',
    'Procedimentos propostos, etapas, técnicas e materiais': 'Teste',
    'Decisão informada': 'Aceite parcial',
    'Escolha, responsável e referência ao termo': 'Teste',
    'Continuidade e revisão do plano': 'Teste',
  };
  expect(encounterIssue(title, 'Presencial', fields)).toContain('Itens não aceitos');
  const complete = { ...fields, 'Itens não aceitos, dúvidas e providências': 'Teste' };
  expect(encounterIssue(title, 'Presencial', complete)).toBeUndefined();
  for (const code of [
    '11 | Oclusal',
    '81 | Palatina',
    '36 | Distal, Distal',
    '55 | Incisal',
    '16 | Elemento inteiro, Mesial',
    '99 | Mesial',
  ]) {
    expect(
      encounterIssue(title, 'Presencial', { ...complete, Odontograma: code + ' | Teste' }),
    ).toBeTruthy();
  }
  expect(
    encounterIssue('Ausência em Odontologia', 'Registro documental', {
      'Situação da falta': 'Com justificativa',
    }),
  ).toContain('Justificativa');
});
