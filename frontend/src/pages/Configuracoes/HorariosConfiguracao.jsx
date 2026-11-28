import { useEffect, useState } from 'react';
import { CardConfiguracao } from './CardConfiguracao';
import { FormularioHorarioOficina, FormularioHorarioRegular } from './FormularioHorario';
import { Button } from '../../components/Button';
import { Spinner } from '../../components/Spinner';
import { CronogramaRegular } from '../../components/CronogramaRegular';
import { horariosService } from '../../services/horariosService';
import { formatarDataBR } from '../../utils/formatters';

export function HorariosConfiguracao() {
    const [consulta, setConsulta] = useState({ status: 'carregando' });
    const [tentativa, setTentativa] = useState(0), [editando, setEditando] = useState(null), [cadastrando, setCadastrando] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        horariosService.listar(controller.signal).then((dados) => {
            if (!controller.signal.aborted) setConsulta({ status: 'sucesso', dados });
        }).catch(() => { if (!controller.signal.aborted) setConsulta({ status: 'erro' }); });
        return () => controller.abort();
    }, [tentativa]);
    function recarregar() { setConsulta({ status: 'carregando' }); setTentativa((atual) => atual + 1); }
    function salvo() { setEditando(null); setCadastrando(false); recarregar(); }
    if (consulta.status !== 'sucesso') return <CardConfiguracao titulo="Horários das turmas" descricao="Cronogramas regulares e faixas de oficinas.">
        {consulta.status === 'carregando' ? <Spinner label="Carregando horários..." /> : <div role="alert">
            <p className="mb-sm text-sm text-danger">Não foi possível carregar os horários.</p><Button onClick={recarregar}>Tentar novamente</Button>
        </div>}
    </CardConfiguracao>;
    return <>
        {consulta.dados.regulares.map((configuracao) => <CardConfiguracao key={configuracao.turno}
            titulo={`Turmas regulares · ${configuracao.turno === 'MANHA' ? 'Manhã' : 'Tarde'}`}
            descricao="Horários por dia da semana. Alterações passam a valer no dia seguinte."
            acao={<Button data-testid={`horario-regular-${configuracao.turno}-editar`} onClick={() => setEditando(configuracao)} aria-haspopup="dialog">Editar horários</Button>}>
            <CronogramaRegular horarios={configuracao.vigente?.dias} />
            {configuracao.proximo && <div className="mt-md rounded-sm border border-blue-100 bg-blue-50 p-md">
                <p className="mb-sm text-sm font-semibold">A partir de {formatarDataBR(configuracao.proximo.data_inicio)}</p>
                <CronogramaRegular horarios={configuracao.proximo.dias} />
            </div>}
        </CardConfiguracao>)}
        <CardConfiguracao titulo="Horários de oficinas" descricao="As faixas cadastradas não podem ser editadas ou removidas."
            acao={<Button data-testid="horario-oficina-cadastrar" onClick={() => setCadastrando(true)} aria-haspopup="dialog">Cadastrar horário</Button>}>
            {['MANHA', 'TARDE'].map((turno) => <div key={turno} className="mb-md last:mb-0">
                <h3 className="mb-sm text-sm font-semibold">{turno === 'MANHA' ? 'Manhã' : 'Tarde'}</h3>
                <ul className="space-y-xs text-sm">{consulta.dados.oficinas.filter((h) => h.turno === turno).map((h) =>
                    <li key={h.id} className="font-mono">{h.hora_inicio} – {h.hora_fim}</li>)}</ul>
            </div>)}
        </CardConfiguracao>
        {editando && <FormularioHorarioRegular configuracao={editando} onClose={() => setEditando(null)} onSalvo={salvo} />}
        {cadastrando && <FormularioHorarioOficina onClose={() => setCadastrando(false)} onSalvo={salvo} />}
    </>;
}
