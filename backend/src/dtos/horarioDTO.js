const { z } = require('zod');

const horaDTO = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Informe um horário no formato HH:mm.');
const intervaloDTO = z.strictObject({ hora_inicio: horaDTO, hora_fim: horaDTO })
    .refine((dados) => dados.hora_inicio < dados.hora_fim, { path: ['hora_fim'], message: 'O término deve ser posterior ao início, no mesmo dia.' });
const editarHorarioRegularDTO = z.strictObject({
    dias: z.array(z.strictObject({ dia_semana: z.number().int().min(1).max(5), hora_inicio: horaDTO, hora_fim: horaDTO }))
        .length(5, 'Informe os horários de segunda a sexta-feira.')
        .refine((dias) => new Set(dias.map((dia) => dia.dia_semana)).size === 5, 'Informe cada dia uma única vez.')
        .refine((dias) => dias.every((dia) => dia.hora_inicio < dia.hora_fim), 'O término deve ser posterior ao início em todos os dias.'),
    versao: z.string().min(1),
});
const turnoDTO = z.enum(['MANHA', 'TARDE']);

module.exports = { horaDTO, criarHorarioOficinaDTO: intervaloDTO, editarHorarioRegularDTO, turnoDTO };
