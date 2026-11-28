import { z } from 'zod'
import { paginationQuerySchema } from '../../pagination.schema.js'
import { TaskName, TaskRunItemOutcome } from './task-runs.interfaces.js'

const outcomeSchema = z.nativeEnum(TaskRunItemOutcome)

export const createTaskRunSchema = z.object({
  taskName: z.nativeEnum(TaskName)
}).strict()

export const listTaskRunsQuerySchema = paginationQuerySchema.extend({
  taskName: z.nativeEnum(TaskName).optional()
})

export const listTaskRunItemsQuerySchema = paginationQuerySchema.extend({
  outcome: z.union([outcomeSchema, z.array(outcomeSchema)]).optional()
})
