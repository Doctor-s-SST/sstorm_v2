import { NextResponse } from "next/server";

export const runtime = "nodejs";

// O n8n só cria ou consulta o job; a leitura do Gmail roda em segundo plano.
const N8N_TIMEOUT_MS = 20000;

const DATA_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const UUID_REGEX = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function chamarN8n(payload: Record<string, string>) {
  const res = await fetch(process.env.N8N_LER_EMAILS_QUEST_URL!, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Internal-Token": process.env.N8N_INTERNAL_TOKEN!,
    },
    body: JSON.stringify(payload),
    cache: "no-store",
    signal: AbortSignal.timeout(N8N_TIMEOUT_MS),
  });

  if (!res.ok) throw new Error(`n8n respondeu ${res.status}`);

  const data = await res.json();
  return Array.isArray(data) ? data[0] : data;
}

// Inicia a leitura e devolve o id do job.
export async function POST(req: Request) {
  try {
    const { dataInicio, dataFim } = await req.json();

    if (!dataInicio || !dataFim) {
      return NextResponse.json(
        { error: "Data de início e fim são obrigatórias" },
        { status: 400 }
      );
    }

    if (
      !DATA_REGEX.test(dataInicio) ||
      !DATA_REGEX.test(dataFim) ||
      dataInicio > dataFim
    ) {
      return NextResponse.json({ error: "Período inválido" }, { status: 400 });
    }

    const job = await chamarN8n({ dataInicio, dataFim });
    if (!job?.jobId) throw new Error("n8n não devolveu o jobId");

    return NextResponse.json({ jobId: job.jobId }, { status: 202 });
  } catch (err) {
    console.error("Erro ao iniciar leitura de e-mails:", err);
    return NextResponse.json(
      { error: "Erro ao iniciar a leitura dos e-mails" },
      { status: 500 }
    );
  }
}

// Consulta o job: processando, concluido (com os e-mails) ou erro.
export async function GET(req: Request) {
  const jobId = new URL(req.url).searchParams.get("jobId") ?? "";

  if (!UUID_REGEX.test(jobId)) {
    return NextResponse.json({ error: "jobId inválido" }, { status: 400 });
  }

  try {
    const job = await chamarN8n({ jobId });

    if (job?.status === "nao_encontrado") {
      return NextResponse.json(
        { error: "Leitura não encontrada. Tente novamente." },
        { status: 404 }
      );
    }

    if (!["processando", "concluido", "erro"].includes(job?.status)) {
      throw new Error("n8n devolveu um status inesperado");
    }

    return NextResponse.json({
      status: job.status,
      emails: job.emails ?? [],
      error: job.erro ?? null,
    });
  } catch (err) {
    console.error("Erro ao consultar leitura de e-mails:", err);
    return NextResponse.json(
      { error: "Erro ao consultar a leitura dos e-mails" },
      { status: 500 }
    );
  }
}
