import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import testUtils from '../utils/utils.js'
import { DataSetType, loadDataInDb, MockDataSet } from '../../load-data.js'
import mongo from '../../mongo.js'
import { ApiRestErrorCode } from '../../error/types.js'
import { makeJwt } from '../../resources/auth/auth.utils.js'
import booksDao from '../../resources/books/books.dao.js'
import taskRunItemsDao from '../../resources/task-runs/task-run-items.dao.js'
import taskRunsDao from '../../resources/task-runs/task-runs.dao.js'
import { DBTaskRun, DBTaskRunItem, TaskName, TaskRunItemOutcome, TaskRunItemReason, TaskRunStatus, TaskRunTrigger } from '../../resources/task-runs/task-runs.interfaces.js'
import { BooksSource } from '../../resources/sources/sources.types.js'
import { Role } from '../../resources/users/users.interfaces.js'
import { getCoverUrl } from '../../utils.js'

const adminAuth = testUtils.buildAuthorizationHeader(makeJwt('01J9BK7YX0D5NHHBN70Q4N7P69', Role.Admin))
const regularAuth = testUtils.buildAuthorizationHeader(makeJwt('01J9BHWZ8N4B1JBSAFCBKQGERS', Role.Regular))

const OLD_RUN_ID = '01JA0000000000000000000001'
const NEW_RUN_ID = '01JA0000000000000000000002'
const STARTED_AT = new Date('2026-11-21T03:00:00.000Z')
const FINISHED_AT = new Date('2026-11-21T03:05:00.000Z')

async function request (method: string, path: string, auth: string, body?: object): Promise<{ status: number, body: any }> {
  const response = await fetch(new URL(path, testUtils.TESTS_BASE_URL), {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: auth },
    body: body != null ? JSON.stringify(body) : undefined
  })
  return { status: response.status, body: await response.json() }
}

function run (id: string, status = TaskRunStatus.Completed): DBTaskRun {
  return {
    _id: id,
    taskName: TaskName.SyncBooksFromSources,
    trigger: TaskRunTrigger.Cron,
    status,
    startedAt: STARTED_AT,
    finishedAt: status === TaskRunStatus.Running ? null : FINISHED_AT,
    error: null
  }
}

function item (id: string, outcome: TaskRunItemOutcome, userBooksModified = 0): DBTaskRunItem {
  return {
    _id: id,
    runId: NEW_RUN_ID,
    bookId: `book-${id}`,
    isbn: '9780306406157',
    bookTitle: `Book ${id}`,
    outcome,
    reason: outcome === TaskRunItemOutcome.Updated ? null : outcome === TaskRunItemOutcome.Skipped ? TaskRunItemReason.NoUsefulData : TaskRunItemReason.Error,
    changes: outcome === TaskRunItemOutcome.Updated
      ? { authors: ['New author'], cover: { source: BooksSource.GOOGLE_BOOKS, value: 'google-id' } }
      : { authors: null, cover: null },
    userBooksModified,
    errorMessage: outcome === TaskRunItemOutcome.Failed ? 'boom' : null,
    createdAt: STARTED_AT
  }
}

async function waitUntilFinished (id: string): Promise<any> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const { body } = await request('GET', `/task-runs/${id}`, adminAuth)
    if (body.results.attributes.status !== TaskRunStatus.Running) return body.results
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error(`task run ${id} did not finish`)
}

beforeAll(async () => {
  await loadDataInDb(DataSetType.Test, MockDataSet.Users)
  await taskRunsDao.init()
  await taskRunItemsDao.init()
})

beforeEach(async () => {
  await booksDao.collection.deleteMany({})
  await taskRunsDao.collection.deleteMany({})
  await taskRunItemsDao.collection.deleteMany({})
  await taskRunsDao.collection.insertMany([run(OLD_RUN_ID), run(NEW_RUN_ID)])
  await taskRunItemsDao.collection.insertMany([
    item('01JA0000000000000000000010', TaskRunItemOutcome.Updated, 2),
    item('01JA0000000000000000000011', TaskRunItemOutcome.Updated, 1),
    item('01JA0000000000000000000012', TaskRunItemOutcome.Skipped),
    item('01JA0000000000000000000013', TaskRunItemOutcome.Failed)
  ])
})

afterAll(async () => {
  await mongo.clean()
})

describe('task runs permissions', () => {
  it.each([
    ['GET', '/task-runs'],
    ['GET', `/task-runs/${NEW_RUN_ID}`],
    ['GET', `/task-runs/${NEW_RUN_ID}/items`],
    ['POST', '/task-runs']
  ])('%s %s - should reject a regular user', async (method, path) => {
    const { status, body } = await request(method, path, regularAuth, method === 'POST' ? { taskName: TaskName.SyncBooksFromSources } : undefined)

    expect(status).toBe(403)
    expect(body.errorCode).toBe(ApiRestErrorCode.PermissionError)
  })
})

