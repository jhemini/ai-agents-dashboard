'use client';

import { useDashboardStore } from '@/store/dashboardStore';
import { AGENTS } from '@/lib/agents';
import { Button } from './ui/button';
import { FileText, TrendingUp, AlertCircle, CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import { useState } from 'react';

export function DailyReportPanel() {
  const { dailyReport, generateDailyReport, tasks } = useDashboardStore();
  const [open, setOpen] = useState(false);

  const completedToday = tasks.filter((t) => t.column === 'completed').length;
  const inProgress = tasks.filter((t) => t.column === 'in-progress').length;
  const blocked = tasks.filter((t) => t.status === 'blocked').length;

  const handleGenerate = () => {
    generateDailyReport();
    setOpen(true);
  };

  return (
    <div className="border-t border-slate-200 bg-white">
      <div className="max-w-[1600px] mx-auto px-6 py-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-5 text-sm">
            <div className="flex items-center gap-1.5 text-green-600">
              <CheckCircle2 className="w-4 h-4" />
              <span className="font-medium">{completedToday} completed</span>
            </div>
            <div className="flex items-center gap-1.5 text-orange-500">
              <TrendingUp className="w-4 h-4" />
              <span className="font-medium">{inProgress} in progress</span>
            </div>
            {blocked > 0 && (
              <div className="flex items-center gap-1.5 text-red-500">
                <AlertCircle className="w-4 h-4" />
                <span className="font-medium">{blocked} blocked</span>
              </div>
            )}
          </div>

          <Button size="sm" variant="secondary" onClick={handleGenerate}>
            <FileText className="w-3.5 h-3.5" />
            Generate Daily Report
          </Button>
        </div>

        <AnimatePresence>
          {open && dailyReport && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="rounded-xl border border-slate-200 bg-slate-50 p-4 overflow-hidden"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                <div>
                  <h3 className="font-semibold text-green-700 mb-2 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" /> Completed
                  </h3>
                  {dailyReport.completed.length === 0 ? (
                    <p className="text-slate-400 text-xs">Nothing completed yet</p>
                  ) : (
                    <ul className="space-y-1">
                      {dailyReport.completed.map((t) => (
                        <li key={t.id} className="text-slate-600 text-xs flex items-start gap-1.5">
                          <span>{AGENTS[t.agentId]?.avatar}</span>
                          <span>{t.title}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <h3 className="font-semibold text-slate-700 mb-2">Tomorrow&apos;s Priorities</h3>
                  <ol className="space-y-1 list-decimal list-inside">
                    {dailyReport.tomorrowPriorities.map((p, i) => (
                      <li key={i} className="text-slate-600 text-xs">{p}</li>
                    ))}
                  </ol>
                </div>

                <div>
                  <h3 className="font-semibold text-rose-700 mb-2 flex items-center gap-1.5">
                    <TrendingUp className="w-4 h-4" /> Revenue Opportunity
                  </h3>
                  <p className="text-slate-600 text-xs leading-relaxed">{dailyReport.revenueOpportunity}</p>

                  {dailyReport.blocked.length > 0 && (
                    <div className="mt-3">
                      <h3 className="font-semibold text-red-600 mb-1 flex items-center gap-1.5">
                        <AlertCircle className="w-4 h-4" /> Blocked
                      </h3>
                      <ul className="space-y-1">
                        {dailyReport.blocked.map((t) => (
                          <li key={t.id} className="text-red-500 text-xs">{t.title}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-3 pt-3 border-t border-slate-200 flex items-center justify-between">
                <p className="text-xs text-slate-400">Report for {dailyReport.date}</p>
                <button
                  onClick={() => setOpen(false)}
                  className="text-xs text-slate-400 hover:text-slate-600 transition-colors"
                >
                  Dismiss
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
