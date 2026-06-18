/* ===== State ===== */
let state = {
  config: null,
  history: [],
  isStreaming: false,
  currentRoundResponses: {},  // agentId → accumulated text
  roundCount: 0
};

/* ===== DOM refs ===== */
const messagesEl = document.getElementById('messages');
const emptyStateEl = document.getElementById('empty-state');
const messageInput = document.getElementById('message-input');
const sendBtn = document.getElementById('send-btn');
const agentPills = document.getElementById('agent-pills');
const configPanel = document.getElementById('config-panel');
const configOverlay = document.getElementById('config-overlay');
const configBtn = document.getElementById('config-btn');
const configCloseBtn = document.getElementById('config-close-btn');
const configCancelBtn = document.getElementById('config-cancel-btn');
const configSaveBtn = document.getElementById('config-save-btn');
const addAgentBtn = document.getElementById('add-agent-btn');
const agentsList = document.getElementById('agents-list');

// Config form fields
const cfgApiKey = document.getElementById('cfg-api-key');
const cfgModel = document.getElementById('cfg-model');
const cfgMaxTokens = document.getElementById('cfg-max-tokens');
const cfgMaxTokensVal = document.getElementById('cfg-max-tokens-val');

/* ===== Utility ===== */
function generateId() {
  return 'agent_' + Math.random().toString(36).slice(2, 8);
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function scrollToBottom() {
  requestAnimationFrame(() => {
    const container = document.getElementById('chat-container');
    container.scrollTop = container.scrollHeight;
  });
}

function showNotification(msg, type = '') {
  let el = document.getElementById('notification');
  if (!el) {
    el = document.createElement('div');
    el.id = 'notification';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.className = type ? `show ${type}` : 'show';
  clearTimeout(el._timer);
  el._timer = setTimeout(() => { el.className = ''; }, 3000);
}

function setInputDisabled(disabled) {
  messageInput.disabled = disabled;
  sendBtn.disabled = disabled;
  if (disabled) {
    sendBtn.innerHTML = '<div class="send-loading"></div>';
  } else {
    sendBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <line x1="22" y1="2" x2="11" y2="13"></line>
      <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
    </svg>`;
  }
}

/* ===== Init ===== */
async function init() {
  try {
    const res = await fetch('/api/config');
    if (!res.ok) throw new Error('Failed to load config');
    const config = await res.json();
    state.config = config;
    renderAgentPills();
    if (!config.apiKey || config.apiKey === '') {
      openConfigPanel();
    }
  } catch (err) {
    console.error('Init error:', err);
    showNotification('加载配置失败，请刷新重试', 'error');
  }
}

/* ===== Agent Pills (header) ===== */
function renderAgentPills() {
  agentPills.innerHTML = '';
  if (!state.config || !state.config.agents) return;
  state.config.agents.forEach(agent => {
    const pill = document.createElement('div');
    pill.className = 'agent-pill';
    pill.innerHTML = `<span class="pill-emoji">${escapeHtml(agent.emoji || '')}</span><span>${escapeHtml(agent.name)}</span>`;
    pill.style.borderColor = hexToRgba(agent.color, 0.35);
    agentPills.appendChild(pill);
  });
}

function hexToRgba(hex, alpha) {
  if (!hex || !hex.startsWith('#')) return `rgba(255,255,255,${alpha})`;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/* ===== Chat ===== */
function hideEmptyState() {
  if (emptyStateEl) emptyStateEl.style.display = 'none';
}

function addRoundDivider(roundNum) {
  const div = document.createElement('div');
  div.className = 'round-divider';
  div.innerHTML = `<div class="round-divider-inner">🔁 圆桌讨论第 ${roundNum} 轮</div>`;
  messagesEl.appendChild(div);
}

function addUserMessage(text) {
  const wrapper = document.createElement('div');
  wrapper.className = 'message-wrapper user';
  wrapper.innerHTML = `<div class="bubble">${escapeHtml(text)}</div>`;
  messagesEl.appendChild(wrapper);
  scrollToBottom();
}

function addErrorMessage(msg) {
  const wrapper = document.createElement('div');
  wrapper.className = 'message-wrapper error';
  wrapper.innerHTML = `<div class="bubble">⚠️ ${escapeHtml(msg)}</div>`;
  messagesEl.appendChild(wrapper);
  scrollToBottom();
}

// Create an agent bubble, returns { wrapperEl, bubbleEl }
function createAgentBubble(agent) {
  const wrapper = document.createElement('div');
  wrapper.className = 'message-wrapper agent';
  wrapper.dataset.agentId = agent.agentId;

  const meta = document.createElement('div');
  meta.className = 'message-meta';
  meta.innerHTML = `<span class="agent-emoji">${escapeHtml(agent.emoji || '')}</span><span class="agent-name" style="color:${agent.color}">${escapeHtml(agent.agentName)}</span>`;

  const bubble = document.createElement('div');
  bubble.className = 'bubble streaming-cursor';
  bubble.style.borderLeftColor = agent.color;
  // typing indicator
  bubble.innerHTML = `<span class="typing-indicator"><span></span><span></span><span></span></span>`;

  wrapper.appendChild(meta);
  wrapper.appendChild(bubble);
  messagesEl.appendChild(wrapper);
  scrollToBottom();
  return { wrapperEl: wrapper, bubbleEl: bubble };
}

// Track active agent bubbles during streaming
let activeBubbles = {};  // agentId → { bubbleEl, text }

async function sendMessage() {
  if (state.isStreaming) return;
  const text = messageInput.value.trim();
  if (!text) return;

  if (!state.config) {
    showNotification('请先保存配置', 'error');
    openConfigPanel();
    return;
  }

  hideEmptyState();
  messageInput.value = '';
  autoResizeTextarea();

  // Add user message to UI
  addUserMessage(text);

  // Add to history
  state.history.push({ role: 'user', content: text });

  // New round
  state.roundCount++;
  addRoundDivider(state.roundCount);

  state.isStreaming = true;
  state.currentRoundResponses = {};
  activeBubbles = {};
  setInputDisabled(true);

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, history: state.history })
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(errText || `HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop(); // keep incomplete line

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data:')) continue;
        const jsonStr = trimmed.slice(5).trim();
        if (!jsonStr) continue;

        let event;
        try {
          event = JSON.parse(jsonStr);
        } catch (e) {
          console.warn('Failed to parse SSE event:', jsonStr);
          continue;
        }

        handleSSEEvent(event);
      }
    }

    // Handle any remaining buffer
    if (buffer.trim().startsWith('data:')) {
      const jsonStr = buffer.trim().slice(5).trim();
      if (jsonStr) {
        try {
          handleSSEEvent(JSON.parse(jsonStr));
        } catch (e) { /* ignore */ }
      }
    }

  } catch (err) {
    console.error('Chat error:', err);
    addErrorMessage(err.message || '请求失败，请重试');
    finishStreaming();
  }
}

