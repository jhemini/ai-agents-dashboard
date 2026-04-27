# AI Team Dashboard

A personal Trello-style AI workforce dashboard built for Shopify developers. Instead of one generic chatbot, you manage five specialized AI teammates — each with a defined role, memory of your projects, and access to your actual codebase and Figma designs.

![Dashboard preview](public/preview.png)

## What it does

A Kanban board (Backlog → Assigned → In Progress → Needs Review → Completed) where each card is assigned to one of five AI agents. Hit **Run AI** on any card and the agent executes the task with full context of your Shopify project files and Figma designs.

## AI Teammates

| Agent | Name | Role |
|-------|------|------|
| 🧠 | Alex | COO — daily prioritization, blockers, revenue focus |
| 💻 | Dev | Sr. Shopify Engineer — Liquid, apps, extensions, speed |
| 🔍 | Quinn | QA Lead — test cases, edge cases, mobile bugs |
| 🤝 | Maya | Client Account Manager — emails, updates, proposals |
| 📈 | Grant | Growth & Sales — leads, outreach, retainer strategy |

## Dev Agent Context

The Developer agent can read your actual project files and Figma designs before writing code:

- **Project folders** — connect any local Shopify theme or app directory. Dev reads `.liquid`, `.js`, `.json`, `.toml` files and understands your existing architecture.
- **Figma designs** — paste a Figma frame URL on a per-task basis. Dev receives the full layer structure (components, colors, typography, layout) plus a rendered screenshot, and produces code that matches the design exactly.

## Tech stack

- [Next.js 16](https://nextjs.org) (App Router)
- [TypeScript](https://www.typescriptlang.org)
- [Tailwind CSS v4](https://tailwindcss.com)
- [Zustand](https://zustand-demo.pmnd.rs) with localStorage persistence
- [Framer Motion](https://www.framer.com/motion)
- [OpenAI API](https://platform.openai.com) (GPT-4o / GPT-4o-mini)
- [Figma REST API](https://www.figma.com/developers/api)

## Getting started

### 1. Install dependencies

```bash
npm install
```

### 2. Add your API keys

```bash
cp .env.local.example .env.local
```

Open `.env.local` and fill in:

```env
OPENAI_API_KEY=sk-...
```

> Without an OpenAI key the dashboard still works in **demo mode** — agents respond with placeholder text so you can explore the full UI.

### 3. Run the dev server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### 4. Connect Dev's context (optional but recommended)

1. Click the ⚙️ icon on the **Dev** agent card
2. Add your local Shopify project folder paths (e.g. `/Users/you/shopify/client-a-theme`)
3. Paste your [Figma Personal Access Token](https://www.figma.com/developers/api#access-tokens)
4. When creating a Dev task, paste a Figma frame URL to include the design

## Daily workflow

1. **Morning** — create tasks for the day, assign to agents
2. **During work** — press **Run AI** on a task to get the agent's output inline on the card
3. **End of day** — click **Generate Daily Report** in the footer to summarise completed work, blockers, and tomorrow's priorities

## Project structure

```
src/
├── app/
│   ├── api/
│   │   ├── agent/route.ts          # OpenAI execution endpoint
│   │   └── context/
│   │       ├── files/route.ts      # Reads local Shopify project files
│   │       └── figma/route.ts      # Fetches Figma design data + screenshots
│   └── page.tsx
├── components/
│   ├── Dashboard.tsx               # Main layout
│   ├── AgentCard.tsx               # Agent status tiles
│   ├── TaskCard.tsx                # Kanban task cards
│   ├── KanbanColumn.tsx            # Board columns
│   ├── AddTaskModal.tsx            # New task form
│   ├── DevSettingsModal.tsx        # Dev context configuration
│   └── DailyReportPanel.tsx        # End-of-day report
├── lib/
│   └── agents.ts                   # Agent definitions and system prompts
├── store/
│   └── dashboardStore.ts           # Zustand store
└── types/
    └── index.ts
```

## Roadmap

- [ ] Persistent storage with Supabase
- [ ] Telegram / Slack daily report delivery
- [ ] Agent-to-agent task handoffs
- [ ] Shopify store integration (read live store data)
- [ ] Multi-user / team support
- [ ] SaaS version for solo Shopify freelancers

## License

MIT
