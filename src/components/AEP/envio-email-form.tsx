"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Send, CheckCircle2, MailOpen, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/components/providers/auth-provider";
import { AndamentoEnvio, enviarAcessos } from "./envio-acesso";

/* =========================
   Types
========================= */
type Destinatario = {
  email: string;
  empresa: string;
  link: string;
  erro?: string; // motivo da falha no último envio
};

const INTERVALO_CONSULTA_MS = 4000;
const LIMITE_LEITURA_MS = 15 * 60 * 1000;
const MAX_FALHAS_SEGUIDAS = 5;

/* =========================
   Leitura em segundo plano
========================= */
async function iniciarLeitura(
  dataInicio: string,
  dataFim: string,
  signal: AbortSignal
): Promise<string> {
  const res = await fetch("/api/ler-email-quest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dataInicio, dataFim }),
    signal,
  });

  const data = await res.json().catch(() => null);

  if (!res.ok || !data?.jobId) {
    throw new Error(data?.error || "Erro ao buscar e-mails");
  }

  return data.jobId;
}

async function aguardarLeitura(
  jobId: string,
  signal: AbortSignal
): Promise<Destinatario[]> {
  const limite = Date.now() + LIMITE_LEITURA_MS;
  let falhas = 0;

  while (Date.now() < limite) {
    await new Promise((resolve) => setTimeout(resolve, INTERVALO_CONSULTA_MS));
    signal.throwIfAborted();

    const res = await fetch(`/api/ler-email-quest?jobId=${jobId}`, {
      signal,
    }).catch(() => null);
    signal.throwIfAborted();

    const data = await res?.json().catch(() => null);

    // Falha de rede ou do servidor pode ser passageira; a leitura continua no n8n.
    if (!res || res.status >= 500 || !data) {
      falhas += 1;
      if (falhas >= MAX_FALHAS_SEGUIDAS) {
        throw new Error("Não foi possível acompanhar a leitura dos e-mails");
      }
      continue;
    }

    falhas = 0;

    if (!res.ok || data.status === "erro") {
      throw new Error(data.error || "Erro ao buscar e-mails");
    }

    if (data.status === "concluido") return data.emails;
  }

  throw new Error("Tempo limite excedido. Tente um período menor.");
}

