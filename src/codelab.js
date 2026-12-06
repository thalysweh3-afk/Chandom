
const GITHUB_API = "https://api.github.com";
const REPOSITORY = "thalysweh3-afk/Chandom";

function githubHeaders(token) {
  return {
    "Accept": "application/vnd.github+json",
    "Authorization": `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "Marshall-AI"
  };
}

function isAuthorized(c) {
  const adminKey = c.env.MARSHALL_ADMIN_KEY;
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

function isSafeFile(path) {
  const lower = path.toLowerCase();
  const parts = lower.split("/");

  const blockedNames = [
    ".env",
    ".dev.vars",
    "id_rsa",
    "id_ed25519",
    "credentials",
    "secrets.json"
  ];

  const blockedExtensions = [
    ".pem",
    ".key",
    ".p12",
    ".pfx",
    ".sqlite",
    ".db",
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".ico",
    ".pdf",
    ".zip",
    ".woff",
    ".woff2",
    ".ttf",
    ".mp4",
    ".mp3"
  ];

  if (
    !path ||
    path.startsWith("/") ||
    path.includes("\\") ||
    parts.some(part => part === "..") ||
    parts.some(part => part === "node_modules") ||
    parts.some(part => part === ".git") ||
    parts.some(part => blockedNames.includes(part)) ||
    blockedExtensions.some(ext => lower.endsWith(ext))
  ) {
    return false;
  }

  return true;
}

async function githubError(response) {
  let data = {};

  try {
    data = await response.json();
  } catch {}

  return {
    status: response.status,
    message: data.message || "Erro informado pelo GitHub."
  };
}

export function registerCodeLabRoutes(app) {

  // Consultar estrutura de arquivos
  app.get("/api/codelab/tree", async (c) => {
    if (!isAuthorized(c)) {
      return c.json({
        ok: false,
        error: "Acesso não autorizado."
      }, 401);
    }

    const token = c.env.GITHUB_TOKEN;

    if (!token) {
      return c.json({
        ok: false,
        error: "GITHUB_TOKEN não configurado."
      }, 503);
    }

    try {
      const response = await fetch(
        `${GITHUB_API}/repos/${REPOSITORY}/git/trees/main?recursive=1`,
        {
          headers: githubHeaders(token)
        }
      );

      if (!response.ok) {
        return c.json({
          ok: false,
          error: "Não foi possível ler a estrutura do repositório.",
          details: await githubError(response)
        }, 502);
      }

      const data = await response.json();

      if (!Array.isArray(data.tree)) {
        return c.json({
          ok: false,
          error: "O GitHub não retornou uma estrutura válida."
        }, 502);
      }

      const files = data.tree
        .filter(item =>
          item.type === "blob" &&
          isSafeFile(item.path)
        )
        .map(item => ({
          path: item.path,
          size: item.size || 0
        }));

      return c.json({
        ok: true,
        repository: REPOSITORY,
        branch: "main",
        count: files.length,
        truncated: Boolean(data.truncated),
        files
      });

    } catch {
      return c.json({
        ok: false,
        error: "Falha de comunicação com o GitHub."
      }, 500);
    }
  });

  // Ler arquivo individual
  app.get("/api/codelab/file", async (c) => {
    if (!isAuthorized(c)) {
      return c.json({
        ok: false,
        error: "Acesso não autorizado."
      }, 401);
    }

    const token = c.env.GITHUB_TOKEN;
    const path = c.req.query("path");

    if (!token) {
      return c.json({
        ok: false,
        error: "GITHUB_TOKEN não configurado."
      }, 503);
    }

    if (!isSafeFile(path)) {
      return c.json({
        ok: false,
        error: "Caminho de arquivo não permitido."
      }, 400);
    }

    try {
      const url =
        `${GITHUB_API}/repos/${REPOSITORY}/contents/` +
        path.split("/").map(encodeURIComponent).join("/") +
        "?ref=main";

      const response = await fetch(url, {
        headers: githubHeaders(token)
      });

      if (!response.ok) {
        return c.json({
          ok: false,
          error: "Não foi possível abrir o arquivo.",
          details: await githubError(response)
        }, 502);
      }

      const file = await response.json();

      if (
        file.type !== "file" ||
        typeof file.content !== "string"
      ) {
        return c.json({
          ok: false,
          error: "O item solicitado não é um arquivo de texto."
        }, 400);
      }

      if (file.size > 100000) {
        return c.json({
          ok: false,
          error: "Arquivo muito grande para leitura nesta versão.",
          maximumBytes: 100000,
          actualBytes: file.size
        }, 413);
      }

      const encoded = file.content.replace(/\s/g, "");
      const binary = atob(encoded);
      const bytes = Uint8Array.from(
        binary,
        character => character.charCodeAt(0)
      );

      const content = new TextDecoder("utf-8", {
        fatal: true
      }).decode(bytes);

      return c.json({
        ok: true,
        repository: REPOSITORY,
        branch: "main",
        path: file.path,
        size: file.size,
        content
      });

    } catch {
      return c.json({
        ok: false,
        error: "Falha ao decodificar ou ler o arquivo."
      }, 500);
    }
  });
}
