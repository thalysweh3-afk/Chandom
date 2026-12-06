
document.addEventListener("DOMContentLoaded", initializeApp);

function initializeApp() {
  const welcomeScreen = document.getElementById("welcome-screen");
  const mainScreen = document.getElementById("main-screen");

  const startButton = document.getElementById("start-button");
  const updateButton = document.getElementById("check-update-button");

  const chatView = document.getElementById("chat-view");
  const codeLabView = document.getElementById("code-lab-view");

  const chatNavButton = document.getElementById("chat-nav-button");
  const codeNavButton = document.getElementById("code-nav-button");
  const menuButton = document.getElementById("menu-button");

  const chatForm = document.getElementById("chat-form");
  const messageInput = document.getElementById("message-input");
  const sendButton = document.getElementById("send-button");
  const chatMessages = document.getElementById("chat-messages");

  const requiredElements = {
    welcomeScreen,
    mainScreen,
    startButton,
    updateButton,
    chatView,
    codeLabView,
    chatNavButton,
    codeNavButton,
    menuButton,
    chatForm,
    messageInput,
    sendButton,
    chatMessages
  };

  const missingElements = Object.entries(requiredElements)
    .filter(([, element]) => !element)
    .map(([name]) => name);

  if (missingElements.length > 0) {
    console.error(
      "Marshall AI: elementos HTML não encontrados:",
      missingElements
    );
    return;
  }

  let conversation = [];
  let sending = false;

  function openApplication() {
    welcomeScreen.hidden = true;
    mainScreen.hidden = false;
    messageInput.focus();
  }

  function showChat() {
    chatView.hidden = false;
    codeLabView.hidden = true;

    chatNavButton.classList.add("active");
    codeNavButton.classList.remove("active");
  }

  function showCodeLab() {
    chatView.hidden = true;
    codeLabView.hidden = false;

    codeNavButton.classList.add("active");
    chatNavButton.classList.remove("active");
  }

  function addMessage(content, role) {
    const message = document.createElement("div");

    message.className = `message ${role}`;
    message.textContent = content;

    chatMessages.appendChild(message);
    chatMessages.scrollTop = chatMessages.scrollHeight;

    return message;
  }

  async function sendMessage(event) {
    event.preventDefault();

    const content = messageInput.value.trim();

    if (!content || sending) return;

    if (content.length > 6000) {
      addMessage(
        "Sua mensagem ultrapassou o limite permitido.",
        "error"
      );
      return;
    }

    sending = true;
    sendButton.disabled = true;

    addMessage(content, "user");

    conversation.push({
      role: "user",
      content
    });

    messageInput.value = "";
    messageInput.style.height = "auto";

    const loadingMessage = addMessage(
      "Marshall está processando sua mensagem...",
      "assistant"
    );

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          messages: conversation.slice(-20)
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.details || data.error || "Erro ao consultar a IA."
        );
      }

      if (!data.reply) {
        throw new Error("A IA não retornou uma resposta válida.");
      }

      loadingMessage.textContent = data.reply;

      conversation.push({
        role: "assistant",
        content: data.reply
      });

      if (conversation.length > 20) {
        conversation = conversation.slice(-20);
      }

    } catch (error) {
      loadingMessage.classList.add("error");

      loadingMessage.textContent =
        "Não consegui completar a solicitação.\n\n" +
        (error.message || "Verifique sua conexão e o servidor.");

      conversation.pop();

    } finally {
      sending = false;
      sendButton.disabled = false;
      messageInput.focus();
      chatMessages.scrollTop = chatMessages.scrollHeight;
    }
  }

  // Navegação e abertura do aplicativo.

  startButton.addEventListener("click", openApplication);

  chatNavButton.addEventListener("click", showChat);
  codeNavButton.addEventListener("click", showCodeLab);
  menuButton.addEventListener("click", showCodeLab);

  chatForm.addEventListener("submit", sendMessage);

  messageInput.addEventListener("input", () => {
    messageInput.style.height = "auto";

    messageInput.style.height =
      Math.min(messageInput.scrollHeight, 130) + "px";
  });

  // Verificação da versão publicada.

  updateButton.addEventListener("click", async () => {
    updateButton.disabled = true;
    updateButton.textContent = "Verificando...";

    try {
      const response = await fetch("/version.json", {
        cache: "no-store"
      });

      if (!response.ok) {
        throw new Error("Não foi possível consultar a versão.");
      }

      const version = await response.json();

      updateButton.textContent =
        `Versão ${version.version || "0.1.0"} verificada`;

    } catch (error) {
      console.error("Marshall AI: erro de atualização:", error);

      updateButton.textContent = "Verificação indisponível";

    } finally {
      setTimeout(() => {
        updateButton.textContent = "Verificar atualização";
        updateButton.disabled = false;
      }, 2500);
    }
  });

  // Service Worker e funcionamento offline.

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js")
      .then(() => {
        console.log("Marshall AI: Service Worker registrado.");
      })
      .catch(error => {
        console.error(
          "Marshall AI: falha no Service Worker:",
          error
        );
      });
  }

  console.log("Marshall AI: interface inicializada.");
}
