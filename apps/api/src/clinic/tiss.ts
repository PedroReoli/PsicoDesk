import { createHash } from 'node:crypto';
import { z } from 'zod';
const code = (size: number) => z.string().regex(new RegExp('^[0-9]{' + size + '}$'));
const identifier = (size: number) =>
  z
    .string()
    .min(1)
    .max(size)
    .regex(/^[a-zA-Z0-9.-]+$/);
export const tissInput = z.strictObject({
  version: z.number().int().positive(),
  registroANS: code(6),
  codigoPrestadorNaOperadora: identifier(14),
  CNES: code(7),
  numeroLote: identifier(12),
  sequencialTransacao: identifier(12),
  numeroGuiaPrestador: identifier(20),
  numeroCarteira: identifier(20),
  atendimentoRN: z.enum(['S', 'N']),
  conselhoProfissional: code(2),
  numeroConselhoProfissional: identifier(15),
  UF: code(2),
  CBOS: code(6),
  indicacaoAcidente: z.enum(['0', '1', '2', '9']),
  regimeAtendimento: z.enum(['01', '02', '03', '04', '05']),
  dataAtendimento: z.iso.date(),
  tipoConsulta: z.enum(['1', '2', '3', '4']),
  codigoTabela: code(2),
  codigoProcedimento: identifier(10),
});
export const tissExample = {
  version: 1,
  registroANS: '123456',
  codigoPrestadorNaOperadora: '54321',
  CNES: '1234567',
  numeroLote: '1',
  sequencialTransacao: '1',
  numeroGuiaPrestador: '123',
  numeroCarteira: '456',
  atendimentoRN: 'N',
  conselhoProfissional: '06',
  numeroConselhoProfissional: '12345',
  UF: '35',
  CBOS: '225125',
  indicacaoAcidente: '9',
  regimeAtendimento: '01',
  dataAtendimento: '2026-01-01',
  tipoConsulta: '1',
  codigoTabela: '22',
  codigoProcedimento: '10101012',
};

export function consultationXML(input: z.infer<typeof tissInput>, cents: number, now = new Date()) {
  const d = tissInput.parse(input);
  const local = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  const [day, time] = local.split(' ');
  const hash = createHash('md5');
  const tag = (name: string, value: string) => '<ans:' + name + '>' + value + '</ans:' + name + '>';
  const value = (name: string, v: string) => {
    hash.update(v, 'latin1');
    return tag(name, v);
  };
  const field = (name: Exclude<keyof typeof d, 'version'>) => value(name, d[name]);
  const header = tag(
    'cabecalho',
    tag(
      'identificacaoTransacao',
      value('tipoTransacao', 'ENVIO_LOTE_GUIAS') +
        field('sequencialTransacao') +
        value('dataRegistroTransacao', day!) +
        value('horaRegistroTransacao', time!),
    ) +
      tag('origem', tag('identificacaoPrestador', field('codigoPrestadorNaOperadora'))) +
      tag('destino', field('registroANS')) +
      value('Padrao', '4.03.00'),
  );
  const lot = field('numeroLote');
  const guide = tag(
    'guiaConsulta',
    tag('cabecalhoConsulta', field('registroANS') + field('numeroGuiaPrestador')) +
      tag('dadosBeneficiario', field('numeroCarteira') + field('atendimentoRN')) +
      tag('contratadoExecutante', field('codigoPrestadorNaOperadora') + field('CNES')) +
      tag(
        'profissionalExecutante',
        field('conselhoProfissional') +
          field('numeroConselhoProfissional') +
          field('UF') +
          field('CBOS'),
      ) +
      field('indicacaoAcidente') +
      tag(
        'dadosAtendimento',
        field('regimeAtendimento') +
          field('dataAtendimento') +
          field('tipoConsulta') +
          tag(
            'procedimento',
            field('codigoTabela') +
              field('codigoProcedimento') +
              value('valorProcedimento', (cents / 100).toFixed(2)),
          ),
      ),
  );
  const body = tag('prestadorParaOperadora', tag('loteGuias', lot + tag('guiasTISS', guide)));
  return (
    '<?xml version="1.0" encoding="ISO-8859-1"?><ans:mensagemTISS xmlns:ans="http://www.ans.gov.br/padroes/tiss/schemas">' +
    header +
    body +
    tag('epilogo', tag('hash', hash.digest('hex'))) +
    '</ans:mensagemTISS>'
  );
}
