import { useRef, useState } from 'react';
import { Modal } from '../../components/Modal';
import { Input } from '../../components/Input';
import { horariosService } from '../../services/horariosService';
import { useToast } from '../../contexts/ToastContext';
import { formatarDataBR } from '../../utils/formatters';

const nomesDias = ['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira'];
const valido = (h) => /^([01]\d|2[0-3]):[0-5]\d$/.test(h.hora_inicio) &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(h.hora_fim) && h.hora_inicio < h.hora_fim;

function CamposIntervalo({ id, dados, onChange }) {
    return <div className="grid grid-cols-2 gap-md">
        {['hora_inicio', 'hora_fim'].map((campo) => <Input key={campo} id={`${id}-${campo}`} data-testid={`${id}-${campo}`}
            label={campo === 'hora_inicio' ? 'Início' : 'Término'} type="time" required step="60" value={dados[campo]}
            onChange={(event) => onChange(campo, event.target.value)} />)}
    </div>;
}

export function FormularioHorarioRegular({ configuracao, onClose, onSalvo }) {
    const { notificar } = useToast();
    const [dias, setDias] = useState(() => (configuracao.proximo ?? configuracao.vigente).dias.map((dia) => ({ ...dia })));
    const [erro, setErro] = useState(''), [enviando, setEnviando] = useState(false);
    const envio = useRef(false);
    const alterado = JSON.stringify(dias) !== JSON.stringify((configuracao.proximo ?? configuracao.vigente).dias);
    async function salvar(event) {
        event.preventDefault();
        if (envio.current) return;
        if (!dias.every(valido)) { setErro('Preencha todos os dias com término posterior ao início, no mesmo dia.'); return; }
        envio.current = true; setEnviando(true); setErro('');
        try {
            const resultado = await horariosService.editarRegular(configuracao.turno, { dias, versao: configuracao.versao });
            notificar(resultado.alterado === false ? 'Os horários já estão atualizados.' : `Horários salvos. Vigência a partir de ${formatarDataBR(resultado.data_inicio)}.`, 'sucesso');
            onSalvo();
        } catch (error) {
            setErro(error.response?.data?.erro || error.response?.data?.erros?.[0]?.message || 'Não foi possível salvar os horários.');
        } finally { envio.current = false; setEnviando(false); }
    }
    return <Modal isOpen testId="horario-regular-formulario" title={`Horários regulares · ${configuracao.turno === 'MANHA' ? 'Manhã' : 'Tarde'}`}
        subtitle="As alterações valem a partir de amanhã para todas as turmas deste turno. As aulas anteriores serão preservadas."
        onClose={() => { if (!envio.current) onClose(); }} onConfirm={salvar} confirmFormId="horario-regular-form" confirmText="Salvar horários" isConfirmLoading={enviando} isConfirmDisabled={!alterado} trapFocus>
        <form id="horario-regular-form" onSubmit={salvar} noValidate>
            <fieldset disabled={enviando}>
                {dias.map((dia, indice) => <div key={dia.dia_semana} className="mb-md border-b border-slate-100 last:border-0">
                    <h3 className="mb-sm text-sm font-semibold">{nomesDias[dia.dia_semana - 1]}</h3>
                    <CamposIntervalo id={`regular-${dia.dia_semana}`} dados={dia} onChange={(campo, valor) => {
                        setDias((atuais) => atuais.map((atual, i) => i === indice ? { ...atual, [campo]: valor } : atual)); setErro('');
                    }} />
                </div>)}
            </fieldset>
            {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
        </form>
    </Modal>;
}

export function FormularioHorarioOficina({ onClose, onSalvo }) {
    const { notificar } = useToast();
    const [dados, setDados] = useState({ hora_inicio: '', hora_fim: '' });
    const [erro, setErro] = useState(''), [enviando, setEnviando] = useState(false);
    const envio = useRef(false);
    async function salvar(event) {
        event.preventDefault();
        if (envio.current) return;
        if (!valido(dados)) { setErro('Informe início e término válidos, com término posterior ao início, no mesmo dia.'); return; }
        envio.current = true; setEnviando(true); setErro('');
        try {
            await horariosService.criarOficina(dados);
            notificar('Faixa de oficina cadastrada com sucesso.', 'sucesso'); onSalvo();
        } catch (error) {
            setErro(error.response?.data?.erro || error.response?.data?.erros?.[0]?.message || 'Não foi possível cadastrar o horário.');
        } finally { envio.current = false; setEnviando(false); }
    }
    return <Modal isOpen testId="horario-oficina-formulario" title="Cadastrar horário de oficina" onClose={() => { if (!envio.current) onClose(); }}
        subtitle="Após o cadastro, esta faixa não poderá ser editada ou removida." onConfirm={salvar} confirmFormId="horario-oficina-form"
        confirmText="Cadastrar horário" isConfirmLoading={enviando} trapFocus>
        <form id="horario-oficina-form" onSubmit={salvar} noValidate>
            <fieldset disabled={enviando}><CamposIntervalo id="oficina-faixa" dados={dados} onChange={(campo, valor) => {
                setDados((atuais) => ({ ...atuais, [campo]: valor })); setErro('');
            }} /></fieldset>
            <p className="mb-md text-sm text-text-muted">{dados.hora_inicio ? `Turno: ${dados.hora_inicio <= '12:00' ? 'Manhã' : 'Tarde'}.` : 'O turno será definido pelo início: até 12:00, manhã; a partir de 12:01, tarde.'}</p>
            {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
        </form>
    </Modal>;
}
