function horarioVigente(horario, data) {
    return (!horario.data_inicio || +horario.data_inicio <= +data) &&
        (!horario.data_fim || +horario.data_fim >= +data);
}

function horariosNaData(horarios = [], data) {
    return horarios.filter((horario) => horarioVigente(horario, data));
}

function turmaNaData(turma, data) {
    return turma?.horarios ? { ...turma, horarios: horariosNaData(turma.horarios, data) } : turma;
}

module.exports = { horarioVigente, horariosNaData, turmaNaData };
