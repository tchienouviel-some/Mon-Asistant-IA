const menuBtn = document.getElementById("menuBtn");
const closeSidebarBtn = document.getElementById("closeSidebarBtn");
const drawerBackdrop = document.getElementById("drawerBackdrop");
const historySidebar = document.getElementById("historySidebar");
const historyList = document.getElementById("historyList");
const newChatBtn = document.getElementById("newChatBtn");
const drawerNewChatBtn = document.getElementById("drawerNewChatBtn");

const welcomeScreen = document.getElementById("welcomeScreen");
const messagesContainer = document.getElementById("messagesContainer");
const chatForm = document.getElementById("chatForm");
const messageInput = document.getElementById("messageInput");
const sendBtn = document.getElementById("sendBtn");

const fileInput = document.getElementById("fileInput");
const attachBtn = document.getElementById("attachBtn");
const attachmentBar = document.getElementById("attachmentBar");
const previewImg = document.getElementById("previewImg");
const previewName = document.getElementById("previewName");
const removeFileBtn = document.getElementById("removeFileBtn");

const dictateBtn = document.getElementById("dictateBtn");
const recordAudioBtn = document.getElementById("recordAudioBtn");
const voiceStatus = document.getElementById("voiceStatus");
const voiceStatusText = document.getElementById("voiceStatusText");
const stopVoiceBtn = document.getElementById("stopVoiceBtn");

let currentConversationId = null;
let selectedFile = null;

// État dictée vocale (SpeechRecognition)
const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition || null;
let recognition = null;
let isDictating = false;

// État enregistrement audio (MediaRecorder)
let mediaRecorder = null;
let audioChunks = [];
let isRecordingAudio = false;

function syncSendButtonState() {
  const hasText = Boolean(messageInput && messageInput.value.trim());
  const hasFile = Boolean(selectedFile);
  if (sendBtn) {
    sendBtn.classList.toggle("has-content", hasText || hasFile);
  }
}

function showChatMode() {
  if (welcomeScreen) welcomeScreen.classList.add("hidden");
  if (messagesContainer) messagesContainer.classList.add("active");
}

function showWelcomeMode() {
  if (messagesContainer) {
    messagesContainer.innerHTML = "";
    messagesContainer.classList.remove("active");
  }
  if (welcomeScreen) welcomeScreen.classList.remove("hidden");
}

function appendMessage(role, content) {
  if (!messagesContainer) return null;
  showChatMode();

  const row = document.createElement("div");
  row.className = `msg-row ${role}`;

  const label = document.createElement("div");
  label.className = "msg-label";
  label.textContent = role === "user" ? "Vous" : role === "error" ? "Erreur" : "Assistant IA";

  const bubble = document.createElement("div");
  bubble.className = "msg-bubble";
  bubble.textContent = content;

  row.appendChild(label);
  row.appendChild(bubble);
  messagesContainer.appendChild(row);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
  return row;
}

function clearAttachment() {
  selectedFile = null;
  if (fileInput) fileInput.value = "";
  if (previewImg) {
    previewImg.src = "";
    previewImg.style.display = "none";
  }
  if (previewName) previewName.textContent = "";
  if (attachmentBar) attachmentBar.classList.remove("visible");
  syncSendButtonState();
}

function handleFileSelection(file) {
  if (!file) {
    clearAttachment();
    return;
  }
  selectedFile = file;
  if (previewName) previewName.textContent = file.name;
  if (attachmentBar) attachmentBar.classList.add("visible");

  if (file.type && file.type.startsWith("image/") && previewImg) {
    const reader = new FileReader();
    reader.onload = (ev) => {
      previewImg.src = ev.target.result;
      previewImg.style.display = "block";
    };
    reader.readAsDataURL(file);
  } else if (previewImg) {
    previewImg.src = "";
    previewImg.style.display = "none";
  }
  syncSendButtonState();
}

function setVoiceIndicator(visible, text = "") {
  if (!voiceStatus) return;
  voiceStatus.classList.toggle("visible", visible);
  if (voiceStatusText && text) {
    voiceStatusText.textContent = text;
  }
}

function stopDictation() {
  if (recognition && isDictating) {
    try {
      recognition.stop();
    } catch (_) {}
  }
  isDictating = false;
  if (dictateBtn) dictateBtn.classList.remove("recording");
  if (!isRecordingAudio) setVoiceIndicator(false);
}