function handleSSEEvent(event) {
  switch (event.type) {
    case 'agent_start': {
      const { agentId, agentName, color, emoji } = event;
      const { bubbleEl } = createAgentBubble({ agentId, agentName, color, emoji });
      activeBubbles[agentId] = { bubbleEl, text: '' };
      state.currentRoundResponses[agentId] = { agentName, text: '' };
      scrollToBottom();
      break;
    }

    case 'token': {
      const { agentId, token } = event;
      const entry = activeBubbles[agentId];
      if (!entry) break;
      entry.text += token;
      // Render as plain text with whitespace preserved
      entry.bubbleEl.textContent = entry.text;
      entry.bubbleEl.classList.add('streaming-cursor');
      if (state.currentRoundResponses[agentId]) {
        state.currentRoundResponses[agentId].text = entry.text;
      }
      scrollToBottom();
      break;
    }

    case 'agent_end': {
      const { agentId, fullText } = event;
      const entry = activeBubbles[agentId];
      if (entry) {
        entry.bubbleEl.textContent = fullText || entry.text;
        entry.bubbleEl.classList.remove('streaming-cursor');
      }
      if (state.currentRoundResponses[agentId]) {
        state.currentRoundResponses[agentId].text = fullText || entry?.text || '';
      }
      break;
    }

    case 'done': {
      // Push all agent responses to history
      Object.entries(state.currentRoundResponses).forEach(([agentId, { agentName, text }]) => {
        state.history.push({ role: 'assistant', agentName, content: text });
      });
      finishStreaming();
      break;
    }

    case 'error': {
      addErrorMessage(event.message || '发生未知错误');
      finishStreaming();
      break;
    }

    default:
      break;
  }
}

function finishStreaming() {
  // Remove any leftover streaming cursors
  document.querySelectorAll('.streaming-cursor').forEach(el => {
    el.classList.remove('streaming-cursor');
  });
  state.isStreaming = false;
  state.currentRoundResponses = {};
  activeBubbles = {};
  setInputDisabled(false);
  messageInput.focus();
}

/* ===== Input auto-resize ===== */
function autoResizeTextarea() {
  messageInput.style.height = 'auto';
  const maxH = 140;
  const newH = Math.min(messageInput.scrollHeight, maxH);
  messageInput.style.height = newH + 'px';
}

messageInput.addEventListener('input', autoResizeTextarea);

messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

sendBtn.addEventListener('click', sendMessage);

/* ===== Config Panel ===== */
function openConfigPanel() {
  if (!state.config) return;
  populateConfigForm();
  configPanel.classList.remove('hidden');
  requestAnimationFrame(() => cfgApiKey.focus());
}

function closeConfigPanel() {
  configPanel.classList.add('hidden');
}

configBtn.addEventListener('click', openConfigPanel);
configOverlay.addEventListener('click', closeConfigPanel);
configCloseBtn.addEventListener('click', closeConfigPanel);
configCancelBtn.addEventListener('click', closeConfigPanel);

cfgMaxTokens.addEventListener('input', () => {
  cfgMaxTokensVal.textContent = cfgMaxTokens.value;
});

configSaveBtn.addEventListener('click', saveConfig);

