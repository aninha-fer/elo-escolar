const dias = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'];

export function CronogramaRegular({ horarios = [] }) {
    return <dl className="space-y-xs text-sm">{horarios.map((h) => <div key={h.dia_semana} className="flex justify-between gap-md">
        <dt>{dias[h.dia_semana - 1]}</dt><dd className="font-mono">{h.hora_inicio} – {h.hora_fim}</dd>
    </div>)}</dl>;
}
