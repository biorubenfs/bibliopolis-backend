import { Filter } from 'mongodb'
import { ulid } from 'ulid'
import Dao from '../../dao.js'
import { TaskRunItemEntity } from './task-run-items.entity.js'
import { DBTaskRunItem, NewTaskRunItem, TASK_RUNS_RETENTION_SECONDS, TaskRunItemsFilter, TaskRunOutcomeCount } from './task-runs.interfaces.js'

function listFilter (runId: string, filter: TaskRunItemsFilter): Filter<DBTaskRunItem> {
  const mongoFilter: Filter<DBTaskRunItem> = { runId }

  if (filter.outcomes != null) {
    mongoFilter.outcome = { $in: [...filter.outcomes] }
  }

  return mongoFilter
}

class TaskRunItemsDao extends Dao<DBTaskRunItem> {
  constructor () {
    super('task_run_items')
  }

  async init (): Promise<void> {
    await this.collection.createIndex({ runId: 1, _id: 1 })
    await this.collection.createIndex({ createdAt: 1 }, { expireAfterSeconds: TASK_RUNS_RETENTION_SECONDS })
  }

  async create (runId: string, item: NewTaskRunItem): Promise<void> {
    await this.collection.insertOne({ ...item, _id: ulid(), runId, createdAt: new Date() })
  }

  /** How many items of each outcome has each run, and how many user books they changed. Counted in the database. */
  async countByOutcome (runIds: readonly string[]): Promise<TaskRunOutcomeCount[]> {
    return await this.collection.aggregate<TaskRunOutcomeCount>([
      { $match: { runId: { $in: [...runIds] } } },
      {
        $group: {
          _id: { runId: '$runId', outcome: '$outcome' },
          count: { $sum: 1 },
          userBooksModified: { $sum: '$userBooksModified' }
        }
      },
      { $project: { _id: 0, runId: '$_id.runId', outcome: '$_id.outcome', count: 1, userBooksModified: 1 } }
    ]).toArray()
  }

  async list (runId: string, filter: TaskRunItemsFilter, skip: number, limit: number): Promise<TaskRunItemEntity[]> {
    const dbItems = await this.collection.find(listFilter(runId, filter))
      .sort({ _id: 1 })
      .skip(skip)
      .limit(limit)
      .toArray()
    return dbItems.map(dbItem => new TaskRunItemEntity(dbItem))
  }

  async count (runId: string, filter: TaskRunItemsFilter): Promise<number> {
    return await this.collection.countDocuments(listFilter(runId, filter))
  }
}

export default new TaskRunItemsDao()
