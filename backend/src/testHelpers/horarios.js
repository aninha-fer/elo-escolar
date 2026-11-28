const hora = (valor) => new Date(`1970-01-01T${valor}:00.000Z`);

function horariosTeste() {
    return {
        horario_regular: ['MANHA', 'TARDE'].flatMap((turno, i) => [1, 2, 3, 4, 5].map((dia_semana) => ({
            id: i * 5 + dia_semana, turno, dia_semana, data_inicio: new Date('0001-01-01T00:00:00Z'),
            hora_inicio: hora(turno === 'MANHA' && dia_semana !== 3 ? '07:30' : '12:30'),
            hora_fim: hora(turno === 'MANHA' && dia_semana !== 3 ? '11:30' : '16:30'),
        }))),
        horario_oficina: [['MANHA', '08:15', '09:15'], ['MANHA', '09:45', '11:00'],
            ['TARDE', '13:30', '14:45'], ['TARDE', '15:15', '16:30']].map(([turno, inicio, fim], i) => ({
            id: i + 1, turno, hora_inicio: hora(inicio), hora_fim: hora(fim),
        })),
    };
}

function clienteHorariosTeste() {
    return Object.fromEntries(Object.entries(horariosTeste()).map(([nome, registros]) => [nome, {
        findMany: async ({ where } = {}) => registros.filter((h) => !where?.turno || h.turno === where.turno),
        findUnique: async ({ where }) => registros.find((h) => h.id === where.id) ?? null,
        findFirst: async ({ where }) => registros.find((h) => Object.entries(where).every(([k, v]) => v instanceof Date ? +h[k] === +v : h[k] === v)) ?? null,
    }]));
}

module.exports = { horariosTeste, clienteHorariosTeste };
