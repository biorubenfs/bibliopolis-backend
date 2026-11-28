import { BookCover } from '../../types.js'

export enum TaskName {
  SyncBooksFromSources = 'sync-books-from-sources'
}

export enum TaskRunTrigger {
  Cron = 'cron',
  Manual = 'manual'
}

export enum TaskRunStatus {
  Running = 'running',
  Completed = 'completed',
  Failed = 'failed',
  // The server stopped while the run was in progress
  Interrupted = 'interrupted'
}

export enum TaskRunItemOutcome {
  Updated = 'updated',
  Skipped = 'skipped',
  Failed = 'failed'
}

export enum TaskRunItemReason {
  NoIsbn = 'no_isbn',
  NoUsefulData = 'no_useful_data',
  NotFoundInSources = 'not_found_in_sources',
  Error = 'error'
}

/** Runs and their items are deleted by a TTL index after this time */
export const TASK_RUNS_RETENTION_SECONDS = 180 * 24 * 60 * 60

export interface DBTaskRun {
  _id: string
  taskName: TaskName
  trigger: TaskRunTrigger
  status: TaskRunStatus
  startedAt: Date
  finishedAt: Date | null
  error: string | null
}

/** What the run filled in the book: null when that field was not changed */
export interface TaskRunItemChanges {
  authors: readonly string[] | null
  cover: BookCover | null
}

export interface DBTaskRunItem {
  _id: string
  runId: string
  bookId: string
  isbn: string | null
  bookTitle: string
  outcome: TaskRunItemOutcome
  reason: TaskRunItemReason | null
  changes: TaskRunItemChanges
  userBooksModified: number
  errorMessage: string | null
  createdAt: Date
}

export type NewTaskRunItem = Omit<DBTaskRunItem, '_id' | 'runId' | 'createdAt'>

export interface TaskRunCounts {
  total: number
  updated: number
  skipped: number
  failed: number
  userBooksModified: number
}

export interface TaskRunOutcomeCount {
  runId: string
  outcome: TaskRunItemOutcome
  count: number
  userBooksModified: number
}

export interface TaskRunItemsFilter {
  outcomes?: readonly TaskRunItemOutcome[]
}

/** What a task receives to store what it does with each item */
export interface TaskRunRecorder {
  readonly runId: string
  record: (item: NewTaskRunItem) => Promise<void>
}
