// Os destinatários são enviados em ordem; "indice" é a posição na lista enviada.
export interface AndamentoEnvio {
  status: "processando" | "concluido" | "erro";
  total: number;
  enviados: number;
  falhas: { indice: number; erro: string }[];
  error: string | null;
}

const INTERVALO_CONSULTA_MS = 4000;
const MAX_FALHAS_SEGUIDAS = 5;

// Cria o job de envio no n8n e acompanha até o fim.
export async function enviarAcessos(
  payload: object,
  signal: AbortSignal,
  onAndamento: (andamento: AndamentoEnvio) => void
): Promise<AndamentoEnvio> {
  const jobId = crypto.randomUUID();

  const inicio = await fetch("/api/envio-email-quest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, jobId }),
    signal
  }).catch(() => null);
  signal.throwIfAborted();

  if (inicio && !inicio.ok && inicio.status < 500) {
    const data = await inicio.json().catch(() => null);
    throw new Error(data?.error || "Erro ao enviar e-mails");
  }

  // Sem confirmação, o envio pode ter começado mesmo assim: a consulta decide.
  let confirmado = Boolean(inicio?.ok);
  let falhas = 0;

  // Job parado volta como erro depois de 15 minutos, então o laço sempre termina.
  while (true) {
    await new Promise((resolve) => setTimeout(resolve, INTERVALO_CONSULTA_MS));
    signal.throwIfAborted();

    const res = await fetch(`/api/envio-email-quest?jobId=${jobId}`, {
      signal
    }).catch(() => null);
    signal.throwIfAborted();

    const data = await res?.json().catch(() => null);

    if (res?.ok && data) {
      confirmado = true;
      falhas = 0;
      onAndamento(data);
      if (data.status !== "processando") return data;
      continue;
    }

    if (res?.status === 401) {
      throw new Error(
        "Sua sessão expirou. O envio pode continuar em segundo plano; confira antes de reenviar."
      );
    }

    falhas += 1;
    if (falhas < MAX_FALHAS_SEGUIDAS) continue;

    throw new Error(
      !confirmado && res?.status === 404
        ? "O envio não foi iniciado. Tente novamente."
        : "Não foi possível acompanhar o envio. Ele pode continuar em segundo plano; confira antes de reenviar."
    );
  }
}
