-- Jobs da leitura de e-mails do questionário psicossocial (workflow ler_emails_quest).
-- Executar uma vez no banco doctors.
CREATE TABLE IF NOT EXISTS leitura_emails_jobs (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  status        text        NOT NULL DEFAULT 'processando'
                            CHECK (status IN ('processando', 'concluido', 'erro')),
  data_inicio   date        NOT NULL,
  data_fim      date        NOT NULL,
  resultado     jsonb,
  erro          text,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  finalizado_em timestamptz
);