function toggleDictation() {
  if (!SpeechRecognitionAPI) {
    appendMessage("error", "La dictée vocale n'est pas supportée par ce navigateur. Utilisez le bouton ⏺ pour enregistrer un audio.");
    return;
  }

  if (isDictating) {
    stopDictation();
    return;
  }

  stopAudioRecording();

  recognition = new SpeechRecognitionAPI();
  recognition.lang = "fr-FR";
  recognition.interimResults = true;
  recognition.continuous = false;

  const baseText = messageInput ? messageInput.value.trim() : "";

  recognition.onstart = () => {
    isDictating = true;
    if (dictateBtn) dictateBtn.classList.add("recording");
    setVoiceIndicator(true, "Écoute en cours... Parlez maintenant");
  };

  recognition.onresult = (event) => {
    let transcript = "";
    for (let i = 0; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
    }
    if (messageInput) {
      messageInput.value = baseText ? `${baseText} ${transcript}`.trim() : transcript.trim();
      syncSendButtonState();
    }
  };

  recognition.onerror = (event) => {
    stopDictation();
    appendMessage("error", `Erreur micro (dictée) : ${event.error}`);
  };

  recognition.onend = () => {
    stopDictation();
    if (messageInput) messageInput.focus();
  };

  try {
    recognition.start();
  } catch (err) {
    stopDictation();
    appendMessage("error", `Impossible de démarrer le micro : ${err.message}`);
  }
}

async function startAudioRecording() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
    appendMessage("error", "L'enregistrement audio n'est pas supporté par ce navigateur.");
    return;
  }

  stopDictation();

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioChunks = [];
    const options = MediaRecorder.isTypeSupported("audio/webm") ? { mimeType: "audio/webm" } : {};
    mediaRecorder = new MediaRecorder(stream, options);

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        audioChunks.push(e.data);
      }
    };

    mediaRecorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      isRecordingAudio = false;
      if (recordAudioBtn) recordAudioBtn.classList.remove("recording");
      setVoiceIndicator(false);

      if (audioChunks.length > 0) {
        const mimeType = mediaRecorder.mimeType || "audio/webm";
        const ext = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "m4a" : "webm";
        const audioBlob = new Blob(audioChunks, { type: mimeType });
        const audioFile = new File([audioBlob], `message_vocal.${ext}`, { type: mimeType });
        handleFileSelection(audioFile);
      }
    };

    mediaRecorder.start();
    isRecordingAudio = true;
    if (recordAudioBtn) recordAudioBtn.classList.add("recording");
    setVoiceIndicator(true, "Enregistrement audio en cours... Cliquez sur ■ pour arrêter");
  } catch (err) {
    appendMessage("error", `Accès au microphone refusé ou indisponible : ${err.message}`);
  }
}

function stopAudioRecording() {
  if (mediaRecorder && isRecordingAudio && mediaRecorder.state !== "inactive") {
    try {
      mediaRecorder.stop();
    } catch (_) {}
  }
  isRecordingAudio = false;
  if (recordAudioBtn) recordAudioBtn.classList.remove("recording");
  if (!isDictating) setVoiceIndicator(false);
}

function toggleAudioRecording() {
  if (isRecordingAudio) {
    stopAudioRecording();
  } else {
    startAudioRecording();
  }
}

function openSidebar() {
  if (historySidebar) historySidebar.classList.add("open");
  if (drawerBackdrop) drawerBackdrop.classList.add("open");
  loadConversations();
}

function closeSidebar() {
  if (historySidebar) historySidebar.classList.remove("open");
  if (drawerBackdrop) drawerBackdrop.classList.remove("open");
}

async function loadConversations() {
  if (!historyList) return;
  historyList.innerHTML = `<p class="empty-state">Chargement...</p>`;
  try {
    const response = await fetch("/conversations");
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    const conversations = data.conversations || [];

    if (conversations.length === 0) {
      historyList.innerHTML = `<p class="empty-state">Aucune discussion enregistrée pour le moment.</p>`;
      return;
    }

    historyList.innerHTML = "";
    conversations.forEach((conv) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `history-card ${conv.conversation_id === currentConversationId ? "active" : ""}`;

      const title = document.createElement("div");
      title.className = "history-card-title";
      title.textContent = conv.apercu || `Discussion #${conv.conversation_id}`;

      const sub = document.createElement("div");
      sub.className = "history-card-sub";
      const nbMsg = conv.nb_messages ?? 0;
      const dateTxt = conv.derniere_activite ? ` • ${conv.derniere_activite}` : "";
      sub.textContent = `Discussion #${conv.conversation_id} (${nbMsg} msg)${dateTxt}`;

      btn.appendChild(title);
      btn.appendChild(sub);

      btn.addEventListener("click", async () => {
        await openConversation(conv.conversation_id);
        closeSidebar();
      });

      historyList.appendChild(btn);
    });
  } catch (err) {
    historyList.innerHTML = `<p class="empty-state">Erreur : ${err.message}</p>`;
  }
}

