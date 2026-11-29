BEGIN;

ALTER TABLE turma_horario ADD COLUMN data_inicio DATE, ADD COLUMN data_fim DATE;
ALTER TABLE turma_horario ADD CONSTRAINT turma_horario_vigencia_check
  CHECK (data_inicio IS NULL OR data_fim IS NULL OR data_fim >= data_inicio);

CREATE TABLE horario_regular (
  id SERIAL PRIMARY KEY,
  turno turno_padrao NOT NULL,
  dia_semana INTEGER NOT NULL CHECK (dia_semana BETWEEN 1 AND 5),
  hora_inicio TIME NOT NULL,
  hora_fim TIME NOT NULL,
  data_inicio DATE NOT NULL,
  CONSTRAINT horario_regular_intervalo_check CHECK (hora_inicio < hora_fim)
);
CREATE UNIQUE INDEX horario_regular_turno_data_inicio_dia_semana_key
  ON horario_regular(turno, data_inicio, dia_semana);

INSERT INTO horario_regular (turno, dia_semana, hora_inicio, hora_fim, data_inicio)
SELECT turno::turno_padrao, dia,
  CASE WHEN turno = 'MANHA' AND dia <> 3 THEN TIME '07:30' ELSE TIME '12:30' END,
  CASE WHEN turno = 'MANHA' AND dia <> 3 THEN TIME '11:30' ELSE TIME '16:30' END,
  DATE '0001-01-01'
FROM (VALUES ('MANHA'), ('TARDE')) AS turnos(turno) CROSS JOIN generate_series(1, 5) AS dias(dia);

CREATE TABLE horario_oficina (
  id SERIAL PRIMARY KEY,
  turno turno_padrao NOT NULL,
  hora_inicio TIME NOT NULL,
  hora_fim TIME NOT NULL,
  CONSTRAINT horario_oficina_intervalo_check CHECK (hora_inicio < hora_fim),
  CONSTRAINT horario_oficina_turno_check CHECK
    ((turno = 'MANHA' AND hora_inicio <= TIME '12:00') OR (turno = 'TARDE' AND hora_inicio >= TIME '12:01'))
);
CREATE UNIQUE INDEX horario_oficina_turno_hora_inicio_hora_fim_key
  ON horario_oficina(turno, hora_inicio, hora_fim);
INSERT INTO horario_oficina (turno, hora_inicio, hora_fim) VALUES
  ('MANHA', '08:15', '09:15'), ('MANHA', '09:45', '11:00'),
  ('TARDE', '13:30', '14:45'), ('TARDE', '15:15', '16:30');

CREATE FUNCTION impedir_alteracao_horario_oficina() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Faixas de oficinas não podem ser editadas ou removidas.' USING ERRCODE = '23001';
END;
$$;
CREATE TRIGGER horario_oficina_imutavel BEFORE UPDATE OR DELETE ON horario_oficina
  FOR EACH ROW EXECUTE FUNCTION impedir_alteracao_horario_oficina();

COMMIT;
