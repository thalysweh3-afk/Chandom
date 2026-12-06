
import { Hono } from "hono";
import { registerCodeLabRoutes } from "./codelab.js";
import { registerMaintenanceRoutes } from "./maintenance.js";

const app = new Hono();

// Ativar o CODE LAB
registerCodeLabRoutes(app);

// Ativar o núcleo de manutenção
registerMaintenanceRoutes(app);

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
  } catch {}

  return {
    githubStatus: response.status,
    githubMessage: data.message || "O GitHub não informou o motivo.",
    requiredPermissions:
      response.headers.get("X-Accepted-GitHub-Permissions") || null
  };
}

function authorized(c, adminKey) {
  const authorization = c.req.header("Authorization") || "";
  const suppliedKey = authorization.startsWith("Bearer ")
    ? authorization.slice(7)
    : "";

  return Boolean(
    adminKey &&
    suppliedKey.length === adminKey.length &&
    suppliedKey === adminKey
  );
}

function createBackupName() {
  const timestamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-");

  return `backups/backup-${timestamp}`;
}

async function createBackupFromSha(token, sha) {
  const branch = createBackupName();

  const response = await fetch(
    `${GITHUB_API}/repos/${REPOSITORY}/git/refs`,
    {
      method: "POST",
      headers: githubHeaders(token),
      body: JSON.stringify({
        ref: `refs/heads/${branch}`,
        sha
      })
    }
  );

  if (!response.ok) {
    return {
      ok: false,
      ...(await githubError(response))
    };
  }

  return {
    ok: true,
    branch,
    commit: sha
  };
}

async function getMainCommit(token) {
  const response = await fetch(
    `${GITHUB_API}/repos/${REPOSITORY}/git/ref/heads/main`,
    {
      headers: githubHeaders(token)
    }
  );

  if (!response.ok) {
    return {
      ok: false,
      ...(await githubError(response))
    };
  }

  const data = await response.json();

  return {
    ok: true,
    sha: data.object.sha
  };
}

// Saúde do servidor
app.get("/api/health", (c) => {
  return c.json({
    ok: true,
    name: "Marshall AI",
    version: "0.5.0",
    maintenanceCore: true
  });
});

