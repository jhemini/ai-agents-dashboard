'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { Task, AgentId, ColumnId, DailyReport, DevSettings, ProjectPath, AppSettings } from '@/types';
import { generateId, COLUMNS_ORDER } from '@/lib/storeUtils';

interface DashboardState {
  tasks: Task[];
  dailyReport: DailyReport | null;
  isGeneratingReport: boolean;
  devSettings: DevSettings;
  appSettings: AppSettings;
  addTask: (task: Omit<Task, 'id' | 'createdAt' | 'updatedAt'>) => Task;
  updateTask: (id: string, updates: Partial<Task>) => void;
  deleteTask: (id: string) => void;
  advanceTask: (id: string) => void;
  setTaskRunning: (id: string, running: boolean) => void;
  setTaskOutput: (id: string, output: string) => void;
  generateDailyReport: () => void;
  setDevSettings: (settings: DevSettings) => void;
  setAppSettings: (settings: AppSettings) => void;
  addProjectPath: (entry: Omit<ProjectPath, 'id'>) => void;
  removeProjectPath: (id: string) => void;
  toggleProjectPath: (id: string) => void;
}

const INITIAL_TASKS: Task[] = [
  {
    id: 'task-1',
    title: "Prioritize today's client projects",
    agentId: 'coo',
    column: 'in-progress',
    status: 'working',
    eta: '5 mins',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'task-2',
    title: 'Build custom bundle selector with metafields',
    description: 'Client A needs a product bundle picker on the PDP using metafields to define bundle groups',
    agentId: 'developer',
    column: 'assigned',
    status: 'queued',
    eta: '2 hours',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'task-3',
    title: 'Test cart drawer fix on mobile',
    agentId: 'qa',
    column: 'backlog',
    status: 'queued',
    eta: '30 mins',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'task-4',
    title: 'Draft homepage redesign progress update for Client A',
    description: 'Homepage is 80% done, metafields integration next, launching Friday',
    agentId: 'client',
    column: 'needs-review',
    status: 'review',
    eta: '10 mins',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'task-5',
    title: 'Find 5 skincare Shopify leads for outreach',
    agentId: 'growth',
    column: 'assigned',
    status: 'queued',
    eta: '20 mins',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'task-6',
    title: 'Speed audit — Client B store',
    agentId: 'developer',
    column: 'backlog',
    status: 'queued',
    eta: '1 hour',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'task-7',
    title: 'Weekly strategy brief & revenue opportunities',
    agentId: 'coo',
    column: 'completed',
    status: 'done',
    eta: '-',
    output:
      'Week summary generated. Top opportunity: propose monthly optimization retainer to Client B ($2,500/mo). Focus next week on completing 2 open projects before taking new work.',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

const DEFAULT_DEV_SETTINGS: DevSettings = {
  projectPaths: [],
  figmaToken: '',
};

const DEFAULT_APP_SETTINGS: AppSettings = {
  anthropicApiKey: '',
  openaiApiKey: '',
  githubToken: '',
  primaryProvider: 'anthropic',
};

export const useDashboardStore = create<DashboardState>()(
  persist(
    (set, get) => ({
      tasks: INITIAL_TASKS,
      dailyReport: null,
      isGeneratingReport: false,
      devSettings: DEFAULT_DEV_SETTINGS,
      appSettings: DEFAULT_APP_SETTINGS,

      addTask: (taskData) => {
        const task: Task = {
          ...taskData,
          id: `task-${generateId()}`,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        set((state) => ({ tasks: [task, ...state.tasks] }));
        return task;
      },

      updateTask: (id, updates) => {
        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === id ? { ...t, ...updates, updatedAt: new Date().toISOString() } : t
          ),
        }));
      },

      deleteTask: (id) => {
        set((state) => ({ tasks: state.tasks.filter((t) => t.id !== id) }));
      },

      advanceTask: (id) => {
        const task = get().tasks.find((t) => t.id === id);
        if (!task) return;
        const currentIdx = COLUMNS_ORDER.indexOf(task.column);
        const nextColumn = COLUMNS_ORDER[Math.min(currentIdx + 1, COLUMNS_ORDER.length - 1)];
        const statusMap: Record<ColumnId, Task['status']> = {
          backlog: 'queued',
          assigned: 'queued',
          'in-progress': 'working',
          'needs-review': 'review',
          completed: 'done',
        };
        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === id
              ? { ...t, column: nextColumn, status: statusMap[nextColumn], updatedAt: new Date().toISOString() }
              : t
          ),
        }));
      },

      setTaskRunning: (id, running) => {
        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === id
              ? { ...t, isRunning: running, status: running ? 'thinking' : t.status, updatedAt: new Date().toISOString() }
              : t
          ),
        }));
      },

      setTaskOutput: (id, output) => {
        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === id
              ? {
                  ...t,
                  output,
                  isRunning: false,
                  status: 'review',
                  column: 'needs-review',
                  updatedAt: new Date().toISOString(),
                }
              : t
          ),
        }));
      },

      generateDailyReport: () => {
        const { tasks } = get();
        const today = new Date().toISOString().split('T')[0];
        const completed = tasks.filter((t) => t.column === 'completed');
        const blocked = tasks.filter((t) => t.status === 'blocked');
        const pending = tasks.filter((t) => t.column !== 'completed');
        const report: DailyReport = {
          date: today,
          completed,
          blocked,
          tomorrowPriorities: pending.slice(0, 3).map((t) => t.title),
          revenueOpportunity: 'Consider proposing a monthly optimization retainer to active clients.',
        };
        set({ dailyReport: report });
      },

      setDevSettings: (settings) => set({ devSettings: settings }),

      setAppSettings: (settings) => set({ appSettings: settings }),

      addProjectPath: (entry) => {
        const newPath: ProjectPath = { ...entry, id: `path-${generateId()}` };
        set((state) => ({
          devSettings: {
            ...state.devSettings,
            projectPaths: [...state.devSettings.projectPaths, newPath],
          },
        }));
      },

      removeProjectPath: (id) => {
        set((state) => ({
          devSettings: {
            ...state.devSettings,
            projectPaths: state.devSettings.projectPaths.filter((p) => p.id !== id),
          },
        }));
      },

      toggleProjectPath: (id) => {
        set((state) => ({
          devSettings: {
            ...state.devSettings,
            projectPaths: state.devSettings.projectPaths.map((p) =>
              p.id === id ? { ...p, active: !p.active } : p
            ),
          },
        }));
      },
    }),
    {
      name: 'ai-agent-dashboard',
      partialize: (state) => ({
        tasks: state.tasks,
        dailyReport: state.dailyReport,
        devSettings: state.devSettings,
        appSettings: state.appSettings,
      }),
    }
  )
);
