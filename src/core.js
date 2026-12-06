
const VERSION = "1.0.0";

const SUPPORTED_EXTENSIONS = [
  ".js", ".mjs", ".cjs",
  ".json", ".jsonc",
  ".html", ".css"
];

function result(data = {}) {
  return {
    engine: "Marshall Independent Core",
    version: VERSION,
    ...data
  };
}

function getExtension(path = "") {
  const name = path.split("/").pop() || "";
  const index = name.lastIndexOf(".");
  return index >= 0 ? name.slice(index).toLowerCase() : "";
}

function countMatches(source, regex) {
  return [...source.matchAll(regex)].length;
}

function checkBalanced(source) {
  const stack = [];
  const pairs = {
    ")": "(",
    "]": "[",
    "}": "{"
  };

  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  let templateExpressionDepth = 0;

  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    const next = source[i + 1];

    if (lineComment) {
      if (char === "\n") lineComment = false;
      continue;
    }

    if (blockComment) {
      if (char === "*" && next === "/") {
        blockComment = false;
        i++;
      }
      continue;
    }

    if (quote) {
      if (escaped) {
        escaped = false;
        continue;
      }

      if (char === "\\") {
        escaped = true;
        continue;
      }

      if (char === quote) {
        quote = null;
      }
      continue;
    }

    if (char === "/" && next === "/") {
      lineComment = true;
      i++;
      continue;
    }

    if (char === "/" && next === "*") {
      blockComment = true;
      i++;
      continue;
    }

    if (char === "'" || char === '"' || char === "`") {
      quote = char;
      continue;
    }

    if ("([{".includes(char)) {
      stack.push({ char, position: i });
      continue;
    }

    if (")]}".includes(char)) {
      const last = stack.pop();

      if (!last || last.char !== pairs[char]) {
        return {
          ok: false,
          position: i,
          error: `Fechamento inesperado: ${char}`
        };
      }
    }
  }

  if (quote) {
    return {
      ok: false,
      error: "String ou template literal não finalizado."
    };
  }

  if (blockComment) {
    return {
      ok: false,
      error: "Comentário de bloco não finalizado."
    };
  }

  if (stack.length) {
    const last = stack[stack.length - 1];

    return {
      ok: false,
      position: last.position,
      error: `Delimitador não fechado: ${last.char}`
    };
  }

  return { ok: true };
}

