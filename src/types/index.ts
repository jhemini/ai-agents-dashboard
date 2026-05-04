export type AgentId = 'coo' | 'developer' | 'qa' | 'client' | 'growth';

export type ColumnId = 'backlog' | 'assigned' | 'in-progress' | 'needs-review' | 'completed';

export type TaskStatus = 'queued' | 'thinking' | 'working' | 'waiting' | 'review' | 'done' | 'blocked';

export interface Agent {
  id: AgentId;
  name: string;
  role: string;
  color: string;
  bgColor: string;
  borderColor: string;
  avatar: string;
  systemPrompt: string;
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  agentId: AgentId;
  column: ColumnId;
  status: TaskStatus;
  eta?: string;
  output?: string;
  figmaUrl?: string;
  projectFolder?: string;
  createdAt: string;
  updatedAt: string;
  isRunning?: boolean;
}

export interface ProjectPath {
  id: string;
  label: string;
  path: string;
  active: boolean;
}

export interface DevSettings {
  projectPaths: ProjectPath[];
  figmaToken: string;
}

export interface DailyReport {
  date: string;
  completed: Task[];
  blocked: Task[];
  tomorrowPriorities: string[];
  revenueOpportunity?: string;
  notes?: string;
}

export interface AppSettings {
  anthropicApiKey: string;
  openaiApiKey: string;
  githubToken: string;
  primaryProvider: 'anthropic' | 'openai';
}
