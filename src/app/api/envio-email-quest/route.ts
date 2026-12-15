import { NextResponse } from "next/server";

import { chamarJobN8n, isJobId } from "@/lib/n8n-job";

export const runtime = "nodejs";

type Destinatario = { email?: string; empresa?: string; link?: string };

// Inicia o envio. O jobId vem da tela para que ela consiga consultar o envio
// mesmo se esta resposta se perder, sem reenviar os e-mails.
export async function POST(req: Request) {
  try {
    const { jobId, remetente, destinatarios } = await req.json();

    if (!Array.isArray(destinatarios) || destinatarios.length === 0) {
      return NextResponse.json(
        { error: "Destinatários obrigatórios" },
        { status: 400 }
      );
    }

    const incompleto = destinatarios.some(
      (d: Destinatario) =>
        !d?.email?.trim() || !d.empresa?.trim() || !d.link?.trim()
    );

    if (!isJobId(jobId) || !remetente?.email || incompleto) {
      return NextResponse.json(
        { error: "Dados do envio incompletos" },
        { status: 400 }
      );
    }

    const job = await chamarJobN8n(process.env.N8N_EMAIL_ACESSO_QUEST_URL!, {
      jobId,
      remetente,
      destinatarios,
    });
    if (job?.jobId !== jobId) throw new Error("n8n não confirmou o job");

    return NextResponse.json({ jobId }, { status: 202 });
  } catch (err) {
    console.error("Erro ao iniciar envio de e-mails:", err);
    return NextResponse.json(
      { error: "Erro ao iniciar o envio dos e-mails" },
      { status: 500 }
    );
  }
}

// Consulta o andamento do envio.
export async function GET(req: Request) {
  const jobId = new URL(req.url).searchParams.get("jobId");

  if (!isJobId(jobId)) {
    return NextResponse.json({ error: "jobId inválido" }, { status: 400 });
  }

  try {
    const job = await chamarJobN8n(process.env.N8N_EMAIL_ACESSO_QUEST_URL!, {
      jobId,
    });

    if (job?.status === "nao_encontrado") {
      return NextResponse.json(
        { error: "Envio não encontrado" },
        { status: 404 }
      );
    }

    if (!["processando", "concluido", "erro"].includes(job?.status)) {
      throw new Error("n8n devolveu um status inesperado");
    }

    return NextResponse.json({
      status: job.status,
      total: job.total,
      enviados: job.enviados,
      falhas: job.falhas ?? [],
      error: job.erro ?? null,
    });
  } catch (err) {
    console.error("Erro ao consultar envio de e-mails:", err);
    return NextResponse.json(
      { error: "Erro ao consultar o envio dos e-mails" },
      { status: 500 }
    );
  }
}
