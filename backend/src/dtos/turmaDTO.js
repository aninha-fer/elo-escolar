const { z } = require('zod');
const { horaDTO } = require('./horarioDTO');

const listarTurmasQueryDTO = z.object({
  tipo: z.enum(['REGULAR', 'OFICINA'], {
    invalid_type_error: "O tipo deve ser REGULAR ou OFICINA."
  }).optional(),
  status: z.enum(['TODOS', 'ATIVO', 'INATIVO']).optional(),
  ano: z.coerce.number().int().min(1).max(9999).optional(),
});

const listarTurmasRegularesQueryDTO = z.object({
  turno: z.enum(['MANHA', 'TARDE'], {
    invalid_type_error: "O turno deve ser MANHA ou TARDE."
  }).optional()
});

const inteiroOpcional = (schema) => z.preprocess(
  (valor) => valor === '' || valor === null ? undefined : valor,
  schema.optional()
);

const profissionaisIdsDTO = z.array(z.number().int().positive().max(2147483647))
  .nonempty('Selecione ao menos um professor ou auxiliar.')
  .refine((ids) => new Set(ids).size === ids.length, 'Não repita profissionais na seleção.')
  .transform((ids) => [...ids].sort((a, b) => a - b));

const criarTurmaDTO = z.object({
  tipo: z.enum(['REGULAR', 'OFICINA']),
  nome: z.string().trim().min(1, 'Informe o nome da turma.'),
  turno: z.enum(['MANHA', 'TARDE']),
  ambiente_id: z.number().int().positive(),
  capacidade_maxima: inteiroOpcional(z.number().int().nonnegative()),
  ano_letivo_id: inteiroOpcional(z.number().int().positive()),
  descricao: z.string().trim().nullish(),
  profissionais_ids: profissionaisIdsDTO,
  horario_oficina_id: z.number().int().positive().max(2147483647).optional(),
  horarios_versao: z.string().min(1).optional(),
  hora_inicio: z.string().optional(),
  hora_fim: z.string().optional(),
  dias_semana: z.array(z.number().int().min(1).max(7)).default([])
}).superRefine((dados, contexto) => {
  const erro = (campo, message) => contexto.addIssue({ code: 'custom', path: [campo], message });
  if (dados.tipo === 'REGULAR') {
    if (dados.ano_letivo_id === undefined) erro('ano_letivo_id', 'Informe o ano letivo da turma regular.');
    return;
  }

  if (dados.horario_oficina_id === undefined) {
    if (!horaDTO.safeParse(dados.hora_inicio).success || !horaDTO.safeParse(dados.hora_fim).success || dados.hora_inicio >= dados.hora_fim) {
      erro('hora_inicio', 'Selecione uma faixa de horário cadastrada para a oficina.');
    }
  }
  if (dados.dias_semana.length === 0) erro('dias_semana', 'Selecione ao menos um dia da semana da oficina.');
});

const getTurmaDTO = z.object({
  id: z.coerce.number().int().positive('O ID da turma deve ser um número positivo.').max(2147483647)
});
const detalheTurmaQueryDTO = z.object({ somente_dados: z.enum(['true', 'false']).optional() });
const diarioTurmaQueryDTO = z.object({ mes: z.coerce.number().int().min(1).max(12) }).strict();

const prepararNovaTurmaQueryDTO = z.object({ turno: z.enum(['MANHA', 'TARDE']).optional() }).strict();

const criarTurmaAPartirDTO = z.object({
  turma: criarTurmaDTO.refine((dados) => dados.tipo === 'REGULAR', { path: ['tipo'], message: 'A nova turma deve ser regular.' }),
  alunos_ids: z.array(z.number().int().positive()).refine((ids) => new Set(ids).size === ids.length, 'Não repita alunos na seleção.'),
}).strict();

const confirmacaoCancelamentosDTO = z.object({
  matriculas: z.array(z.number().int().positive()).transform((ids) => [...new Set(ids)].sort((a, b) => a - b)),
  matriculas_ativas: z.number().int().nonnegative(),
}).strict();

const excluirTurmaDTO = z.object({ confirmar_cancelamentos: confirmacaoCancelamentosDTO.optional() }).strict();

const editarTurmaDTO = z.object({
  nome: z.string().trim().min(1, 'Informe o nome da turma.'),
  turno: z.enum(['MANHA', 'TARDE']),
  ano_letivo_id: z.number().int().positive(),
  ambiente_id: z.number().int().positive(),
  capacidade_maxima: z.number().int().nonnegative().nullable(),
  descricao: z.string().trim().nullable(),
  profissionais_ids: profissionaisIdsDTO,
  horario_oficina_id: z.number().int().positive().max(2147483647),
  horarios_versao: z.string().min(1),
  hora_inicio: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  hora_fim: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  dias_semana: z.array(z.number().int().min(1).max(5)).nonempty(),
  status: z.enum(['ATIVO', 'INATIVO']),
  confirmar_cancelamentos: confirmacaoCancelamentosDTO,
}).partial().strict().superRefine((dados, contexto) => {
  const campos = Object.keys(dados).filter((campo) => campo !== 'confirmar_cancelamentos' && dados[campo] !== undefined);
  if (!campos.length) contexto.addIssue({ code: 'custom', message: 'Informe ao menos um campo para atualizar.' });
});

module.exports = { listarTurmasQueryDTO, listarTurmasRegularesQueryDTO, criarTurmaDTO, getTurmaDTO, editarTurmaDTO, excluirTurmaDTO, prepararNovaTurmaQueryDTO, criarTurmaAPartirDTO, detalheTurmaQueryDTO, diarioTurmaQueryDTO };
