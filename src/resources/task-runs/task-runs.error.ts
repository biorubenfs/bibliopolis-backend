import ApiError from '../../error/api-error.js'
import { ApiRestErrorCode } from '../../error/types.js'

export class TaskRunNotFoundError extends ApiError {
  constructor (message: string) {
    super(ApiRestErrorCode.NotFoundError, 404, message)
  }
}

export class TaskAlreadyRunningError extends ApiError {
  constructor (message: string) {
    super(ApiRestErrorCode.TaskAlreadyRunning, 409, message)
  }
}
