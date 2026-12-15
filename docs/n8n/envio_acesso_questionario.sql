-- Jobs do envio do acesso ao questionário SOC (workflow envio_acesso_questionario).
-- Executar uma vez no banco doctors.
-- Os destinatários são enviados em ordem: enviados + falhas indica até onde o envio chegou.
CREATE TABLE IF NOT EXISTS acesso_quest_jobs (
  id            uuid        PRIMARY KEY,
  status        text        NOT NULL DEFAULT 'processando'
                            CHECK (status IN ('processando', 'concluido', 'erro')),
  total         integer     NOT NULL,
  enviados      integer     NOT NULL DEFAULT 0,
  falhas        jsonb       NOT NULL DEFAULT '[]', -- [{ indice, erro }]
  erro          text,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  finalizado_em timestamptz
);
