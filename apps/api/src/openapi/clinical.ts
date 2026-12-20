import { rndsBundle } from '../clinic/rnds.js';
import { tissInput } from '../clinic/tiss.js';
import { manageAccess, patientLogin, patientAction } from '../clinic/patient.js';
import { signInput } from '../clinic/signature.js';
import { query as opsQuery, operation } from '../clinic/operations.js';
import { z } from 'zod';
import * as s from '../clinic/schema.js';
import { transfer } from '../clinic/import.js';
import {
  researchInput,
  researchQuery,
  researchPlan,
  reviewQuery,
  reviewPage,
} from '../clinic/research.js';

const { id } = s;
const str = z.string(),
  num = z.number().int(),
  bool = z.boolean(),
  time = z.iso.datetime({ offset: true });
const obj = z.looseObject({});
const named = z.looseObject({ id, name: str });
const saved = z.object({ id }),
  versioned = saved.extend({ version: num });
const page = (row: z.ZodType, cursor: z.ZodType = id) =>
  z.object({ items: z.array(row), next: cursor.nullable().optional() });
const item = z.looseObject({ id, createdAt: time });
const record = item.extend({ data: obj });
const encounterRow = item.extend({
  version: num,
  professionalId: id.nullable(),
  data: s.schemas.records.extend({
    author: str.optional().describe('Identificação gravada no atendimento, quando disponível.'),
    encounter: s.encounterInput
      .omit({ requestId: true, appointmentId: true })
      .optional()
      .describe(
        'Dados estruturados dos modelos guiados. Registros de texto e adendos podem conter apenas body e referências.',
      ),
  }),
});
const privateRow = item.extend({
  data: s.restrictedInput.omit({ requestId: true }).extend({ author: str }),
});
const before = s.listInput.pick({ before: true });
const changed = z.object({ ok: z.literal(true) });
const code = z.object({ code: str });
const profile = named.extend({ discipline: str.nullable(), registration: str.nullable() });
const data = z.union(Object.values(s.schemas));
const owner = 'Exclusivo do titular.';
const linked =
  'Exige vínculo clínico, leitura de pacientes e permissão correspondente em prontuários.';
const session = 'Conta autenticada.';
const write =
  'Use requestId novo por evento. Para repetir após perda da resposta, mantenha o identificador e o corpo.';
const entry =
  'A permissão depende do módulo. Recebimentos usam financeiro. O prontuário exige vínculo.';
const reports =
  'Exige vínculo e permissões de pacientes, prontuários e relatórios clínicos. Acesso restrito ao autor.';
