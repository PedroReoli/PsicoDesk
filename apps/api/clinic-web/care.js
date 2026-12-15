import { chartIssue, odontogram } from './odontogram.js';
// Both clients persist the same readable representation in the encrypted record body.
export const nursingCategories = [
  'Enfermagem (enfermeiro)',
  'Enfermagem (técnico)',
  'Enfermagem (auxiliar)',
];
const [nurse, ...supervised] = nursingCategories;
export const disciplines = [
  'Psicologia',
  'Medicina',
  'Psiquiatria',
  'Fonoaudiologia',
  'Psicoterapia',
  'Nutrição',
  'Enfermagem',
  ...nursingCategories,
  'Fisioterapia',
  'Terapia ocupacional',
  'Odontologia',
  'Farmácia',
  'Serviço social',
  'Educação física',
  'Biomedicina',
  'Outra área',
];
const medical = ['Medicina', 'Psiquiatria'];
const therapy = ['Psicologia', 'Psicoterapia', ...medical];
const psychology = ['Psicologia'];
const speech = ['Fonoaudiologia'];
const plan = ['Objetivos e conduta', 'Orientações e encaminhamentos', 'Retorno e pendências'];
const destination = ['Identificação do atendido', 'Solicitante, destinatário e finalidade'];
const history = [
  'Motivo e fonte das informações',
  'História e evolução da queixa',
  'Antecedentes pessoais e familiares',
  'Medicamentos em uso, alergias e reações',
];
const findings = [
  'Procedimentos e fontes',
  'Resultados e interpretação',
  'Conclusão e limites',
  'Referências',
];
// A single source for the editor and the server-side validation of guided visits.
const required = (label) => ({ label, required: true });
const choice = (label, options) => ({ label, required: true, options });
const conditional = (label, field, ...values) => ({
  label,
  required: true,
  when: { field, values },
});
const platform = conditional('Plataforma utilizada', 'modality', 'Remoto');
const home = conditional(
  'Cuidador, contatos de referência e orientações para intercorrências',
  'modality',
  'Domiciliar',
);
const assessment = [
  choice('Situação da avaliação', ['Em andamento', 'Inconclusiva', 'Concluída']),
  conditional(
    'Pendências, exames complementares e plano de reavaliação',
    'Situação da avaliação',
    'Em andamento',
    'Inconclusiva',
  ),
  conditional('Conclusão e referência do laudo', 'Situação da avaliação', 'Concluída'),
];
const instructions = required('Orientações ao paciente, responsável ou cuidador');
function guided(title, descriptors) {
  const fields = descriptors.map((f) => (typeof f === 'string' ? f : f.label));
  const rules = Object.fromEntries(
    descriptors.filter((f) => typeof f !== 'string').map(({ label, ...rule }) => [label, rule]),
  );
  return { title, fields, rules };
}
const speechVisits = [
  guided('Avaliação fonoaudiológica', [
    platform,
    home,
    required('Demanda, anamnese e informante'),
    'Desenvolvimento e comunicação funcional',
    'Linguagem, fala, fluência e voz',
    'Audição, motricidade orofacial e deglutição',
    'Testes, exames e devolução de originais',
    'Protocolos, recursos e resultados',
    ...assessment,
    'Diagnóstico fonoaudiológico e prognóstico',
    'Encaminhamentos, retornos e documentos recebidos',
    'Recomendações à equipe',
    required('Objetivos e conduta'),
    instructions,
    'Orientações e encaminhamentos',
    'Retorno e pendências',
  ]),
  guided('Terapia fonoaudiológica', [
    platform,
    home,
    required('Condições do paciente e acompanhante'),
    choice('Execução da sessão', ['Integral', 'Parcial', 'Impedida']),
    conditional('Impedimentos e providências', 'Execução da sessão', 'Parcial', 'Impedida'),
    conditional('Alvos terapêuticos e procedimentos', 'Execução da sessão', 'Integral', 'Parcial'),
    conditional('Desempenho, apoios e evolução', 'Execução da sessão', 'Integral', 'Parcial'),
    'Atrasos e repercussão na sessão',
    'Contatos com a equipe e decisões conjuntas',
    'Testes, resultados e referência do laudo',
    'Intercorrências e orientações',
    required('Reavaliação ou continuidade'),
  ]),
  guided('Triagem fonoaudiológica', [
    platform,
    home,
    required('Demanda e contexto'),
    required('Área e procedimento de triagem'),
    required('Achados e limitações'),
    required('Conduta e encaminhamentos'),
    instructions,
  ]),
  guided('Exame fonoaudiológico', [
    platform,
    home,
    choice('Área avaliada', [
      'Audição',
      'Equilíbrio',
      'Linguagem',
      'Fala',
      'Fluência',
      'Voz',
      'Motricidade orofacial',
      'Deglutição',
      'Outra',
    ]),
    required('Exame, protocolo e instrumentos'),
    'Condições de realização e limitações',
    required('Resultados e interpretação profissional'),
    ...assessment,
    'Encaminhamentos e comunicação à equipe',
    instructions,
  ]),
  guided('Ausência ou atraso em Fonoaudiologia', [
    choice('Ocorrência', ['Falta', 'Atraso']),
    conditional('Duração do atraso e impacto no atendimento', 'Ocorrência', 'Atraso'),
    'Justificativa comunicada',
    required('Contato, providências e continuidade'),
  ]),
  guided('Encerramento fonoaudiológico', [
    choice('Motivo do encerramento', [
      'Alta',
      'Suspensão',
      'Interrupção justificada',
      'Abandono',
      'Óbito',
    ]),
    required('Circunstâncias e fundamento do registro'),
    required('Síntese da evolução e situação final'),
    'Comunicações ao paciente, responsável e equipe',
    conditional(
      'Continuidade, orientações e encaminhamentos',
      'Motivo do encerramento',
      'Alta',
      'Suspensão',
      'Interrupção justificada',
      'Abandono',
    ),
    'Documentos entregues e pendências',
  ]),
];
const therapyContext = [
  platform,
  home,
  conditional(
    'Privacidade, adequação do canal e alternativa em caso de interrupção',
    'modality',
    'Remoto',
  ),
];
const therapyVisits = [
  guided('Entrevista inicial de psicoterapia', [
    ...therapyContext,
    required('Demanda, contexto e expectativas'),
    required('Objetivos iniciais e recursos de apoio'),
    choice('Participação de responsável', [
      'Não se aplica',
      'Autorização registrada',
      'Autorização pendente',
    ]),
    conditional(
      'Vínculo do responsável e referência da autorização',
      'Participação de responsável',
      'Autorização registrada',
    ),
    conditional(
      'Providências antes de prosseguir',
      'Participação de responsável',
      'Autorização pendente',
    ),
    required('Limites do sigilo e formas de comunicação'),
    choice('Decisão sobre o acompanhamento', [
      'Planejar acompanhamento',
      'Continuar avaliação',
      'Encaminhar',
    ]),
    conditional(
      'Frequência, duração e acordos de revisão',
      'Decisão sobre o acompanhamento',
      'Planejar acompanhamento',
    ),
    conditional(
      'Questões em aberto e próximo contato',
      'Decisão sobre o acompanhamento',
      'Continuar avaliação',
    ),
    conditional(
      'Motivo, destino e continuidade do cuidado',
      'Decisão sobre o acompanhamento',
      'Encaminhar',
    ),
  ]),
  guided('Evolução em psicoterapia', [
    ...therapyContext,
    required('Objetivo trabalhado e evolução relevante'),
    required('Intervenções e resposta observada'),
    choice('Andamento da sessão', ['Concluída', 'Interrompida']),
    conditional('Circunstâncias e providências de contato', 'Andamento da sessão', 'Interrompida'),
    choice('Articulação com a rede', ['Não realizada', 'Realizada', 'Pendente']),
    conditional(
      'Destinatário, finalidade e síntese comunicada',
      'Articulação com a rede',
      'Realizada',
    ),
    conditional('Ação combinada, responsável e prazo', 'Articulação com a rede', 'Pendente'),
    required('Acordos e continuidade'),
  ]),
  guided('Revisão do plano de psicoterapia', [
    ...therapyContext,
    required('Período e objetivos revistos'),
    required('Indicadores de evolução, limites e percepção da pessoa atendida'),
    choice('Revisão do acompanhamento', ['Manter', 'Ajustar', 'Preparar encerramento']),
    conditional(
      'Objetivos atualizados, estratégias e frequência',
      'Revisão do acompanhamento',
      'Ajustar',
    ),
    conditional(
      'Preparação, recursos de apoio e transição',
      'Revisão do acompanhamento',
      'Preparar encerramento',
    ),
    required('Fundamentação, devolutiva e próxima revisão'),
  ]),
  guided('Encerramento de psicoterapia', [
    choice('Desfecho', ['Conclusão acordada', 'Interrupção', 'Perda de contato', 'Transferência']),
    required('Período, evolução e motivo do encerramento'),
    conditional('Tentativas de contato e resultado', 'Desfecho', 'Perda de contato'),
    conditional('Destino, comunicação autorizada e pendências', 'Desfecho', 'Transferência'),
    conditional('Circunstâncias e providências', 'Desfecho', 'Interrupção'),
    required('Orientações, apoio e possibilidades de continuidade'),
  ]),
];
const psychologyVisits = [
  guided('Planejamento da avaliação psicológica', [
    required('Demanda, contexto e finalidade'),
    required('Questões a esclarecer e limites do processo'),
    required('Fontes fundamentais e procedimentos previstos'),
    'Fontes complementares e justificativa',
    'Acessibilidade, adaptações e condições de participação',
    required('Acordos, comunicação de resultados e próximos passos'),
  ]),
  guided('Avaliação psicológica', [
    required('Demanda e contexto'),
    choice('Etapa da avaliação', ['Coleta', 'Integração', 'Conclusão', 'Interrupção']),
    required('Fontes e procedimentos utilizados'),
    'Condições, adaptações e limitações',
    conditional(
      'Síntese dos achados pertinentes à equipe',
      'Etapa da avaliação',
      'Integração',
      'Conclusão',
    ),
    conditional('Pendências e plano de continuidade', 'Etapa da avaliação', 'Coleta', 'Integração'),
    conditional('Motivo e providências', 'Etapa da avaliação', 'Interrupção'),
    conditional('Devolutiva e limites da avaliação', 'Etapa da avaliação', 'Conclusão'),
    ...plan,
  ]),
  guided('Devolutiva psicológica', [
    choice('Situação da devolutiva', ['Realizada', 'Reagendada', 'Não realizada']),
    required('Finalidade e destinatário por vínculo'),
    conditional('Síntese comunicada e orientações', 'Situação da devolutiva', 'Realizada'),
    conditional(
      'Impedimento e providências',
      'Situação da devolutiva',
      'Reagendada',
      'Não realizada',
    ),
    'Dúvidas e encaminhamentos',
    required('Acordos e continuidade'),
  ]),
];
export function psychologicalReport(title) {
  return title === 'Relatório psicológico' || title === 'Laudo psicológico';
}
const clinicalExam = [
  choice('Exame físico', ['Realizado', 'Limitado', 'Não realizado']),
  conditional('Exame físico e sinais vitais', 'Exame físico', 'Realizado', 'Limitado'),
  conditional('Limitações e providências', 'Exame físico', 'Limitado', 'Não realizado'),
  'Exames e resultados',
];
const carePlan = [
  'Diagnóstico e classificação quando estabelecidos',
  'Prognóstico quando pertinente',
  required('Objetivos e conduta'),
  required('Orientações e encaminhamentos'),
  required('Retorno e pendências'),
];
const mentalExam = [
  required('Exame do estado mental'),
  'Apresentação, consciência, orientação e atenção',
  'Memória, percepção, linguagem e pensamento',
  'Humor, afeto, psicomotricidade e vontade',
  'Juízo crítico, discernimento e funcionamento',
  required('Riscos, proteção e medidas adotadas'),
];
const medicalVisits = [
  guided('Consulta médica', [
    platform,
    ...history.map(required),
    'Hábitos e contexto social',
    'Revisão por sistemas',
    ...clinicalExam,
    required('Hipóteses e avaliação clínica'),
    ...carePlan,
  ]),
  guided('Retorno médico', [
    platform,
    required('Motivo do retorno e evolução'),
    required('Resposta ao tratamento, adesão e eventos adversos'),
    'Mudanças em medicamentos e alergias',
    ...clinicalExam,
    required('Reavaliação clínica'),
    ...carePlan,
  ]),
];
const psychiatryVisits = [
  guided('Avaliação psiquiátrica', [
    platform,
    ...history.map(required),
    'História do desenvolvimento e contexto psicossocial',
    'Sono e uso de substâncias',
    'Internações e tratamentos prévios',
    'Rede de apoio e informações de terceiros',
    ...mentalExam,
    'Exame físico e exames complementares',
    required('Formulação e hipóteses clínicas'),
    ...carePlan,
  ]),
  guided('Retorno psiquiátrico', [
    platform,
    required('Evolução desde a última consulta'),
    'Sono, substâncias, rotina e suporte',
    required('Tratamentos, adesão, resposta e efeitos adversos'),
    ...mentalExam,
    'Achados físicos e monitoramento complementar',
    required('Reavaliação da formulação clínica'),
    ...carePlan,
  ]),
];
export const medicalReportTitle = 'Relatório médico circunstanciado';
// Keep the original assessment templates readable and available for existing integrations.
function rehabilitation(area, focus, intervention, result) {
  const supervision = [
    choice('Participação de estagiário', ['Não', 'Sim']),
    conditional(
      'Estagiário, supervisor, CREFITO e referência das assinaturas',
      'Participação de estagiário',
      'Sim',
    ),
  ];
  const setting = [platform, home];
  const schedule = [
    required('Objetivos acordados e critérios de progresso'),
    required('Procedimentos, métodos, técnicas e recursos previstos'),
    required('Frequência, estimativa de atendimentos e prazo de revisão'),
  ];
  const visits = [
    guided('Avaliação e plano de ' + area, [
      ...setting,
      required('Demanda, história, hábitos e antecedentes relevantes'),
      required(focus),
      required('Exames complementares e resultados disponíveis ou pendências'),
      required('Diagnóstico profissional e prognóstico funcional'),
      ...schedule,
      instructions,
      ...supervision,
    ]),
    guided('Sessão de ' + area, [
      ...setting,
      required('Estado inicial e objetivo da sessão'),
      choice('Execução da sessão', ['Integral', 'Parcial', 'Impedida']),
      conditional(intervention, 'Execução da sessão', 'Integral', 'Parcial'),
      conditional(result, 'Execução da sessão', 'Integral', 'Parcial'),
      conditional('Impedimentos e providências', 'Execução da sessão', 'Parcial', 'Impedida'),
      choice('Intercorrências', ['Não observadas', 'Registradas']),
      conditional('Descrição, conduta e comunicação à equipe', 'Intercorrências', 'Registradas'),
      required('Orientações e próximos passos'),
      ...supervision,
    ]),
    guided('Reavaliação em ' + area, [
      ...setting,
      required(focus),
      required('Medidas, instrumentos e comparação com a avaliação anterior'),
      required('Progresso, barreiras e prioridades da pessoa'),
      choice('Decisão sobre o plano', ['Manter', 'Reformular', 'Encerrar']),
      conditional(
        'Novas metas, procedimentos, recursos e frequência',
        'Decisão sobre o plano',
        'Reformular',
      ),
      conditional(
        'Estimativa de atendimentos restantes e próxima revisão',
        'Decisão sobre o plano',
        'Manter',
        'Reformular',
      ),
      conditional(
        'Motivo e plano de continuidade após encerramento',
        'Decisão sobre o plano',
        'Encerrar',
      ),
      instructions,
      ...supervision,
    ]),
    guided('Encerramento em ' + area, [
      ...setting,
      choice('Desfecho', ['Alta', 'Transferência', 'Interrupção', 'Abandono']),
      required('Período, atendimentos realizados e motivo do encerramento'),
      required('Resultados frente às metas, limitações e situação final conhecida'),
      conditional('Destino, informações compartilhadas e pendências', 'Desfecho', 'Transferência'),
      conditional('Tentativas de contato e providências', 'Desfecho', 'Abandono'),
      required('Orientações, comunicação e continuidade possível'),
      ...supervision,
    ]),
  ];
  return {
    area,
    visits,
    report: [
      'Relatório de ' + area,
      [area],
      [
        ...destination,
        'Período e frequência dos atendimentos',
        focus,
        'Objetivos e procedimentos realizados',
        result,
        'Comparação com as metas e limitações da avaliação',
        'Conclusão, orientações e continuidade',
      ],
    ],
  };
}
const rehabilitationAreas = [
  rehabilitation(
    'Fisioterapia',
    'Exame físico-funcional, limitações e atividades afetadas',
    'Técnicas, recursos, duração e parâmetros utilizados',
    'Resposta, tolerância e evolução físico-funcional',
  ),
  rehabilitation(
    'Terapia ocupacional',
    'Perfil ocupacional, rotina, contexto social ou educacional e qualidade de vida',
    'Atividades realizadas, apoios, adaptações e recursos utilizados',
    'Desempenho, autonomia, qualidade de vida e participação social',
  ),
];
const rehabilitationVisits = rehabilitationAreas.flatMap(({ visits }) => visits);
const dentalLocation = [
  choice('Local do registro', ['Dentes', 'Região bucal', 'Dentes e região bucal']),
  {
    ...conditional('Odontograma', 'Local do registro', 'Dentes', 'Dentes e região bucal'),
    widget: 'odontogram',
  },
  conditional(
    'Região bucal e achados',
    'Local do registro',
    'Região bucal',
    'Dentes e região bucal',
  ),
];
const nutritionAssessment = [
  choice('Antropometria', ['Disponível', 'Parcial', 'Indisponível']),
  conditional(
    'Peso, estatura, IMC e outras medidas com data, método e unidades',
    'Antropometria',
    'Disponível',
    'Parcial',
  ),
  conditional(
    'Limitações da antropometria e providências',
    'Antropometria',
    'Parcial',
    'Indisponível',
  ),
  required('Exame físico, indicadores clínicos e laboratoriais e limitações'),
  required('Hipótese ou diagnóstico nutricional e protocolo de referência'),
];
const nutritionPlan = [
  choice('Conduta dietética', [
    'Novo plano',
    'Manter plano',
    'Ajustar plano',
    'Sem prescrição nesta consulta',
  ]),
  conditional(
    'Necessidades, prescrição dietética e referência da versão do plano',
    'Conduta dietética',
    'Novo plano',
    'Ajustar plano',
  ),
  conditional('Referência do plano mantido e justificativa', 'Conduta dietética', 'Manter plano'),
  conditional('Motivo e próximos passos', 'Conduta dietética', 'Sem prescrição nesta consulta'),
  required('Orientações, metas e prazo de reavaliação'),
];
const nutritionVisits = [
  guided('Primeira consulta de Nutrição', [
    platform,
    home,
    required('Motivo, história clínica e familiar, medicamentos e suplementos'),
    required('Triagem, critérios, risco e nível de assistência'),
    required('Rotina, atividade física, mobilidade, acesso e preferências alimentares'),
    required('Alterações recentes de peso, queixas e sintomas digestivos'),
    required('Consumo alimentar, restrições, alergias e tolerância'),
    ...nutritionAssessment,
    ...nutritionPlan,
  ]),
  guided('Reavaliação nutricional', [
    platform,
    home,
    required('Período, metas e plano anterior'),
    required('Consumo, adesão, tolerância e dificuldades'),
    required('Mudanças clínicas, medicamentos e resposta às intervenções'),
    ...nutritionAssessment,
    ...nutritionPlan,
  ]),
  guided('Educação alimentar e nutricional', [
    platform,
    home,
    required('Demanda, participantes e objetivos pactuados'),
    required('Atividade, estratégias e materiais utilizados'),
    required('Compreensão, participação e barreiras'),
    required('Acordos para autocuidado e acompanhamento'),
  ]),
  guided('Encerramento do acompanhamento nutricional', [
    choice('Motivo do encerramento', ['Alta', 'Interrupção', 'Transferência', 'Óbito']),
    required('Período, evolução e circunstâncias do encerramento'),
    conditional(
      'Orientação final fornecida ou fundamento da dispensa',
      'Motivo do encerramento',
      'Alta',
    ),
    conditional('Contatos, providências e pendências', 'Motivo do encerramento', 'Interrupção'),
    conditional(
      'Destino, síntese comunicada e continuidade',
      'Motivo do encerramento',
      'Transferência',
    ),
  ]),
];
const pharmacyHistory = [
  required('Fontes consultadas, datas e limitações'),
  required('Medicamentos em uso, concentração, forma, dose, via, frequência e duração'),
  required('Alergias, intolerâncias e reações relatadas'),
];
const pharmacyVisits = [
  guided('Consulta farmacêutica', [
    platform,
    home,
    required('Motivo da consulta e objetivos do paciente'),
    ...pharmacyHistory,
    required('Acesso, adesão e dificuldades de uso'),
    required('Avaliação da farmacoterapia e problemas identificados'),
    required('Intervenções, metas e plano de acompanhamento'),
    instructions,
  ]),
  guided('Conciliação farmacêutica', [
    platform,
    home,
    required('Transição do cuidado, data e serviço de origem'),
    ...pharmacyHistory,
    required('Prescrição de referência e comparação com o uso relatado'),
    choice('Resultado da conferência', [
      'Sem divergência identificada',
      'Divergências esclarecidas',
      'Pendências',
    ]),
    conditional(
      'Diferenças ou lacunas e comunicação com a equipe',
      'Resultado da conferência',
      'Divergências esclarecidas',
      'Pendências',
    ),
    conditional(
      'Esclarecimentos e decisão documentada',
      'Resultado da conferência',
      'Divergências esclarecidas',
    ),
    conditional('Próxima ação, responsável e prazo', 'Resultado da conferência', 'Pendências'),
    instructions,
  ]),
  guided('Seguimento farmacoterapêutico', [
    platform,
    home,
    required('Metas anteriores e período avaliado'),
    required('Mudanças no uso, acesso e adesão'),
    required('Efetividade, tolerabilidade e indicadores observados'),
    choice('Suspeita de evento adverso', ['Relatada', 'Não relatada', 'Sem informação']),
    conditional(
      'Evento, evolução, providências e referência de notificação',
      'Suspeita de evento adverso',
      'Relatada',
    ),
    required('Avaliação, contato com a equipe e próximo retorno'),
    instructions,
  ]),
];
const dentalVisits = [
  guided('Exame odontológico', [
    platform,
    home,
    required('Queixa, história, condições de saúde e medicamentos'),
    required('Alergias, reações e precauções informadas'),
    required('Exame extra e intraoral'),
    ...dentalLocation,
    'Exames complementares e referências das imagens',
    required('Avaliação profissional, limitações e próximos passos'),
  ]),
  guided('Plano de tratamento odontológico', [
    platform,
    home,
    ...dentalLocation,
    required('Alternativas discutidas, benefícios, riscos e limitações'),
    required('Procedimentos propostos, etapas, técnicas e materiais'),
    choice('Decisão informada', ['Aceite', 'Aceite parcial', 'Recusa', 'Pendente']),
    conditional(
      'Escolha, responsável e referência ao termo',
      'Decisão informada',
      'Aceite',
      'Aceite parcial',
    ),
    conditional(
      'Itens não aceitos, dúvidas e providências',
      'Decisão informada',
      'Aceite parcial',
      'Recusa',
      'Pendente',
    ),
    required('Continuidade e revisão do plano'),
  ]),
  guided('Evolução odontológica', [
    platform,
    home,
    ...dentalLocation,
    required('Etapa do plano e confirmação da decisão'),
    required('Procedimentos realizados, técnicas e materiais utilizados'),
    choice('Intercorrências', ['Não observadas', 'Registradas']),
    conditional('Intercorrência, conduta e comunicação', 'Intercorrências', 'Registradas'),
    required('Resposta, orientações e acompanhamento'),
  ]),
  guided('Ausência em Odontologia', [
    choice('Situação da falta', ['Com justificativa', 'Sem justificativa informada']),
    conditional('Justificativa apresentada', 'Situação da falta', 'Com justificativa'),
    required('Contato, providências e continuidade'),
  ]),
];
const nurseVisits = [
  guided('Consulta de enfermagem', [
    platform,
    home,
    required('Demanda e informações subjetivas'),
    required('Exame, observações e medidas com unidades'),
    required('Diagnósticos de enfermagem e prioridades'),
    required('Resultados esperados e critérios de avaliação'),
    required('Prescrição de enfermagem e responsáveis'),
    choice('Implementação nesta consulta', ['Realizada', 'Parcial', 'Programada']),
    conditional(
      'Cuidados realizados e resposta',
      'Implementação nesta consulta',
      'Realizada',
      'Parcial',
    ),
    conditional(
      'Pendências, responsáveis e prazo',
      'Implementação nesta consulta',
      'Parcial',
      'Programada',
    ),
    required('Evolução, avaliação dos resultados e revisão do plano'),
    instructions,
  ]),
  guided('Evolução de enfermagem', [
    platform,
    home,
    required('Avaliação atual e referência ao plano'),
    required('Resultados observados em relação às metas'),
    choice('Revisão do plano', ['Manter', 'Alterar', 'Encerrar']),
    conditional(
      'Diagnósticos revistos, resultados e nova prescrição de enfermagem',
      'Revisão do plano',
      'Alterar',
    ),
    conditional('Motivo do encerramento e continuidade do cuidado', 'Revisão do plano', 'Encerrar'),
    required('Orientações, comunicação e próximos passos'),
  ]),
];
const checking = [
  required('Referência da prescrição e cuidado previsto'),
  choice('Execução do cuidado', ['Realizado', 'Parcial', 'Não realizado', 'Recusado']),
  conditional(
    'Horário, cuidado executado e resposta',
    'Execução do cuidado',
    'Realizado',
    'Parcial',
  ),
  conditional(
    'Motivo, comunicação e providências',
    'Execução do cuidado',
    'Parcial',
    'Não realizado',
    'Recusado',
  ),
  choice('Intercorrências', ['Não observadas', 'Registradas']),
  conditional('Descrição da intercorrência, horário e conduta', 'Intercorrências', 'Registradas'),
  required('Pendências e continuidade do cuidado'),
];
const supervisedVisits = [
  guided('Checagem de cuidados sob supervisão', [
    platform,
    home,
    required('Enfermeiro supervisor e referência da orientação'),
    ...checking,
  ]),
  guided('Anotação de enfermagem sob supervisão', [
    platform,
    home,
    required('Enfermeiro supervisor e referência da orientação'),
    required('Observações, horários e medidas com unidades'),
    required('Cuidados, resposta e intercorrências observadas'),
    required('Comunicação ao enfermeiro e pendências'),
  ]),
];
const nurseCheck = guided('Checagem de cuidados pelo enfermeiro', [platform, home, ...checking]);
const rulesByTitle = new Map(
  [
    ...speechVisits,
    ...therapyVisits,
    ...psychologyVisits,
    ...medicalVisits,
    ...psychiatryVisits,
    ...rehabilitationVisits,
    ...nutritionVisits,
    ...pharmacyVisits,
    ...dentalVisits,
    ...nurseVisits,
    nurseCheck,
    ...supervisedVisits,
  ].map(({ title, rules }) => [title, rules]),
);
function applies(rule, modality, fields) {
  const condition = rule?.when;
  return (
    !condition ||
    condition.values.includes(condition.field === 'modality' ? modality : fields[condition.field])
  );
}
export function encounterIssue(title, modality, fields) {
  const rules = rulesByTitle.get(title);
  if (!rules) return;
  for (const [key, rule] of Object.entries(rules)) {
    const value = fields[key]?.trim();
    if (!applies(rule, modality, fields)) {
      if (value) return 'Campo incompatível com a opção selecionada · ' + key;
      continue;
    }
    if (rule.required && !value) return 'Preencha o campo · ' + key;
    if (rule.widget === 'odontogram') {
      const issue = chartIssue(value);
      if (issue) return issue;
    }
    if (rule.options && !rule.options.includes(value)) return 'Escolha uma opção válida · ' + key;
  }
}
const templates = [
  ['Evolução livre', [], []],
  [
    'Evolução SOAP',
    [],
    ['Subjetivo e motivo', 'Objetivo e achados', 'Avaliação profissional', 'Plano e seguimento'],
  ],
  [
    'Alergias e reações',
    [],
    [
      'Substância e fonte da informação',
      'Manifestação, gravidade e data',
      'Confirmação ou suspeita',
      'Providências e comunicação à equipe',
    ],
  ],
  [
    'Exame e resultado',
    [],
    [
      'Indicação e solicitante',
      'Exame, método e data de coleta',
      'Resultado, unidade e referência',
      'Revisão, comunicação e pendências',
    ],
  ],
  [
    'Procedimento e intercorrências',
    [],
    [
      'Indicação e consentimento',
      'Local, técnica e materiais',
      'Equipe, lote e rastreabilidade',
      'Resposta e intercorrências',
      'Orientações e seguimento',
    ],
  ],
  [
    'Alta ou transferência',
    [],
    [
      ...destination,
      'Período e motivo do encerramento',
      'Intervenções e resultados',
      'Condições na alta',
      'Pendências e continuidade do cuidado',
    ],
  ],
  [
    'Atendimento remoto',
    [],
    [
      'Identificação, localização e canal',
      'Adequação, privacidade e consentimento',
      'Rede local e contingência',
      'Atendimento, limitações e interrupções',
      ...plan,
    ],
  ],
  ...nutritionVisits.map(({ title, fields }) => [title, ['Nutrição'], fields]),
  [
    'Avaliação nutricional',
    ['Nutrição'],
    [
      'Triagem de risco e nível de assistência',
      ...history,
      'História alimentar, rotina, acesso e preferências',
      'Restrições, intolerâncias e sintomas digestivos',
      'Antropometria, método, data e unidades',
      'Dados clínicos, físicos e bioquímicos',
      'Diagnóstico nutricional e critérios',
      'Necessidades e prescrição dietética do nutricionista',
      ...plan,
    ],
  ],
  [
    'Plano alimentar',
    ['Nutrição'],
    [
      'Objetivos e necessidades nutricionais',
      'Valor energético total e unidade',
      'Via e consistência da alimentação',
      'Macronutrientes e micronutrientes relevantes',
      'Fracionamento, volumes e gramaturas',
      'Refeições, horários, porções e substituições',
      'Hidratação, restrições e orientações',
      'Metas pactuadas e revisão',
    ],
  ],
  [
    'Relatório nutricional',
    ['Nutrição'],
    [
      ...destination,
      'Período e motivo do acompanhamento',
      'Métodos e indicadores avaliados',
      'Diagnóstico nutricional e referência utilizada',
      'Intervenções e resposta observada',
      'Reavaliação e continuidade do cuidado',
    ],
  ],
  [
    'Retorno nutricional',
    ['Nutrição'],
    [
      'Mudanças alimentares e adesão',
      'Evolução antropométrica, clínica e laboratorial',
      'Tolerância e dificuldades',
      'Reavaliação do diagnóstico e do plano',
      'Orientações e retorno',
    ],
  ],
  ...[...nurseVisits, nurseCheck].map(({ title, fields }) => [title, [nurse], fields]),
  ...supervisedVisits.map(({ title, fields }) => [title, supervised, fields]),
  [
    'Processo de enfermagem',
    [nurse],
    [
      'Avaliação de enfermagem',
      'Diagnósticos do enfermeiro',
      'Planejamento, resultados esperados e prescrição do enfermeiro',
      'Implementação, checagem e responsáveis',
      'Evolução e revisão',
    ],
  ],
  [
    'Anotação de enfermagem',
    ['Enfermagem', nurse],
    [
      'Observações e sinais vitais com unidades',
      'Cuidados executados e checagem',
      'Resposta e intercorrências',
      'Comunicação ao enfermeiro responsável',
    ],
  ],
  [
    'Avaliação fisioterapêutica',
    ['Fisioterapia'],
    [
      ...history,
      'Exames e avaliação físico-funcional',
      'Diagnóstico e prognóstico fisioterapêuticos',
      'Plano, frequência e recursos',
      'Evolução, resposta e intercorrências',
      ...plan,
    ],
  ],
  [
    'Perfil ocupacional',
    ['Terapia ocupacional'],
    [
      ...history,
      'Rotina, ocupações e participação',
      'Desempenho funcional, ambiente e barreiras',
      'Diagnóstico e prognóstico terapêutico ocupacional',
      'Adaptações, recursos e evolução',
      ...plan,
    ],
  ],
  ...rehabilitationAreas.flatMap(({ area, visits, report }) => [
    ...visits.map(({ title, fields }) => [title, [area], fields]),
    report,
  ]),
  ...pharmacyVisits.map(({ title, fields }) => [title, ['Farmácia'], fields]),
  [
    'Relatório farmacêutico',
    ['Farmácia'],
    [
      ...destination,
      'Período, fontes e limites',
      'Farmacoterapia e achados relevantes',
      'Intervenções e resultados',
      'Comunicação, pendências e seguimento',
    ],
  ],
  ...dentalVisits.map(({ title, fields }) => [title, ['Odontologia'], fields]),
  [
    'Atendimento odontológico',
    ['Odontologia'],
    [
      ...history,
      'Exame, elemento, face e referência ao odontograma',
      'Diagnóstico e exames complementares',
      'Alternativas, plano e consentimento',
      'Procedimentos e intercorrências',
      ...plan,
    ],
  ],
  [
    'Conciliação de medicamentos',
    ['Farmácia', ...medical, nurse],
    [
      'Fontes e transição do cuidado',
      'Medicamentos, doses, vias e horários informados',
      'Alergias, discrepâncias e adesão',
      'Intervenções e contato com prescritor',
      'Pendências e monitoramento',
    ],
  ],
  [
    'Acompanhamento social',
    ['Serviço social'],
    [
      'Demanda compartilhável e rede de suporte',
      'Barreiras de acesso e direitos',
      'Articulação com serviços e devolutiva',
      ...plan,
    ],
  ],
  [
    'Acompanhamento de atividade física',
    ['Educação física'],
    [
      'Objetivos e histórico de atividade',
      'Avaliação funcional e restrições informadas',
      'Atividade realizada e resposta',
      'Intercorrências e reavaliação',
    ],
  ],
  [
    'Registro laboratorial',
    ['Biomedicina'],
    [
      'Requisição e referência da amostra',
      'Exame, método e rastreabilidade',
      'Resultado, unidade e referência',
      'Limitações, revisão e comunicação',
    ],
  ],
  [
    'Relatório de acompanhamento',
    [],
    [
      ...destination,
      'Período e demanda',
      'Procedimentos realizados',
      'Evolução, resultados e limitações',
      'Conclusão e continuidade',
    ],
  ],

  [
    'Acolhimento e triagem',
    [],
    [
      'Demanda e expectativas',
      'Responsável e condições de consentimento',
      'Comunicação, acessibilidade e suporte',
      'Urgência observada e providências',
      ...plan,
    ],
  ],
  [
    'Plano terapêutico compartilhado',
    [],
    [
      'Necessidades e prioridades da pessoa',
      'Metas e indicadores de progresso',
      'Intervenções e responsáveis',
      'Participação da família e da rede',
      'Prazo de revisão',
    ],
  ],
  [
    'Discussão de caso',
    [],
    [
      'Equipe participante',
      'Finalidade da discussão',
      'Síntese necessária à equipe',
      'Decisões, responsáveis e prazo',
    ],
  ],
  ...therapyVisits.map(({ title, fields }) => [title, therapy, fields]),
  ...psychologyVisits.map(({ title, fields }) => [title, psychology, fields]),
  [
    'Sessão de psicoterapia',
    therapy,
    [
      'Objetivos acordados',
      'Evolução e funcionamento',
      'Intervenções e resposta',
      'Acordos e próximos passos',
    ],
  ],
  ...medicalVisits.map(({ title, fields }) => [title, medical, fields]),
  ...psychiatryVisits.map(({ title, fields }) => [title, ['Psiquiatria'], fields]),
  [
    'Seguimento medicamentoso',
    medical,
    [
      'Tratamento e indicação registrados',
      'Resposta, adesão e tolerabilidade',
      'Reações adversas e monitoramento',
      'Decisões do profissional e retorno',
    ],
  ],
  ...speechVisits.map(({ title, fields }) => [title, speech, fields]),
  [
    'Medida de acompanhamento',
    [],
    [
      'Instrumento, versão e domínio',
      'Fonte, contexto e condições de aplicação',
      'Resultado, unidade e faixa da medida',
      'Comparação com a linha de base',
      'Interpretação profissional e reavaliação',
    ],
  ],
  [
    'Consentimento e comunicação',
    [],
    [
      'Responsável, vínculo e representação',
      'Finalidade, destinatários e limites',
      'Decisão, assentimento ou revogação',
      'Versão e localização do termo',
      'Data e providências',
    ],
  ],
  [
    'Encaminhamento e contrarreferência',
    [],
    [
      ...destination,
      'Pergunta clínica e motivo',
      'Síntese autorizada para continuidade',
      'Retorno recebido e pendências',
    ],
  ],
  [
    'Alta ou interrupção',
    [],
    [
      'Período e motivo do encerramento',
      'Síntese da evolução e objetivos atingidos',
      'Orientações, encaminhamentos e continuidade',
    ],
  ],
  [
    'Relatório multiprofissional',
    [],
    [
      ...destination,
      'Demanda',
      'Profissionais e contribuições individuais',
      'Procedimentos',
      'Análise por área',
      'Conclusão conjunta e seguimento',
    ],
  ],
  [
    'Relatório psicológico',
    psychology,
    [
      ...destination,
      'Descrição da demanda',
      'Procedimentos',
      'Análise',
      'Conclusão e encaminhamentos',
    ],
  ],
  [
    'Laudo psicológico',
    psychology,
    [
      ...destination,
      'Descrição da demanda',
      'Procedimentos',
      'Análise',
      'Conclusão',
      'Referências',
    ],
  ],
  [
    'Parecer psicológico',
    psychology,
    [...destination, 'Questão técnica', 'Análise fundamentada', 'Conclusão', 'Referências'],
  ],
  [
    medicalReportTitle,
    medical,
    [
      ...destination,
      'Início do acompanhamento',
      'Evolução, remissão e recidivas',
      'Terapêutica empregada ou indicada',
      'Prognóstico',
    ],
  ],
  [
    'Relatório fonoaudiológico',
    speech,
    [
      ...destination,
      'Período, demanda e acompanhamento',
      'Avaliações e evolução',
      'Diagnóstico, prognóstico e orientações',
    ],
  ],
  ['Laudo fonoaudiológico', speech, [...destination, 'Exame e data', ...findings]],
  ['Parecer fonoaudiológico', speech, [...destination, 'Questão técnica', ...findings]],
  [
    'Entrega e devolutiva',
    [],
    [
      'Documento e versão',
      'Destinatário e autorização',
      'Data, meio e comprovante da entrega',
      'Devolutiva, orientações e pendências',
    ],
  ],
];