// Teste de conexão com GitHub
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
      return c.json({
        ok: false,
        connected: false,
        error: "O GitHub recusou a solicitação.",
        ...(await githubError(response))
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

// Criar backup
app.post("/api/github/backup", async (c) => {
  const adminKey = c.env.MARSHALL_ADMIN_KEY;
  const token = c.env.GITHUB_TOKEN;

  if (!adminKey || !token) {
    return c.json({
      ok: false,
      error: "Configuração administrativa incompleta."
    }, 503);
  }

  if (!authorized(c, adminKey)) {
    return c.json({
      ok: false,
      error: "Acesso administrativo não autorizado."
    }, 401);
  }

  try {
    const main = await getMainCommit(token);

    if (!main.ok) {
      return c.json({
        ok: false,
        error: "Não foi possível localizar a versão principal.",
        ...main
      }, 502);
    }

    const backup = await createBackupFromSha(token, main.sha);

    if (!backup.ok) {
      return c.json({
        ok: false,
        error: "Não foi possível criar o backup.",
        ...backup
      }, 502);
    }

    return c.json({
      ok: true,
      backupCreated: true,
      repository: REPOSITORY,
      branch: backup.branch,
      commit: backup.commit,
      message: "Backup criado com sucesso."
    });

  } catch {
    return c.json({
      ok: false,
      error: "Falha inesperada durante a criação do backup."
    }, 500);
  }
});

// Listar backups
app.get("/api/github/backups", async (c) => {
  const adminKey = c.env.MARSHALL_ADMIN_KEY;
  const token = c.env.GITHUB_TOKEN;

  if (!adminKey || !token) {
    return c.json({
      ok: false,
      error: "Configuração administrativa incompleta."
    }, 503);
  }

  if (!authorized(c, adminKey)) {
    return c.json({
      ok: false,
      error: "Acesso administrativo não autorizado."
    }, 401);
  }

  try {
    const response = await fetch(
      `${GITHUB_API}/repos/${REPOSITORY}/git/matching-refs/heads/backups/`,
      {
        headers: githubHeaders(token)
      }
    );

    if (!response.ok) {
      return c.json({
        ok: false,
        error: "Não foi possível consultar os backups.",
        ...(await githubError(response))
      }, 502);
    }

    const refs = await response.json();

    const backups = refs
      .filter(item => item.ref.startsWith("refs/heads/backups/"))
      .map(item => ({
        branch: item.ref.replace("refs/heads/", ""),
        commit: item.object.sha
      }))
      .sort((a, b) => b.branch.localeCompare(a.branch));

    return c.json({
      ok: true,
      count: backups.length,
      backups
    });

  } catch {
    return c.json({
      ok: false,
      error: "Falha ao consultar os backups."
    }, 500);
  }
});

// Restaurar backup com proteção automática
app.post("/api/github/restore", async (c) => {
  const adminKey = c.env.MARSHALL_ADMIN_KEY;
  const token = c.env.GITHUB_TOKEN;

  if (!adminKey || !token) {
    return c.json({
      ok: false,
      error: "Configuração administrativa incompleta."
    }, 503);
  }

  if (!authorized(c, adminKey)) {
    return c.json({
      ok: false,
      error: "Acesso administrativo não autorizado."
    }, 401);
  }

  let body;

  try {
    body = await c.req.json();
  } catch {
    return c.json({
      ok: false,
      error: "Solicitação inválida."
    }, 400);
  }

  const branch = body.branch;

  if (
    typeof branch !== "string" ||
    !/^backups\/backup-[0-9TZ-]+$/.test(branch)
  ) {
    return c.json({
      ok: false,
      error: "Nome de backup inválido."
    }, 400);
  }

  try {
    const refsResponse = await fetch(
      `${GITHUB_API}/repos/${REPOSITORY}/git/matching-refs/heads/backups/`,
      {
        headers: githubHeaders(token)
      }
    );

    if (!refsResponse.ok) {
      return c.json({
        ok: false,
        error: "Não foi possível consultar os backups.",
        ...(await githubError(refsResponse))
      }, 502);
    }

    const refs = await refsResponse.json();
    const selected = refs.find(
      item => item.ref === `refs/heads/${branch}`
    );

    if (!selected) {
      return c.json({
        ok: false,
        error: "O backup escolhido não foi encontrado."
      }, 404);
    }

    const main = await getMainCommit(token);

    if (!main.ok) {
      return c.json({
        ok: false,
        error: "Não foi possível proteger a versão atual.",
        ...main
      }, 502);
    }

    const safetyBackup = await createBackupFromSha(
      token,
      main.sha
    );

    if (!safetyBackup.ok) {
      return c.json({
        ok: false,
        error: "Restauração cancelada: não foi possível criar o backup de segurança.",
        ...safetyBackup
      }, 502);
    }

    const restoreResponse = await fetch(
      `${GITHUB_API}/repos/${REPOSITORY}/git/refs/heads/main`,
      {
        method: "PATCH",
        headers: githubHeaders(token),
        body: JSON.stringify({
          sha: selected.object.sha,
          force: true
        })
      }
    );

    if (!restoreResponse.ok) {
      return c.json({
        ok: false,
        error: "O backup de segurança foi criado, mas a restauração falhou.",
        safetyBackup: safetyBackup.branch,
        ...(await githubError(restoreResponse))
      }, 502);
    }

    return c.json({
      ok: true,
      restored: true,
      restoredBranch: branch,
      restoredCommit: selected.object.sha,
      safetyBackup: safetyBackup.branch,
      message: "A versão principal foi restaurada no GitHub."
    });

  } catch {
    return c.json({
      ok: false,
      error: "Falha inesperada durante a restauração."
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

// Arquivos estáticos
app.all("*", async (c) => {
  return c.env.ASSETS.fetch(c.req.raw);
});

export default app;
