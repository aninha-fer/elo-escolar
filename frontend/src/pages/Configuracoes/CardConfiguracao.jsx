import { useId, useState } from 'react';
import { ChevronDown, Plus } from 'react-feather';

export function CardConfiguracao({ titulo, descricao, onCadastrar, rotuloCadastro, testIdCadastro, children, conteudoComPadding = true }) {
    const [aberto, setAberto] = useState(false);
    const id = useId(), tituloId = `${id}-titulo`, descricaoId = `${id}-descricao`, conteudoId = `${id}-conteudo`;

    return <section aria-labelledby={tituloId} className="overflow-hidden rounded-lg border border-slate-200  bg-bg-surface shadow-[0_4px_14px_rgba(15,23,42,0.04)]">
        <header className="relative border-t-4 border-t-tertiary">
            <h2>
                <button type="button" aria-expanded={aberto} aria-controls={conteudoId} aria-labelledby={tituloId} aria-describedby={descricao ? descricaoId : undefined}
                    onClick={() => setAberto((atual) => !atual)}
                    className="flex min-h-[88px] w-full cursor-pointer items-center gap-5 px-lg py-[18px] text-left focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-[#b86e00] max-[600px]:gap-3 max-[600px]:p-md">
                    <span className={`min-w-0 flex-1 ${onCadastrar ? 'pr-[60px]' : ''}`}>
                        <span id={tituloId} className="block text-base font-bold leading-6 text-primary">{titulo}</span>
                        {descricao && <span id={descricaoId} className="mt-xs block text-sm font-normal leading-5 text-[#71829c]">{descricao}</span>}
                    </span>
                    <ChevronDown aria-hidden="true" size={22} strokeWidth={1.8}
                        className={`shrink-0 text-[#ff9900] transition-transform duration-[180ms] ease-[ease] motion-reduce:transition-none ${aberto ? 'rotate-180' : ''}`} />
                </button>
            </h2>
            {onCadastrar && <button data-testid={testIdCadastro} type="button" aria-haspopup="dialog" aria-label={rotuloCadastro} title={rotuloCadastro}
                onClick={onCadastrar}
                className="absolute right-16 top-1/2 flex size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[10px] border-0 bg-[#ff9900] p-0 text-white hover:bg-[#ed8e00] focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-[#b86e00] max-[600px]:right-[54px]">
                <Plus size={22} strokeWidth={1.5} aria-hidden="true" />
            </button>}
        </header>
        <div id={conteudoId} role="region" aria-labelledby={tituloId} hidden={!aberto}
            className={`border-t border-[#e8edf5] ${conteudoComPadding ? 'px-lg py-5 max-[600px]:p-md' : ''}`}>{children}</div>
    </section>;
}
