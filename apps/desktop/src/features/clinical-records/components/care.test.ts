import { describe, expect, it } from 'vitest';
import { careEditor, catalog, disciplines } from '../../../../../api/clinic-web/care.js';

describe('Modelos clínicos compartilhados', () => {
  it('oferece modelos comuns e específicos sem duplicar campos', () => {
    for (const area of disciplines) {
      const models = catalog(area);
      expect(models.some((item) => item.title === 'Evolução SOAP')).toBe(true);
      expect(new Set(models.map((item) => item.title)).size).toBe(models.length);
      for (const item of models) expect(new Set(item.fields).size).toBe(item.fields.length);
    }
  });
  it('mantém o rascunho local e envia somente o modelo ativo', () => {
    const root = document.createElement('div');
    const save = careEditor(root, 'Nutrição', 'CRN de teste');
    const select = root.querySelector('select');
    if (!select) throw new Error('Seletor ausente');
    const choose = (value: string) => {
      select.value = value;
      select.dispatchEvent(new Event('change'));
    };
    expect(root.textContent).not.toContain('Consulta médica');
    choose('Plano alimentar');
    const first = root.querySelector('textarea');
    if (!first) throw new Error('Campo ausente');
    first.value = 'Informação sintética';
    choose('Retorno nutricional');
    expect(() => save('')).toThrow();
    expect(save('Observação de retorno')).not.toContain(first.value);
    choose('Plano alimentar');
    expect(save('')).toContain(first.value);
    expect(() => save('a'.repeat(20000))).toThrow();
  });
  it('aplica as regras do modelo de Fonoaudiologia e exclui os campos ocultos das duas representações', () => {
    const root = document.createElement('div');
    const save = careEditor(root, 'Fonoaudiologia', 'CRFa fictício');
    const control = (name: string) => {
      const label = [...root.querySelectorAll('label')].find(
        (el) => el.firstChild?.textContent?.replace(/ [*]$/, '') === name,
      );
      if (!label) throw new Error('Rótulo ausente: ' + name);
      return label.lastChild as HTMLSelectElement | HTMLTextAreaElement;
    };
    const fill = (key: string, value: string) => {
      const el = control(key);
      el.value = value;
      el.dispatchEvent(new Event('change'));
    };
    fill('Modelo clínico', 'Terapia fonoaudiológica');
    fill('Modalidade', 'Remoto');
    expect(() => save('')).toThrow('Plataforma');
    fill('Plataforma utilizada', 'Canal de teste');
    fill('Condições do paciente e acompanhante', 'Condições observadas');
    fill('Execução da sessão', 'Parcial');
    fill('Alvos terapêuticos e procedimentos', 'Procedimento reservado');
    fill('Desempenho, apoios e evolução', 'Desempenho reservado');
    fill('Reavaliação ou continuidade', 'Próximo encontro');
    expect(() => save('')).toThrow('Impedimentos');
    fill('Impedimentos e providências', 'Interrupção de acesso');
    fill('Execução da sessão', 'Impedida');
    fill('Modalidade', 'Presencial');
    expect(control('Alvos terapêuticos e procedimentos').disabled).toBe(true);
    expect(save('')).toContain('Interrupção de acesso');
    expect(save('')).not.toMatch(/reservado|Canal de teste/);
    const payload = save('', true);
    expect(payload.fields).not.toHaveProperty('Plataforma utilizada');
    expect(JSON.stringify(payload)).not.toContain('reservado');
    fill('Execução da sessão', 'Integral');
    expect(save('')).toContain('Procedimento reservado');
    expect(save('')).not.toContain('Interrupção de acesso');
    fill('Modelo clínico', 'Ausência ou atraso em Fonoaudiologia');
    fill('Ocorrência', 'Atraso');
    fill('Contato, providências e continuidade', 'Reagendamento de teste');
    expect(() => save('')).toThrow('Duração do atraso');
    fill('Ocorrência', 'Falta');
    expect(save('')).not.toContain('Procedimento reservado');
    fill('Modelo clínico', 'Exame fonoaudiológico');
    fill('Modalidade', 'Domiciliar');
    expect(() => save('')).toThrow('Cuidador');
    fill('Modalidade', 'Presencial');
    fill('Área avaliada', 'Audição');
    fill('Exame, protocolo e instrumentos', 'Exame fictício');
    fill('Resultados e interpretação profissional', 'Achados de teste');
    fill('Situação da avaliação', 'Concluída');
    fill('Orientações ao paciente, responsável ou cuidador', 'Orientação de teste');
    expect(() => save('')).toThrow('Conclusão');
    fill('Conclusão e referência do laudo', 'Laudo sintético');
    expect(save('')).toContain('Laudo sintético');
    fill('Situação da avaliação', 'Inconclusiva');
    expect(() => save('')).toThrow('Pendências');
    fill('Pendências, exames complementares e plano de reavaliação', 'Retornar após exame');
    expect(save('')).not.toContain('Laudo sintético');
  });
  it('expõe regras cujas condições e opções correspondem ao modelo publicado', () => {
    const models = catalog('Fonoaudiologia').filter((model) => model.rules);
    expect(models.length).toBeGreaterThanOrEqual(6);
    for (const model of models) {
      for (const [key, rule] of Object.entries(model.rules ?? {})) {
        expect(model.fields).toContain(key);
        if (rule.when && rule.when.field !== 'modality') {
          for (const value of rule.when.values)
            expect(model.rules?.[rule.when.field]?.options).toContain(value);
        }
      }
    }
  });
  it('separa coleta, integração e devolutiva psicológica nos dois formatos', () => {
    const root = document.createElement('div');
    const save = careEditor(root, 'Psicologia', 'CRP fictício');
    function set(label: string, value: string) {
      const input = Array.from(root.querySelectorAll('label')).find(
        (item) => item.firstChild?.textContent?.replace(/ [*]$/, '') === label,
      )?.lastElementChild;
      if (!(input instanceof HTMLSelectElement || input instanceof HTMLTextAreaElement))
        throw Error(label);
      input.value = value;
      input.dispatchEvent(new Event('change'));
    }
    set('Modelo clínico', 'Avaliação psicológica');
    expect(root.textContent).toContain('Não transcreva');
    set('Demanda e contexto', 'Contexto sintético');
    set('Etapa da avaliação', 'Integração');
    set('Fontes e procedimentos utilizados', 'Entrevista de teste');
    set('Pendências e plano de continuidade', 'Retorno combinado');
    expect(() => save('')).toThrow('Síntese');
    set('Síntese dos achados pertinentes à equipe', 'Resumo sintético');
    set('Etapa da avaliação', 'Coleta');
    expect(save('')).not.toContain('Resumo sintético');
    expect(save('', true).fields).not.toHaveProperty('Síntese dos achados pertinentes à equipe');
    set('Etapa da avaliação', 'Conclusão');
    expect(() => save('')).toThrow('Devolutiva');
    set('Devolutiva e limites da avaliação', 'Limites comunicados');
    expect(save('')).not.toContain('Retorno combinado');
    set('Modelo clínico', 'Devolutiva psicológica');
    set('Situação da devolutiva', 'Reagendada');
    set('Finalidade e destinatário por vínculo', 'Responsável legal');
    set('Acordos e continuidade', 'Nova data combinada');
    expect(() => save('')).toThrow('Impedimento');
    set('Impedimento e providências', 'Impedimento fictício');
    expect(save('')).not.toContain('Contexto sintético');
    expect(catalog('Psicoterapia').some((m) => m.title === 'Avaliação psicológica')).toBe(false);
  });
});

