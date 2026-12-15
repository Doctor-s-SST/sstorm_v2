// Chamadas aos workflows do n8n que rodam em segundo plano: o n8n só cria ou
// consulta o job, então a resposta é rápida.
const N8N_TIMEOUT_MS = 20000;

const UUID_REGEX = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function isJobId(valor: unknown): valor is string {
  return typeof valor === "string" && UUID_REGEX.test(valor);
}

export async function chamarJobN8n(url: string, payload: unknown) {
  const res = await fetch(url, {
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
