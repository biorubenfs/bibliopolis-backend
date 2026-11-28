import { Entity, EntityType } from '../../entity.js'
import { DBTaskRun, TaskName, TaskRunCounts, TaskRunStatus, TaskRunTrigger } from './task-runs.interfaces.js'

export class TaskRunEntity extends Entity<EntityType.TaskRuns> {
  readonly taskName: TaskName
  readonly trigger: TaskRunTrigger
  readonly status: TaskRunStatus
  readonly startedAt: Date
  readonly finishedAt: Date | null
  readonly error: string | null
  readonly counts: TaskRunCounts | null

  constructor (private readonly data: DBTaskRun, counts: TaskRunCounts | null = null) {
    super(EntityType.TaskRuns, data._id)
    this.taskName = data.taskName
    this.trigger = data.trigger
    this.status = data.status
    this.startedAt = data.startedAt
    this.finishedAt = data.finishedAt
    this.error = data.error
    this.counts = counts
  }

  // The counts are not stored: they are calculated from the items when reading, so they are right while the run is in progress
  withCounts (counts: TaskRunCounts): TaskRunEntity {
    return new TaskRunEntity(this.data, counts)
  }

  attributes (): Object {
    return {
      taskName: this.taskName,
      trigger: this.trigger,
      status: this.status,
      counts: this.counts,
      startedAt: this.startedAt,
      finishedAt: this.finishedAt,
      error: this.error
    }
  }
}