addAgentBtn.addEventListener('click', () => {
  const newAgent = {
    id: generateId(),
    name: '新角色',
    emoji: '🤖',
    color: '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0'),
    systemPrompt: '',
    temperature: 0.7
  };
  renderAgentCard(newAgent);
  // scroll agents list to bottom
  agentsList.lastElementChild?.scrollIntoView({ behavior: 'smooth' });
});

function populateConfigForm() {
  const cfg = state.config;
  cfgApiKey.value = cfg.apiKey === '****' ? '' : (cfg.apiKey || '');
  cfgApiKey.placeholder = cfg.apiKey === '****' ? '已设置（留空保留原值）' : 'sk-ant-...';
  cfgModel.value = cfg.model || 'claude-opus-4-6';
  cfgMaxTokens.value = cfg.maxTokensPerAgent || 500;
  cfgMaxTokensVal.textContent = cfgMaxTokens.value;

  agentsList.innerHTML = '';
  (cfg.agents || []).forEach(agent => renderAgentCard(agent));
}

function renderAgentCard(agent) {
  const card = document.createElement('div');
  card.className = 'agent-card';
  card.dataset.agentId = agent.id;

  card.innerHTML = `
    <div class="agent-card-header">
      <input type="text" class="agent-emoji-input" value="${escapeHtml(agent.emoji || '🤖')}" maxlength="4" style="font-size:20px;padding:4px;text-align:center;">
      <input type="text" class="agent-name-input" value="${escapeHtml(agent.name || '')}" placeholder="角色名称">
      <div class="agent-color-btn" style="background:${agent.color}">
        <input type="color" value="${agent.color}" title="选择颜色">
      </div>
      <button class="delete-agent-btn" title="删除角色">🗑</button>
    </div>
    <div class="agent-temp-row">
      <label>温度</label>
      <input type="range" min="0" max="2" step="0.1" value="${agent.temperature !== undefined ? agent.temperature : 0.7}">
      <span class="agent-temp-val">${agent.temperature !== undefined ? agent.temperature : 0.7}</span>
    </div>
    <div class="form-group">
      <label>系统提示词</label>
      <textarea placeholder="描述这个角色的行为方式…" rows="3">${escapeHtml(agent.systemPrompt || '')}</textarea>
    </div>
  `;

  // Color picker sync
  const colorBtn = card.querySelector('.agent-color-btn');
  const colorInput = card.querySelector('input[type="color"]');
  colorInput.addEventListener('input', () => {
    colorBtn.style.background = colorInput.value;
  });

  // Temperature slider sync
  const tempSlider = card.querySelector('input[type="range"]');
  const tempVal = card.querySelector('.agent-temp-val');
  tempSlider.addEventListener('input', () => {
    tempVal.textContent = parseFloat(tempSlider.value).toFixed(1);
  });

  // Delete button
  const deleteBtn = card.querySelector('.delete-agent-btn');
  deleteBtn.addEventListener('click', () => {
    const allCards = agentsList.querySelectorAll('.agent-card');
    if (allCards.length <= 1) {
      showNotification('至少需要保留一个角色', 'error');
      return;
    }
    card.remove();
  });

  agentsList.appendChild(card);
}

function collectAgentsFromForm() {
  const agents = [];
  agentsList.querySelectorAll('.agent-card').forEach(card => {
    const id = card.dataset.agentId;
    const emoji = card.querySelector('.agent-emoji-input')?.value.trim() || '🤖';
    const name = card.querySelector('.agent-name-input')?.value.trim() || '未命名';
    const color = card.querySelector('input[type="color"]')?.value || '#4A90D9';
    const temperature = parseFloat(card.querySelector('input[type="range"]')?.value || '0.7');
    const systemPrompt = card.querySelector('textarea')?.value || '';
    agents.push({ id, name, emoji, color, systemPrompt, temperature });
  });
  return agents;
}

async function saveConfig() {
  const apiKeyVal = cfgApiKey.value.trim();
  const payload = {
    apiKey: apiKeyVal === '' ? '****' : apiKeyVal,
    model: cfgModel.value,
    maxTokensPerAgent: parseInt(cfgMaxTokens.value, 10),
    agents: collectAgentsFromForm()
  };

  configSaveBtn.disabled = true;
  configSaveBtn.textContent = '保存中…';

  try {
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const updated = await res.json();
    // Rebuild state.config from the saved payload (don't use the partial POST response)
    state.config = {
      apiKey: updated.apiKey,
      model: payload.model,
      maxTokensPerAgent: payload.maxTokensPerAgent,
      agents: payload.agents
    };
    renderAgentPills();
    closeConfigPanel();
    showNotification('配置已保存 ✓', 'success');
  } catch (err) {
    console.error('Save config error:', err);
    showNotification('保存失败：' + err.message, 'error');
  } finally {
    configSaveBtn.disabled = false;
    configSaveBtn.textContent = '保存';
  }
}

/* ===== Keyboard shortcut: Escape closes panel ===== */
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !configPanel.classList.contains('hidden')) {
    closeConfigPanel();
  }
});

/* ===== Boot ===== */
init();
