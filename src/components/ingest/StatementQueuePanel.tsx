import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';

export interface StatementJob {
  id: string;
  fileName: string;
  file: File;
  status: 'pending' | 'processing' | 'success' | 'failed' | 'skipped';
  message?: string;
}

interface StatementQueuePanelProps {
  jobs: StatementJob[];
  pausedOnError: boolean;
  userPaused: boolean;
  progressPercent: number;
  chunkNote?: string | null;
  onTogglePause: () => void;
  onRemoveJob: (jobId: string) => void;
  onRetryFailed: () => void;
  onSkipFailed: () => void;
  onCancelRemaining: () => void;
  onClearDone: () => void;
  onAddMoreStatements: (files: File[]) => void;
}

export function StatementQueuePanel({
  jobs,
  pausedOnError,
  userPaused,
  progressPercent,
  chunkNote,
  onTogglePause,
  onRemoveJob,
  onRetryFailed,
  onSkipFailed,
  onCancelRemaining,
  onClearDone,
  onAddMoreStatements,
}: StatementQueuePanelProps) {
  const [expanded, setExpanded] = useState(true);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const addInputRef = useRef<HTMLInputElement>(null);

  if (jobs.length === 0) return null;

  const successCount = jobs.filter((j) => j.status === 'success').length;
  const failedJob = jobs.find((j) => j.status === 'failed');
  const activeJob = jobs.find((j) => j.status === 'processing');
  const pendingCount = jobs.filter((j) => j.status === 'pending').length;
  const isFinished = !activeJob && !pausedOnError && pendingCount === 0;

  return (
    <aside
      aria-label="Statement Processing Queue"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        if (e.dataTransfer.files?.length) {
          onAddMoreStatements(Array.from(e.dataTransfer.files));
        }
      }}
      className={`fixed bottom-20 right-4 z-40 w-[calc(100vw-2rem)] max-w-md rounded-2xl border bg-white/95 p-4 shadow-2xl backdrop-blur-md transition dark:bg-[#111827]/95 ${
        isDraggingOver
          ? 'border-emerald-500 ring-2 ring-emerald-500/30'
          : 'border-slate-200 dark:border-slate-800'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {pausedOnError ? (
            <AlertCircle className="h-4.5 w-4.5 shrink-0 text-rose-600 dark:text-rose-400" />
          ) : isFinished ? (
            <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <Loader2 className="h-4.5 w-4.5 shrink-0 animate-spin text-emerald-600 dark:text-emerald-400" />
          )}
          <div className="min-w-0">
            <p className="truncate font-display text-xs font-bold text-slate-900 dark:text-slate-50">
              {pausedOnError
                ? 'Statement Processing Paused (Error)'
                : userPaused
                ? `Queue Paused (${progressPercent}%)`
                : isFinished
                ? `Completed (${successCount}/${jobs.length} succeeded)`
                : `Processing Statements (${progressPercent}%)`}
            </p>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {pausedOnError
                ? `Stopped on ${failedJob?.fileName ?? 'error'} — awaiting your action`
                : userPaused
                ? `${pendingCount} statement${pendingCount === 1 ? '' : 's'} waiting — click Resume to continue`
                : activeJob
                ? `${activeJob.fileName}${chunkNote ? ` • ${chunkNote}` : ''}`
                : `${successCount} succeeded • ${jobs.filter((j) => j.status === 'failed').length} failed`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <input
            ref={addInputRef}
            type="file"
            multiple
            accept=".pdf,.csv,.txt,application/pdf,text/csv"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                onAddMoreStatements(Array.from(e.target.files));
              }
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => addInputRef.current?.click()}
            title="Add more statements to queue"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Plus className="h-3 w-3" /> Add
          </button>
          {(activeJob || pendingCount > 0) && !pausedOnError && (
            <button
              type="button"
              onClick={onTogglePause}
              title={userPaused ? 'Resume queue' : 'Pause queue'}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {userPaused ? (
                <>
                  <Play className="h-3 w-3 text-emerald-600" /> Resume
                </>
              ) : (
                <>
                  <Pause className="h-3 w-3 text-amber-600" /> Pause
                </>
              )}
            </button>
          )}
          <span className="font-mono-num rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
            {progressPercent}%
          </span>
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            aria-label="Toggle queue details"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </button>
          {isFinished && (
            <button
              type="button"
              onClick={onClearDone}
              aria-label="Dismiss queue"
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar */}
      <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            pausedOnError
              ? 'bg-rose-500'
              : 'bg-emerald-600 dark:bg-emerald-400'
          }`}
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      {/* Details List */}
      {expanded && (
        <ul className="mt-3 max-h-48 space-y-1.5 overflow-y-auto pr-1 text-xs">
          {jobs.map((job) => (
            <li
              key={job.id}
              className={`rounded-xl border px-3 py-2 ${
                job.status === 'failed'
                  ? 'border-rose-200 bg-rose-50/80 text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200'
                  : job.status === 'success'
                  ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-200'
                  : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold">{job.fileName}</span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase">
                    {job.status === 'processing' && 'Scanning...'}
                    {job.status === 'success' && 'Success'}
                    {job.status === 'failed' && 'Failed'}
                    {job.status === 'skipped' && 'Skipped'}
                    {job.status === 'pending' && (
                      <span className="inline-flex items-center gap-1 text-slate-400">
                        <Clock className="h-3 w-3" /> Queued
                      </span>
                    )}
                  </span>
                  {job.status !== 'processing' && (
                    <button
                      type="button"
                      onClick={() => onRemoveJob(job.id)}
                      aria-label={`Remove ${job.fileName} from queue`}
                      title="Remove from queue"
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-rose-600 dark:hover:bg-slate-800"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
              {job.message && (
                <p className="mt-0.5 text-[11px] opacity-90">{job.message}</p>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* User Action Controls when stopped after first failure */}
      {pausedOnError && (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onRetryFailed}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 dark:bg-emerald-400 dark:text-slate-950"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Retry & Continue
          </button>
          <button
            type="button"
            onClick={onSkipFailed}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <SkipForward className="h-3.5 w-3.5" />
            Skip & Continue
          </button>
          <button
            type="button"
            onClick={onCancelRemaining}
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
          >
            Stop
          </button>
        </div>
      )}
    </aside>
  );
}
