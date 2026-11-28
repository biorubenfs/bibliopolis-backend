import { schedule, ScheduledTask } from 'node-cron'
import logger from '../logger.js'
import { TaskName, TaskRunTrigger } from '../resources/task-runs/task-runs.interfaces.js'
import { startTaskRun } from './task-runner.js'

interface CronTaskDefinition {
  name: TaskName
  schedule: string
  enabled: boolean
}

const cronTasks: CronTaskDefinition[] = [
  {
    name: TaskName.SyncBooksFromSources,
    schedule: '0 3 * * 6', // every Saturday at 3:00 AM
    enabled: true
  }
]

export function startCronTasks (): ScheduledTask[] {
  const scheduledTasks: ScheduledTask[] = []

  for (const definition of cronTasks) {
    if (!definition.enabled) {
      logger.info(`[ task ] task disabled ${definition.name}, skipping`)
      continue
    }

    const scheduled = schedule(definition.schedule, async () => {
      try {
        const { done } = await startTaskRun(definition.name, TaskRunTrigger.Cron)
        await done
      } catch (err) {
        // The run could not even be created, e.g. an admin launched it by hand and it is still in progress
        logger.error(`[ task ] task not started ${definition.name}`, err)
      }
    })

    scheduledTasks.push(scheduled)
    logger.info(`[ task ] task scheduled ${definition.name}, schedule: ${definition.schedule}`)
  }

  return scheduledTasks
}
