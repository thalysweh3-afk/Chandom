
import { Hono } from "hono";

const app = new Hono();

const GITHUB_API = "https://api.github.com";
const REPOSITORY = "thalysweh3-afk/Chandom";

function githubHeaders(token) {
  return {
    "Accept": "application/vnd.github+json",
    "Authorization": `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "Marshall-AI",
    "Content-Type": "application/json"
  };
}

async function githubError(response) {
  let data = {};

  try {
    data = await response.json();
  } catch {
    // Resposta sem JSON
  }

  return {
    githubStatus: response.status,
    githubMessage: data.message || "O GitHub não informou o motivo.",
    requiredPermissions:
      response.headers.get("X-Accepted-GitHub-Permissions") || null
  };
}

app.get("/api/health", (c) => {
  return c.json({
    ok: true,
    name: "Marshall AI",
    version: "0.2.1"
  });
});

// Teste de conexão com o GitHub
app.get("/api/github/test", async (c) => {
  const token = c.env.GITHUB_TOKEN;

  if (!token) {
    return c.json({
      ok: false,
      connected: false,
      error: "GITHUB_TOKEN não encontrado."
    }, 503);
  }

  try {
    const response = await fetch(
      `${GITHUB_API}/repos/${REPOSITORY}/contents/package.json`,
      {
        headers: githubHeaders(token)
      }
    );

    if (!response.ok) {
      const details = await githubError(response);

      return c.json({
        ok: false,
        connected: false,
        error: "O GitHub recusou a solicitação.",
        ...details
      }, 502);
    }

    const file = await response.json();

    return c.json({
      ok: true,
      connected: true,
      repository: REPOSITORY,
      fileFound: file.name === "package.json",
      message: "Acesso ao GitHub confirmado."
    });

  } catch {
    return c.json({
      ok: false,
      connected: false,
      error: "Falha de comunicação com o GitHub."
    }, 502);
  }
});

// Criar backup da versão atual da main
app.post("/api/github/backup", async (c) => {
  const adminKey = c.env.MARSHALL_ADMIN_KEY;
  const githubToken = c.env.GITHUB_TOKEN;

  if (!adminKey || !githubToken) {
    return c.json({
      ok: false,
      error: "Configuração administrativa incompleta."
    }, 503);
  }

  const authorization = c.req.header("Authorization") || "";
  const suppliedKey = authorization.startsWith("Bearer ")
    ? authorization.slice(7)
    : "";

  if (
    suppliedKey.length !== adminKey.length ||
    suppliedKey !== adminKey
  ) {
    return c.json({
      ok: false,
      error: "Acesso administrativo não autorizado."
    }, 401);
  }

  try {
    const mainResponse = await fetch(
      `${GITHUB_API}/repos/${REPOSITORY}/git/ref/heads/main`,
      {
        headers: githubHeaders(githubToken)
      }
    );

    if (!mainResponse.ok) {
      const details = await githubError(mainResponse);

      return c.json({
        ok: false,
        error: "Não foi possível localizar a versão principal.",
        ...details
      }, 502);
    }

    const mainData = await mainResponse.json();
    const commitSha = mainData.object.sha;

    const timestamp = new Date()
      .toISOString()
      .replace(/[:.]/g, "-");

    const backupBranch = `backups/backup-${timestamp}`;

    const backupResponse = await fetch(
      `${GITHUB_API}/repos/${REPOSITORY}/git/refs`,
      {
        method: "POST",
        headers: githubHeaders(githubToken),
        body: JSON.stringify({
          ref: `refs/heads/${backupBranch}`,
          sha: commitSha
        })
      }
    );

    if (!backupResponse.ok) {
      const details = await githubError(backupResponse);

      return c.json({
        ok: false,
        error: "O GitHub não conseguiu criar o backup.",
        ...details
      }, 502);
    }

    return c.json({
      ok: true,
      backupCreated: true,
      repository: REPOSITORY,
      branch: backupBranch,
      commit: commitSha,
      message: "Backup criado com sucesso."
    });

  } catch {
    return c.json({
      ok: false,
      backupCreated: false,
      error: "Falha inesperada durante a criação do backup."
    }, 500);
  }
});

// Chat
app.post("/api/chat", async (c) => {
  const apiKey = c.env.OPENAI_API_KEY;

  if (!apiKey) {
    return c.json({
      error: "O servidor ainda não foi configurado com a chave da IA."
    }, 503);
  }

  let body;

  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Dados inválidos." }, 400);
  }

  if (
    !Array.isArray(body.messages) ||
    body.messages.length === 0 ||
    body.messages.length > 20
  ) {
    return c.json({
      error: "Envie entre 1 e 20 mensagens."
    }, 400);
  }

  const messages = [];

  for (const message of body.messages) {
    if (
      !["user", "assistant"].includes(message.role) ||
      typeof message.content !== "string" ||
      !message.content.trim() ||
      message.content.length > 6000
    ) {
      return c.json({
        error: "Uma das mensagens possui dados inválidos."
      }, 400);
    }

    messages.push({
      role: message.role,
      content: message.content.trim()
    });
  }

  try {
    const response = await fetch(
      "https://api.openai.com/v1/responses",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: c.env.OPENAI_MODEL || "gpt-6-luna",
          instructions: `
Você é Marshall AI, um assistente autônomo em desenvolvimento.

Seu objetivo é ajudar com pesquisas, aprendizado,
programação, análise, planejamento e criação.

Responda em português quando o usuário usar português.
Seja claro, organizado e honesto.
Nunca afirme que executou testes ou ações que não realizou.
Quando não souber algo, explique a limitação.
Não invente resultados nem esconda erros.
          `,
          input: messages
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return c.json({
        error: "Não foi possível obter uma resposta da inteligência artificial.",
        details: data.error?.message || "Erro na comunicação com a API."
      }, 502);
    }

    const reply = (data.output || [])
      .flatMap(item => item.content || [])
      .filter(item => item.type === "output_text")
      .map(item => item.text)
      .join("\n");

    if (!reply) {
      return c.json({
        error: "A inteligência artificial não retornou texto."
      }, 502);
    }

    return c.json({
      reply,
      responseId: data.id
    });

  } catch {
    return c.json({
      error: "Erro de comunicação com o servidor."
    }, 500);
  }
});

app.all("*", async (c) => {
  return c.env.ASSETS.fetch(c.req.raw);
});

export default app;