it.each(['Fisioterapia', 'Terapia ocupacional'])(
  'alterna as etapas de reabilitação e não transmite campos ocultos em %s',
  (area) => {
    const root = document.createElement('div');
    const save = careEditor(root, area, 'CREFITO fictício');
    const choose = (label: string, value: string) => {
      const field = [...root.querySelectorAll('label')].find(
        (item) => item.firstChild?.textContent?.replace(/ [*]$/, '') === label,
      )?.lastChild;
      if (!(field instanceof HTMLSelectElement)) throw new Error(label);
      field.value = value;
      expect(field.value).toBe(value);
      field.dispatchEvent(new Event('change'));
    };
    const complete = () => {
      for (const field of root.querySelectorAll('textarea'))
        if (field.required && !field.disabled) field.value = 'Anotação de teste';
    };
    choose('Modelo clínico', 'Avaliação e plano de ' + area);
    choose('Participação de estagiário', 'Sim');
    complete();
    expect(save('')).toContain('Estagiário, supervisor');
    choose('Participação de estagiário', 'Não');
    expect(save('')).not.toContain('Estagiário, supervisor');
    choose('Modelo clínico', 'Sessão de ' + area);
    choose('Participação de estagiário', 'Não');
    choose('Execução da sessão', 'Integral');
    choose('Intercorrências', 'Registradas');
    complete();
    expect(save('')).toContain('Descrição, conduta');
    choose('Intercorrências', 'Não observadas');
    choose('Execução da sessão', 'Impedida');
    expect(() => save('')).toThrow('Impedimentos');
    complete();
    expect(save('')).not.toMatch(/Descrição, conduta|Técnicas, recursos|Atividades realizadas/);
    choose('Modelo clínico', 'Reavaliação em ' + area);
    choose('Participação de estagiário', 'Não');
    choose('Decisão sobre o plano', 'Reformular');
    complete();
    expect(save('')).toContain('Novas metas');
    choose('Decisão sobre o plano', 'Encerrar');
    complete();
    expect(JSON.stringify(save('', true).fields)).not.toMatch(/Novas metas|atendimentos restantes/);
    choose('Modelo clínico', 'Encerramento em ' + area);
    choose('Participação de estagiário', 'Não');
    choose('Desfecho', 'Transferência');
    complete();
    expect(save('')).toContain('Destino, informações');
    choose('Desfecho', 'Abandono');
    expect(() => save('')).toThrow('Tentativas de contato');
    complete();
    expect(save('')).not.toContain('Destino, informações');
  },
);
