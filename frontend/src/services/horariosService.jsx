import { api } from './api';

export const horariosService = {
    async listar(signal) { return (await api.get('/horarios', { signal })).data; },
    async criarOficina(dados) { return (await api.post('/horarios/oficinas', dados)).data; },
    async editarRegular(turno, dados) { return (await api.patch(`/horarios/regulares/${turno}`, dados)).data; },
};
