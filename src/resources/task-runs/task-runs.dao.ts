import { Filter } from 'mongodb'
import { ulid } from 'ulid'
import Dao from '../../dao.js'
import { TaskRunEntity } from './task-runs.entity.js'
import { DBTaskRun, TASK_RUNS_RETENTION_SECONDS, TaskName, TaskRunStatus, TaskRunTrigger } from './task-runs.interfaces.js'

function dbTaskRunToEntity (dbTaskRun: DBTaskRun | null): TaskRunEntity | null {
  return dbTaskRun == null ? null : new TaskRunEntity(dbTaskRun)
}

function listFilter (taskName: TaskName | undefined): Filter<DBTaskRun> {
  return taskName == null ? {} : { taskName }
}

class TaskRunsDao extends Dao<DBTaskRun> {
  constructor () {
    super('task_runs')
  }

  async init (): Promise<void> {
    await this.collection.createIndex({ taskName: 1, _id: -1 })
    // Only one run of each task can be in progress: a second insert fails with a duplicate key
    await this.collection.createIndex(
      { taskName: 1 },
      { name: 'one_running_run_per_task', unique: true, partialFilterExpression: { status: TaskRunStatus.Running } }
    )
    await this.collection.createIndex({ startedAt: 1 }, { expireAfterSeconds: TASK_RUNS_RETENTION_SECONDS })
  }

  async create (taskName: TaskName, trigger: TaskRunTrigger): Promise<TaskRunEntity> {
    const dbTaskRun: DBTaskRun = {
      _id: ulid(),
      taskName,
      trigger,
      status: TaskRunStatus.Running,
      startedAt: new Date(),
      finishedAt: null,
      error: null
    }

    await this.collection.insertOne(dbTaskRun)
    return new TaskRunEntity(dbTaskRun)
  }

  async findById (id: string): Promise<TaskRunEntity | null> {
    return dbTaskRunToEntity(await this.collection.findOne({ _id: id }))
  }

  async list (taskName: TaskName | undefined, skip: number, limit: number): Promise<TaskRunEntity[]> {
    const dbTaskRuns = await this.collection.find(listFilter(taskName))
      .sort({ _id: -1 })
      .skip(skip)
      .limit(limit)
      .toArray()
    return dbTaskRuns.map(dbTaskRun => new TaskRunEntity(dbTaskRun))
  }

  async count (taskName: TaskName | undefined): Promise<number> {
    return await this.collection.countDocuments(listFilter(taskName))
  }

  async finish (id: string, status: TaskRunStatus.Completed | TaskRunStatus.Failed, error: string | null): Promise<void> {
    await this.collection.updateOne({ _id: id }, { $set: { status, finishedAt: new Date(), error } })
  }

  /** The runs left in progress by a server that stopped: nothing will finish them */
  async interruptRunning (): Promise<number> {
    const { modifiedCount } = await this.collection.updateMany(
      { status: TaskRunStatus.Running },
      { $set: { status: TaskRunStatus.Interrupted, finishedAt: new Date() } }
    )
    return modifiedCount
  }
}

export default new TaskRunsDao()
