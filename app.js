// Estado global
let authToken = null;
let currentProjectId = null;
let cookieString = null;
let chatHistory = [];
let isProcessing = false;
let browserSessionId = null;

// Inicialização
document.addEventListener('DOMContentLoaded', () => {
  checkSavedSession();
  setupQRReader();
  setupChatListeners();
  generateBrowserSessionId();
});

function generateBrowserSessionId() {
  browserSessionId = localStorage.getItem('browserSessionId') || 
    'bss_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  localStorage.setItem('browserSessionId', browserSessionId);
}

// ============================================
// SINCRONIZAÇÃO (mantém igual)
// ============================================
function checkSavedSession() {
  const token = localStorage.getItem('lovable_token');
  const projectId = localStorage.getItem('lovable_projectId');
  const cookies = localStorage.getItem('lovable_cookies');
  
  if (token && projectId) {
    authToken = token;
    currentProjectId = projectId;
    cookieString = cookies || '';
    showChatScreen();
    loadChatHistory();
  }
}

function setupQRReader() {
  const qrInput = document.getElementById('qr-file-input');
  if (qrInput) {
    qrInput.addEventListener('change', handleQRFile);
  }
}

async function handleQRFile(event) {
  const file = event.target.files[0];
  if (!file) return;
  
  showSyncStatus('Processando QR Code...', '');
  
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.getElementById('qr-canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(imageData.data, canvas.width, canvas.height);
    
    if (code && code.data) {
      await processSyncCode(code.data);
    } else {
      showSyncStatus('❌ QR Code não detectado', 'error');
    }
  } catch (error) {
    showSyncStatus('❌ Erro ao ler QR Code', 'error');
  }
}

async function syncFromCode() {
  const code = document.getElementById('sync-code-input').value.trim();
  if (!code) {
    showSyncStatus('❌ Cole o código de sincronização', 'error');
    return;
  }
  await processSyncCode(code);
}

async function processSyncCode(encoded) {
  try {
    const decoded = JSON.parse(atob(encoded));
    
    if (decoded.expires && decoded.expires < Date.now()) {
      showSyncStatus('❌ Código expirado! Gere um novo no PC.', 'error');
      return;
    }
    
    if (!decoded.token || !decoded.projectId) {
      showSyncStatus('❌ Código inválido', 'error');
      return;
    }
    
    localStorage.setItem('lovable_token', decoded.token);
    localStorage.setItem('lovable_projectId', decoded.projectId);
    if (decoded.cookieString) {
      localStorage.setItem('lovable_cookies', decoded.cookieString);
    }
    
    authToken = decoded.token;
    currentProjectId = decoded.projectId;
    cookieString = decoded.cookieString || '';
    
    showSyncStatus('✅ Sincronizado com sucesso!', 'success');
    
    setTimeout(() => {
      showChatScreen();
      loadChatHistory();
    }, 1000);
    
  } catch (error) {
    showSyncStatus('❌ Código inválido', 'error');
  }
}

function showSyncStatus(message, type) {
  const status = document.getElementById('sync-status');
  status.textContent = message;
  status.className = 'sync-status ' + (type || '');
  if (type === 'success') {
    setTimeout(() => { status.className = 'sync-status'; }, 3000);
  }
}

// ============================================
// CHAT
// ============================================
function showChatScreen() {
  document.getElementById('sync-screen').style.display = 'none';
  document.getElementById('chat-screen').style.display = 'flex';
  document.getElementById('project-id-display').textContent = 
    'Projeto: ' + (currentProjectId || '---').slice(0, 8) + '...';
}

function showSyncScreen() {
  document.getElementById('sync-screen').style.display = 'flex';
  document.getElementById('chat-screen').style.display = 'none';
}

function loadChatHistory() {
  const key = 'chat_' + currentProjectId;
  const saved = localStorage.getItem(key);
  chatHistory = saved ? JSON.parse(saved) : [];
  renderChatHistory();
}

function saveChatHistory() {
  const key = 'chat_' + currentProjectId;
  localStorage.setItem(key, JSON.stringify(chatHistory));
}

function renderChatHistory() {
  const list = document.getElementById('messages-list');
  list.innerHTML = '';
  chatHistory.forEach(msg => {
    const el = createMessageElement(msg.content, msg.type);
    list.appendChild(el);
  });
  scrollToBottom();
}

function addMessage(content, type) {
  const list = document.getElementById('messages-list');
  const el = createMessageElement(content, type);
  list.appendChild(el);
  scrollToBottom();
  
  chatHistory.push({ content, type, timestamp: Date.now() });
  saveChatHistory();
}

function createMessageElement(content, type) {
  const div = document.createElement('div');
  div.className = 'message ' + type;
  div.textContent = content;
  return div;
}

function scrollToBottom() {
  const container = document.getElementById('messages-container');
  setTimeout(() => { container.scrollTop = container.scrollHeight; }, 100);
}

function setupChatListeners() {
  document.getElementById('send-btn').addEventListener('click', sendMessage);
  document.getElementById('back-button').addEventListener('click', showSyncScreen);
  document.getElementById('clear-chat-btn').addEventListener('click', clearChat);
  
  const input = document.getElementById('message-input');
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  
  document.getElementById('file-input').addEventListener('change', handleFileUpload);
}

