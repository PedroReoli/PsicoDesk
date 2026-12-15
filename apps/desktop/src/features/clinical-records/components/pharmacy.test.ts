import { expect, it } from 'vitest';
import { catalog, encounterIssue, reportModels } from '../../../../../api/clinic-web/care.js';

it('mantém a conciliação compartilhada e reserva o relatório farmacêutico ao perfil específico', () => {
  for (const area of ['Medicina', 'Enfermagem (enfermeiro)', 'Farmácia']) {
    const titles = catalog(area).map((model) => model.title);
    expect(titles).toContain('Conciliação de medicamentos');
    expect(titles.includes('Conciliação farmacêutica')).toBe(area === 'Farmácia');
    expect(reportModels(area).some((model) => model.title === 'Relatório farmacêutico')).toBe(
      area === 'Farmácia',
    );
  }
});

it('exige a comunicação das pendências e impede guardar decisões ocultas', () => {
  const title = 'Conciliação farmacêutica';
  const model = catalog('Farmácia').find((m) => m.title === title);
  if (!model?.rules) throw new Error('Modelo sem regras');
  const fields: Record<string, string> = Object.fromEntries(
    Object.entries(model.rules)
      .filter(([, rule]) => !rule.when)
      .map(([field]) => [field, 'Teste']),
  );
  fields['Resultado da conferência'] = 'Pendências';
  const issue = () => encounterIssue(title, 'Presencial', fields);
  expect(issue()).toContain('Diferenças ou lacunas');
  fields['Diferenças ou lacunas e comunicação com a equipe'] = 'Sem resposta';
  expect(issue()).toContain('Próxima ação');
  fields['Próxima ação, responsável e prazo'] = 'Equipe de teste fará novo contato amanhã';
  expect(issue()).toBeUndefined();
  fields['Esclarecimentos e decisão documentada'] = 'Não aplicável';
  expect(issue()).toBeDefined();
});