const research = 'Permissão de pesquisa em toda a clínica, independente do acesso a pacientes.';
const groups = 'Exige vínculo com todos os participantes e permissão de prontuário.';
export type Doc = {
  tag: string;
  summary: string;
  description: string;
  response: z.ZodType | null;
  body?: z.ZodType;
  query?: z.ZodType;
};
const docs: Record<string, Doc> = {};
function group(tag: string) {
  return (
    operation: string,
    summary: string,
    description: string,
    response: z.ZodType | null,
    input?: z.ZodType,
  ) => {
    docs[operation] = {
      tag,
      summary,
      description,
      response,
      ...(input ? (operation.startsWith('GET ') ? { query: input } : { body: input }) : {}),
    };
  };
}
group('RNDS')(
  'POST /rnds/preflight',
  'Conferir a estrutura de um Bundle FHIR R4',
  owner +
    ' Verifica identificador BRRNDS, Composition final, URLs únicas e referências locais. Não envia, não valida o perfil clínico completo e não substitui o validador oficial. Use apenas documentos sintéticos de homologação.',
  z.object({ sha256: str, profile: str, resources: num }),
  rndsBundle,
);
group('Convênios')(
  'POST /billing/{id}/tiss',
  'Exportar guia de consulta TISS 4.03.00',
  'Requer edição financeira e escopo da cobrança. Uma guia por lote. O servidor usa o valor registrado e a versão informada. Confira códigos, XML e exigências da operadora antes de transmitir.',
  z.object({ xml: str, sha256: str }),
  tissInput,
);
const management = group('Gestão e privacidade');
management(
  'GET /operations',
  'Consultar gestão e sessões ativas',
  'Titular ou recepção com leitura de pacientes e escopo limitado à fila e espera. Filtre por category ou informe history com o UUID para conferir versões anteriores. current identifica a própria sessão.',
  z.object({ items: z.array(obj), sessions: z.array(obj) }),
  opsQuery,
);
management(
  'POST /operations',
  'Registrar operação ou revogar sessão',
  'Titular ou recepção com escrita para a fila e espera dos pacientes autorizados. create recebe item. Valores em centavos, horários em UTC. update exige versão e justificativa. Respostas de privacidade são visíveis ao solicitante. consume reduz saldo, restock repõe estoque. Conflitos retornam 409. revoke encerra outra sessão pelo identificador público.',
  z.object({ id, version: num.optional() }),
  operation,
);
const portal = group('Portal do paciente');
portal(
  'GET /patient/inbox',
  'Consultar pedidos sem resposta',
  owner +
    ' Lista até 100 conversas ativas cuja última mensagem veio do paciente, começando pelas mais antigas.',
  z.object({ items: z.array(z.object({ id, at: time, name: str })) }),
);
portal(
  'POST /patients/{id}/portal',
  'Administrar acesso e mensagens',
  owner +
    ' issue substitui a conta e devolve código de uso único por 24 horas. Entregue separadamente. view lista as últimas 50 mensagens, reply registra uma resposta e revoke encerra o acesso.',
  z.looseObject({
    account: id.optional(),
    activation: str.optional(),
    active: bool.optional(),
    messages: z.array(obj).optional(),
  }),
  manageAccess,
);
portal(
  'POST /patient/login',
  'Ativar conta ou entrar',
  'No primeiro acesso envie activation e escolha uma senha. Nos demais omita activation. Invalida a sessão anterior. Mantenha o token apenas em memória por até 20 minutos.',
  z.object({ session: str }),
  patientLogin,
);
portal(
  'POST /patient/session',
  'Consultar a área pessoal e registrar pedidos',
  'Use o Bearer do paciente. home mostra dados cadastrais, próximas consultas, documentos e mensagens. history aceita section e cursor before de next. confirm exige versão atual. message não altera a agenda. privacy abre um pedido com type e detail. requests lista protocolos e o aviso atual. acknowledge registra a leitura do aviso pelo id. profileExport devolve os dados de contato e identificação do próprio paciente. download recebe id do relatório e devolve o original e CMS em base64. logout invalida o token.',
  z.looseObject({
    items: z.array(obj).optional(),
    next: id.nullable().optional(),
    document: str.optional(),
    signature: str.optional(),
    messages: z.array(obj).optional(),
    reports: z.array(obj).optional(),
  }),
  patientAction,
);
portal(
  'POST /patients/{id}/care-reports/{reportId}/signature',
  'Assinar e compartilhar versão revisada',
  reports +
    ' prepare retorna JSON para assinatura binária destacada CMS e SHA-256. publish exige DER em base64, certificado pré-cadastrado e confirmação do destinatário. withdraw retira o acesso futuro.',
  z.looseObject({
    document: str.optional(),
    sha256: str.optional(),
    fingerprint: str.optional(),
    withdrawn: bool.optional(),
  }),
  signInput,
);
const booking = group('Confirmação de horário');
booking(
  'POST /schedule/{id}/reminder',
  'Preparar lembrete para revisão',
  'Requer edição de agenda, leitura de pacientes, horário futuro e autorização para WhatsApp no cadastro ativo. Retorna o telefone e texto neutro para revisão. Nenhuma mensagem é enviada pela API. Sem autorização retorna 403. Versão antiga retorna 409.',
  z.object({ phone: str, message: str }),
  s.reminderInput,
);
booking(
  'POST /schedule/{id}/invitation',
  'Emitir ou revogar convite de confirmação',
  'Exige edição de agenda e respeita o escopo profissional. Informe a versão lida. Cada ação avança a versão e invalida links anteriores. Em alternatives ofereça até três inícios livres, com a duração original. A emissão vale por até 24 horas ou até o início. Com video, envie room no formato https://meet.google.com/abc-defg-hij para horário confirmado nas próximas 24 horas ou em andamento. Revogação devolve invitation e expiresAt nulos. Releia após 409.',
  z.object({ version: num, invitation: str.nullable(), expiresAt: time.nullable() }),
  s.reservationInvite,
);
booking(
  'POST /reservation',
  'Consultar ou confirmar horário reservado',
  'Para teleconsulta, view informa video.availableAt e libera video.room de 15 minutos antes do início até o término, limitado à validade do convite. Use view para consultar a reserva e as alternativas disponíveis. Em confirm, omita choice para manter o horário original ou copie o startsAt de uma alternativa. Conflito de disponibilidade retorna 409 e mantém a reserva. A confirmação consome o convite. Convites vencidos, usados ou alterados retornam 404. Não registre o convite em logs. Limite de 12 chamadas por minuto.',
  z.object({
    startsAt: time,
    endsAt: time,
    confirmed: bool,
    video: z.object({ availableAt: time, room: str.nullable() }).optional(),
    alternatives: z
      .array(z.object({ startsAt: time, endsAt: time }))
      .max(3)
      .optional(),
  }),
  s.reservationResponse,
);
const auth = group('Acesso à clínica');
auth(
  'POST /activate',
  'Definir senha no primeiro acesso',
  'Use o código do convite ou da redefinição. Depois faça login.',
  null,
  s.activateInput,
);
auth(
  'POST /login',
  'Iniciar sessão no portal',
  'Retorna o cookie HttpOnly healthly_clinic. Quando habilitado, envie o segundo fator ou um código de recuperação. Inatividade de 15 minutos e duração máxima de oito horas.',
  null,
  s.loginInput,
);
auth(
  'GET /me',
  'Consultar identidade e prazos',
  'Use idleMs e absoluteMs em milissegundos. Envie sessionBinding nas próximas chamadas para detectar troca de sessão.',
  profile.extend({
    clinicId: id,
    clinicName: str,
    owner: bool,
    videoOrigin: str.optional(),
    permissions: s.permissionsSchema,
    mfaEnabled: bool,
    idleMs: num,
    absoluteMs: num,
    sessionBinding: str,
  }),
);
auth(
  'POST /session/activity',
  'Registrar interação humana',
  'Renova somente a inatividade. Não dispare por atualização automática. Sessão vencida retorna 401.',
  null,
);
auth(
  'POST /logout',
  'Encerrar sessão',
  'Descarta o cookie e encerra a sessão atual. Repetir a saída é permitido.',
  null,
);
auth(
  'POST /mfa/start',
  'Iniciar configuração TOTP',
  'Confirme a senha e o fator atual se existente. Proteja o segredo e confirme em dez minutos na mesma sessão.',
  z.object({ secret: str }),
  s.mfaStart,
);
auth(
  'POST /mfa/confirm',
  'Confirmar autenticador',
  'Use o código da chave pendente. Guarde os oito códigos exibidos uma única vez. Encerra as sessões.',
  z.object({ recoveryCodes: z.array(str).length(8) }),
  s.mfaConfirm,
);
auth(
  'POST /mfa/disable',
  'Desativar segundo fator',
  'Confirme senha e fator. Invalida os códigos e as sessões da conta.',
  z.object({ disabled: bool }),
  s.mfaStart,
);
const team = group('Equipe e permissões');
team(
  'GET /team',
  'Listar equipe e cargos',
  'Exige leitura de equipe. Use a versão do cargo ao editar.',
  z.object({
    roles: z.array(s.roleSchema.extend({ id, version: num })),
    staff: z.array(
      profile.extend({ username: str, active: bool, pending: bool, roleId: id.nullable() }),
    ),
  }),
);
team(
  'POST /roles',
  'Criar cargo',
  owner + ' Defina os níveis por módulo e o escopo de pacientes.',
  saved,
  s.roleSchema,
);
const accountTotals = s.roleChange.shape.accounts;
team(
  'GET /roles/{id}/impact',
  'Conferir contas afetadas pela edição do cargo',
  owner +
    ' Retorna a versão, totais por situação e contas atuais. Inatividade prevalece sobre ativação pendente. Compare a versão com GET /team e encaminhe membership em expectedMembership ao salvar. Consulta auditada.',
  z.object({
    version: num,
    membership: s.membershipToken,
    accounts: accountTotals,
    staff: z.array(z.object({ id, name: str, username: str, active: bool, pending: bool })),
  }),
);
team(
  'GET /roles/{id}/history',
  'Revisar mudanças de permissão e escopo',
  owner +
    ' Até 50 gravações mais recentes presentes na auditoria online. Use next em before. change nulo indica registro anterior ao detalhamento. previous nulo identifica criação. staffName indica o nome atual do autor. Não inclui trocas individuais de cargo.',
  page(
    z.object({
      id: str,
      createdAt: time,
      staffId: id.nullable(),
      staffName: str.nullable(),
      change: s.roleChange.nullable(),
    }),
    str,
  ),
  s.auditQuery.pick({ before: true }),
);
team(
  'PUT /roles/{id}',
  'Substituir permissões do cargo',
  owner +
    ' Versão desatualizada ou divergência de expectedMembership gera 409. A alteração afeta todas as contas do cargo. Sem expectedMembership só a versão é verificada.',
  saved,
  s.updateRoleSchema,
);
team(
  'POST /team',
  'Convidar profissional',
  owner + ' Entregue o código por canal privado. Válido por 24 horas.',
  code.extend({ id }),
  s.personSchema,
);
team(
  'PUT /team/{id}',
  'Alterar cargo e situação',
  owner + ' Desativar encerra as sessões do funcionário.',
  changed,
  s.roleAssignment,
);
team(
  'PUT /team/{id}/profile',
  'Atualizar identificação profissional',
  owner +
    ' A área filtra modelos. Use a categoria específica de Enfermagem em discipline. Enfermagem sem categoria é um perfil legado sem acesso aos modelos de diagnóstico e prescrição. O cadastro não valida habilitação.',
  changed,
  s.profileSchema,
);
team(
  'POST /team/{id}/reset',
  'Redefinir acesso',
  owner + ' Revoga as credenciais anteriores. Proteja o código retornado.',
  code,
);
team(
  'POST /team/{id}/revoke',
  'Revogar todas as sessões da conta',
  owner + ' Inclui a própria conta. Retorna quantas sessões foram removidas.',
  z.object({ revoked: num }),
);
team(
  'GET /professionals',
  'Consultar diretório de profissionais',
  'Leitura de agenda ou pacientes. Lista profissionais ativos com acesso a prontuários.',
  z.array(profile),
);
team(
  'GET /patients/{id}/links',
  'Consultar vínculos clínicos',
  owner + ' Retorna os identificadores dos profissionais.',
  z.array(id),
);
team(
  'PUT /patients/{id}/links',
  'Substituir vínculos clínicos',
  owner + ' Envie a lista completa. A remoção altera a visibilidade de prontuários.',
  z.array(id),
  z.array(id).max(100),
);
const admin = group('Gestão e auditoria');
admin(
  'GET /audit',
  'Investigar acessos da clínica',
  owner +
    ' Filtre por paciente, profissional, recurso ou resultado. Até 50 eventos. A consulta também é auditada.',
  page(
    z.looseObject({
      id: str,
      createdAt: time,
      action: str,
      result: str,
      resource: str.nullable(),
      staffId: id.nullable(),
    }),
    str,
  ),
  s.auditQuery,
);
admin(
  'POST /import/code',
  'Autorizar migração do desktop',
  owner + ' Exige base de atendimentos vazia. O código de 30 minutos substitui o anterior.',
  code,
);
admin(
  'POST /import',
  'Importar base local',
  'Bearer de importação. Versões 1 a 3, até 24 MiB e 30 mil registros. Uma falha reverte toda a operação. Retorna contagens por módulo.',
  obj,
  transfer,
);
admin(
  'GET /reports',
  'Contar cadastros por módulo',
  'Leitura de relatórios e de cada módulo. Aplica escopo de pacientes e agenda.',
  z.array(z.object({ module: str, count: num })),
);
admin(
  'GET /reports/attendance',
  'Consolidar frequência de atendimentos',
  'Leitura de agenda e relatórios. Intervalo com fuso, início inclusivo e fim exclusivo, até 366 dias.',
  z.object({
    items: z.array(
      z.object({ professionalId: id, professional: str, kind: str, status: str, count: num }),
    ),
  }),
  s.attendanceQuery,
);
admin(
  'GET /entries/{module}',
  'Consultar registros do módulo',
  entry + ' Até 100 registros por página.',
  page(record),
  s.listInput,
);
admin(
  'POST /entries/{module}',
  'Criar registro do módulo',
  entry + ' Escolha em data o formato do módulo indicado no caminho.',
  versioned,
  s.createRecordInput.extend({ data }),
);
admin(
  'PUT /entries/{module}/{id}',
  'Atualizar registro com controle de versão',
  entry + ' Prontuários e recebimentos não aceitam substituição. Releia após conflito.',
  versioned,
  s.recordInput.extend({
    data: z.union([s.schemas.patients, s.schemas.schedule, s.schemas.billing, s.schemas.documents]),
    version: num.positive(),
  }),
);
const care = group('Atendimento e prontuário');
care(
  'GET /care/templates',
  'Listar modelos por área',
  'Leitura de prontuários. Use title em template e os nomes de fields como chaves. rules associa cada campo às suas regras. Quando houver when, compare modality ou o campo indicado com values. Omita campos incompatíveis. Para opções use um valor literal de options.',
  z.array(
    z.object({
      title: str,
      fields: z.array(str),
      rules: z
        .record(
          str,
          z.object({
            required: z.boolean(),
            widget: z
              .literal('odontogram')
              .optional()
              .describe(
                'Uma linha por dente no formato FDI | Faces | Descrição. Use Elemento inteiro ou as faces por extenso separadas por vírgula e espaço. Até 500 caracteres por descrição, sem barra vertical.',
              ),
            options: z.array(str).optional(),
            when: z.object({ field: str, values: z.array(str) }).optional(),
          }),
        )
        .optional(),
    }),
  ),
);
care(
  'GET /care/patients',
  'Selecionar pacientes vinculados',
  linked + ' Até 100 por página.',
  page(named),
  before,
);
care(
  'GET /patients/{id}/encounters/{entryId}',
  'Consultar evolução por identificador',
  'Retorna uma evolução compartilhada ou adendo, com versão e identificação profissional. Não consulta anotações restritas. Exige leitura de prontuários e vínculo atual (403 sem acesso). Use o id do paciente e data.amendmentOf como entryId para ler o registro anterior sem percorrer páginas. Se a resposta também tiver amendmentOf, repita no mesmo histórico. Retorna 404 para um identificador ausente neste escopo. Cada leitura é auditada sem o texto clínico.',
  encounterRow,
);
care(
  'GET /patients/{id}/encounters',
  'Ler histórico assistencial',
  'Leitura de prontuários. Sem vínculo o conjunto é vazio. Até 100 por página em ordem decrescente de gravação. Passe next em before. Um adendo pode chegar antes do original. Relacione data.amendmentOf ao id do registro no mesmo paciente. Para odontogramas estruturados, consulte data.encounter.fields.Odontograma. O horário clínico é occurredAt e o de gravação é createdAt.',
  page(encounterRow),
  before,
);
care(
  'POST /patients/{id}/encounters',
  'Registrar atendimento estruturado',
  'Escrita de prontuários e vínculo. Consulte GET /clinic/api/care/templates com a mesma sessão antes do envio. Em Enfermagem, consulte a categoria ativa e inclua a supervisão para técnico ou auxiliar. Em reabilitação, informe supervisão quando houver estágio e omita intervenções de sessões impedidas. ' +
    write,
  versioned,
  s.encounterInput,
);
care(
  'GET /patients/{id}/restricted-notes/{entryId}',
  'Consultar anotação restrita por identificador',
  'Retorna uma anotação restrita ou adendo da própria conta. Outro autor recebe 404 mesmo quando vinculado ao paciente. Não consulta o prontuário compartilhado. Exige leitura de prontuários e vínculo atual (403 sem acesso). Use o id do paciente e data.amendmentOf como entryId para ler o registro anterior sem percorrer páginas. Se a resposta também tiver amendmentOf, repita no mesmo histórico. Retorna 404 para um identificador ausente neste escopo. Cada leitura é auditada sem o texto clínico.',
  privateRow,
);
care(
  'GET /patients/{id}/restricted-notes',
  'Listar anotações restritas',
  'Leitura de prontuários e vínculo. Apenas anotações da própria conta. Até 50 por página. Mantenha este histórico separado do prontuário compartilhado.',
  page(privateRow),
  before,
);
care(
  'POST /patients/{id}/restricted-notes',
  'Registrar anotação privada ou adendo',
  'Escrita de prontuários e vínculo. Use amendmentOf para adendo próprio. ' + write,
  saved,
  s.restrictedInput,
);
care(
  'GET /patients/{id}/care-summary',
  'Consultar alergias ou medicamentos',
  linked + ' Use id para buscar uma versão anterior.',
  z.object({ entry: s.summaryEntry.nullable() }),
  s.summaryQuery,
);
const summaryIndex = z.number().int().nonnegative();
care(
  'GET /patients/{id}/care-summary/comparison',
  'Comparar revisões de alergias ou medicamentos',
  linked +
    ' Informe kind e opcionalmente id da revisão final (padrão atual). Sem revisão, entry é nulo. Sem antecessora, previous e changes são nulos. added indexa entry.items e removed indexa previous.items, a partir de zero. unchanged conta ocorrências idênticas sem considerar ordem e espaços externos. statusChanged compara a situação da lista. Uma edição sai e entra, sem inferir suspensão ou equivalência. A comparação é auditada.',
  z.object({
    entry: s.summaryEntry.nullable(),
    previous: s.summaryEntry.nullable(),
    changes: z
      .object({
        added: z.array(summaryIndex),
        removed: z.array(summaryIndex),
        unchanged: summaryIndex,
        statusChanged: z.boolean(),
      })
      .nullable(),
  }),
  s.summaryQuery,
);
care(
  'POST /patients/{id}/care-summary',
  'Revisar alergias ou medicamentos',
  linked + ' Envie previousId nulo na primeira revisão. ' + write,
  saved,
  s.summaryInput,
);
care(
  'GET /patients/{id}/consents',
  'Ler decisões de consentimento',
  linked + ' Até 50 decisões por página.',
  page(item),
  before,
);
care(
  'POST /patients/{id}/consents',
  'Registrar concessão, recusa ou revogação',
  linked + ' A decisão tem finalidade específica. ' + write,
  saved,
  s.consentInput,
);
care(
  'GET /patients/{id}/observations',
  'Listar medidas e invalidações',
  linked + ' Até 50 por página. Preserve método e unidade ao comparar.',
  page(
    z.discriminatedUnion('action', [
      s.observationInput.options[0]
        .omit({ requestId: true })
        .extend({ id, author: str, own: bool, createdAt: time }),
      s.observationInput.options[1]
        .omit({ requestId: true })
        .extend({ id, author: str, own: bool, createdAt: time }),
    ]),
  ),
  before,
);
care(
  'GET /patients/{id}/observations/comparison',
  'Comparar duas medidas válidas por identificador',
  linked +
    ' Escolha duas medidas em datas crescentes. A API exige igualdade de indicador, método e unidade (400 se incompatíveis). Medida ausente, de outro paciente ou invalidada retorna 404. Operação auditada. Não há conversão de unidades ou classificação clínica.',
  z.object({
    first: id,
    last: id,
    delta: str.describe(
      'Valor final menos o inicial em texto decimal exato com ponto, por exemplo -0.000001.',
    ),
    unit: str,
  }),
  s.observationPair,
);
care(
  'POST /patients/{id}/observations',
  'Registrar medida ou invalidar com motivo',
  linked + ' Informe valor decimal como texto. ' + write,
  saved,
  s.observationInput,
);
care(
  'GET /patients/{id}/care-reports',
  'Consultar documentos clínicos',
  reports + ' Até 25 por página.',
  page(item.extend({ superseded: bool })),
  before,
);
care(
  'POST /patients/{id}/care-reports',
  'Preparar, revisar ou registrar entrega',
  reports + ' Escrita em ambos os módulos clínicos. Não assina digitalmente. ' + write,
  saved,
  s.reportInput,
);
care(
  'POST /patients/{id}/care-reports/{reportId}/print',
  'Preparar impressão auditada',
  reports + ' A resposta é JSON. Confirme a autorização vigente quando houver diagnóstico.',
  item,
);
const follow = group('Continuidade e grupos');
follow(
  'GET /care/follow-ups',
  'Consultar fila e histórico',
  linked +
    ' Até 50 por página por prazo e ID. dueFrom e dueTo incluem os limites e usam o vencimento da versão atual. Para localizar pendências abertas que precisam de reatribuição, use unavailable=true. Exemplo: ?dueTo=2030-03-08&unavailable=true. Repita os filtros com after=next. Para histórico use taskId com patientId, sem filtros de prazo ou disponibilidade. Intervalo invertido ou unavailable com state=closed retorna 400.',
  page(
    item.extend({
      taskId: id,
      patientId: id,
      assigneeId: id,
      available: bool.describe(
        'Responsável ativo, vinculado e com permissão para atualizar o caso no momento da consulta.',
      ),
      state: str,
      dueDate: z.iso.date(),
    }),
  ),
  s.followUpQuery,
);
follow(
  'GET /patients/{id}/follow-up-team',
  'Listar responsáveis elegíveis',
  linked + ' Exige escrita. Retorna profissionais ativos e vinculados.',
  z.array(named),
);
follow(
  'POST /patients/{id}/follow-ups',
  'Registrar pendência ou etapa de acompanhamento',
  linked +
    ' Exames, metas, encaminhamentos e retornos. Após criar informe previousId. Tentativas de contato não encerram o exame. ' +
    write,
  saved,
  s.followUpInput,
);
follow(
  'GET /care/groups',
  'Listar grupos do autor',
  groups + ' Até 20 por página.',
  page(item.extend({ revision: num, members: z.array(obj) })),
  before,
);
follow(
  'POST /care/groups',
  'Registrar atendimento coletivo',
  groups +
    ' De 2 a 30 participantes, até 1 MiB. Grava uma entrada individual por pessoa na mesma transação. ' +
    write,
  saved.extend({ count: num }),
  s.groupSessionInput,
);
follow(
  'GET /care/groups/{id}/amendments',
  'Consultar adendos do grupo',
  groups + ' Apenas autor. Até 20 por página, cursor numérico.',
  page(item.extend({ version: num }), num),
  z.object({ before: num.positive().max(2147483647).optional() }),
);
follow(
  'POST /care/groups/{id}/amendments',
  'Acrescentar adendo coletivo',
  groups + ' Apenas autor. Informe expectedVersion, inicialmente zero. ' + write,
  versioned,
  s.groupAmendInput,
);
const studies = group('Pesquisa clínica');
studies(
  'GET /research',
  'Listar protocolos e decisões',
  research +
    ' Até 50 versões. Sem protocolId retorna a última de cada projeto. Com protocolId retorna o histórico decrescente.',
  page(
    item.extend({
      protocolId: id,
      plan: researchPlan,
      opinion: z
        .object({
          committee: str,
          reference: str,
          decidedOn: z.iso.date(),
          reviewOn: z.iso.date().optional(),
        })
        .optional(),
      status: z.enum(['pending', 'approved', 'rejected', 'suspended', 'closed']),
      version: num,
      event: researchInput,
      author: str,
    }),
  ),
  researchQuery,
);
studies(
  'GET /research/reviews',
  'Consultar a agenda de conferências internas da clínica',
  research +
    ' Leitura ou escrita. Inclui versões atuais aprovadas com reviewOn até through, inclusive atrasos anteriores a asOf. As datas classificam a situação atual, sem reconstrução histórica. Ordenação por data e UUID do protocolo. Totais de toda a consulta por overdue (antes), today (na data) e upcoming (depois). Até 50 por página. Para continuar, envie next como after. Atualize a partir da primeira página após alterações. Cada consulta é auditada. O prazo interno não define validade ética.',
  reviewPage,
  reviewQuery,
);
studies(
  'POST /research',
  'Registrar protocolo, parecer ou acompanhamento',
  research +
    ' Escrita obrigatória. Não inclua participantes. Após register, envie previousId. Uma emenda volta a aguardar parecer. Encerramento definitivo. ' +
    write,
  saved.extend({ protocolId: id }),
  researchInput,
);
export const clinicalDocs = docs;
