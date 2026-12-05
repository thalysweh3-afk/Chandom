
import { Hono } from "hono";

const app = new Hono();

app.get("/api/health", (c) => {
  return c.json({
    ok: true,
    name: "Marshall AI",
    version: "0.1.0"
  });
});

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

  if (!Array.isArray(body.messages) ||
      body.messages.length === 0 ||
      body.messages.length > 20) {
    return c.json({
      error: "Envie entre 1 e 20 mensagens."
    }, 400);
  }

  const messages = [];

  for (const message of body.messages) {
    if (!["user", "assistant"].includes(message.role) ||
        typeof message.content !== "string" ||
        !message.content.trim() ||
        message.content.length > 6000) {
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

  } catch (error) {
    return c.json({
      error: "Erro de comunicação com o servidor."
    }, 500);
  }
});

app.all("*", async (c) => {
  return c.env.ASSETS.fetch(c.req.raw);
});

export default app;
