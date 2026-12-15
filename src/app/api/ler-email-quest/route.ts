import { NextResponse } from "next/server";

import { chamarJobN8n, isJobId } from "@/lib/n8n-job";

export const runtime = "nodejs";

const DATA_REGEX = /^\d{4}-\d{2}-\d{2}$/;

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

    const job = await chamarJobN8n(process.env.N8N_LER_EMAILS_QUEST_URL!, {
      dataInicio,
      dataFim,
    });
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
  const jobId = new URL(req.url).searchParams.get("jobId");

  if (!isJobId(jobId)) {
    return NextResponse.json({ error: "jobId inválido" }, { status: 400 });
  }

  try {
    const job = await chamarJobN8n(process.env.N8N_LER_EMAILS_QUEST_URL!, {
      jobId,
    });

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
