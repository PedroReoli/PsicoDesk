import { tissExample } from '../clinic/tiss.js';
import type fastifySwagger from '@fastify/swagger';
import { z } from 'zod';
import { syncPushSchema } from '@healthly/sync-protocol';
import { paging } from '../routes/audit.js';
import { uploadInputSchema } from '../routes/uploads.js';
import { clinicalDocs } from './clinical.js';
import { moduleSchema } from '../clinic/schema.js';

const descriptions: Record<string, string> = {
  'GET /health': 'Verifica se o processo responde. Não consulta dependências.',
  'GET /ready': 'Consulta a prontidão das dependências. Retorna 503 durante indisponibilidade.',
  'POST /v1/devices/register':
    'Consome o código de provisionamento uma única vez. Guarde o segredo do dispositivo fora dos logs.',
  'GET /v1/devices/peers':
    'Escopo devices:read. Use as chaves públicas dos dispositivos ativos da mesma clínica.',
  'POST /v1/auth/token':
    'Troque as credenciais do dispositivo por um JWT de curta duração. Envie como Bearer nas chamadas do dispositivo.',
  'GET /v1/batches':
    'Escopo batches:read. Lista envelopes do destinatário. Preserve o status selecionado ao avançar pelo cursor.',
  'POST /v1/batches':
    'Escopo batches:write. Envie o envelope cifrado com Idempotency-Key estável. Criação retorna 201 e repetição válida retorna 200.',
  'GET /v1/batches/{id}': 'Escopo batches:read. Consulta metadados sem baixar o conteúdo cifrado.',
  'DELETE /v1/batches/{id}':
    'Escopo batches:write. A remoção lógica não recolhe cópias já baixadas.',
  'GET /v1/batches/{id}/payload':
    'Escopo batches:read. Restrito ao destinatário. Verifique integridade e assinatura no dispositivo.',
  'POST /v1/batches/{id}/ack':
    'Escopo batches:write. Envie a confirmação após processar o lote no destinatário.',
  'POST /v1/sync/push':
    'Escopo sync:write. Compatibilidade com clientes legados. Confira conflitos de revisão antes de persistir o cursor.',
  'GET /v1/sync/pull':
    'Escopo sync:read. Fluxo legado. Use o último cursor persistido e confirme a aplicação local antes de avançar.',
  'POST /v1/uploads/presign':
    'Escopo uploads:write. Até 20 MiB. Informe nome sem caminho, MIME e extensão compatíveis. Use os cabeçalhos retornados para envio direto ao armazenamento.',
  'POST /v1/realtime/ticket':
    'Escopo realtime:connect. Use o ticket uma única vez na abertura WebSocket em /v1/realtime?ticket=… . Não registre a URL em logs.',
  'GET /v1/audit/events':
    'Escopo audit:read. Até 100 itens. Envie nextCursor em before e mantenha result. Esta leitura é auditada.',
  'GET /v1/audit/summary':
    'Escopo audit:read. Totais de sucesso, negativa e falha nos últimos sete dias da clínica autenticada.',
};
const explanations: Record<string, string> = {
  400: 'Entrada inválida ou sequência incompatível.',
  401: 'Credencial ausente, inválida ou expirada.',
  403: 'Permissão, vínculo, fator ou proteção de origem não atendidos.',
  404: 'Recurso indisponível nesta clínica.',
  409: 'Conflito de versão ou identificador. Releia antes de salvar.',
  413: 'Corpo acima do limite permitido.',
  429: 'Muitas requisições. Aguarde antes de repetir.',
  500: 'Erro interno. Guarde o requestId para investigação.',
  503: 'Dependência ou auditoria indisponível.',
};
const str = z.string(),
  num = z.number().int();