describe('GET /task-runs', () => {
  it('should list the runs from the newest, with their counts', async () => {
    const { status, body } = await request('GET', '/task-runs', adminAuth)

    expect(status).toBe(200)
    expect(body.paginationInfo).toEqual({ skip: 0, limit: 10, total: 2 })
    expect(body.results.map((result: any) => result.id)).toEqual([NEW_RUN_ID, OLD_RUN_ID])
    expect(body.results[0]).toEqual({
      type: 'task-runs',
      id: NEW_RUN_ID,
      attributes: {
        taskName: TaskName.SyncBooksFromSources,
        trigger: TaskRunTrigger.Cron,
        status: TaskRunStatus.Completed,
        counts: { total: 4, updated: 2, skipped: 1, failed: 1, userBooksModified: 3 },
        startedAt: STARTED_AT.toISOString(),
        finishedAt: FINISHED_AT.toISOString(),
        error: null
      }
    })
    expect(body.results[1].attributes.counts).toEqual({ total: 0, updated: 0, skipped: 0, failed: 0, userBooksModified: 0 })
  })

  it('should paginate', async () => {
    const { body } = await request('GET', '/task-runs?skip=1&limit=1', adminAuth)

    expect(body.results.map((result: any) => result.id)).toEqual([OLD_RUN_ID])
    expect(body.paginationInfo).toEqual({ skip: 1, limit: 1, total: 2 })
  })

  it('should reject an unknown task name', async () => {
    const { status, body } = await request('GET', '/task-runs?taskName=unknown', adminAuth)

    expect(status).toBe(400)
    expect(body.errorCode).toBe(ApiRestErrorCode.ValidationError)
  })
})

describe('GET /task-runs/:id', () => {
  it('should return the run with its counts', async () => {
    const { status, body } = await request('GET', `/task-runs/${NEW_RUN_ID}`, adminAuth)

    expect(status).toBe(200)
    expect(body.results.attributes.counts).toEqual({ total: 4, updated: 2, skipped: 1, failed: 1, userBooksModified: 3 })
  })

  it('should return 404 for an unknown run', async () => {
    const { status, body } = await request('GET', '/task-runs/unknown', adminAuth)

    expect(status).toBe(404)
    expect(body.message).toBe('task run not found')
  })
})

describe('GET /task-runs/:id/items', () => {
  it('should list the items of the run in the order they were processed', async () => {
    const { status, body } = await request('GET', `/task-runs/${NEW_RUN_ID}/items`, adminAuth)

    expect(status).toBe(200)
    expect(body.paginationInfo).toEqual({ skip: 0, limit: 10, total: 4 })
    expect(body.results[0]).toEqual({
      type: 'task-run-items',
      id: '01JA0000000000000000000010',
      attributes: {
        runId: NEW_RUN_ID,
        bookId: 'book-01JA0000000000000000000010',
        isbn: '9780306406157',
        bookTitle: 'Book 01JA0000000000000000000010',
        outcome: 'updated',
        reason: null,
        changes: {
          authors: ['New author'],
          cover: { source: BooksSource.GOOGLE_BOOKS, value: 'google-id', coverUrl: getCoverUrl(BooksSource.GOOGLE_BOOKS, 'google-id') }
        },
        userBooksModified: 2,
        errorMessage: null,
        createdAt: STARTED_AT.toISOString()
      }
    })
  })

  it('should filter by one or several outcomes', async () => {
    const skipped = await request('GET', `/task-runs/${NEW_RUN_ID}/items?outcome=skipped`, adminAuth)
    const notUpdated = await request('GET', `/task-runs/${NEW_RUN_ID}/items?outcome=skipped&outcome=failed`, adminAuth)

    expect(skipped.body.results.map((result: any) => result.attributes.outcome)).toEqual(['skipped'])
    expect(notUpdated.body.results.map((result: any) => result.attributes.outcome)).toEqual(['skipped', 'failed'])
    expect(notUpdated.body.paginationInfo.total).toBe(2)
  })

  it('should return 404 for an unknown run', async () => {
    const { status } = await request('GET', '/task-runs/unknown/items', adminAuth)

    expect(status).toBe(404)
  })
})

describe('POST /task-runs', () => {
  it('should start the task by hand and return the run in progress', async () => {
    const { status, body } = await request('POST', '/task-runs', adminAuth, { taskName: TaskName.SyncBooksFromSources })

    expect(status).toBe(202)
    expect(body.results.attributes).toMatchObject({
      taskName: TaskName.SyncBooksFromSources,
      trigger: TaskRunTrigger.Manual,
      status: TaskRunStatus.Running,
      finishedAt: null,
      counts: { total: 0, updated: 0, skipped: 0, failed: 0, userBooksModified: 0 }
    })

    // There are no incomplete books, so the run ends at once without asking the sources
    const finished = await waitUntilFinished(body.results.id)
    expect(finished.attributes.status).toBe(TaskRunStatus.Completed)
  })

  it('should reject a second run while one is in progress', async () => {
    await taskRunsDao.collection.insertOne(run('01JA0000000000000000000003', TaskRunStatus.Running))

    const { status, body } = await request('POST', '/task-runs', adminAuth, { taskName: TaskName.SyncBooksFromSources })

    expect(status).toBe(409)
    expect(body.errorCode).toBe(ApiRestErrorCode.TaskAlreadyRunning)
    expect(body.message).toBe('task sync-books-from-sources is already running')
  })

  it('should reject an unknown task name', async () => {
    const { status } = await request('POST', '/task-runs', adminAuth, { taskName: 'unknown' })

    expect(status).toBe(400)
  })
})
