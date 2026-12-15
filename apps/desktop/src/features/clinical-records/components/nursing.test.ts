import { expect, it } from 'vitest';
import { careEditor, catalog, encounterIssue } from '../../../../../api/clinic-web/care.js';

it.each(['Enfermagem (auxiliar)', 'Enfermagem (técnico)'])(
  'exige supervisão e omite cuidados não realizados em %s',
  (area) => {
    const root = document.createElement('div');
    const save = careEditor(root, area, 'Coren fictício');
    const choose = (label: string, value: string) => {
      const input = [...root.querySelectorAll('select')].find((el) =>
        el.parentElement?.firstChild?.textContent?.startsWith(label),
      );
      if (!input) throw new Error(label);
      input.value = value;
      input.dispatchEvent(new Event('change'));
    };
    expect(root.textContent).not.toContain('Processo de enfermagem');
    choose('Modelo clínico', 'Checagem de cuidados sob supervisão');
    expect(() => save('')).toThrow('Enfermeiro supervisor');
    choose('Execução do cuidado', 'Realizado');
    choose('Intercorrências', 'Não observadas');
    for (const field of root.querySelectorAll<HTMLTextAreaElement>('textarea:required'))
      field.value = 'Conteúdo sintético';
    expect(save('')).toContain('Horário, cuidado executado');
    choose('Execução do cuidado', 'Recusado');
    expect(() => save('')).toThrow('Motivo');
    for (const field of root.querySelectorAll<HTMLTextAreaElement>('textarea:required'))
      field.value = 'Registro fictício';
    expect(save('', true).fields).not.toHaveProperty('Horário, cuidado executado e resposta');
    expect(save('')).not.toContain('Horário, cuidado executado');
  },
);
it('limita o processo ao enfermeiro e exige revisão quando há alteração do plano', () => {
  const area = 'Enfermagem (enfermeiro)';
  expect(catalog('Enfermagem').map((m) => m.title)).not.toContain('Processo de enfermagem');
  expect(catalog(area).map((m) => m.title)).toContain('Processo de enfermagem');
  const fields = {
    'Avaliação atual e referência ao plano': 'Exemplo',
    'Resultados observados em relação às metas': 'Teste',
    'Revisão do plano': 'Alterar',
    'Orientações, comunicação e próximos passos': 'Retorno',
  };
  expect(encounterIssue('Evolução de enfermagem', 'Presencial', fields)).toContain(
    'Diagnósticos revistos',
  );
  expect(
    encounterIssue('Evolução de enfermagem', 'Presencial', {
      ...fields,
      'Revisão do plano': 'Manter',
    }),
  ).toBeUndefined();
});
