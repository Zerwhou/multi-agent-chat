# Multi-Agent Chat

一个本地运行的多角色 AI 圆桌聊天室。你输入一个问题，多个带有独立人设、温度和系统提示词的 Agent 会按顺序发言；后发言的 Agent 能看到前面 Agent 的观点，从而形成更像“圆桌讨论”而不是并排生成的回答。

## 项目亮点

- **多角色协作**：默认内置战略家、魔鬼代言人、创意者三类角色，适合做方案评审、反向校准、创意发散和复杂问题拆解。
- **顺序式圆桌讨论**：每个 Agent 不只是回答用户问题，还会读取本轮前面 Agent 的发言，进行补充、挑战或发散。
- **可视化角色配置**：在网页设置面板里调整 Agent 名称、头像、颜色、温度、系统提示词、模型和每位 Agent 的最大 token 数。
- **流式输出**：基于 SSE 实时展示每个 Agent 的生成过程，等待感更低，也更容易观察不同角色的思考路径。
- **本地优先**：Express + 原生前端即可启动，没有数据库和复杂部署依赖，适合快速改造成个人思考工具或小型原型。

## 适合做什么

- 把一个商业方案交给不同角色轮流审视。
- 让“支持者 / 反对者 / 创意者”围绕同一问题产生交叉观点。
- 在写作、产品设计、求职策略、学习规划等场景中做多视角推演。
- 作为多 Agent 交互、提示词编排、SSE 流式响应的轻量级示例项目。

## 技术栈

- Node.js
- Express
- Anthropic SDK
- Server-Sent Events
- 原生 HTML / CSS / JavaScript

## 快速开始

### 1. 克隆项目

```bash
git clone https://github.com/Zerwhou/multi-agent-chat.git
cd multi-agent-chat
```

### 2. 安装依赖

```bash
npm install
```

### 3. 启动服务

```bash
npm start
```

然后打开：

```text
http://localhost:3000
```

## 配置方式

首次打开页面时，点击右上角设置按钮，填入 Anthropic API Key，并按需要调整：

- 模型：例如 `claude-opus-4-6`、`claude-sonnet-4-6`、`claude-haiku-4-5`
- 每位 Agent 最大 token 数
- Agent 名称、颜色、头像
- Agent 的系统提示词
- Agent 的 temperature

默认角色配置在 `config.json` 中：

```json
{
  "apiKey": "",
  "model": "claude-opus-4-6",
  "maxTokensPerAgent": 500,
  "agents": []
}
```

## 工作机制

一次对话会按下面的顺序执行：

1. 用户发送问题。
2. 服务端读取 `config.json` 中的模型和 Agent 配置。
3. 第一个 Agent 根据用户问题生成回答。
4. 后续 Agent 会收到用户问题，以及本轮已经发言的 Agent 内容。
5. 服务端通过 SSE 把每个 Agent 的 token 实时推送给前端。
6. 前端按角色分块展示本轮圆桌讨论。

简化后的流程：

```text
User message
  -> Agent A
  -> Agent B + Agent A response
  -> Agent C + Agent A/B responses
  -> Browser streaming UI
```

## 项目结构

```text
multi-agent-chat/
├── agentEngine.js       # 单个 Agent 的 Claude 调用与流式生成
├── config.json          # 本地配置：模型、角色、API Key 占位
├── package.json
├── server.js            # Express 服务、配置接口、聊天 SSE 接口
└── public/
    ├── app.js           # 前端状态、配置面板、SSE 消费逻辑
    ├── index.html
    └── style.css
```

## API 简览

### `GET /api/config`

读取当前配置。服务端会隐藏已保存的 API Key，前端只会拿到 `****`。

### `POST /api/config`

保存模型、token 上限和 Agent 配置。当前实现会把配置写入本地 `config.json`。

### `POST /api/chat`

发起一次多 Agent 圆桌讨论，并通过 SSE 返回流式事件：

- `agent_start`
- `token`
- `agent_end`
- `done`
- `error`

请求示例：

```json
{
  "message": "帮我评估这个产品想法的风险和机会",
  "history": []
}
```

## 安全注意事项

当前仓库没有提交真实 API Key；`config.json` 中的 `apiKey` 默认为空。

但要注意：网页设置面板保存 API Key 后，服务端会把它写入本地 `config.json`。如果你之后提交代码，务必先确认 `config.json` 里没有真实密钥。更稳妥的做法是把真实密钥放到环境变量或未被 Git 跟踪的本地配置文件中。

`.gitignore` 已忽略：

```text
node_modules/
.env
npm-debug.log*
dist/
build/
.DS_Store
```

## 常见问题

### 为什么不是所有 Agent 并发回答？

因为这个项目的核心不是“多份独立回答”，而是“后一个角色能读到前一个角色的观点”。顺序执行会牺牲一点速度，但能换来更明确的交叉讨论效果。

### 可以添加更多 Agent 吗？

可以。打开右上角设置面板，点击“添加角色”，填写名称、头像、颜色、系统提示词和温度即可。

### 可以换成其他模型服务商吗？

可以，但需要改动 `agentEngine.js` 中的模型调用逻辑。目前项目直接使用 Anthropic SDK。

## 后续可改进方向

- 使用环境变量或本地私有配置文件保存 API Key。
- 给每个 Agent 增加并发 / 顺序两种运行模式。
- 支持导入、导出角色预设。
- 支持 Markdown 渲染和代码块高亮。
- 增加对话导出功能。
- 支持更多模型供应商。

## 许可证

当前仓库尚未声明许可证。正式复用或分发前，建议先补充 `LICENSE` 文件。