const event = z.object({
  id: str,
  deviceId: str.nullable(),
  action: str,
  result: z.enum(['success', 'denied', 'failure']),
  requestId: str.nullable(),
  createdAt: z.iso.datetime(),
});
const requestId = '30000000-0000-4000-8000-000000000001';
const roleId = '30000000-0000-4000-8000-000000000002';
const password = 'somente-exemplo-ficticio';
const role = {
  name: 'Pesquisa',
  permissions: {
    patients: 'none',
    schedule: 'none',
    records: 'none',
    billing: 'none',
    documents: 'none',
    reports: 'none',
    team: 'none',
    research: 'read',
    careReports: 'none',
  },
  linkedPatientsOnly: true,
};
const deviceId = '40000000-0000-4000-8000-000000000001';
const clinicId = '10000000-0000-4000-8000-000000000001';
const createdAt = '2026-01-01T12:00:00Z';
const encryption = { algorithm: 'aes-256-gcm', keyId: 'exemplo-v1', nonce: 'AAAAAAAAAAAAAAAA' };
const signingPublicKey = 'A'.repeat(43) + '=';
const payloadHash = '0'.repeat(64);
const payloadCiphertext = 'A'.repeat(32);
const deviceExamples: Record<string, unknown> = {
  '/v1/devices/register': {
    clinicId,
    enrollmentToken: 'somente-exemplo-codigo-de-uso-unico',
    deviceName: 'Dispositivo de teste',
    signingPublicKey,
  },
  '/v1/auth/token': { clinicId, deviceId, deviceSecret: 'somente-exemplo-segredo-de-dispositivo' },
  '/v1/batches': {
    schemaVersion: 1,
    batchId: requestId,
    originDeviceId: deviceId,
    targetDeviceId: roleId,
    createdAt,
    expiresAt: '2026-01-02T12:00:00Z',
    contentHash: payloadHash,
    signerPublicKey: signingPublicKey,
    signature: 'A'.repeat(86) + '==',
    encryption,
    payloadBase64: payloadCiphertext,
  },
  '/v1/batches/{id}/ack': { status: 'applied', importedAt: createdAt, resultHash: payloadHash },
  '/v1/sync/push': {
    schemaVersion: 1,
    deviceId,
    changes: [
      {
        changeId: requestId,
        entityType: 'setting',
        entityId: roleId,
        operation: 'upsert',
        expectedRevision: 0,
        modifiedAt: createdAt,
        encryption,
        payloadCiphertext,
        payloadHash,
      },
    ],
  },
  '/v1/uploads/presign': {
    fileName: 'exemplo.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 2048,
    purpose: 'document',
  },
};
const examples: Record<string, unknown> = {
  'POST /schedule/{id}/reminder': { version: 1 },
  'POST /schedule/{id}/invitation': { action: 'issue', version: 1 },
  'POST /patients/{id}/portal': { action: 'view' },
  'POST /patient/login': { account: roleId, password },
  'POST /patient/session': { action: 'home' },
  'POST /patients/{id}/care-reports/{reportId}/signature': { action: 'prepare' },
  'POST /rnds/preflight': {
    resourceType: 'Bundle',
    type: 'document',
    timestamp: '2026-01-01T00:00:00Z',
    identifier: {
      system: 'http://www.saude.gov.br/fhir/r4/NamingSystem/BRRNDS-1234',
      value: 'teste',
    },
    entry: [
      {
        fullUrl: 'urn:uuid:' + roleId,
        resource: {
          resourceType: 'Composition',
          status: 'final',
          meta: { profile: ['https://example.org/test'] },
        },
      },
    ],
  },
  'POST /billing/{id}/tiss': tissExample,
  'POST /operations': {
    action: 'create',
    item: { category: 'room', title: 'Sala 01', detail: 'Primeiro andar' },
  },
  'POST /reservation': { action: 'view', invitation: 'a'.repeat(160) },
  'POST /activate': { clinicId: roleId, username: 'exemplo', password, code: '0'.repeat(48) },
  'POST /mfa/start': { password },
  'POST /mfa/disable': { password, factor: '000000' },
  'POST /mfa/confirm': { code: '000000' },
  'POST /roles': role,
  'PUT /roles/{id}': { ...role, version: 1, expectedMembership: 'a'.repeat(64) },
  'POST /team': { roleId, name: 'Pessoa de teste', username: 'exemplo' },
  'PUT /team/{id}': { roleId, active: true },
  'PUT /team/{id}/profile': { discipline: 'Nutrição', registration: 'CRN fictício' },
  'PUT /patients/{id}/links': [requestId],
  'POST /import': {
    version: 3,
    entries: [
      {
        module: 'patients',
        id: roleId,
        version: 1,
        createdAt: '2025-02-01T12:00:00Z',
        data: { name: 'Cadastro sintético' },
      },
    ],
    links: [],
    summaries: [],
    observations: [],
    followUps: [],
    consents: [],
  },
  'PUT /entries/{module}/{id}': {
    version: 1,
    data: { name: 'Cadastro sintético', status: 'active' },
  },
  'POST /patients/{id}/encounters': {
    requestId,
    template: 'Evolução livre',
    occurredAt: '2025-02-01T12:00:00Z',
    modality: 'Presencial',
    fields: {},
    notes: 'Atendimento fictício para teste.',
  },
  'POST /patients/{id}/restricted-notes': {
    requestId,
    body: 'Anotação sintética restrita ao autor.',
  },
  'POST /patients/{id}/care-summary': {
    requestId,
    previousId: null,
    kind: 'allergies',
    status: 'unknown',
    items: [],
    source: 'Entrevista de teste',
    review: 'Informação ainda não confirmada',
  },
  'POST /patients/{id}/consents': {
    requestId,
    action: 'decline',
    decidedOn: '2025-01-01',
    purpose: 'research',
    scope: 'Protocolo fictício',
    evidence: 'Termo de exemplo',
    recipient: '',
    representative: null,
    expiresOn: null,
  },
  'POST /patients/{id}/care-reports': {
    action: 'review',
    requestId,
    previousId: roleId,
    confirmed: true,
  },
  'POST /care/groups': {
    requestId,
    series: 'Grupo fictício',
    heldOn: '2025-01-02',
    duration: 50,
    objective: 'Exemplo de objetivo',
    intervention: 'Atividade fictícia',
    plan: 'Rever o plano',
    participants: [
      { patientId: roleId, note: 'Registro individual de teste A' },
      { patientId: '30000000-0000-4000-8000-000000000003', note: 'Registro individual de teste B' },
    ],
  },
  'POST /care/groups/{id}/amendments': {
    requestId,
    expectedVersion: 0,
    reason: 'Correção documental',
    body: 'Adendo fictício ao encontro.',
  },
  'POST /patients/{id}/follow-ups': {
    action: 'attempt',
    requestId: '20000000-0000-4000-8000-000000000099',
    previousId: '20000000-0000-4000-8000-000000000020',
    progress: 'Novo contato pelo canal combinado',
    attempt: {
      attemptedOn: '2025-01-02',
      nextOn: '2025-01-03',
      channel: 'Telefone',
      reason: 'unanswered',
    },
  },
  'POST /patients/{id}/observations': {
    action: 'measure',
    requestId: '20000000-0000-4000-8000-000000000002',
    indicator: 'Duração',
    method: 'Cronômetro',
    unit: 'min',
    value: '30',
    observedOn: '2025-01-02',
    context: 'Exemplo fictício',
  },
  'POST /entries/{module}': { data: { name: 'Pessoa fictícia', status: 'active' } },
  'POST /login': {
    clinicId: '10000000-0000-4000-8000-000000000001',
    username: 'exemplo',
    password: 'senha-apenas-de-exemplo',
  },
};
function schema(input: z.ZodType) {
  return z.toJSONSchema(input, { target: 'openapi-3.0', io: 'input' });
}
const json = (input: z.ZodType, example?: unknown) => ({
  'application/json': { schema: schema(input), ...(example ? { example } : {}) },
});
function query(input: z.ZodType) {
  const model = schema(input);
  return Object.entries(model.properties ?? {}).map(([name, definition]) => ({
    name,
    in: 'query',
    required: model.required?.includes(name) ?? false,
    schema: definition,
  }));
}
const errorModel = z.object({ error: str, message: str, requestId: str });
const headers = [
  {
    name: 'X-Healthly-Actor',
    in: 'header',
    description: 'Identificador do profissional obtido em /me.',
    schema: { type: 'string', format: 'uuid' },
  },
  {
    name: 'X-Healthly-Session',
    in: 'header',
    description: 'sessionBinding obtido em /me. Detecta troca de sessão entre abas.',
    schema: { type: 'string' },
  },
];
const csrf = {
  name: 'X-Healthly-Clinic',
  in: 'header',
  required: true,
  description: 'Obrigatório nas escritas da clínica.',
  schema: { type: 'string', enum: ['1'], default: '1' },
};
const registration = {
  action: 'register',
  requestId: '20000000-0000-4000-8000-000000000001',
  occurredOn: '2025-01-02',
  plan: {
    title: 'Projeto sintético',
    revision: 'v1',
    investigator: 'Equipe de teste',
    institution: 'Clínica fictícia',
    purpose: 'Analisar o fluxo assistencial',
    dataPlan: 'Dados agregados e acesso restrito',
    consentPlan: 'Conforme protocolo documentado',
  },
};
const studyChange = (action: string, n: number, previousId: string) => ({
  action,
  previousId,
  requestId: '20000000-0000-4000-8000-' + String(n).padStart(12, '0'),
  occurredOn: '2025-01-0' + n,
});
const approval = {
  ...studyChange('approval', 3, registration.requestId),
  committee: 'Comitê de exemplo',
  reference: 'Parecer externo 01',
  reviewOn: '2025-01-04',
};
const check = {
  ...studyChange('check', 4, approval.requestId),
  reason: 'Documentação da versão conferida',
  reviewOn: '2025-02-04',
};
const suspend = {
  ...studyChange('suspend', 5, check.requestId),
  reason: 'Suspensão documentada pela instituição',
};
const amend = {
  ...studyChange('amend', 6, suspend.requestId),
  plan: { ...registration.plan, revision: 'v2' },
  reason: 'Atualização do plano de dados',
};
const rejection = {
  ...studyChange('rejection', 7, amend.requestId),
  committee: approval.committee,
  reference: 'Parecer externo 02',
  reason: 'Revisão solicitada pela instituição',
};
const studyExamples = {
  register: { summary: '1 · Cadastrar o protocolo', value: registration },
  approval: { summary: '2 · Documentar parecer favorável', value: approval },
  check: { summary: '3 · Registrar conferência e próximo prazo', value: check },
  suspend: { summary: '4 · Registrar suspensão da versão aprovada', value: suspend },
  amend: { summary: '5 · Submeter nova versão ao controle interno', value: amend },
  rejection: { summary: '6 · Documentar parecer desfavorável à emenda', value: rejection },
  close: {
    summary: '7 · Registrar encerramento definitivo',
    value: {
      ...studyChange('close', 8, rejection.requestId),
      reference: 'Arquivo institucional de teste',
      reason: 'Encerramento documentado',
    },
  },
};
const visitKey = 'POST /patients/{id}/encounters';
function requestContent(key: string, input: z.ZodType) {
  if (key === 'POST /research')
    return { 'application/json': { schema: schema(input), examples: studyExamples } };
  if (key !== visitKey) return json(input, examples[key]);
  const base = { occurredAt: '2025-02-01T12:00:00Z', modality: 'Presencial' };
  return {
    'application/json': {
      schema: schema(input),
      examples: {
        livre: { summary: 'Evolução livre em qualquer área', value: examples[key] },
        fisioterapia: {
          summary: 'Fisioterapia com sessão parcial',
          value: {
            ...base,
            requestId: roleId,
            template: 'Sessão de Fisioterapia',
            fields: {
              'Estado inicial e objetivo da sessão': 'Objetivo funcional sintético',
              'Execução da sessão': 'Parcial',
              'Técnicas, recursos, duração e parâmetros utilizados':
                'Registro fictício dos procedimentos realizados',
              'Resposta, tolerância e evolução físico-funcional': 'Resposta sintética',
              'Impedimentos e providências': 'Interrupção solicitada e retorno combinado',
              Intercorrências: 'Não observadas',
              'Orientações e próximos passos': 'Rever o plano no retorno',
              'Participação de estagiário': 'Não',
            },
          },
        },
        nutricao: {
          summary: 'Reavaliação com antropometria parcial e manutenção do plano',
          value: {
            ...base,
            requestId: '90000000-0000-4000-8000-000000000001',
            template: 'Reavaliação nutricional',
            fields: {
              'Período, metas e plano anterior': 'Revisão fictícia do primeiro mês',
              'Consumo, adesão, tolerância e dificuldades': 'Relato fictício de acompanhamento',
              'Mudanças clínicas, medicamentos e resposta às intervenções':
                'Informações sintéticas',
              Antropometria: 'Parcial',
              'Peso, estatura, IMC e outras medidas com data, método e unidades':
                'Peso fictício de 60 kg em balança de teste em 01/02/2025',
              'Limitações da antropometria e providências': 'Estatura pendente de conferência',
              'Exame físico, indicadores clínicos e laboratoriais e limitações':
                'Exames de teste pendentes',
              'Hipótese ou diagnóstico nutricional e protocolo de referência':
                'Avaliação profissional de teste',
              'Conduta dietética': 'Manter plano',
              'Referência do plano mantido e justificativa':
                'Plano fictício versão 1, objetivos em revisão',
              'Orientações, metas e prazo de reavaliação': 'Retorno fictício no mês seguinte',
            },
          },
        },
        psicoterapia: {
          summary: 'Sessão remota interrompida com articulação pendente',
          value: {
            ...base,
            requestId: '80000000-0000-4000-8000-000000000001',
            modality: 'Remoto',
            template: 'Evolução em psicoterapia',
            fields: {
              'Plataforma utilizada': 'Plataforma de teste',
              'Privacidade, adequação do canal e alternativa em caso de interrupção':
                'Ambiente reservado e canal alternativo combinado',
              'Objetivo trabalhado e evolução relevante': 'Objetivo fictício revisto',
              'Intervenções e resposta observada': 'Síntese fictícia para continuidade',
              'Andamento da sessão': 'Interrompida',
              'Circunstâncias e providências de contato':
                'Falha de conexão e contato pelo canal alternativo',
              'Articulação com a rede': 'Pendente',
              'Ação combinada, responsável e prazo': 'Equipe de teste verificará o retorno amanhã',
              'Acordos e continuidade': 'Novo horário a combinar',
            },
          },
        },
        farmacia: {
          summary: 'Conciliação após alta com divergência pendente',
          value: {
            ...base,
            requestId: '70000000-0000-4000-8000-000000000001',
            template: 'Conciliação farmacêutica',
            fields: {
              'Transição do cuidado, data e serviço de origem':
                'Alta fictícia em 02/03/2026 do serviço A',
              'Fontes consultadas, datas e limitações': 'Entrevista e carta de alta de 02/03/2026',
              'Medicamentos em uso, concentração, forma, dose, via, frequência e duração':
                'Produto de teste, dados de uso a confirmar',
              'Alergias, intolerâncias e reações relatadas': 'Informação indisponível',
              'Prescrição de referência e comparação com o uso relatado':
                'Produto relatado ausente da carta de alta',
              'Resultado da conferência': 'Pendências',
              'Diferenças ou lacunas e comunicação com a equipe':
                'Contato registrado com a equipe de origem',
              'Próxima ação, responsável e prazo':
                'Farmacêutico de teste verificará a resposta no retorno de 03/03/2026',
              'Orientações ao paciente, responsável ou cuidador':
                'Combinada conferência dos documentos no retorno',
            },
          },
        },
        enfermagem: {
          summary: 'Enfermeiro com implementação programada',
          value: {
            ...base,
            requestId: '60000000-0000-4000-8000-000000000001',
            template: 'Consulta de enfermagem',
            fields: {
              'Demanda e informações subjetivas': 'Relato fictício',
              'Exame, observações e medidas com unidades': 'Achados de teste',
              'Diagnósticos de enfermagem e prioridades': 'Avaliação profissional fictícia',
              'Resultados esperados e critérios de avaliação': 'Metas de teste',
              'Prescrição de enfermagem e responsáveis':
                'Prescrição fictícia documentada pela equipe de teste',
              'Implementação nesta consulta': 'Programada',
              'Pendências, responsáveis e prazo': 'Revisão combinada no retorno',
              'Evolução, avaliação dos resultados e revisão do plano': 'Acompanhamento programado',
              'Orientações ao paciente, responsável ou cuidador': 'Orientações fictícias',
            },
          },
        },
        checagem: {
          summary: 'Técnico ou auxiliar com cuidado recusado e comunicação à supervisão',
          value: {
            ...base,
            requestId: '60000000-0000-4000-8000-000000000002',
            template: 'Checagem de cuidados sob supervisão',
            fields: {
              'Enfermeiro supervisor e referência da orientação':
                'Equipe fictícia e plano de teste',
              'Referência da prescrição e cuidado previsto': 'Referência sintética',
              'Execução do cuidado': 'Recusado',
              'Motivo, comunicação e providências': 'Recusa informada ao supervisor de teste',
              Intercorrências: 'Não observadas',
              'Pendências e continuidade do cuidado': 'Reavaliação agendada',
            },
          },
        },
        odontologia: {
          summary: 'Odontologia com registro de faces e dentição mista',
          value: {
            ...base,
            requestId: '50000000-0000-4000-8000-000000000001',
            template: 'Evolução odontológica',
            fields: {
              'Local do registro': 'Dentes',
              Odontograma:
                '16 | Mesial, Oclusal | Descrição de teste\n81 | Incisal | Registro fictício',
              'Etapa do plano e confirmação da decisão': 'Etapa de teste',
              'Procedimentos realizados, técnicas e materiais utilizados': 'Registro fictício',
              Intercorrências: 'Não observadas',
              'Resposta, orientações e acompanhamento': 'Retorno agendado',
            },
          },
        },
        ocupacional: {
          summary: 'Terapia ocupacional com transferência',
          value: {
            ...base,
            requestId: deviceId,
            template: 'Encerramento em Terapia ocupacional',
            fields: {
              Desfecho: 'Transferência',
              'Período, atendimentos realizados e motivo do encerramento':
                'Dois encontros em janeiro. Mudança de serviço.',
              'Resultados frente às metas, limitações e situação final conhecida':
                'Síntese fictícia das metas',
              'Destino, informações compartilhadas e pendências':
                'Serviço de exemplo. Entrega pendente.',
              'Orientações, comunicação e continuidade possível': 'Contato com a equipe de destino',
              'Participação de estagiário': 'Não',
            },
          },
        },
      },
    },
  };
}
function describeClinical(method: string, path: string) {
  const key = method + ' ' + path;
  const spec = clinicalDocs[key];
  if (!spec) throw new Error('Rota clínica sem contrato OpenAPI: ' + key);
  const anonymous = ['/activate', '/login', '/reservation', '/patient/login'].includes(path);
  const parameters: object[] = Array.from(path.matchAll(/\{(\w+)\}/g), ([, name]) => ({
    name,
    in: 'path',
    required: true,
    schema: name === 'module' ? schema(moduleSchema) : { type: 'string', format: 'uuid' },
  }));
  if (!anonymous && path !== '/patient/session' && path !== '/import') parameters.push(...headers);
  if (method !== 'GET') parameters.push(csrf);
  if (spec.query) parameters.push(...query(spec.query));
  const responses: Record<string, unknown> = spec.response
    ? { 200: { description: spec.summary, content: json(spec.response) } }
    : {
        204: {
          description: 'Concluído sem corpo de resposta.',
          ...(path === '/login'
            ? {
                headers: {
                  'Set-Cookie': {
                    description: 'Sessão HttpOnly, SameSite Strict, Secure em produção.',
                    schema: { type: 'string' },
                  },
                },
              }
            : {}),
        },
      };
  for (const [status, description] of Object.entries(explanations)) {
    if (['409', '413'].includes(status) && method === 'GET') continue;
    responses[status] = { description, content: json(errorModel) };
  }
  return {
    tags: [spec.tag],
    summary: spec.summary,
    description: spec.description,
    parameters,
    responses,
    security:
      path === '/patient/session'
        ? [{ patientSession: [] }]
        : anonymous
          ? []
          : path === '/import'
            ? [{ importCode: [] }]
            : [{ clinicSession: [] }],
    ...(spec.body
      ? { requestBody: { required: true, content: requestContent(key, spec.body) } }
      : {}),
  };
}

