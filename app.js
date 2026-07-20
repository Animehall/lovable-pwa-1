// Estado global
let authToken = null;
let currentProjectId = null;
let cookieString = null;
let chatHistory = [];
let isProcessing = false;

// Inicialização
document.addEventListener('DOMContentLoaded', () => {
  checkSavedSession();
  setupQRReader();
  setupChatListeners();
});

// ============================================
// SINCRONIZAÇÃO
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
      showSyncStatus('❌ QR Code não detectado. Tente novamente.', 'error');
    }
  } catch (error) {
    showSyncStatus('❌ Erro ao ler QR Code: ' + error.message, 'error');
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
    
    // Salva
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
    showSyncStatus('❌ Código inválido ou corrompido', 'error');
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
  
  const loadingEl = createMessageElement('Pensando...', 'ai loading');
  loadingEl.querySelector('.message')?.classList.add('loading');
  document.getElementById('messages-list').appendChild(loadingEl);
  
  try {
    const response = await sendToLovable(message);
    loadingEl.remove();
    addMessage(response, 'ai');
    updateStatus('Enviado com sucesso', 'success');
  } catch (error) {
    loadingEl.remove();
    updateStatus('Erro: ' + error.message, 'error');
  } finally {
    isProcessing = false;
  }
}

async function sendToLovable(message) {
  const messageBody = {
    id: 'umsg_' + Date.now().toString(36),
    message: message,
    files: [],
    selected_elements: [],
    chat_only: false,
    thread_id: 'main',
    current_page: '/',
    view: 'preview'
  };
  
  const response = await fetch(
    `https://api.lovable.dev/projects/${currentProjectId}/chat`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${authToken}`,
        'Cookie': cookieString,
        'Origin': 'https://lovable.dev',
        'Referer': 'https://lovable.dev/'
      },
      body: JSON.stringify(messageBody)
    }
  );
  
  if (!response.ok) {
    throw new Error('Erro ' + response.status);
  }
  
  try {
    const data = await response.json();
    return data.message || data.content || 'Resposta recebida!';
  } catch {
    return 'Resposta recebida com sucesso!';
  }
}

async function handleFileUpload(event) {
  const files = Array.from(event.target.files);
  for (const file of files) {
    // Preview simples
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