export function catalog(discipline) {
  return templates
    .filter(([, areas]) => !areas.length || areas.includes(discipline))
    .map(([title, , fields]) => {
      const rules = rulesByTitle.get(title);
      return rules ? { title, fields, rules } : { title, fields };
    });
}

export function reportModels(discipline) {
  return catalog(discipline)
    .filter(
      ({ title }) =>
        title === 'Plano alimentar' ||
        /^(Relatório |Laudo |Parecer |Encaminhamento e )/.test(title),
    )
    .map(({ title, fields }) => ({
      title,
      fields: fields.filter((field) => !destination.includes(field)),
    }));
}

export const modalities = [
  'Presencial',
  'Remoto',
  'Domiciliar',
  'Grupo',
  'Contato com a rede',
  'Registro documental',
];

export function careEditor(container, discipline, author) {
  const select = document.createElement('select');
  const mode = document.createElement('select');
  const when = document.createElement('input');
  when.type = 'datetime-local';
  const now = new Date();
  when.value = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  when.required = true;
  for (const name of modalities) mode.add(new Option(name));
  const available = templates.filter(([, areas]) => !areas.length || areas.includes(discipline));
  for (const [title] of available) select.add(new Option(title));
  function labeled(parent, title, control) {
    const label = document.createElement('label');
    label.append(title, control);
    parent.append(label);
  }
  const sections = document.createElement('div');
  const help = document.createElement('small');
  const header = document.createElement('div');
  labeled(header, 'Modelo clínico', select);
  labeled(header, 'Data e hora do atendimento ou evento', when);
  labeled(header, 'Modalidade', mode);
  container.replaceChildren(header, help, sections);
  const drafts = new Map();
  function show() {
    const [title, , labels] = available[select.selectedIndex];
    help.textContent = reportModels(discipline).some((model) => model.title === title)
      ? 'Este texto ficará no prontuário compartilhado. Para preparar uma via restrita ao autor, revisar e registrar a entrega, use Meus relatórios clínicos.'
      : 'Registre somente o necessário para a equipe vinculada. Guarde protocolos restritos em ambiente próprio.';
    if (nutritionVisits.some((visit) => visit.title === title))
      help.textContent +=
        ' Registre indicadores em Medidas de acompanhamento para comparar datas. Informe a referência da versão do plano sem copiar conteúdo privativo. A via para entrega é preparada em Meus relatórios clínicos.';
    if (pharmacyVisits.some((visit) => visit.title === title))
      help.textContent =
        'Revise medicamentos e alergias separadamente no resumo clínico. Este registro não altera as listas nem agenda retornos.';
    const rules = rulesByTitle.get(title);
    if (rules)
      help.textContent +=
        ' Preencha os campos com *. As opções selecionadas podem revelar outros campos obrigatórios.';
    if (discipline === 'Enfermagem')
      help.textContent +=
        ' A categoria ainda não foi definida. Solicite a atualização do perfil para acessar os modelos da categoria.';
    if (supervised.includes(discipline))
      help.textContent +=
        ' Identifique o enfermeiro supervisor. A anotação não confirma a revisão ou assinatura do supervisor.';
    if (rehabilitationVisits.some((item) => item.title === title))
      help.textContent +=
        ' Confira o CREFITO do responsável. Em estágio, registre a supervisão e providencie as assinaturas externas. Use Medidas para comparar resultados e Metas para acompanhar o plano.';
    if (therapyVisits.some((item) => item.title === title) || title === 'Sessão de psicoterapia')
      help.textContent +=
        ' Compartilhe apenas a síntese necessária. Evite transcrições, detalhes íntimos e identificação de terceiros. Registre autorizações em Consentimentos. Este formulário não concede autorização nem altera a agenda.';
    if (psychologyVisits.some((item) => item.title === title))
      help.textContent +=
        ' Não transcreva itens, respostas, protocolos de testes ou dados privativos. O registro de entrega da via assinada fica em Meus relatórios clínicos.';
    if (!drafts.has(title)) {
      const fields = document.createElement('div');
      const controls = new Map();
      for (const name of labels) {
        const rule = rules?.[name];
        if (rule?.widget === 'odontogram') {
          controls.set(name, odontogram(fields, name));
          continue;
        }
        const input = document.createElement(rule?.options ? 'select' : 'textarea');
        if (rule?.options) {
          input.add(new Option('Selecione', ''));
          for (const option of rule.options) input.add(new Option(option, option));
          input.addEventListener('change', update);
        } else {
          input.rows = 3;
          input.maxLength = 10000;
        }
        labeled(fields, name + (rule?.required ? ' *' : ''), input);
        controls.set(name, input);
      }
      drafts.set(title, { fields, controls });
    }
    sections.replaceChildren(drafts.get(title).fields);
    update();
  }
  function currentValues(title) {
    return Object.fromEntries(
      [...drafts.get(title).controls].map(([key, input]) => [key, input.value.trim()]),
    );
  }
  function update() {
    const title = select.value;
    const rules = rulesByTitle.get(title);
    if (!rules) return;
    const values = currentValues(title);
    for (const [key, control] of drafts.get(title).controls) {
      const rule = rules[key];
      const visible = applies(rule, mode.value, values);
      control.disabled = !visible;
      control.required = visible && Boolean(rule?.required);
      control.parentElement.hidden = !visible;
    }
  }
  select.addEventListener('change', show);
  mode.addEventListener('change', update);
  show();
  return (body, structured = false) => {
    const [title, , labels] = available[select.selectedIndex];
    const fields = currentValues(title);
    for (const [key, rule] of Object.entries(rulesByTitle.get(title) ?? {})) {
      if (!applies(rule, mode.value, fields)) delete fields[key];
    }
    const issue = encounterIssue(title, mode.value, fields);
    if (issue) throw new Error(issue);
    const values = labels.map((key) => fields[key] ?? '');
    if ([...values, body.trim()].join('').length < 10)
      throw new Error('Descreva o atendimento em pelo menos 10 caracteres.');
    const event = new Date(when.value);
    if (!Number.isFinite(event.getTime())) throw new Error('Informe a data e hora do evento.');
    if (structured)
      return {
        template: title,
        occurredAt: event.toISOString(),
        modality: mode.value,
        fields: Object.fromEntries(
          labels.map((label, i) => [label, values[i]]).filter(([, value]) => value),
        ),
        notes: body.trim(),
      };
    const result = encounterText(
      title,
      event.toLocaleString('pt-BR', { timeZoneName: 'short' }),
      mode.value,
      labels,
      fields,
      body.trim(),
      author,
    );
    if (result.length > 20000) throw new Error('O registro completo excede 20.000 caracteres.');
    return result;
  };
}