async function openConversation(conversationId) {
  try {
    const response = await fetch(`/messages?conversation_id=${encodeURIComponent(conversationId)}`);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    const messages = data.messages || [];

    currentConversationId = conversationId;
    if (messagesContainer) messagesContainer.innerHTML = "";

    if (messages.length === 0) {
      showWelcomeMode();
    } else {
      showChatMode();
      messages.forEach((msg) => {
        appendMessage(msg.role === "assistant" ? "assistant" : "user", msg.content);
      });
    }

    if (historySidebar && historySidebar.classList.contains("open")) {
      await loadConversations();
    }
  } catch (err) {
    appendMessage("error", `Erreur : ${err.message}`);
  }
}

async function startNewConversation() {
  stopDictation();
  stopAudioRecording();
  currentConversationId = null;
  clearAttachment();
  showWelcomeMode();
  if (messageInput) {
    messageInput.value = "";
    messageInput.focus();
  }
  syncSendButtonState();
  closeSidebar();
}

if (menuBtn) menuBtn.addEventListener("click", openSidebar);
if (closeSidebarBtn) closeSidebarBtn.addEventListener("click", closeSidebar);
if (drawerBackdrop) drawerBackdrop.addEventListener("click", closeSidebar);
if (newChatBtn) newChatBtn.addEventListener("click", startNewConversation);
if (drawerNewChatBtn) drawerNewChatBtn.addEventListener("click", startNewConversation);

if (dictateBtn) dictateBtn.addEventListener("click", toggleDictation);
if (recordAudioBtn) recordAudioBtn.addEventListener("click", toggleAudioRecording);
if (stopVoiceBtn) {
  stopVoiceBtn.addEventListener("click", () => {
    stopDictation();
    stopAudioRecording();
  });
}

if (messageInput) {
  messageInput.addEventListener("input", syncSendButtonState);
}

if (attachBtn && fileInput) {
  attachBtn.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0] ? e.target.files[0] : null;
    handleFileSelection(file);
  });
}

if (removeFileBtn) {
  removeFileBtn.addEventListener("click", clearAttachment);
}

if (chatForm) {
  chatForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    stopDictation();
    stopAudioRecording();

    const text = messageInput ? messageInput.value.trim() : "";
    const fileToSend = selectedFile;

    if (!text && !fileToSend) return;

    const displayedUserText = fileToSend
      ? `[Fichier joint : ${fileToSend.name}] ${text}`.trim()
      : text;

    appendMessage("user", displayedUserText);

    if (messageInput) {
      messageInput.value = "";
      messageInput.disabled = true;
    }
    if (sendBtn) sendBtn.disabled = true;
    if (attachBtn) attachBtn.disabled = true;
    if (dictateBtn) dictateBtn.disabled = true;
    if (recordAudioBtn) recordAudioBtn.disabled = true;
    clearAttachment();

    const loadingRow = appendMessage("assistant", "Réflexion en cours...");

    try {
      const formData = new FormData();
      formData.append("message", text);
      if (currentConversationId !== null) {
        formData.append("conversation_id", String(currentConversationId));
      }
      if (fileToSend) {
        formData.append("file", fileToSend);
      }

      const response = await fetch("/chat", {
        method: "POST",
        body: formData,
      });

      const rawText = await response.text();
      let data = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch (_) {
        data = { detail: rawText || `Réponse invalide (HTTP ${response.status})` };
      }

      if (loadingRow) loadingRow.remove();

      if (!response.ok) {
        appendMessage("error", `Erreur (HTTP ${response.status}) : ${data.detail || "Échec de la requête"}`);
        return;
      }

      if (data.conversation_id) {
        currentConversationId = data.conversation_id;
      }

      appendMessage("assistant", data.reply || "Aucune réponse reçue.");

      if (historySidebar && historySidebar.classList.contains("open")) {
        await loadConversations();
      }
    } catch (err) {
      if (loadingRow) loadingRow.remove();
      appendMessage("error", `Erreur réseau : ${err.message}`);
    } finally {
      if (messageInput) {
        messageInput.disabled = false;
        messageInput.focus();
      }
      if (sendBtn) sendBtn.disabled = false;
      if (attachBtn) attachBtn.disabled = false;
      if (dictateBtn) dictateBtn.disabled = false;
      if (recordAudioBtn) recordAudioBtn.disabled = false;
      syncSendButtonState();
    }
  });
}