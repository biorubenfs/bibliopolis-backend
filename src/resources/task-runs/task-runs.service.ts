import { Page } from '../../types.js'
import { CollectionResultObject, SingleResultObject } from '../../results.js'
import { startTaskRun } from '../../tasks/task-runner.js'
import taskRunItemsDao from './task-run-items.dao.js'
import { TaskRunItemEntity } from './task-run-items.entity.js'
import taskRunsDao from './task-runs.dao.js'
import { TaskRunEntity } from './task-runs.entity.js'
import { TaskRunNotFoundError } from './task-runs.error.js'
import { TaskName, TaskRunCounts, TaskRunItemOutcome, TaskRunItemsFilter, TaskRunOutcomeCount, TaskRunTrigger } from './task-runs.interfaces.js'

function countsOf (rows: readonly TaskRunOutcomeCount[]): TaskRunCounts {
  const countOf = (outcome: TaskRunItemOutcome): number => rows.find(row => row.outcome === outcome)?.count ?? 0

  return {
    total: rows.reduce((sum, row) => sum + row.count, 0),
    updated: countOf(TaskRunItemOutcome.Updated),
    skipped: countOf(TaskRunItemOutcome.Skipped),
    failed: countOf(TaskRunItemOutcome.Failed),
    userBooksModified: rows.reduce((sum, row) => sum + row.userBooksModified, 0)
  }
}

class TaskRunsService {
  private async withCountsMany (runs: readonly TaskRunEntity[]): Promise<TaskRunEntity[]> {
    if (runs.length === 0) return []

    const rows = await taskRunItemsDao.countByOutcome(runs.map(run => run.id))
    return runs.map(run => run.withCounts(countsOf(rows.filter(row => row.runId === run.id))))
  }

  private async getRun (id: string): Promise<TaskRunEntity> {
    const run = await taskRunsDao.findById(id)
    if (run == null) {
      throw new TaskRunNotFoundError('task run not found')
    }
    return run
  }

  async list (taskName: TaskName | undefined, page: Page): Promise<CollectionResultObject<TaskRunEntity>> {
    const [runs, total] = await Promise.all([
      taskRunsDao.list(taskName, page.skip, page.limit),
      taskRunsDao.count(taskName)
    ])
    return new CollectionResultObject(await this.withCountsMany(runs), { ...page, total })
  }

  async get (id: string): Promise<SingleResultObject<TaskRunEntity>> {
    const [run] = await this.withCountsMany([await this.getRun(id)])
    return new SingleResultObject(run)
  }

  async listItems (id: string, filter: TaskRunItemsFilter, page: Page): Promise<CollectionResultObject<TaskRunItemEntity>> {
    await this.getRun(id)

    const [items, total] = await Promise.all([
      taskRunItemsDao.list(id, filter, page.skip, page.limit),
      taskRunItemsDao.count(id, filter)
    ])
    return new CollectionResultObject(items, { ...page, total })
  }

  /** Starts the task in the background and returns the run as soon as it exists */
  async create (taskName: TaskName): Promise<SingleResultObject<TaskRunEntity>> {
    const { run } = await startTaskRun(taskName, TaskRunTrigger.Manual)
    return new SingleResultObject(run.withCounts(countsOf([])))
  }
}

export default new TaskRunsService()
