import { Router } from 'express'
import handler from '../../handler.js'
import bodyValidator from '../../middlewares/body-validator.middleware.js'
import { queryParamsValidator } from '../../middlewares/query-params-validator.middleware.js'
import { HttpStatusCode } from '../../types.js'
import { createTaskRunSchema, listTaskRunItemsQuerySchema, listTaskRunsQuerySchema } from './task-runs.schemas.js'
import taskRunsService from './task-runs.service.js'

const taskRunsRouter = Router()

taskRunsRouter.get('/', queryParamsValidator(listTaskRunsQuerySchema), handler(async (req) => {
  const { skip, limit, taskName } = req.query
  const result = await taskRunsService.list(taskName, { skip, limit })
  return { status: HttpStatusCode.OK, data: result }
}))

taskRunsRouter.post('/', bodyValidator(createTaskRunSchema), handler(async (req) => {
  const result = await taskRunsService.create(req.body.taskName)
  return { status: HttpStatusCode.Accepted, data: result }
}))

taskRunsRouter.get('/:id', handler(async (req) => {
  const result = await taskRunsService.get(req.params.id)
  return { status: HttpStatusCode.OK, data: result }
}))

taskRunsRouter.get('/:id/items', queryParamsValidator(listTaskRunItemsQuerySchema), handler(async (req) => {
  const { skip, limit, outcome } = req.query
  const filter = { outcomes: outcome != null ? [outcome].flat() : undefined }
  const result = await taskRunsService.listItems(req.params.id, filter, { skip, limit })
  return { status: HttpStatusCode.OK, data: result }
}))

export default taskRunsRouter
