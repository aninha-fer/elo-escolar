import { useState } from 'react';
import { Modal } from '../../components/Modal';
import { CarregarMais } from '../../components/CarregarMais';
import { Edit } from 'react-feather';
import { useListagemInfinita } from '../../hooks/useListagemInfinita';
import { anosLetivosService } from '../../services/anosLetivosService';
import { hojeInstituicao, periodoLetivo } from '../../utils/anoLetivo';
import { FormularioAnoLetivo } from './FormularioAnoLetivo';
import { CardConfiguracao } from './CardConfiguracao';
import { FormularioModalidade } from './FormularioModalidade';
import { modalidadesService } from '../../services/modalidadesService';
import { HorariosConfiguracao } from './HorariosConfiguracao';

export function Configuracoes() {
    const [editando, setEditando] = useState(null);
    const [cadastro, setCadastro] = useState(null);
    const listagem = useListagemInfinita(anosLetivosService.listarPagina);
    const modalidades = useListagemInfinita(modalidadesService.listarPagina);
    const hoje = hojeInstituicao();

    return <div className="flex flex-col gap-lg">
        <header>
            <h1 id="alunos-titulo" className="text-xl font-bold text-text-main">Configurações</h1>
        </header>
        <div className="flex w-full flex-col gap-lg">
                <CardConfiguracao titulo="Calendários cadastrados" descricao="Histórico dos períodos letivos da instituição." conteudoComPadding={false}
                    testIdCadastro="calendario-cadastrar" rotuloCadastro="Cadastrar calendário" onCadastrar={() => setCadastro('calendario')}>
                    <ul className="divide-y divide-slate-200">{listagem.itens.map((calendario) => {
                        const encerrado = calendario.data_fim.slice(0, 10) < hoje;
                        const futuro = calendario.data_inicio.slice(0, 10) > hoje;
                        return <li key={calendario.id} className="flex min-h-[86px] items-center gap-5 px-lg py-[18px] max-[600px]:gap-3 max-[600px]:p-md">
                            <span className={`flex h-12 w-14 shrink-0 items-center justify-center rounded-sm text-base font-bold max-[600px]:h-11 max-[600px]:w-12 max-[600px]:text-sm max-[600px]:leading-6 ${!encerrado && !futuro ? 'bg-emerald-50 text-success' : 'bg-blue-50 text-blue-600'}`}>{calendario.ano}</span>
                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2.5 text-sm font-semibold leading-5 text-primary">
                                    <span>{periodoLetivo(calendario)}</span>
                                    <span className={`rounded-full px-sm py-0.5 text-xs font-normal leading-[18px] ${encerrado ? 'bg-slate-100 text-slate-500' : futuro ? 'bg-blue-50 text-blue-600' : 'bg-emerald-50 text-success'}`}>
                                        {encerrado ? 'Encerrado' : futuro ? 'Planejado' : 'Em andamento'}
                                    </span>
                                </div>
                                <p className="mt-xs text-xs leading-[18px] text-[#71829c]">Período oficial de atividades escolares</p>
                            </div>
                            <button data-testid={`calendario-${calendario.id}-editar`} type="button" aria-label={`Editar calendário de ${calendario.ano}`}
                                onClick={() => setEditando(calendario)} disabled={encerrado && calendario.possui_turmas}
                                className="ml-auto flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-slate-200 text-primary hover:bg-bg-main disabled:cursor-not-allowed disabled:opacity-40">
                                <Edit size={18} strokeWidth={1.5} aria-hidden="true" />
                            </button>
                        </li>;
                    })}</ul>
                    {!listagem.carregando && !listagem.erro && !listagem.total && <p className="p-lg text-sm text-text-muted">Nenhum calendário cadastrado.</p>}
                    {(listagem.carregando || listagem.erro || listagem.temMais || listagem.carregandoMais || listagem.erroMais) && <CarregarMais listagem={listagem} testId="calendarios-listagem" />}
                </CardConfiguracao>
                <HorariosConfiguracao />
                <CardConfiguracao titulo="Modalidades cadastradas" descricao="As modalidades cadastradas não podem ser editadas." conteudoComPadding={false}
                    testIdCadastro="modalidade-cadastrar" rotuloCadastro="Cadastrar modalidade" onCadastrar={() => setCadastro('modalidade')}>
                    <ul className="divide-y divide-slate-200">{modalidades.itens.map((modalidade) => <li key={modalidade.id} className="px-lg py-md text-sm font-medium text-text-main">{modalidade.nome}</li>)}</ul>
                    {!modalidades.carregando && !modalidades.erro && !modalidades.total && <p className="p-lg text-sm text-text-muted">Nenhuma modalidade cadastrada.</p>}
                    {(modalidades.carregando || modalidades.erro || modalidades.temMais || modalidades.carregandoMais || modalidades.erroMais) && <CarregarMais listagem={modalidades} testId="modalidades-listagem" />}
                </CardConfiguracao>
        </div>
        <Modal testId="calendario-cadastro" isOpen={cadastro === 'calendario'} onClose={() => setCadastro(null)} title="Cadastrar ano letivo"
            subtitle="Registre as datas oficiais de início e encerramento." showFooter={false} trapFocus>
            <FormularioAnoLetivo onSalvo={() => { setCadastro(null); listagem.recarregar(); }} />
        </Modal>
        <Modal testId="modalidade-cadastro" isOpen={cadastro === 'modalidade'} onClose={() => setCadastro(null)} title="Cadastrar modalidade"
            subtitle="Cadastre as modalidades dos atendimentos clínicos." showFooter={false} trapFocus>
            <FormularioModalidade onSalvo={() => { setCadastro(null); modalidades.recarregar(); }} />
        </Modal>
        <Modal testId="calendario-editar" isOpen={Boolean(editando)} onClose={() => setEditando(null)} title="Editar ano letivo" showFooter={false}>
            {editando && <FormularioAnoLetivo key={editando.id} calendario={editando} onSalvo={() => { setEditando(null); listagem.recarregar(); }} />}
        </Modal>
    </div>;
}
