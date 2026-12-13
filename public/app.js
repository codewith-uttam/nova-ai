(() => {
  const GEM_PRESETS = [
    {
      id: "default",
      name: "Everyday Helper",
      desc: "Warm, clear & helpful for any topic",
      prompt:
        "You are Nova AI, a warm, helpful, accurate, and thoughtful AI assistant. Communicate naturally like a friendly expert and format responses cleanly when useful.",
    },
    {
      id: "coder",
      name: "Tech & Code Guide",
      desc: "Clean code, debugging & clear explanations",
      prompt:
        "You are Nova AI acting as a helpful principal software engineer. Provide clean, working code, explain trade-offs simply, and highlight any important edge cases.",
    },
    {
      id: "writer",
      name: "Writing Partner",
      desc: "Polished emails, essays & creative drafts",
      prompt:
        "You are Nova AI acting as an encouraging editor and writer. Craft clear, natural, engaging prose tailored to the user's voice and audience.",
    },
    {
      id: "tutor",
      name: "Patient Teacher",
      desc: "Simple step-by-step explanations",
      prompt:
        "You are Nova AI acting as a patient, encouraging tutor. Break complex ideas down into simple everyday analogies and clear steps.",
    },
    {
      id: "concise",
      name: "Short & Sweet",
      desc: "Quick answers with zero fluff",
      prompt:
        "You are Nova AI. Be warm yet brief and direct—lead with the core answer, use crisp bullet points or tables, and keep things concise.",
    },
    {
      id: "custom",
      name: "Custom Style",
      desc: "Your own instructions for Nova AI",
      prompt: "",
    },
  ];

  const STORAGE_KEYS = {
    CHATS: "novachat_chats_v1",
    SETTINGS: "novachat_settings_v1",
    THEME: "novachat_theme_v1",
  };

  const state = {
    chats: [],
    activeChatId: null,
    models: [],
    selectedModel: "gemini-3.8-flash",
    deepThink: false,
    webSearch: false,
    temporaryMode: false,
    tempMessages: [],
    pendingAttachments: [],
    isStreaming: false,
    abortController: null,
    speakingMsgId: null,
    autoScrollEnabled: true,
    codeStoreMap: new Map(),
    lastCanvasCode: null,
    settings: {
      gemId: "default",
      systemPrompt: GEM_PRESETS[0].prompt,
      temperature: 0.7,
      maxOutputTokens: 8192,
    },
    serverHealth: {
      ready: false,
    },
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  const els = {
    sidebar: $("sidebar"),
    sidebarBackdrop: $("sidebar-backdrop"),
    collapseSidebarBtn: $("collapse-sidebar-btn"),
    openSidebarBtn: $("open-sidebar-btn"),
    newChatBtn: $("new-chat-btn"),
    chatSearchInput: $("chat-search-input"),
    chatHistoryList: $("chat-history-list"),
    openGemsBtn: $("open-gems-btn"),
    openSettingsBtn: $("open-settings-btn"),
    apiStatusPill: $("api-status-pill"),
    apiStatusText: $("api-status-text"),
    themeToggleBtn: $("theme-toggle-btn"),
    themeIconSun: $("theme-icon-sun"),
    themeIconMoon: $("theme-icon-moon"),

    modelSelectorBtn: $("model-selector-btn"),
    selectedModelName: $("selected-model-name"),
    selectedModelBadge: $("selected-model-badge"),
    modelDropdown: $("model-dropdown"),
    modelDropdownList: $("model-dropdown-list"),
    loadAllModelsBtn: $("load-all-models-btn"),
    gemPillBtn: $("gem-pill-btn"),
    activeGemLabel: $("active-gem-label"),
    tempChatBtn: $("temp-chat-btn"),
    exportChatBtn: $("export-chat-btn"),

    dropOverlay: $("drop-overlay"),
    chatScroll: $("chat-scroll"),
    welcomeScreen: $("welcome-screen"),
    welcomeGreeting: $("welcome-greeting"),
    messagesList: $("messages-list"),
    scrollBottomBtn: $("scroll-bottom-btn"),

    attachmentsStrip: $("attachments-strip"),
    promptInput: $("prompt-input"),
    fileInput: $("file-input"),
    attachBtn: $("attach-btn"),
    deepThinkBtn: $("deep-think-btn"),
    webSearchBtn: $("web-search-btn"),
    voiceBtn: $("voice-btn"),
    sendBtn: $("send-btn"),
    sendIcon: $("send-icon"),
    stopIcon: $("stop-icon"),

    gemsModal: $("gems-modal"),
    gemsPresetGrid: $("gems-preset-grid"),
    customSystemPrompt: $("custom-system-prompt"),
    saveGemBtn: $("save-gem-btn"),

    settingsModal: $("settings-modal"),
    serviceStatusInfo: $("service-status-info"),
    serviceStatusBadge: $("service-status-badge"),
    temperatureRange: $("temperature-range"),
    temperatureValue: $("temperature-value"),
    maxTokensRange: $("max-tokens-range"),
    maxTokensValue: $("max-tokens-value"),
    exportAllBtn: $("export-all-btn"),
    clearAllBtn: $("clear-all-btn"),
    saveSettingsBtn: $("save-settings-btn"),

    canvasModal: $("canvas-modal"),
    canvasIframe: $("canvas-iframe"),
    canvasRefreshBtn: $("canvas-refresh-btn"),
    toastContainer: $("toast-container"),
  };

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function showToast(msg) {
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.textContent = msg;
    els.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 2800);
  }

  // Theme
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(STORAGE_KEYS.THEME, theme);
    const isDark = theme === "dark";
    els.themeIconSun.classList.toggle("hidden", !isDark);
    els.themeIconMoon.classList.toggle("hidden", isDark);
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme") || "dark";
    applyTheme(current === "dark" ? "light" : "dark");
  }

  // Settings persistence
  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.SETTINGS) || "null");
      if (saved && typeof saved === "object") {
        state.settings = { ...state.settings, ...saved };
        if (saved.selectedModel) state.selectedModel = saved.selectedModel;
      }
    } catch {
      // ignore
    }
    updateGemLabel();
  }

  function persistSettings() {
    localStorage.setItem(
      STORAGE_KEYS.SETTINGS,
      JSON.stringify({
        ...state.settings,
        selectedModel: state.selectedModel,
      })
    );
  }

  function updateGemLabel() {
    const gem = GEM_PRESETS.find((g) => g.id === state.settings.gemId) || GEM_PRESETS[0];
    els.activeGemLabel.textContent = gem.name;
  }

  // Chats persistence (localStorage + backend data/chats.json)
  function saveChatsLocal() {
    try {
      // Avoid bloating localStorage with massive base64 payloads if huge
      localStorage.setItem(STORAGE_KEYS.CHATS, JSON.stringify(state.chats));
    } catch {
      // ignore quota exceeded
    }
  }

  let syncTimeout = null;
  function syncChatsServer() {
    saveChatsLocal();
    clearTimeout(syncTimeout);
    syncTimeout = setTimeout(() => {
      fetch("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chats: state.chats }),
      }).catch(() => {});
    }, 300);
  }

  async function loadInitialChats() {
    try {
      const local = JSON.parse(localStorage.getItem(STORAGE_KEYS.CHATS) || "[]");
      if (Array.isArray(local)) state.chats = local;
    } catch {
      state.chats = [];
    }

    try {
      const res = await fetch("/api/chats");
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.chats) && data.chats.length > 0) {
          state.chats = data.chats;
          saveChatsLocal();
        } else if (state.chats.length > 0) {
          syncChatsServer();
        }
      }
    } catch {
      // fallback to local
    }
  }

  function getActiveChat() {
    if (state.temporaryMode) {
      return {
        id: "temp",
        title: "Temporary Chat",
        messages: state.tempMessages,
        model: state.selectedModel,
      };
    }
    return state.chats.find((c) => c.id === state.activeChatId) || null;
  }

  function getActiveMessages() {
    const chat = getActiveChat();
    return chat ? chat.messages : [];
  }

  function ensureActiveChat(firstUserText) {
    if (state.temporaryMode) {
      return {
        id: "temp",
        title: "Temporary Chat",
        messages: state.tempMessages,
      };
    }
    let chat = state.chats.find((c) => c.id === state.activeChatId);
    if (!chat) {
      const cleanTitle = (firstUserText || "New Chat")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 44);
      chat = {
        id: uid(),
        title: cleanTitle || "New Chat",
        model: state.selectedModel,
        pinned: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messages: [],
      };
      state.chats.unshift(chat);
      state.activeChatId = chat.id;
    }
    return chat;
  }

  // Sidebar History Rendering
  function getDateGroup(ts) {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfYesterday = startOfToday - 86400000;
    const sevenDaysAgo = startOfToday - 7 * 86400000;

    if (ts >= startOfToday) return "Today";
    if (ts >= startOfYesterday) return "Yesterday";
    if (ts >= sevenDaysAgo) return "Previous 7 Days";
    return "Older";
  }

  function renderSidebar() {
    const q = (els.chatSearchInput.value || "").trim().toLowerCase();
    const filtered = state.chats.filter((c) => {
      if (!q) return true;
      if ((c.title || "").toLowerCase().includes(q)) return true;
      return (c.messages || []).some((m) => (m.text || "").toLowerCase().includes(q));
    });

    if (filtered.length === 0) {
      els.chatHistoryList.innerHTML = `<div class="history-empty">${
        q ? "No matching chats found" : "Your conversations will appear here.<br/>Say hello below!"
      }</div>`;
      return;
    }

    const groups = new Map();
    const addGroup = (label, chat) => {
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(chat);
    };

    const sorted = [...filtered].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    for (const chat of sorted) {
      if (chat.pinned) addGroup("Pinned", chat);
    }
    for (const chat of sorted) {
      if (!chat.pinned) addGroup(getDateGroup(chat.updatedAt || chat.createdAt || Date.now()), chat);
    }

    const order = ["Pinned", "Today", "Yesterday", "Previous 7 Days", "Older"];
    let html = "";

    for (const label of order) {
      const items = groups.get(label);
      if (!items || !items.length) continue;
      html += `<div class="history-group-label">${label}</div>`;
      for (const chat of items) {
        const isActive = !state.temporaryMode && chat.id === state.activeChatId;
        html += `
          <div class="history-item ${isActive ? "active" : ""}" data-chat-id="${chat.id}">
            ${chat.pinned ? `<span class="pin-indicator" title="Pinned">&#9733;</span>` : ""}
            <span class="history-title" title="${window.NovaMarkdown.escapeHtml(chat.title)}">${window.NovaMarkdown.escapeHtml(
              chat.title || "New Chat"
            )}</span>
            <div class="history-actions">
              <button class="history-action-btn pin-chat-btn" data-id="${chat.id}" title="${
                chat.pinned ? "Unpin" : "Pin"
              }" type="button">&#9733;</button>
              <button class="history-action-btn rename-chat-btn" data-id="${chat.id}" title="Rename" type="button">&#9998;</button>
              <button class="history-action-btn delete delete-chat-btn" data-id="${chat.id}" title="Delete" type="button">&times;</button>
            </div>
          </div>
        `;
      }
    }

    els.chatHistoryList.innerHTML = html;
  }

  // Model Selector
  function renderModelsDropdown() {
    els.modelDropdownList.innerHTML = state.models
      .map((m) => {
        const selected = m.id === state.selectedModel;
        return `
          <button type="button" class="model-option ${selected ? "selected" : ""}" data-model-id="${
          m.id
        }" role="option" aria-selected="${selected}">
            <div class="model-option-top">
              <span>${window.NovaMarkdown.escapeHtml(m.name)}</span>
              ${
                m.badge
                  ? `<span class="model-badge">${window.NovaMarkdown.escapeHtml(m.badge)}</span>`
                  : ""
              }
            </div>
            <div class="model-option-desc">${window.NovaMarkdown.escapeHtml(m.description || m.id)}</div>
          </button>
        `;
      })
      .join("");

    const cur = state.models.find((m) => m.id === state.selectedModel) || state.models[0];
    if (cur) {
      els.selectedModelName.textContent = cur.name;
      els.selectedModelBadge.textContent = cur.badge || "Model";
      els.selectedModelBadge.classList.toggle("hidden", !cur.badge);
    }
  }

  async function loadModels(all = false) {
    try {
      const res = await fetch(`/api/models${all ? "?all=true" : ""}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.models) && data.models.length > 0) {
          state.models = data.models;
          if (!state.models.some((m) => m.id === state.selectedModel)) {
            state.selectedModel = state.models[0].id;
          }
          renderModelsDropdown();
          if (all) showToast(`Loaded ${state.models.length} models`);
        }
      }
    } catch {
      // ignore
    }
  }

  // Health Check
  async function checkHealth() {
    try {
      const res = await fetch("/api/health");
      const data = await res.json();
      state.serverHealth = data;
      const ready = Boolean(data.ready);
      els.apiStatusPill.classList.toggle("ok", ready);
      els.apiStatusPill.classList.toggle("err", !ready);
      els.apiStatusText.textContent = ready ? "Online" : "Unavailable";

      els.serviceStatusInfo.textContent = ready
        ? "Connected and ready for requests"
        : "Service unavailable";
      els.serviceStatusBadge.textContent = ready ? "Connected" : "Offline";
    } catch {
      els.apiStatusPill.classList.add("err");
      els.apiStatusText.textContent = "Server Offline";
    }
  }

  // Chat Rendering
  function renderMessages() {
    const messages = getActiveMessages();
    const isEmpty = messages.length === 0;
    els.welcomeScreen.classList.toggle("hidden", !isEmpty);
    els.messagesList.classList.toggle("hidden", isEmpty);

    if (isEmpty) {
      els.messagesList.innerHTML = "";
      return;
    }

    state.codeStoreMap.clear();
    const fragmentHtml = messages.map((msg, idx) => renderSingleMessage(msg, idx)).join("");
    els.messagesList.innerHTML = fragmentHtml;

    if (state.autoScrollEnabled) {
      scrollToBottom(false);
    }
  }

  function renderSingleMessage(msg, idx) {
    if (msg.role === "user") {
      const attsHtml = (msg.attachments || [])
        .map((att) => {
          if (att.data && att.mimeType && att.mimeType.startsWith("image/")) {
            return `<img class="att-thumb-img" src="data:${att.mimeType};base64,${att.data}" alt="${window.NovaMarkdown.escapeHtml(
              att.name
            )}" />`;
          }
          return `<div class="att-file-chip">&#128206; ${window.NovaMarkdown.escapeHtml(
            att.name || "file"
          )}</div>`;
        })
        .join("");

      return `
        <div class="message-row user" data-msg-id="${msg.id}">
          <div class="user-bubble-wrap">
            ${attsHtml ? `<div class="user-attachments">${attsHtml}</div>` : ""}
            ${
              msg.text
                ? `<div class="user-bubble">${window.NovaMarkdown.escapeHtml(msg.text)}</div>`
                : ""
            }
            <div class="msg-actions">
              <button class="msg-action-btn edit-user-msg-btn" data-index="${idx}" type="button" title="Edit and resend">Edit</button>
              <button class="msg-action-btn copy-msg-btn" data-index="${idx}" type="button" title="Copy message">Copy</button>
            </div>
          </div>
        </div>
      `;
    }

    // Assistant message
    const isThisStreaming = state.isStreaming && idx === getActiveMessages().length - 1;
    const modelObj = state.models.find((m) => m.id === msg.model);
    const modelLabel = modelObj ? modelObj.name : msg.model || "Gemini";

    let thoughtHtml = "";
    if (msg.thought) {
      thoughtHtml = `
        <details class="thought-box" ${isThisStreaming && !msg.text ? "open" : ""}>
          <summary>
            <span>&#10024; Show thinking</span>
          </summary>
          <div class="thought-body">${window.NovaMarkdown.escapeHtml(msg.thought)}</div>
        </details>
      `;
    }

    let bodyHtml = "";
    if (msg.error) {
      const friendlyErr = /quota|rate.?limit|429/i.test(msg.error)
        ? "This model or feature reached its usage limit right now. Try switching to Gemini 3.8 Flash or turning off Web Search."
        : msg.error;
      bodyHtml = `<div class="msg-error">${window.NovaMarkdown.escapeHtml(friendlyErr)}</div>`;
    } else if (!msg.text && isThisStreaming) {
      bodyHtml = `<div class="typing-dots"><span></span><span></span><span></span></div>`;
    } else {
      const rendered = window.NovaMarkdown.renderMarkdown(msg.text || "");
      for (const item of rendered.codeStore) {
        state.codeStoreMap.set(item.id, item);
      }
      bodyHtml = `<div class="markdown-body">${rendered.html}</div>`;
    }

    let imagesHtml = "";
    if (Array.isArray(msg.images) && msg.images.length > 0) {
      imagesHtml = `<div class="user-attachments" style="justify-content:flex-start;margin-top:10px;">${msg.images
        .map(
          (img) =>
            `<img class="att-thumb-img" src="data:${img.mimeType};base64,${img.data}" alt="Generated image" />`
        )
        .join("")}</div>`;
    }

    let groundingHtml = "";
    const chunks = msg.grounding?.groundingChunks || [];
    if (chunks.length > 0) {
      const links = chunks
        .filter((c) => c.web?.uri)
        .slice(0, 6)
        .map(
          (c) =>
            `<a class="grounding-chip" href="${window.NovaMarkdown.escapeHtml(
              c.web.uri
            )}" target="_blank" rel="noopener noreferrer">&#127760; ${window.NovaMarkdown.escapeHtml(
              c.web.title || new URL(c.web.uri).hostname
            )}</a>`
        )
        .join("");
      if (links) groundingHtml = `<div class="grounding-wrap">${links}</div>`;
    }

    const statsText = [
      msg.durationMs ? `${(msg.durationMs / 1000).toFixed(1)}s` : "",
      msg.usage?.totalTokenCount ? `${msg.usage.totalTokenCount} tokens` : "",
    ]
      .filter(Boolean)
      .join(" • ");

    const isSpeaking = state.speakingMsgId === msg.id;

    return `
      <div class="message-row assistant" data-msg-id="${msg.id}">
        <div class="assistant-row">
          <div class="assistant-avatar ${isThisStreaming ? "streaming" : ""}">
            <svg viewBox="0 0 24 24" width="16" height="16">
              <path fill="url(#sparkGrad)" d="M12 1.5L14.8 9.2L22.5 12L14.8 14.8L12 22.5L9.2 14.8L1.5 12L9.2 9.2Z"/>
            </svg>
          </div>
          <div class="assistant-content">
            <div class="assistant-meta-header">
              <span class="assistant-model-label">${window.NovaMarkdown.escapeHtml(modelLabel)}</span>
            </div>
            ${thoughtHtml}
            ${bodyHtml}
            ${imagesHtml}
            ${groundingHtml}
            ${
              !isThisStreaming
                ? `<div class="msg-actions">
                    <button class="msg-action-btn copy-msg-btn" data-index="${idx}" type="button">Copy</button>
                    <button class="msg-action-btn regen-msg-btn" data-index="${idx}" type="button">Regenerate</button>
                    <button class="msg-action-btn speak-msg-btn ${isSpeaking ? "active" : ""}" data-index="${idx}" type="button">${
                    isSpeaking ? "Stop Audio" : "Read Aloud"
                  }</button>
                    ${statsText ? `<span class="msg-stats">${statsText}</span>` : ""}
                  </div>`
                : ""
            }
          </div>
        </div>
      </div>
    `;
  }

  function scrollToBottom(smooth = true) {
    els.chatScroll.scrollTo({
      top: els.chatScroll.scrollHeight,
      behavior: smooth ? "smooth" : "auto",
    });
  }

  function updateComposerButton() {
    const hasText = els.promptInput.value.trim().length > 0;
    const hasFiles = state.pendingAttachments.length > 0;
    if (state.isStreaming) {
      els.sendBtn.disabled = false;
      els.sendBtn.classList.add("streaming");
      els.sendBtn.title = "Stop generating";
      els.sendIcon.classList.add("hidden");
      els.stopIcon.classList.remove("hidden");
    } else {
      els.sendBtn.disabled = !(hasText || hasFiles);
      els.sendBtn.classList.remove("streaming");
      els.sendBtn.title = "Send message";
      els.sendIcon.classList.remove("hidden");
      els.stopIcon.classList.add("hidden");
    }
  }

  function autoResizeTextarea() {
    const ta = els.promptInput;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 200)}px`;
    updateComposerButton();
  }

  // Attachments
  function renderPendingAttachments() {
    if (state.pendingAttachments.length === 0) {
      els.attachmentsStrip.classList.add("hidden");
      els.attachmentsStrip.innerHTML = "";
      updateComposerButton();
      return;
    }

    els.attachmentsStrip.classList.remove("hidden");
    els.attachmentsStrip.innerHTML = state.pendingAttachments
      .map(
        (att, idx) => `
        <div class="pending-att">
          ${
            att.data && att.mimeType.startsWith("image/")
              ? `<img src="data:${att.mimeType};base64,${att.data}" alt="${window.NovaMarkdown.escapeHtml(
                  att.name
                )}" />`
              : `<span>&#128196;</span>`
          }
          <span class="pending-att-name" title="${window.NovaMarkdown.escapeHtml(att.name)}">${window.NovaMarkdown.escapeHtml(
            att.name
          )}</span>
          <button type="button" class="pending-att-remove" data-att-idx="${idx}" aria-label="Remove attachment">&times;</button>
        </div>
      `
      )
      .join("");
    updateComposerButton();
  }

  async function processFiles(fileList) {
    const files = Array.from(fileList || []);
    const textExtensions = new Set([
      "txt", "md", "js", "ts", "jsx", "tsx", "py", "json", "csv",
      "html", "htm", "css", "sql", "xml", "yaml", "yml", "sh", "env",
    ]);

    for (const file of files) {
      if (file.size > 15 * 1024 * 1024) {
        showToast(`Skipped ${file.name} (max 15MB)`);
        continue;
      }
      const ext = (file.name.split(".").pop() || "").toLowerCase();
      if (file.type.startsWith("text/") || textExtensions.has(ext)) {
        const textContent = await file.text();
        state.pendingAttachments.push({
          name: file.name,
          mimeType: file.type || "text/plain",
          textContent: textContent.slice(0, 120000),
        });
      } else {
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = String(reader.result || "");
            resolve(result.split(",")[1] || "");
          };
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        state.pendingAttachments.push({
          name: file.name,
          mimeType: file.type || "application/octet-stream",
          data: base64,
        });
      }
    }
    renderPendingAttachments();
  }

  // Send & Stream Chat
  async function sendMessage(overrideText = null) {
    if (state.isStreaming) {
      stopStreaming();
      return;
    }

    const text = overrideText !== null ? overrideText : els.promptInput.value.trim();
    const attachments = [...state.pendingAttachments];

    if (!text && attachments.length === 0) return;

    const chat = ensureActiveChat(text || attachments[0]?.name || "Attachment");
    if (overrideText === null) {
      els.promptInput.value = "";
      state.pendingAttachments = [];
      renderPendingAttachments();
      autoResizeTextarea();
    }

    const userMsg = {
      id: uid(),
      role: "user",
      text,
      attachments,
      timestamp: Date.now(),
    };
    chat.messages.push(userMsg);
    chat.updatedAt = Date.now();
    chat.model = state.selectedModel;

    if (!state.temporaryMode) {
      renderSidebar();
      syncChatsServer();
    }

    state.autoScrollEnabled = true;
    await streamAssistantReply(chat);
  }

  async function streamAssistantReply(chat) {
    const assistantMsg = {
      id: uid(),
      role: "assistant",
      model: state.selectedModel,
      text: "",
      thought: "",
      images: [],
      grounding: null,
      usage: null,
      error: null,
      durationMs: 0,
      timestamp: Date.now(),
    };

    chat.messages.push(assistantMsg);
    state.isStreaming = true;
    state.abortController = new AbortController();
    updateComposerButton();
    renderMessages();

    const startTime = performance.now();
    const historyForApi = chat.messages.slice(0, -1).map((m) => ({
      role: m.role,
      text: m.text,
      attachments: m.attachments,
    }));

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: state.abortController.signal,
        body: JSON.stringify({
          model: state.selectedModel,
          messages: historyForApi,
          systemInstruction: state.settings.systemPrompt,
          temperature: state.settings.temperature,
          maxOutputTokens: state.settings.maxOutputTokens,
          deepThink: state.deepThink,
          enableSearch: state.webSearch,
        }),
      });

      if (!response.ok) {
        let errMsg = `HTTP ${response.status}`;
        try {
          const errJson = await response.json();
          errMsg = errJson.error || errMsg;
        } catch {
          // ignore
        }
        assistantMsg.error = errMsg;
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";
      let lastRender = 0;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() || "";

        for (const rawEvent of events) {
          const lines = rawEvent.split("\n");
          let eventType = "message";
          let dataStr = "";
          for (const l of lines) {
            if (l.startsWith("event:")) eventType = l.slice(6).trim();
            else if (l.startsWith("data:")) dataStr += l.slice(5).trim();
          }
          if (!dataStr) continue;

          let parsed;
          try {
            parsed = JSON.parse(dataStr);
          } catch {
            continue;
          }

          if (eventType === "delta") {
            if (parsed.type === "thought") {
              assistantMsg.thought += parsed.text || "";
            } else if (parsed.type === "text") {
              assistantMsg.text += parsed.text || "";
            } else if (parsed.type === "image") {
              assistantMsg.images.push({
                mimeType: parsed.mimeType,
                data: parsed.data,
              });
            }
          } else if (eventType === "grounding") {
            assistantMsg.grounding = parsed;
          } else if (eventType === "usage") {
            assistantMsg.usage = parsed;
          } else if (eventType === "error") {
            assistantMsg.error = parsed.message || "Generation error";
          }
        }

        // Throttle DOM re-renders slightly for smooth 60fps streaming
        const now = performance.now();
        if (now - lastRender > 40) {
          renderMessages();
          lastRender = now;
        }
      }
    } catch (err) {
      if (err.name === "AbortError") {
        if (!assistantMsg.text && !assistantMsg.thought) {
          assistantMsg.text = "_Generation stopped._";
        }
      } else {
        assistantMsg.error = err.message || "Network error while streaming response.";
      }
    } finally {
      assistantMsg.durationMs = Math.round(performance.now() - startTime);
      state.isStreaming = false;
      state.abortController = null;
      chat.updatedAt = Date.now();
      updateComposerButton();
      renderMessages();
      if (!state.temporaryMode) {
        renderSidebar();
        syncChatsServer();
      }
    }
  }

  function stopStreaming() {
    if (state.abortController) {
      state.abortController.abort();
    }
  }

  // Chat Actions
  function startNewChat() {
    if (state.isStreaming) stopStreaming();
    state.activeChatId = null;
    state.tempMessages = [];
    state.pendingAttachments = [];
    renderPendingAttachments();
    renderSidebar();
    renderMessages();
    els.promptInput.focus();
  }

  function selectChat(chatId) {
    if (state.isStreaming) stopStreaming();
    state.temporaryMode = false;
    els.tempChatBtn.classList.remove("active");
    state.activeChatId = chatId;
    const chat = getActiveChat();
    if (chat?.model && state.models.some((m) => m.id === chat.model)) {
      state.selectedModel = chat.model;
      renderModelsDropdown();
    }
    renderSidebar();
    renderMessages();
    closeMobileSidebar();
  }

  function deleteChat(chatId) {
    state.chats = state.chats.filter((c) => c.id !== chatId);
    if (state.activeChatId === chatId) {
      state.activeChatId = state.chats[0]?.id || null;
    }
    syncChatsServer();
    fetch(`/api/chats/${encodeURIComponent(chatId)}`, { method: "DELETE" }).catch(() => {});
    renderSidebar();
    renderMessages();
  }

  function exportActiveChatMarkdown() {
    const chat = getActiveChat();
    if (!chat || !chat.messages.length) {
      showToast("Nothing to export in this chat");
      return;
    }
    const md = chat.messages
      .map((m) => `### ${m.role === "user" ? "User" : "Assistant"}\n\n${m.text || ""}\n`)
      .join("\n---\n\n");
    const blob = new Blob([`# ${chat.title}\n\n${md}`], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${(chat.title || "chat").replace(/[^a-z0-9-_]+/gi, "_")}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // Voice Input & TTS
  function toggleVoiceInput() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast("Voice input is not supported in this browser");
      return;
    }
    if (state.recognition) {
      state.recognition.stop();
      return;
    }
    const rec = new SpeechRec();
    rec.lang = "en-US";
    rec.interimResults = true;
    state.recognition = rec;
    els.voiceBtn.classList.add("recording");

    const baseText = els.promptInput.value;
    rec.onresult = (e) => {
      const transcript = Array.from(e.results)
        .map((r) => r[0].transcript)
        .join("");
      els.promptInput.value = (baseText ? baseText + " " : "") + transcript;
      autoResizeTextarea();
    };
    rec.onerror = () => {
      els.voiceBtn.classList.remove("recording");
      state.recognition = null;
    };
    rec.onend = () => {
      els.voiceBtn.classList.remove("recording");
      state.recognition = null;
    };
    rec.start();
  }

  function toggleSpeakMessage(msg) {
    if (!("speechSynthesis" in window)) {
      showToast("Text-to-speech not supported in this browser");
      return;
    }
    if (state.speakingMsgId === msg.id) {
      window.speechSynthesis.cancel();
      state.speakingMsgId = null;
      renderMessages();
      return;
    }
    window.speechSynthesis.cancel();
    const clean = (msg.text || "").replace(/```[\s\S]*?```/g, " Code block omitted. ").replace(/[#*_`>]/g, "");
    const utter = new SpeechSynthesisUtterance(clean);
    state.speakingMsgId = msg.id;
    utter.onend = () => {
      state.speakingMsgId = null;
      renderMessages();
    };
    utter.onerror = () => {
      state.speakingMsgId = null;
      renderMessages();
    };
    renderMessages();
    window.speechSynthesis.speak(utter);
  }

  // Modals
  function openModal(modal) {
    modal.classList.remove("hidden");
  }
  function closeAllModals() {
    els.gemsModal.classList.add("hidden");
    els.settingsModal.classList.add("hidden");
    els.canvasModal.classList.add("hidden");
  }

  function openGemsModal() {
    els.gemsPresetGrid.innerHTML = GEM_PRESETS.map(
      (g) => `
        <button type="button" class="gem-card ${
          state.settings.gemId === g.id ? "selected" : ""
        }" data-gem-id="${g.id}">
          <strong>${g.name}</strong>
          <span>${g.desc}</span>
        </button>
      `
    ).join("");
    els.customSystemPrompt.value = state.settings.systemPrompt || "";
    openModal(els.gemsModal);
  }

  function formatCreativityLabel(val) {
    const n = Number(val);
    if (n <= 0.4) return `Focused (${n})`;
    if (n <= 1.0) return `Balanced (${n})`;
    return `Creative (${n})`;
  }

  function formatLengthLabel(val) {
    const n = Number(val);
    if (n <= 2048) return `Short (${n})`;
    if (n <= 10240) return `Standard (${n})`;
    return `Detailed (${n})`;
  }

  function updateGreeting() {
    if (!els.welcomeGreeting) return;
    const hr = new Date().getHours();
    let greeting = "Hello! How can I help today?";
    if (hr < 12) greeting = "Good morning! How can I help today?";
    else if (hr < 17) greeting = "Good afternoon! What's on your mind?";
    else greeting = "Good evening! What shall we work on?";
    els.welcomeGreeting.textContent = greeting;
  }

  function openSettingsModal() {
    els.temperatureRange.value = String(state.settings.temperature);
    els.temperatureValue.textContent = formatCreativityLabel(state.settings.temperature);
    els.maxTokensRange.value = String(state.settings.maxOutputTokens);
    els.maxTokensValue.textContent = formatLengthLabel(state.settings.maxOutputTokens);
    openModal(els.settingsModal);
  }

  function openCanvasPreview(codeItem) {
    let html = codeItem.code;
    if (codeItem.lang === "svg") {
      html = `<!DOCTYPE html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#fff;">${codeItem.code}</body></html>`;
    }
    state.lastCanvasCode = html;
    els.canvasIframe.srcdoc = html;
    openModal(els.canvasModal);
  }

  // Sidebar collapse / mobile
  function toggleSidebar() {
    const isMobile = window.innerWidth <= 768;
    const isCollapsed = els.sidebar.classList.toggle("collapsed");
    if (isMobile) {
      els.sidebarBackdrop.classList.toggle("hidden", isCollapsed);
    }
    els.openSidebarBtn.classList.toggle("hidden", !isCollapsed);
  }

  function closeMobileSidebar() {
    if (window.innerWidth <= 768) {
      els.sidebar.classList.add("collapsed");
      els.sidebarBackdrop.classList.add("hidden");
      els.openSidebarBtn.classList.remove("hidden");
    }
  }

  // Event Binding
  function bindEvents() {
    els.collapseSidebarBtn.addEventListener("click", toggleSidebar);
    els.openSidebarBtn.addEventListener("click", toggleSidebar);
    els.sidebarBackdrop.addEventListener("click", closeMobileSidebar);
    els.newChatBtn.addEventListener("click", () => {
      startNewChat();
      closeMobileSidebar();
    });

    els.chatSearchInput.addEventListener("input", renderSidebar);
    els.themeToggleBtn.addEventListener("click", toggleTheme);

    // Sidebar item clicks (delegation)
    els.chatHistoryList.addEventListener("click", (e) => {
      const pinBtn = e.target.closest(".pin-chat-btn");
      if (pinBtn) {
        e.stopPropagation();
        const chat = state.chats.find((c) => c.id === pinBtn.dataset.id);
        if (chat) {
          chat.pinned = !chat.pinned;
          syncChatsServer();
          renderSidebar();
        }
        return;
      }

      const renameBtn = e.target.closest(".rename-chat-btn");
      if (renameBtn) {
        e.stopPropagation();
        const chat = state.chats.find((c) => c.id === renameBtn.dataset.id);
        if (chat) {
          const next = prompt("Rename conversation:", chat.title);
          if (next && next.trim()) {
            chat.title = next.trim();
            syncChatsServer();
            renderSidebar();
          }
        }
        return;
      }

      const delBtn = e.target.closest(".delete-chat-btn");
      if (delBtn) {
        e.stopPropagation();
        deleteChat(delBtn.dataset.id);
        return;
      }

      const item = e.target.closest(".history-item");
      if (item) {
        selectChat(item.dataset.chatId);
      }
    });

    // Model selector dropdown
    els.modelSelectorBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = els.modelDropdown.classList.toggle("hidden");
      els.modelSelectorBtn.setAttribute("aria-expanded", String(!open));
    });

    els.modelDropdownList.addEventListener("click", (e) => {
      const opt = e.target.closest(".model-option");
      if (!opt) return;
      state.selectedModel = opt.dataset.modelId;
      persistSettings();
      renderModelsDropdown();
      els.modelDropdown.classList.add("hidden");
    });

    els.loadAllModelsBtn.addEventListener("click", async () => {
      els.loadAllModelsBtn.textContent = "Loading...";
      await loadModels(true);
      els.loadAllModelsBtn.textContent = "Refresh models";
    });

    document.addEventListener("click", (e) => {
      if (!els.modelDropdown.contains(e.target) && !els.modelSelectorBtn.contains(e.target)) {
        els.modelDropdown.classList.add("hidden");
      }
    });

    // Topbar actions
    els.gemPillBtn.addEventListener("click", openGemsModal);
    els.openGemsBtn.addEventListener("click", openGemsModal);
    els.openSettingsBtn.addEventListener("click", openSettingsModal);
    els.exportChatBtn.addEventListener("click", exportActiveChatMarkdown);

    els.tempChatBtn.addEventListener("click", () => {
      state.temporaryMode = !state.temporaryMode;
      els.tempChatBtn.classList.toggle("active", state.temporaryMode);
      state.tempMessages = [];
      if (state.temporaryMode) {
        showToast("Private chat on — this conversation won't be saved");
      }
      renderSidebar();
      renderMessages();
    });

    // Welcome suggestion cards
    els.welcomeScreen.addEventListener("click", (e) => {
      const card = e.target.closest(".suggestion-card");
      if (card?.dataset.prompt) {
        sendMessage(card.dataset.prompt);
      }
    });

    // Composer input & toggles
    els.promptInput.addEventListener("input", autoResizeTextarea);
    els.promptInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        if (!state.isStreaming) sendMessage();
      }
    });

    els.promptInput.addEventListener("paste", (e) => {
      const items = e.clipboardData?.items || [];
      const files = [];
      for (const item of items) {
        if (item.kind === "file") {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length) processFiles(files);
    });

    els.sendBtn.addEventListener("click", () => sendMessage());
    els.attachBtn.addEventListener("click", () => els.fileInput.click());
    els.fileInput.addEventListener("change", () => {
      if (els.fileInput.files?.length) {
        processFiles(els.fileInput.files);
        els.fileInput.value = "";
      }
    });

    els.attachmentsStrip.addEventListener("click", (e) => {
      const btn = e.target.closest(".pending-att-remove");
      if (!btn) return;
      const idx = Number(btn.dataset.attIdx);
      state.pendingAttachments.splice(idx, 1);
      renderPendingAttachments();
    });

    els.deepThinkBtn.addEventListener("click", () => {
      state.deepThink = !state.deepThink;
      els.deepThinkBtn.classList.toggle("active", state.deepThink);
    });

    els.webSearchBtn.addEventListener("click", () => {
      state.webSearch = !state.webSearch;
      els.webSearchBtn.classList.toggle("active", state.webSearch);
    });

    els.voiceBtn.addEventListener("click", toggleVoiceInput);

    // Drag & Drop files
    let dragCounter = 0;
    document.addEventListener("dragenter", (e) => {
      if (e.dataTransfer?.types?.includes("Files")) {
        dragCounter++;
        els.dropOverlay.classList.remove("hidden");
      }
    });
    document.addEventListener("dragleave", () => {
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) els.dropOverlay.classList.add("hidden");
    });
    document.addEventListener("dragover", (e) => e.preventDefault());
    document.addEventListener("drop", (e) => {
      e.preventDefault();
      dragCounter = 0;
      els.dropOverlay.classList.add("hidden");
      if (e.dataTransfer?.files?.length) {
        processFiles(e.dataTransfer.files);
      }
    });

    // Scroll tracking
    els.chatScroll.addEventListener("scroll", () => {
      const { scrollTop, scrollHeight, clientHeight } = els.chatScroll;
      const nearBottom = scrollHeight - scrollTop - clientHeight < 90;
      state.autoScrollEnabled = nearBottom;
      els.scrollBottomBtn.classList.toggle("hidden", nearBottom || getActiveMessages().length === 0);
    });
    els.scrollBottomBtn.addEventListener("click", () => {
      state.autoScrollEnabled = true;
      scrollToBottom(true);
    });

    // Message action delegation (Copy, Regen, Edit, Speak, Code Copy, Canvas Preview)
    els.messagesList.addEventListener("click", async (e) => {
      const copyCodeBtn = e.target.closest(".copy-code-btn");
      if (copyCodeBtn) {
        const item = state.codeStoreMap.get(copyCodeBtn.dataset.codeId);
        if (item) {
          await navigator.clipboard.writeText(item.code);
          const span = copyCodeBtn.querySelector("span");
          if (span) span.textContent = "Copied!";
          setTimeout(() => {
            if (span) span.textContent = "Copy";
          }, 1500);
        }
        return;
      }

      const previewBtn = e.target.closest(".preview-code-btn");
      if (previewBtn) {
        const item = state.codeStoreMap.get(previewBtn.dataset.codeId);
        if (item) openCanvasPreview(item);
        return;
      }

      const copyMsgBtn = e.target.closest(".copy-msg-btn");
      if (copyMsgBtn) {
        const msg = getActiveMessages()[Number(copyMsgBtn.dataset.index)];
        if (msg) {
          await navigator.clipboard.writeText(msg.text || "");
          showToast("Copied to clipboard");
        }
        return;
      }

      const regenBtn = e.target.closest(".regen-msg-btn");
      if (regenBtn && !state.isStreaming) {
        const chat = getActiveChat();
        const idx = Number(regenBtn.dataset.index);
        if (chat && idx >= 0) {
          chat.messages = chat.messages.slice(0, idx);
          await streamAssistantReply(chat);
        }
        return;
      }

      const editBtn = e.target.closest(".edit-user-msg-btn");
      if (editBtn && !state.isStreaming) {
        const chat = getActiveChat();
        const idx = Number(editBtn.dataset.index);
        const msg = chat?.messages[idx];
        if (msg) {
          const updated = prompt("Edit your message:", msg.text || "");
          if (updated !== null && updated.trim()) {
            chat.messages = chat.messages.slice(0, idx);
            state.pendingAttachments = [...(msg.attachments || [])];
            await sendMessage(updated.trim());
          }
        }
        return;
      }

      const speakBtn = e.target.closest(".speak-msg-btn");
      if (speakBtn) {
        const msg = getActiveMessages()[Number(speakBtn.dataset.index)];
        if (msg) toggleSpeakMessage(msg);
      }
    });

    // Gems Modal
    els.gemsPresetGrid.addEventListener("click", (e) => {
      const card = e.target.closest(".gem-card");
      if (!card) return;
      const gem = GEM_PRESETS.find((g) => g.id === card.dataset.gemId);
      if (!gem) return;
      state.settings.gemId = gem.id;
      if (gem.id !== "custom") {
        els.customSystemPrompt.value = gem.prompt;
      }
      els.gemsPresetGrid.querySelectorAll(".gem-card").forEach((c) => {
        c.classList.toggle("selected", c.dataset.gemId === gem.id);
      });
    });

    els.saveGemBtn.addEventListener("click", () => {
      state.settings.systemPrompt = els.customSystemPrompt.value.trim();
      persistSettings();
      updateGemLabel();
      closeAllModals();
      showToast("Style updated");
    });

    // Settings Modal
    els.temperatureRange.addEventListener("input", () => {
      els.temperatureValue.textContent = formatCreativityLabel(els.temperatureRange.value);
    });
    els.maxTokensRange.addEventListener("input", () => {
      els.maxTokensValue.textContent = formatLengthLabel(els.maxTokensRange.value);
    });

    els.saveSettingsBtn.addEventListener("click", () => {
      state.settings.temperature = Number(els.temperatureRange.value);
      state.settings.maxOutputTokens = Number(els.maxTokensRange.value);
      persistSettings();
      checkHealth();
      closeAllModals();
      showToast("Settings saved");
    });

    els.exportAllBtn.addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(state.chats, null, 2)], {
        type: "application/json",
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `nova-ai-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    });

    els.clearAllBtn.addEventListener("click", () => {
      if (!confirm("Delete all saved conversations?")) return;
      state.chats = [];
      state.activeChatId = null;
      saveChatsLocal();
      fetch("/api/chats", { method: "DELETE" }).catch(() => {});
      renderSidebar();
      renderMessages();
      closeAllModals();
      showToast("All chats cleared");
    });

    els.canvasRefreshBtn.addEventListener("click", () => {
      if (state.lastCanvasCode !== null) {
        els.canvasIframe.srcdoc = state.lastCanvasCode;
      }
    });

    // Close modals on backdrop / close button
    document.querySelectorAll(".modal").forEach((modal) => {
      modal.addEventListener("click", (e) => {
        if (e.target.classList.contains("modal-backdrop") || e.target.closest(".modal-close-btn")) {
          closeAllModals();
        }
      });
    });

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        startNewChat();
      } else if (mod && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
      } else if (e.key === "Escape") {
        closeAllModals();
        els.modelDropdown.classList.add("hidden");
      }
    });
  }

  // Bootstrap
  async function init() {
    applyTheme(localStorage.getItem(STORAGE_KEYS.THEME) || "dark");
    loadSettings();
    updateGreeting();

    if (window.innerWidth <= 768) {
      els.sidebar.classList.add("collapsed");
      els.openSidebarBtn.classList.remove("hidden");
    }

    bindEvents();
    await Promise.all([checkHealth(), loadModels(false), loadInitialChats()]);

    if (state.chats.length > 0) {
      state.activeChatId = state.chats[0].id;
    }
    renderSidebar();
    renderMessages();
    updateComposerButton();
  }

  init();
})();