// Only enrich the generated document. Fastify validation and response serialization remain unchanged.
export const documentApi: fastifySwagger.SwaggerTransformObject = (input) => {
  if (!('openapiObject' in input)) return input.swaggerObject;
  const doc = input.openapiObject;
  for (const [path, methods] of Object.entries(doc.paths ?? {})) {
    if (path.startsWith('/clinic') && !path.startsWith('/clinic/api/')) {
      delete doc.paths![path];
      continue;
    }
    for (const [verb, operation] of Object.entries(methods ?? {})) {
      if (!['get', 'post', 'put', 'delete', 'patch'].includes(verb)) continue;
      const method = verb.toUpperCase();
      const key = method + ' ' + path;
      const operationId =
        verb +
        path
          .split(/[^a-zA-Z0-9]+/)
          .filter(Boolean)
          .map((x) => x[0]!.toUpperCase() + x.slice(1))
          .join('');
      if (path.startsWith('/clinic/api/'))
        Object.assign(operation, describeClinical(method, path.slice('/clinic/api'.length)));
      else {
        const description = descriptions[key];
        if (!description) throw new Error('Rota sem documentação: ' + key);
        Object.assign(operation, { description });
        if (key === 'POST /v1/uploads/presign' || key === 'POST /v1/sync/push')
          Object.assign(operation, {
            requestBody: {
              required: true,
              content: json(path.endsWith('presign') ? uploadInputSchema : syncPushSchema),
            },
          });
        if (method === 'POST' && deviceExamples[path]) {
          const body = (operation as { requestBody: { content: Record<string, object> } })
            .requestBody;
          Object.assign(body.content['application/json']!, { example: deviceExamples[path] });
          Object.assign(operation, {
            description:
              description +
              ' Exemplo apenas de estrutura. Use credenciais, datas, chaves e valores criptográficos gerados no seu ambiente de teste quando aplicável.',
          });
        }
        if (path.startsWith('/v1/audit/')) {
          const list = path.endsWith('/events');
          const response = list
            ? z.object({ items: z.array(event), nextCursor: str.nullable() })
            : z.object({
                since: z.iso.datetime(),
                totals: z.object({ success: num, denied: num, failure: num }),
              });
          const responses: Record<string, unknown> = {
            200: { description, content: json(response) },
          };
          for (const code of ['400', '401', '403', '429', '500', '503'])
            responses[code] = { description: explanations[code], content: json(errorModel) };
          Object.assign(operation, { responses, ...(list ? { parameters: query(paging) } : {}) });
        }
      }
      Object.assign(operation, { operationId });
    }
  }
  return doc;
};
