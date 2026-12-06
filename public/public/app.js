
(() => {
  "use strict";

  const state = {
    initialized: false,
    busy: false,
    messages: []
  };

  const $ = (id) => document.getElementById(id);

  function setText(id, value) {
    const element = $(id);
    if (element) element.textContent = value;
  }

  function openCodeLab() {
    window.location.href = "/lab.html";
  }

  function showView(viewId) {
    const target = $(viewId);

    if (!target || !target.classList.contains("view")) {
      console.error("Tela não encontrada:", viewId);
      return false;
    }

    document.querySelectorAll(".view").forEach(view => {
      view.classList.toggle("active", view.id === viewId);
    });

    document.querySelectorAll(".nav-button[data-view]").forEach(button => {
      button.classList.toggle(
        "active",
        button.dataset.view === viewId
      );
    });

    return true;
  }

  function initializeNavigation() {
    document.querySelectorAll("[data-view]").forEach(button => {
      button.addEventListener("click", () => {
        const viewId = button.dataset.view;

        if (viewId === "code-view") {
          openCodeLab();
          return;
        }

        showView(viewId);
      });
    });

    const backButton = $("code-back-button");

    if (backButton) {
      backButton.addEventListener("click", () => {
        showView("home-view");
      });
    }
  }

  function addMessage(content, type) {
    const container = $("chat-messages");
    if (!container) return;

    const message = document.createElement("div");

    message.className = "message " +
      (type === "user" ? "user-message" : "assistant-message");

    message.textContent = content;
    container.appendChild(message);
    container.scrollTop = container.scrollHeight;
  }

  async function sendMessage(event) {
    event.preventDefault();

    if (state.busy) return;

    const input = $("message-input");
    const button = $("send-button");

    if (!input || !input.value.trim()) return;

    const content = input.value.trim();

    state.messages.push({
      role: "user",
      content
    });

    addMessage(content, "user");
    input.value = "";

    state.busy = true;
    if (button) button.disabled = true;

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          messages: state.messages.slice(-20)
        })
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          data.error || `Servidor respondeu com erro ${response.status}`
        );
      }

      const reply = data.reply || data.output_text;

      if (!reply) {
        throw new Error("O servidor não retornou uma resposta válida.");
      }

      state.messages.push({
        role: "assistant",
        content: reply
      });

      addMessage(reply, "assistant");

    } catch (error) {
      addMessage(
        "Não consegui enviar sua mensagem: " + error.message,
        "assistant"
      );

      console.error("Erro no chat:", error);

    } finally {
      state.busy = false;
      if (button) button.disabled = false;
      input.focus();
    }
  }

  // COMANDOS RÁPIDOS
  function initializeQuickCommands() {
    const chatForm = $("chat-form");
    const input = $("message-input");

    if (!chatForm || !input) return;

    // Evita criar os comandos duas vezes.
    if ($("marshall-quick-commands")) return;

    const commands = [
      {
        label: "Manutenção",
        message: "Marshall, abra a manutenção e faça um diagnóstico do sistema."
      },
      {
        label: "Configuração",
        message: "Marshall, abra minhas configurações."
      },
      {
        label: "CODE LAB",
        message: "Marshall, abra o CODE LAB."
      },
      {
        label: "Analisar",
        message: "Marshall, analise o projeto Chandom e apresente os problemas encontrados."
      },
      {
        label: "Corrigir",
        message: "Marshall, investigue os problemas encontrados, planeje as correções, implemente e teste cada alteração. Preserve os backups."
      }
    ];

    const panel = document.createElement("div");
    panel.id = "marshall-quick-commands";

    panel.style.cssText = `
      display: flex;
      align-items: center;
      gap: 6px;
      overflow-x: auto;
      padding: 5px 2px 9px;
      margin-bottom: 5px;
      scrollbar-width: thin;
      -webkit-overflow-scrolling: touch;
    `;

    commands.forEach(command => {
      const button = document.createElement("button");

      button.type = "button";
      button.textContent = command.label;
      button.style.cssText = `
        flex: 0 0 auto;
        white-space: nowrap;
        border: 1px solid rgba(168, 121, 255, 0.35);
        border-radius: 8px;
        padding: 7px 10px;
        background: rgba(120, 65, 190, 0.16);
        color: #d9c1ff;
        font-size: 12px;
        cursor: pointer;
      `;

      button.addEventListener("click", () => {
        if (state.busy) return;

        input.value = command.message;

        // Envia automaticamente, sem precisar apertar Enter.
        sendMessage({
          preventDefault() {}
        });
      });

      panel.appendChild(button);
    });

    chatForm.parentNode.insertBefore(panel, chatForm);
  }

  async function checkServer() {
    setText("server-status", "Verificando...");
    setText("health-summary", "Consultando servidor...");

    try {
      const response = await fetch("/api/health", {
        cache: "no-store"
      });

      if (!response.ok) {
        throw new Error("HTTP " + response.status);
      }

      const data = await response.json();

      if (data.ok !== true) {
        throw new Error("Resposta de saúde inesperada.");
      }

      setText("server-status", "Respondendo");
      setText("health-summary", "Servidor respondeu ao teste.");
      setText("system-status", "Servidor conectado");

      return true;

    } catch (error) {
      setText("server-status", "Falha na conexão");
      setText("health-summary", "Não foi possível confirmar o servidor.");
      setText("system-status", "Conexão não verificada");

      console.error("Falha no servidor:", error);

      return false;
    }
  }

  function checkInterface() {
    const requiredIds = [
      "home-view",
      "chat-view",
      "code-view",
      "maintenance-view",
      "chat-form",
      "message-input",
      "send-button",
      "code-diagnose-button",
      "maintenance-check-button"
    ];

    const missing = requiredIds.filter(id => !$(id));

    if (missing.length) {
      setText("interface-status", "Com falhas");

      return {
        ok: false,
        details: "Elementos ausentes: " + missing.join(", ")
      };
    }

    setText("interface-status", "Elementos encontrados");

    return {
      ok: true,
      details: "Elementos principais encontrados."
    };
  }

  async function runDiagnosis(destination) {
    const outputId = destination === "code"
      ? "code-diagnostic-result"
      : "maintenance-result";

    const output = $(outputId);
    if (!output) return;

    output.textContent = "Analisando a interface e o servidor...";

    const interfaceResult = checkInterface();
    const serverResult = await checkServer();

    const report = [
      "RELATÓRIO DE DIAGNÓSTICO",
      "",
      "Interface: " +
        (interfaceResult.ok ? "APROVADA" : "FALHA"),
      interfaceResult.details,
      "",
      "Servidor: " +
        (serverResult ? "RESPONDEU" : "NÃO CONFIRMADO"),
      "",
      "Limite desta análise:",
      "Este teste verifica elementos da interface e a resposta do servidor.",
      "Ainda não testa todos os recursos, arquivos, permissões ou a capacidade de corrigir o código.",
      "",
      "Resultado: " +
        (interfaceResult.ok && serverResult
          ? "TESTES BÁSICOS APROVADOS"
          : "FORAM ENCONTRADAS PENDÊNCIAS")
    ];

    output.textContent = report.join("\n");

    setText(
      "maintenance-status",
      interfaceResult.ok && serverResult
        ? "Testes básicos concluídos."
        : "Existem verificações pendentes."
    );

    setText(
      "last-check",
      "Última análise: " + new Date().toLocaleString("pt-BR")
    );

    console.info(report.join("\n"));
  }

  function initializeEvents() {
    const chatForm = $("chat-form");

    if (chatForm) {
      chatForm.addEventListener("submit", sendMessage);
    }

    const diagnoseButton = $("code-diagnose-button");

    if (diagnoseButton) {
      diagnoseButton.addEventListener("click", () => {
        runDiagnosis("code");
      });
    }

    const maintenanceButton = $("maintenance-check-button");

    if (maintenanceButton) {
      maintenanceButton.addEventListener("click", () => {
        runDiagnosis("maintenance");
      });
    }
  }

  function initializeErrorMonitoring() {
    window.addEventListener("error", event => {
      console.error("Erro detectado:", event.message);

      setText("system-status", "Erro detectado");

      const output = $("maintenance-result");

      if (output) {
        output.textContent =
          "Um erro foi detectado na interface. Consulte o registro técnico.";
      }
    });

    window.addEventListener("unhandledrejection", event => {
      console.error("Falha em operação:", event.reason);

      setText("system-status", "Falha em operação");
    });
  }

  async function initializeApp() {
    if (state.initialized) return;
    state.initialized = true;

    initializeNavigation();
    initializeEvents();
    initializeQuickCommands();
    initializeErrorMonitoring();

    setText("interface-status", "Interface carregada");

    const interfaceResult = checkInterface();

    if (!interfaceResult.ok) {
      setText("system-status", "Interface com pendências");
      console.error(interfaceResult.details);
    }

    await checkServer();

    console.info("Marshall AI: interface inicializada.");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeApp, {
      once: true
    });
  } else {
    initializeApp();
  }
})();
