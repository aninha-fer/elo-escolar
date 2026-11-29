const { listarHorariosService, criarHorarioOficinaService, editarHorarioRegularService } = require('../services/horarioService');

function responderErro(res, erro) {
    if (erro.name === 'ZodError') return res.status(400).json({ erros: erro.issues });
    if ([400, 404, 409].includes(erro.statusCode)) return res.status(erro.statusCode).json({ erro: erro.message });
    console.error('Erro ao processar horários.', { nome: erro.name, codigo: erro.code });
    return res.status(500).json({ erro: 'Não foi possível processar os horários.' });
}

async function listar(req, res) {
    try { return res.json(await listarHorariosService()); }
    catch (erro) { return responderErro(res, erro); }
}
async function criarOficina(req, res) {
    try { return res.status(201).json(await criarHorarioOficinaService(req.body)); }
    catch (erro) { return responderErro(res, erro); }
}
async function editarRegular(req, res) {
    try { return res.json(await editarHorarioRegularService(req.params.turno, req.body)); }
    catch (erro) { return responderErro(res, erro); }
}

module.exports = { listar, criarOficina, editarRegular };
