
import { analyzeProject, getCoreStatus } from "./core.js";

const GITHUB_API = "https://api.github.com";
const REPOSITORY = "thalysweh3-afk/Chandom";

const VERSION = "1.0.0";

const MAX_FILES = 18;
const MAX_FILE_SIZE = 12000;
const MAX_TOTAL_CHARS = 80000;

function headers(token) {
  return {
    "Accept": "application/vnd.github+json",
    "Authorization": `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "Marshall-AI"
  };
}

function isAuthorized(c) {
  const expected = c.env.MARSHALL_ADMIN_KEY;
  const authorization = c.req.header("Authorization") || "";

  const supplied = authorization.startsWith("Bearer ")
    ? authorization.slice(7)
    : "";

  return Boolean(
    expected &&
    supplied.length === expected.length &&
    supplied === expected
  );
}

function allowedFile(path) {
  if (typeof path !== "string" || !path) return false;

  const lower = path.toLowerCase();
  const parts = lower.split("/");
  const name = parts[parts.length - 1];

  const extensions = [
    ".js", ".mjs", ".cjs",
    ".json", ".jsonc",
    ".html", ".css"
  ];

  if (
    path.startsWith("/") ||
    path.includes("\\") ||
    parts.some(part => part === "..") ||
    parts.some(part => part === "node_modules") ||
    parts.some(part => part === ".git") ||
    name.startsWith(".env") ||
    name.includes("secret") ||
    name.includes("credential") ||
    name.includes("private") ||
    name === ".dev.vars" ||
    name === ".npmrc" ||
    name.endsWith(".pem") ||
    name.endsWith(".key")
  ) {
    return false;
  }

  return extensions.some(ext => lower.endsWith(ext));
}

function priority(path) {
  if (path === "package.json") return 0;
  if (path === "wrangler.jsonc") return 1;
  if (path.startsWith("src/")) return 2;
  if (path.startsWith("public/")) return 3;
  return 4;
}

async function githubJson(url, token) {
  const response = await fetch(url, {
    headers: headers(token)
  });

  if (!response.ok) {
    throw new Error(
      `GitHub retornou HTTP ${response.status}.`
    );
  }

  return response.json();
}

async function readFile(path, token) {
  const url =
    `${GITHUB_API}/repos/${REPOSITORY}/contents/` +
    path.split("/").map(encodeURIComponent).join("/") +
    "?ref=main";

  const file = await githubJson(url, token);

  if (
    file.type !== "file" ||
    typeof file.content !== "string" ||
    file.size > MAX_FILE_SIZE
  ) {
    return null;
  }

  const binary = atob(file.content.replace(/\s/g, ""));

  const bytes = Uint8Array.from(
    binary,
    character => character.charCodeAt(0)
  );

  return new TextDecoder("utf-8", {
    fatal: true
  }).decode(bytes);
}

export function registerMaintenanceRoutes(app) {

  // Estado do núcleo independente
  app.get("/api/maintenance/status", (c) => {
    if (!isAuthorized(c)) {
      return c.json({
        ok: false,
        error: "Acesso administrativo não autorizado."
      }, 401);
    }

    const core = getCoreStatus();

    return c.json({
      ok: true,
      controller: "Marshall Maintenance Core",
      version: VERSION,
      mode: "read-only",
      githubConfigured: Boolean(c.env.GITHUB_TOKEN),
      independentCore: true,
      externalAIRequired: false,
      aiConfigured: false,
      provider: "Marshall Internal Core",
      core,
      automaticRepairs: false,
      message: "Núcleo independente disponível para análise."
    });
  });

  // Auditoria independente do repositório
  app.post("/api/maintenance/analyze", async (c) => {
    if (!isAuthorized(c)) {
      return c.json({
        ok: false,
        error: "Acesso administrativo não autorizado."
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
      const tree = await githubJson(
        `${GITHUB_API}/repos/${REPOSITORY}/git/trees/main?recursive=1`,
        token
      );

      if (!Array.isArray(tree.tree)) {
        throw new Error("Estrutura do repositório inválida.");
      }

      const selectedFiles = tree.tree
        .filter(item =>
          item.type === "blob" &&
          allowedFile(item.path)
        )
        .sort((a, b) =>
          priority(a.path) - priority(b.path) ||
          a.path.localeCompare(b.path)
        )
        .slice(0, MAX_FILES);

      const sources = [];
      let totalChars = 0;
      const readErrors = [];

      for (const item of selectedFiles) {
        if (totalChars >= MAX_TOTAL_CHARS) break;

        try {
          const content = await readFile(item.path, token);

          if (typeof content !== "string") continue;

          const remaining = MAX_TOTAL_CHARS - totalChars;

          const limitedContent = content.slice(
            0,
            Math.min(MAX_FILE_SIZE, remaining)
          );

          sources.push({
            path: item.path,
            content: limitedContent
          });

          totalChars += limitedContent.length;

        } catch (error) {
          readErrors.push({
            file: item.path,
            reason: String(error.message || error).slice(0, 300)
          });
        }
      }

      if (sources.length === 0) {
        return c.json({
          ok: false,
          error: "Nenhum arquivo de código pôde ser lido.",
          readErrors
        }, 422);
      }

      // Análise executada pelo próprio núcleo Marshall.
      // Nenhuma API de IA externa é chamada.
      const analysis = analyzeProject(sources);

      const report = JSON.stringify(
        analysis,
        null,
        2
      );

      const issues = Array.isArray(analysis?.issues)
        ? analysis.issues
        : [];

      return c.json({
        ok: true,
        controller: "Marshall Maintenance Core",
        version: VERSION,
        mode: "read-only",
        provider: "Marshall Internal Core",
        independent: true,
        externalAIUsed: false,
        repository: REPOSITORY,
        branch: "main",
        filesAnalyzed: sources.map(file => file.path),
        fileCount: sources.length,
        totalCharacters: totalChars,
        issueCount: issues.length,
        issues,
        analysis,
        report,
        readErrors,
        treeTruncated: Boolean(tree.truncated),
        message: "Análise estática concluída. Nenhum arquivo foi alterado."
      });

    } catch (error) {
      return c.json({
        ok: false,
        error: "Falha durante a análise independente.",
        details: String(error.message || error).slice(0, 1500)
      }, 500);
    }
  });
}