async function sendMessage() {
  if (isProcessing) return;
  
  const input = document.getElementById('message-input');
  const message = input.value.trim();
  if (!message) return;
  
  isProcessing = true;
  input.value = '';
  
  addMessage(message, 'user');
  
  // Mostra loading
  const loadingMsg = createMessageElement('⏳ Pensando...', 'ai loading');
  document.getElementById('messages-list').appendChild(loadingMsg);
  scrollToBottom();
  
  try {
    const response = await sendToLovable(message);
    loadingMsg.remove();
    addMessage(response, 'ai');
    updateStatus('✅ Enviado com sucesso', 'success');
  } catch (error) {
    loadingMsg.remove();
    addMessage('❌ Erro: ' + error.message, 'ai');
    updateStatus('Erro: ' + error.message, 'error');
  } finally {
    isProcessing = false;
  }
}

async function sendToLovable(message) {
  if (!authToken || !currentProjectId) {
    throw new Error('Não sincronizado. Volte e escaneie o QR Code.');
  }
  
  const ids = generateMessageIds();
  
  const messageBody = {
    id: ids.userMessageId,
    message: message,
    files: [],
    selected_elements: [],
    chat_only: false,
    optimisticImageUrls: [],
    intent: "fix_error",
    message_intent_metadata: {
      fix_error_metadata: {
        errors: [{
          error_type: "build",
          error_message: "",
          build_event_id: "main:agent#" + generateRandomId(12) + "#bld:" + generateRandomId(8)
        }]
      }
    },
    contains_error: true,
    error_ids: ["main:agent#" + generateRandomId(12) + "#bld:" + generateRandomId(8)],
    ai_message_id: ids.aiMessageId,
    thread_id: "main",
    current_page: "/",
    current_viewport_width: 390,
    current_viewport_height: 844,
    current_viewport_dpr: 3,
    view: "preview",
    view_description: "The user is currently viewing the preview.",
    model: null,
    network_requests: [],
    runtime_errors: [],
    integration_metadata: {
      browser: {
        preview_viewport_width: 390,
        preview_viewport_height: 844,
        is_logged_out: false
      }
    }
  };

  console.log('[PWA] Enviando mensagem...', {
    projectId: currentProjectId.slice(0, 8) + '...',
    messagePreview: message.slice(0, 50)
  });

  const response = await fetch(
    `https://api.lovable.dev/projects/${currentProjectId}/chat`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${authToken}`,
        'Origin': 'https://lovable.dev',
        'Referer': 'https://lovable.dev/',
        'Cookie': cookieString || '',
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/122.0.0.0 Mobile Safari/537.36',
        'x-client-git-sha': '04b3668677038d15039de65e27688c38ab80e9ab',
        'x-browser-session-id': browserSessionId || '',
        'x-lov-platform': '{"platform":"web","version":"96d78a825f60be3df0ab1bd832c8f511eb4b5775"}'
      },
      body: JSON.stringify(messageBody)
    }
  );

  console.log('[PWA] Resposta:', response.status);

  if (!response.ok) {
    let errorMsg = `Erro ${response.status}`;
    try {
      const errorData = await response.json();
      errorMsg = errorData.message || errorData.error || errorMsg;
    } catch (e) {
      const errorText = await response.text();
      if (errorText) errorMsg = errorText.slice(0, 100);
    }
    throw new Error(errorMsg);
  }

  try {
    const data = await response.json();
    
    if (data.messages && data.messages.length > 0) {
      const aiMsg = data.messages.find(m => m.id === ids.aiMessageId);
      return aiMsg?.content || data.messages[data.messages.length - 1]?.content || 'Resposta recebida!';
    }
    
    return data.message || data.content || data.text || '✅ Mensagem enviada! Verifique no PC.';
  } catch (parseError) {
    console.error('Erro ao parsear resposta:', parseError);
    return '✅ Mensagem enviada! A resposta aparecerá no Lovable.';
  }
}

async function handleFileUpload(event) {
  const files = Array.from(event.target.files);
  for (const file of files) {
    const previews = document.getElementById('file-previews');
    const preview = document.createElement('div');
    preview.className = 'file-preview';
    preview.innerHTML = `
      <span>📄</span>
      <span style="flex:1;font-size:11px;">${file.name}</span>
      <button class="remove-btn" onclick="this.parentElement.remove()">×</button>
    `;
    previews.appendChild(preview);
  }
  event.target.value = '';
}

function clearChat() {
  if (confirm('Limpar histórico?')) {
    chatHistory = [];
    localStorage.removeItem('chat_' + currentProjectId);
    document.getElementById('messages-list').innerHTML = '';
    addMessage('Olá! Como posso ajudar?', 'ai');
  }
}

function updateStatus(message, type) {
  const bar = document.getElementById('status-bar');
  bar.textContent = message;
  bar.className = 'status-bar ' + (type || '');
  if (type === 'success') {
    setTimeout(() => { bar.textContent = ''; bar.className = 'status-bar'; }, 5000);
  }
}

// Utilitários
function generateRandomId(length = 10) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

function generateRandomHex(bytes) {
  const array = new Uint8Array(bytes);
  crypto.getRandomValues(array);
  return Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
}

function generateMessageIds() {
  const r = generateRandomHex(3);
  const r2 = generateRandomHex(2);
  return {
    userMessageId: 'umsg_01ktevtptd' + r2 + 's0d2' + r + 'x8cq70a' + generateRandomId(4),
    aiMessageId: 'aimsg_01ktevtpvh' + r + '7n2rj62vz7'
  };
}
