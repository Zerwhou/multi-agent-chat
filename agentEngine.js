'use strict';

const Anthropic = require('@anthropic-ai/sdk');

/**
 * Streams a response from Claude for a single agent.
 *
 * @param {Object}   agent                    - Agent config {id, name, emoji, color, systemPrompt, temperature}
 * @param {string}   userMessage              - The current user message
 * @param {Array}    conversationHistory      - Prior turns [{role, content}] – does NOT include current round
 * @param {Array}    previousAgentResponses   - Responses from agents that already spoke this round [{agentName, content}]
 * @param {string}   apiKey                   - Anthropic API key
 * @param {string}   model                    - Model ID
 * @param {number}   maxTokens                - Max tokens for this agent
 * @param {Function} onToken                  - Called with each streamed text token (string)
 * @param {Function} onComplete               - Called with the full accumulated text when done
 * @param {Function} onError                  - Called with an Error object on failure
 */
async function streamAgentResponse(
  agent,
  userMessage,
  conversationHistory,
  previousAgentResponses,
  apiKey,
  model,
  maxTokens,
  onToken,
  onComplete,
  onError
) {
  if (!apiKey) {
    onError(new Error('API key is not configured. Please set it in the settings panel.'));
    return;
  }

  const client = new Anthropic({ apiKey });

  // Build the user-turn content: original message + optional round-context block
  let userContent = userMessage;
  if (previousAgentResponses && previousAgentResponses.length > 0) {
    const roundContext = previousAgentResponses
      .map((r) => `${r.agentName}：${r.content}`)
      .join('\n\n');
    userContent +=
      '\n\n---\n【本轮圆桌讨论中，前面的参与者已发言如下，请在了解他们观点的基础上发表你的看法】\n' +
      roundContext;
  }

  // Build the messages array
  const messages = [
    // Historical conversation turns (everything before this round)
    ...conversationHistory.map((turn) => ({
      role: turn.role,
      content: turn.content,
    })),
    // Current user message (with optional prior-agent context appended)
    {
      role: 'user',
      content: userContent,
    },
  ];

  let fullText = '';

  try {
    const stream = await client.messages.stream({
      model,
      max_tokens: maxTokens,
      temperature: agent.temperature ?? 0.7,
      system: agent.systemPrompt,
      messages,
    });

    for await (const chunk of stream) {
      if (
        chunk.type === 'content_block_delta' &&
        chunk.delta &&
        chunk.delta.type === 'text_delta'
      ) {
        const token = chunk.delta.text;
        fullText += token;
        onToken(token);
      }
    }

    // Ensure we have a final message even if streaming ended cleanly
    await stream.finalMessage();
    onComplete(fullText);
  } catch (err) {
    onError(err);
  }
}

module.exports = { streamAgentResponse };