export function EnvioEmailForm() {
  const { user, loading } = useAuth();

  const [emailsLidos, setEmailsLidos] = useState<Destinatario[]>([]);
  const [isLoadingEmails, setIsLoadingEmails] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [andamento, setAndamento] = useState<AndamentoEnvio | null>(null);

  const [dataInicio, setDataInicio] = useState("");
  const [dataFim, setDataFim] = useState("");

  const leituraRef = useRef<AbortController | null>(null);

  const envioRef = useRef<AbortController | null>(null);

  // Para de consultar os jobs ao sair da tela; o envio continua no n8n.
  useEffect(
    () => () => {
      leituraRef.current?.abort();
      envioRef.current?.abort();
    },
    []
  );

  /* =========================
     Guards
  ========================= */
  if (loading) return <p>Carregando...</p>;
  if (!user) return <p>Não autenticado</p>;

  const authUser = user;

  /* =========================
     Ler e-mails (n8n)
  ========================= */
  async function handleLerEmails() {
    if (!dataInicio || !dataFim) {
      toast.error("Informe a data de início e fim");
      return;
    }

    if (dataInicio > dataFim) {
      toast.error("A data de início deve ser anterior à data de fim");
      return;
    }

    const controller = new AbortController();
    leituraRef.current = controller;
    setIsLoadingEmails(true);

    try {
      const jobId = await iniciarLeitura(
        dataInicio,
        dataFim,
        controller.signal
      );
      const emails = await aguardarLeitura(jobId, controller.signal);

      if (emails.length === 0) {
        toast.error("Nenhum e-mail encontrado no período selecionado");
        return;
      }

      setEmailsLidos(emails);

      toast.success("E-mails carregados com sucesso");
    } catch (err) {
      if (controller.signal.aborted) return;
      toast.error(
        err instanceof Error ? err.message : "Erro ao buscar e-mails"
      );
    } finally {
      setIsLoadingEmails(false);
    }
  }

  /* =========================
     Adicionar manualmente
  ========================= */
  function adicionarManual() {
    setEmailsLidos((prev) => [...prev, { email: "", empresa: "", link: "" }]);
  }

  /* =========================
     Editar item
  ========================= */
  function atualizarItem(
    index: number,
    campo: keyof Destinatario,
    valor: string
  ) {
    setEmailsLidos((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [campo]: valor } : item))
    );
  }

  /* =========================
     Remover item
  ========================= */
  function removerItem(index: number) {
    setEmailsLidos((prev) => prev.filter((_, i) => i !== index));
  }

  /* =========================
     Enviar e-mails
  ========================= */
  async function handleEnviarEmails() {
    if (emailsLidos.length === 0) {
      toast.error("Nenhum destinatário para envio");
      return;
    }

    const invalido = emailsLidos.findIndex(
      (item) =>
        !item.email.trim() ||
        !item.empresa.trim() ||
        !item.link.trim()
    );

    if (invalido !== -1) {
      toast.error(
        `Preencha todos os campos (email, empresa e link) no destinatário #${invalido + 1}`
      );
      return;
    }

    const emailInvalido = emailsLidos.findIndex(
      (item) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.email)
    );

    if (emailInvalido !== -1) {
      toast.error(
        `E-mail inválido no destinatário #${emailInvalido + 1}`
      );
      return;
    }

    const confirmar = confirm(
      `Deseja enviar ${emailsLidos.length} e-mails?`
    );

    if (!confirmar) return;

    const destinatarios = emailsLidos;
    const controller = new AbortController();
    envioRef.current = controller;
    setIsSending(true);
    setAndamento(null);

    try {
      const resultado = await enviarAcessos(
        {
          remetente: {
            nome: authUser.first_name,
            sobrenome: authUser.last_name,
            cargo: authUser.cargo,
            email: authUser.email,
          },
          destinatarios: destinatarios.map(({ email, empresa, link }) => ({
            email,
            empresa,
            link,
          })),
        },
        controller.signal,
        setAndamento
      );

      // Só fica na lista quem não recebeu, para corrigir e reenviar.
      const erros = new Map(resultado.falhas.map((f) => [f.indice, f.erro]));
      const processados = resultado.enviados + resultado.falhas.length;
      setEmailsLidos(
        destinatarios
          .map((item, index) => ({ ...item, erro: erros.get(index) }))
          .filter((item, index) => item.erro || index >= processados)
      );

      if (resultado.status === "erro") {
        toast.error(resultado.error || "Erro ao enviar e-mails", {
          duration: 15000,
        });
      } else if (erros.size > 0) {
        toast.error(
          `${resultado.enviados} de ${resultado.total} e-mails enviados. Os que falharam continuam na lista.`,
          { duration: 15000 }
        );
      } else {
        toast.success("E-mails enviados com sucesso!");
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      toast.error(
        err instanceof Error ? err.message : "Erro ao enviar e-mails",
        { duration: 15000 }
      );
    } finally {
      setIsSending(false);
    }
  }

  /* =========================
     UI (RETORNO CORRETO)
  ========================= */
  return (
    <div className="max-w-3xl w-full space-y-6 border p-4 sm:p-6 rounded-lg bg-card shadow-sm overflow-x-hidden">
      <fieldset disabled={isSending} className="min-w-0 space-y-6">
        {/* Datas */}
        <h3 className="text-center mt-0 mb-3 font-medium">Selecione o Período dos E-mails</h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Input
            type="date"
            value={dataInicio}
            onChange={(e) => setDataInicio(e.target.value)}
            className="w-full max-w-full min-w-0"
          />

          <Input
            type="date"
            value={dataFim}
            onChange={(e) => setDataFim(e.target.value)}
            className="w-full max-w-full min-w-0"
          />
        </div>

        {/* Ações */}
        <div className="flex flex-col gap-3">
          <Button
            type="button"
            variant="secondary"
            onClick={handleLerEmails}
            disabled={isLoadingEmails}
            className="w-full cursor-pointer"
          >
            {isLoadingEmails ? "Lendo e-mails..." : "Ler e-mails"}
            {!isLoadingEmails && <MailOpen className="ml-2 h-4 w-4" />}
          </Button>

          <Button
            type="button"
            variant="outline"
            onClick={adicionarManual}
            className="w-full cursor-pointer dark:hover:bg-accent"
          >
            Adicionar manualmente
            <Plus className="ml-2 h-4 w-4" />
          </Button>

          {isLoadingEmails && (
            <p className="text-xs text-muted-foreground text-center">
              A leitura pode levar alguns minutos. Mantenha esta tela aberta.
            </p>
          )}
        </div>

        {/* Lista */}
        <div className="space-y-3">
          {emailsLidos.map((item, index) => (
            <div
              key={index}
              className={`grid grid-cols-1 md:grid-cols-4 gap-2 items-center border rounded-md p-3 ${item.erro ? "border-destructive" : ""}`}
            >
              <Input
                placeholder="Email"
                value={item.email}
                onChange={(e) => atualizarItem(index, "email", e.target.value)}
              />
              <Input
                placeholder="Empresa"
                value={item.empresa}
                onChange={(e) => atualizarItem(index, "empresa", e.target.value)}
              />
              <Input
                placeholder="Link"
                value={item.link}
                onChange={(e) => atualizarItem(index, "link", e.target.value)}
              />
              <Button
                variant="destructive"
                onClick={() => removerItem(index)}
                className="cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
              {item.erro && (
                <p className="md:col-span-4 text-xs text-destructive break-words">
                  Não enviado: {item.erro}
                </p>
              )}
            </div>
          ))}

          {emailsLidos.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Nenhum destinatário carregado
            </p>
          )}
        </div>

      </fieldset>

      {/* Enviar */}
      <Button
        onClick={handleEnviarEmails}
        disabled={isSending || isLoadingEmails}
        className="w-full cursor-pointer"
      >
        {!isSending
          ? "Enviar e-mails"
          : andamento
            ? `Enviando... ${andamento.enviados + andamento.falhas.length} de ${andamento.total}`
            : "Enviando..."}
        {!isSending && <Send className="ml-2 h-4 w-4" />}
      </Button>

      {isSending && (
        <p className="text-xs text-muted-foreground text-center">
          O envio pode levar alguns minutos. Se você sair desta tela, ele
          continua, mas o resultado não aparece aqui.
        </p>
      )}

      {!isSending && (
        <p className="text-xs text-muted-foreground flex items-center gap-1">
          <CheckCircle2 className="h-4 w-4 text-green-500" />
          Assunto, corpo e CC são aplicados automaticamente
        </p>
      )}
    </div>
  );
}
