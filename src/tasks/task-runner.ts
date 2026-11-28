import { MongoServerError } from 'mongodb'
import logger from '../logger.js'
import taskRunItemsDao from '../resources/task-runs/task-run-items.dao.js'
import taskRunsDao from '../resources/task-runs/task-runs.dao.js'
import { TaskRunEntity } from '../resources/task-runs/task-runs.entity.js'
import { TaskAlreadyRunningError } from '../resources/task-runs/task-runs.error.js'
import { TaskName, TaskRunRecorder, TaskRunStatus, TaskRunTrigger } from '../resources/task-runs/task-runs.interfaces.js'
import { syncBooksFromSources } from './update-incomplete-books.task.js'

export type TaskFunction = (recorder: TaskRunRecorder) => Promise<void>

const tasks: Record<TaskName, TaskFunction> = {
  [TaskName.SyncBooksFromSources]: syncBooksFromSources
}

export interface StartedTaskRun {
  run: TaskRunEntity
  // Settles when the task ends, whatever the result: its failure is stored in the run, never thrown
  done: Promise<void>
}

/** Stores a run of the task, starts it and returns without waiting for it to end */
export async function startTaskRun (taskName: TaskName, trigger: TaskRunTrigger): Promise<StartedTaskRun> {
  let run: TaskRunEntity
  try {
    run = await taskRunsDao.create(taskName, trigger)
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      throw new TaskAlreadyRunningError(`task ${taskName} is already running`)
    }
    throw error
  }

  const recorder: TaskRunRecorder = {
    runId: run.id,
    record: async (item) => await taskRunItemsDao.create(run.id, item)
  }

  const done = (async () => {
    logger.info(`[ task ] task started ${taskName}, runId: ${run.id}, trigger: ${trigger}`)
    try {
      await tasks[taskName](recorder)
      await taskRunsDao.finish(run.id, TaskRunStatus.Completed, null)
      logger.info(`[ task ] task finished ${taskName}, runId: ${run.id}`)
    } catch (error) {
      logger.error(`[ task ] task failed ${taskName}, runId: ${run.id}`, error)
      await taskRunsDao.finish(run.id, TaskRunStatus.Failed, error instanceof Error ? error.message : String(error))
        .catch(finishError => logger.error(`[ task ] could not store the failure of ${taskName}, runId: ${run.id}`, finishError))
    }
  })()

  return { run, done }
}

/** Marks as interrupted the runs a previous server left in progress. Call it before scheduling the tasks. */
export async function interruptStaleTaskRuns (): Promise<void> {
  const interrupted = await taskRunsDao.interruptRunning()
  if (interrupted > 0) {
    logger.warn(`[ task ] ${interrupted} task runs left in progress by a previous server marked as interrupted`)
  }
}