function analyzeJavaScript(source) {
  const issues = [];

  if (typeof source !== "string") {
    throw new TypeError("O código precisa ser um texto.");
  }

  const balance = checkBalanced(source);

  if (!balance.ok) {
    issues.push({
      type: "syntax_structure",
      severity: "high",
      message: balance.error,
      position: balance.position ?? null
    });
  }

  const functions = countMatches(
    source,
    /\bfunction\s+[A-Za-z_$][\w$]*\s*\(/g
  );

  const arrowFunctions = countMatches(
    source,
    /(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/g
  );

  const classes = countMatches(
    source,
    /\bclass\s+[A-Za-z_$][\w$]*/g
  );

  const imports = [
    ...source.matchAll(
      /\bimport\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g
    )
  ].map(match => match[1]);

  const exports = countMatches(
    source,
    /\bexport\s+(?:default\b|const\b|let\b|var\b|function\b|class\b|\{)/g
  );

  const consoleLogs = countMatches(
    source,
    /\bconsole\.(?:log|debug|info)\s*\(/g
  );

  const debuggerStatements = countMatches(
    source,
    /\bdebugger\s*;?/g
  );

  if (debuggerStatements) {
    issues.push({
      type: "debugger",
      severity: "low",
      message: `${debuggerStatements} instrução(ões) debugger encontrada(s).`
    });
  }

  if (/\beval\s*\(/.test(source)) {
    issues.push({
      type: "security",
      severity: "high",
      message: "Uso de eval() encontrado. Revise a origem e a necessidade."
    });
  }

  if (/\bnew\s+Function\s*\(/.test(source)) {
    issues.push({
      type: "security",
      severity: "high",
      message: "Uso de new Function() encontrado."
    });
  }

  if (/\bTODO\b|\bFIXME\b/.test(source)) {
    issues.push({
      type: "maintenance",
      severity: "low",
      message: "Existem marcações TODO ou FIXME."
    });
  }

  return {
    language: "javascript",
    metrics: {
      lines: source.split("\n").length,
      characters: source.length,
      functions,
      arrowFunctions,
      classes,
      imports,
      importCount: imports.length,
      exports,
      consoleLogs,
      debuggerStatements
    },
    structure: balance,
    issues
  };
}

function analyzeJSON(source) {
  try {
    const data = JSON.parse(source);

    return {
      language: "json",
      valid: true,
      rootType: Array.isArray(data) ? "array" : typeof data,
      issues: []
    };
  } catch (error) {
    return {
      language: "json",
      valid: false,
      issues: [{
        type: "syntax",
        severity: "high",
        message: error.message
      }]
    };
  }
}

function analyzeHTML(source) {
  const issues = [];

  const scripts = countMatches(source, /<script\b/gi);
  const styles = countMatches(source, /<style\b/gi);
  const images = countMatches(source, /<img\b/gi);
  const imagesWithoutAlt = countMatches(
    source,
    /<img\b(?![^>]*\balt\s*=)[^>]*>/gi
  );

  if (imagesWithoutAlt) {
    issues.push({
      type: "accessibility",
      severity: "medium",
      message: `${imagesWithoutAlt} imagem(ns) sem atributo alt.`
    });
  }

  if (/<script\b[^>]*\bsrc\s*=\s*["']http:/i.test(source)) {
    issues.push({
      type: "security",
      severity: "medium",
      message: "Script externo carregado por HTTP sem criptografia."
    });
  }

  return {
    language: "html",
    metrics: {
      lines: source.split("\n").length,
      scripts,
      styles,
      images
    },
    issues
  };
}

function analyzeCSS(source) {
  const issues = [];
  const balance = checkBalanced(source);

  if (!balance.ok) {
    issues.push({
      type: "syntax_structure",
      severity: "high",
      message: balance.error
    });
  }

  return {
    language: "css",
    metrics: {
      lines: source.split("\n").length,
      rules: countMatches(source, /[^{}]+\{[^{}]*\}/g),
      mediaQueries: countMatches(source, /@media\b/g),
      importantDeclarations: countMatches(source, /!important\b/g)
    },
    structure: balance,
    issues
  };
}

export function analyzeCode(source, path = "unknown.js") {
  if (typeof source !== "string") {
    throw new TypeError("Conteúdo inválido para análise.");
  }

  const extension = getExtension(path);

  if (!SUPPORTED_EXTENSIONS.includes(extension)) {
    return result({
      ok: false,
      path,
      error: `Extensão não suportada: ${extension || "sem extensão"}`,
      supportedExtensions: SUPPORTED_EXTENSIONS
    });
  }

  let analysis;

  if ([".js", ".mjs", ".cjs"].includes(extension)) {
    analysis = analyzeJavaScript(source);
  } else if ([".json", ".jsonc"].includes(extension)) {
    if (extension === ".jsonc") {
      return result({
        ok: true,
        path,
        language: "jsonc",
        supported: true,
        message: "JSONC identificado. Validação completa de comentários ainda não implementada.",
        issues: []
      });
    }

    analysis = analyzeJSON(source);
  } else if (extension === ".html") {
    analysis = analyzeHTML(source);
  } else {
    analysis = analyzeCSS(source);
  }

  return result({
    ok: true,
    path,
    ...analysis,
    issueCount: analysis.issues.length
  });
}

export function analyzeProject(files) {
  if (!Array.isArray(files)) {
    throw new TypeError("Envie uma lista de arquivos.");
  }

  const analyses = files.map(file => {
    if (
      !file ||
      typeof file.path !== "string" ||
      typeof file.content !== "string"
    ) {
      return {
        ok: false,
        path: file?.path || "unknown",
        error: "Arquivo inválido."
      };
    }

    return analyzeCode(file.content, file.path);
  });

  const supported = analyses.filter(item => item.ok);
  const issues = supported.flatMap(item =>
    (item.issues || []).map(issue => ({
      path: item.path,
      ...issue
    }))
  );

  return result({
    ok: true,
    project: {
      filesReceived: files.length,
      filesAnalyzed: supported.length,
      filesUnsupported: analyses.length - supported.length,
      totalIssues: issues.length
    },
    analyses,
    issues,
    message: "Análise estática concluída sem utilizar IA externa."
  });
}

export function getCoreStatus() {
  return result({
    ok: true,
    independent: true,
    externalAIRequired: false,
    supportedExtensions: SUPPORTED_EXTENSIONS,
    capabilities: [
      "Análise estrutural de JavaScript",
      "Identificação de funções, classes e imports",
      "Validação básica de JSON",
      "Inspeção básica de HTML",
      "Inspeção estrutural de CSS",
      "Análise de múltiplos arquivos"
    ]
  });
}