export function encounterText(title, occurredAt, modality, labels, fields, notes, author = '') {
  const result = [
    title,
    'Evento · ' + occurredAt + ' · ' + modality,
    author,
    ...labels.filter((key) => fields[key]).map((key) => key + '\n' + fields[key]),
    notes,
  ]
    .filter(Boolean)
    .join('\n\n');
  return result;
}

// Keep the preview in memory only and discard it as soon as the form changes.
export function sharedPreview(host, readText) {
  const form = host.closest('form');
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Conferir texto compartilhado';
  const hint = document.createElement('small');
  hint.textContent =
    'Prévia para a equipe vinculada com acesso ao prontuário. Confira os dados antes de salvar.';
  const content = document.createElement('p');
  details.append(summary, hint, content);
  host.replaceChildren(details);
  function clear(event) {
    if (details.contains(event.target)) return;
    details.open = false;
    content.textContent = '';
  }
  details.addEventListener('toggle', () => {
    content.textContent = '';
    if (!details.open) return;
    try {
      const text = readText();
      if (text.length > 20000) throw new Error('O registro completo excede 20.000 caracteres.');
      content.textContent = text;
    } catch (error) {
      content.textContent = error.message || 'Revise o preenchimento.';
    }
  });
  const invalidateClick = (event) => {
    if (event.target.closest('.hl-teeth, button[type=button]')) clear(event);
  };
  form.addEventListener('input', clear, true);
  form.addEventListener('change', clear, true);
  form.addEventListener('click', invalidateClick, true);
  return () => {
    form.removeEventListener('input', clear, true);
    form.removeEventListener('change', clear, true);
    form.removeEventListener('click', invalidateClick, true);
    host.replaceChildren();
  };
}

// Newest registration first. For the same decision date the first row wins.
export function diagnosisGrant(history, recipient, purpose) {
  const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  let latest;
  const revoked = new Set();
  for (const item of history) {
    if (item.action === 'revoke') revoked.add(item.revokes);
    if (
      item.purpose === 'diagnosis' &&
      item.recipient === recipient &&
      item.scope === purpose &&
      (!latest || item.decidedOn > latest.decidedOn)
    )
      latest = item;
  }
  if (
    latest?.action === 'grant' &&
    !revoked.has(latest.id) &&
    latest.decidedOn <= today &&
    (!latest.expiresOn || latest.expiresOn >= today)
  )
    return latest;
}
