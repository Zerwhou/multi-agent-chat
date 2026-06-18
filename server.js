'use strict';

const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const { streamAgentResponse } = require('./agentEngine');

const app = express();
const PORT = 3000;
const CONFIG_PATH = path.join(__dirname, 'config.json');

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Read config.json synchronously; return parsed object or throw. */
function readConfig() {
  const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
  return JSON.parse(raw);
}

/** Write config object to config.json. */
function writeConfig(config) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf8');
}

/** Mask an API key for safe client exposure. */
function maskApiKey(key) {
  if (!key) return '';
  return '****';
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

/**
 * GET /api/config
 * Returns the current config. The apiKey is masked – never sent in full.
 */
app.get('/api/config', (req, res) => {
  try {
    const config = readConfig();
    const safeConfig = {
      ...config,
      apiKey: maskApiKey(config.apiKey),
    };
    res.json(safeConfig);
  } catch (err) {
    console.error('[GET /api/config]', err.message);
    res.status(500).json({ error: 'Failed to read config.' });
  }
});

/**
 * POST /api/config
 * Merges incoming body with existing config and saves.
 * If the client sends apiKey === '****', the existing key is preserved.
 */
app.post('/api/config', (req, res) => {
  try {
    const existing = readConfig();
    const incoming = req.body;

    // Determine the real apiKey to store
    let newApiKey = existing.apiKey; // default: keep existing
    if (incoming.apiKey !== undefined && incoming.apiKey !== '****') {
      newApiKey = incoming.apiKey; // blank-out or real new key
    }

    const merged = {
      ...existing,
      ...incoming,
      apiKey: newApiKey,
    };

    writeConfig(merged);
    res.json({ success: true, apiKey: maskApiKey(merged.apiKey) });
  } catch (err) {
    console.error('[POST /api/config]', err.message);
    res.status(500).json({ error: 'Failed to save config.' });
  }
});

/**
 * POST /api/chat
 * Orchestrates all agents in sequence and streams SSE events to the client.
 *
 * Request body:
 *   { message: string, history: Array<{role, agentName?, content}> }
 *
 * SSE event types:
 *   agent_start  – agent is about to speak
 *   token        – a streamed text token
 *   agent_end    – agent finished; includes fullText
 *   done         – all agents finished
 *   error        – something went wrong
 */
app.post('/api/chat', async (req, res) => {
  // Set up SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // disable nginx buffering if present
  res.flushHeaders();

  /** Helper: write a single SSE data frame. */
  const send = (payload) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  let config;
  try {
    config = readConfig();
  } catch (err) {
    send({ type: 'error', message: 'Could not read server config.' });
    res.end();
    return;
  }

  const { message, history = [] } = req.body;

  if (!message || typeof message !== 'string' || message.trim() === '') {
    send({ type: 'error', message: 'Request body must include a non-empty "message" string.' });
    res.end();
    return;
  }

  const { apiKey, model, maxTokensPerAgent, agents } = config;

  if (!agents || agents.length === 0) {
    send({ type: 'error', message: 'No agents configured.' });
    res.end();
    return;
  }

  // Build the conversation history that goes to each agent.
  // Convert to clean {role, content} pairs and merge consecutive assistant
  // messages (multiple agents per round) since Claude API requires alternating turns.
  const rawHistory = history.map((turn) => ({
    role: turn.role === 'user' ? 'user' : 'assistant',
    content: turn.content,
  }));
  const conversationHistory = [];
  for (const turn of rawHistory) {
    const last = conversationHistory[conversationHistory.length - 1];
    if (last && last.role === 'assistant' && turn.role === 'assistant') {
      last.content += '\n\n' + turn.content;
    } else {
      conversationHistory.push({ ...turn });
    }
  }

  // Collect responses from agents that have already spoken this round,
  // so later agents can read them.
  const previousAgentResponses = [];

  for (const agent of agents) {
    send({
      type: 'agent_start',
      agentId: agent.id,
      agentName: agent.name,
      color: agent.color,
      emoji: agent.emoji,
    });

    // Use a promise so we can await the streaming callbacks
    const agentResult = await new Promise((resolve) => {
      let fullText = '';

      streamAgentResponse(
        agent,
        message,
        conversationHistory,
        previousAgentResponses,
        apiKey,
        model,
        maxTokensPerAgent,
        // onToken
        (token) => {
          fullText += token;
          send({ type: 'token', agentId: agent.id, token });
        },
        // onComplete
        (text) => {
          resolve({ success: true, fullText: text });
        },
        // onError
        (err) => {
          resolve({ success: false, error: err.message || String(err) });
        }
      );
    });

    if (!agentResult.success) {
      send({
        type: 'error',
        message: `Agent "${agent.name}" encountered an error: ${agentResult.error}`,
      });
      // Continue to next agent rather than aborting the whole round
      send({ type: 'agent_end', agentId: agent.id, fullText: '' });
      continue;
    }

    send({ type: 'agent_end', agentId: agent.id, fullText: agentResult.fullText });

    // Make this agent's response available to subsequent agents
    previousAgentResponses.push({
      agentName: agent.name,
      content: agentResult.fullText,
    });
  }

  send({ type: 'done' });
  res.end();
});

// ---------------------------------------------------------------------------
// Start server
// ---------------------------------------------------------------------------
app.listen(PORT, () => {
  console.log(`Multi-agent chat server running at http://localhost:${PORT}`);
});
