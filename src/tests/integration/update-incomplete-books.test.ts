import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import config from '../../config.js'
import mongo from '../../mongo.js'
import booksDao from '../../resources/books/books.dao.js'
import { BooksSource } from '../../resources/sources/sources.types.js'
import userBooksDao from '../../resources/user-books/user-books.dao.js'
import taskRunItemsDao from '../../resources/task-runs/task-run-items.dao.js'
import taskRunsDao from '../../resources/task-runs/task-runs.dao.js'
import { TaskAlreadyRunningError } from '../../resources/task-runs/task-runs.error.js'
import { DBTaskRunItem, TaskName, TaskRunStatus, TaskRunTrigger } from '../../resources/task-runs/task-runs.interfaces.js'
import { interruptStaleTaskRuns, startTaskRun } from '../../tasks/task-runner.js'
import { BookCover } from '../../types.js'

const BOOK_ID = 'sync-book'
const ISBN = '9780306406157'
const NO_COVER: BookCover = { source: null, value: null }
const GOOGLE_COVER: BookCover = { source: BooksSource.GOOGLE_BOOKS, value: 'google-id' }
const OPEN_LIBRARY_COVER: BookCover = { source: BooksSource.OPEN_LIBRARY, value: '123' }
const OLD_DATE = new Date('2020-01-01T00:00:00.000Z')

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status })

function stubSources (google: unknown, openLibrary: unknown): void {
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const { hostname } = new URL(input)
    if (hostname === config.googleBooks.domain.hostname) return google != null ? json(google) : json({}, 404)
    if (hostname === config.openLibrary.domain.hostname) return openLibrary != null ? json(openLibrary) : json({}, 404)
    throw new Error(`Unexpected request to ${hostname}`)
  })
}

function googleVolume (authors?: string[], hasCover = false): unknown {
  return {
    items: [{
      id: 'google-id',
      volumeInfo: {
        title: 'Title',
        authors,
        industryIdentifiers: [{ type: 'ISBN_13', identifier: ISBN }],
        imageLinks: hasCover ? { thumbnail: 'thumbnail', smallThumbnail: 'small' } : undefined
      }
    }]
  }
}

async function insertBook (authors: string[], cover: BookCover): Promise<void> {
  await booksDao.collection.insertOne({
    _id: BOOK_ID,
    title: 'Title',
    authors,
    cover,
    isbn13: ISBN,
    isbn10: null,
    createdAt: OLD_DATE,
    updatedAt: OLD_DATE
  })
  await userBooksDao.collection.insertOne({
    _id: 'sync-user-book',
    libraries: [],
    bookId: BOOK_ID,
    bookTitle: 'Title',
    bookAuthors: authors,
    bookCover: cover,
    bookIsbn13: ISBN,
    bookIsbn10: null,
    rating: null,
    notes: null,
    readingStatus: null,
    finishedYear: null,
    userId: 'sync-user',
    createdAt: OLD_DATE,
    updatedAt: OLD_DATE
  })
}

/** Runs the task to the end and returns the id of its run */
async function syncBooksFromSources (): Promise<string> {
  const { run, done } = await startTaskRun(TaskName.SyncBooksFromSources, TaskRunTrigger.Manual)
  await done
  return run.id
}

async function onlyItem (runId: string): Promise<DBTaskRunItem> {
  const items = await taskRunItemsDao.collection.find({ runId }).toArray()
  expect(items).toHaveLength(1)
  return items[0]
}

async function expectStoredData (authors: string[], cover: BookCover): Promise<void> {
  const book = await booksDao.collection.findOne({ _id: BOOK_ID })
  const userBook = await userBooksDao.collection.findOne({ _id: 'sync-user-book' })

  expect(book?.authors).toEqual(authors)
  expect(book?.cover).toEqual(cover)
  expect(userBook?.bookAuthors).toEqual(authors)
  expect(userBook?.bookCover).toEqual(cover)
}

// The test server does not go through App, and mongo.clean() drops the indexes, so each suite creates them
beforeAll(async () => {
  await taskRunsDao.init()
  await taskRunItemsDao.init()
})

beforeEach(async () => {
  await booksDao.collection.deleteMany({})
  await userBooksDao.collection.deleteMany({})
  await taskRunsDao.collection.deleteMany({})
  await taskRunItemsDao.collection.deleteMany({})
})

afterEach(() => {
  vi.unstubAllGlobals()
})

afterAll(async () => {
  await mongo.clean()
})

describe('syncBooksFromSources', () => {
  it('should fill both fields when the book has neither', async () => {
    await insertBook([], NO_COVER)
    stubSources(googleVolume(['New author'], true), null)

    await syncBooksFromSources()

    await expectStoredData(['New author'], GOOGLE_COVER)
  })

  it('should keep the cover when the sources only bring authors', async () => {
    await insertBook([], OPEN_LIBRARY_COVER)
    stubSources(googleVolume(['New author']), null)

    await syncBooksFromSources()

    await expectStoredData(['New author'], OPEN_LIBRARY_COVER)
  })

  it('should keep the authors when the sources only bring a cover', async () => {
    await insertBook(['Existing author'], NO_COVER)
    stubSources(null, { title: 'Title', isbn_13: [ISBN], covers: [123] })

    await syncBooksFromSources()

    await expectStoredData(['Existing author'], OPEN_LIBRARY_COVER)
  })

  it('should not replace existing authors with the ones from the sources', async () => {
    await insertBook(['Handwritten author'], NO_COVER)
    stubSources(googleVolume(['Other author'], true), null)

    await syncBooksFromSources()

    await expectStoredData(['Handwritten author'], GOOGLE_COVER)
  })

  it('should not replace an existing cover with the one from the sources', async () => {
    await insertBook([], OPEN_LIBRARY_COVER)
    stubSources(googleVolume(['New author'], true), null)

    await syncBooksFromSources()

    await expectStoredData(['New author'], OPEN_LIBRARY_COVER)
  })

  it('should not touch the book when the sources do not bring what it is missing', async () => {
    await insertBook(['Existing author'], NO_COVER)
    stubSources(googleVolume(['Other author']), null)

    await syncBooksFromSources()

    const book = await booksDao.collection.findOne({ _id: BOOK_ID })
    expect(book?.updatedAt).toEqual(OLD_DATE)
    await expectStoredData(['Existing author'], NO_COVER)
  })
})

describe('syncBooksFromSources run record', () => {
  it('should store a completed run with what it filled in each book', async () => {
    await insertBook([], NO_COVER)
    stubSources(googleVolume(['New author'], true), null)

    const runId = await syncBooksFromSources()

    const run = await taskRunsDao.collection.findOne({ _id: runId })
    expect(run).toMatchObject({ taskName: TaskName.SyncBooksFromSources, trigger: TaskRunTrigger.Manual, status: TaskRunStatus.Completed, error: null })
    expect(run?.finishedAt).toBeInstanceOf(Date)
    expect(await onlyItem(runId)).toMatchObject({
      bookId: BOOK_ID,
      isbn: ISBN,
      bookTitle: 'Title',
      outcome: 'updated',
      reason: null,
      changes: { authors: ['New author'], cover: GOOGLE_COVER },
      userBooksModified: 1,
      errorMessage: null
    })
  })

  it('should only store the fields it changed', async () => {
    await insertBook(['Existing author'], NO_COVER)
    stubSources(null, { title: 'Title', isbn_13: [ISBN], covers: [123] })

    const runId = await syncBooksFromSources()

    expect((await onlyItem(runId)).changes).toEqual({ authors: null, cover: OPEN_LIBRARY_COVER })
  })

  it('should store a skipped book when the sources do not bring what it is missing', async () => {
    await insertBook(['Existing author'], NO_COVER)
    stubSources(googleVolume(['Other author']), null)

    const runId = await syncBooksFromSources()

    expect(await onlyItem(runId)).toMatchObject({ outcome: 'skipped', reason: 'no_useful_data', changes: { authors: null, cover: null }, userBooksModified: 0 })
  })

  it('should store a skipped book when no source knows the ISBN', async () => {
    await insertBook([], NO_COVER)
    stubSources(null, null)

    const runId = await syncBooksFromSources()

    expect(await onlyItem(runId)).toMatchObject({ outcome: 'skipped', reason: 'not_found_in_sources' })
  })

  it('should store a skipped book without ISBN', async () => {
    await insertBook([], NO_COVER)
    // isbn13 is required: only a corrupt document has no ISBN, but the task must not stop on it
    await booksDao.collection.updateOne({ _id: BOOK_ID }, { $unset: { isbn13: '' } })
    stubSources(null, null)

    const runId = await syncBooksFromSources()

    expect(await onlyItem(runId)).toMatchObject({ isbn: null, outcome: 'skipped', reason: 'no_isbn' })
  })

  it('should not start a second run while one is in progress', async () => {
    await taskRunsDao.create(TaskName.SyncBooksFromSources, TaskRunTrigger.Cron)

    await expect(startTaskRun(TaskName.SyncBooksFromSources, TaskRunTrigger.Manual)).rejects.toBeInstanceOf(TaskAlreadyRunningError)
  })

  it('should mark as interrupted the runs left in progress', async () => {
    const run = await taskRunsDao.create(TaskName.SyncBooksFromSources, TaskRunTrigger.Cron)

    await interruptStaleTaskRuns()

    const stored = await taskRunsDao.collection.findOne({ _id: run.id })
    expect(stored?.status).toBe(TaskRunStatus.Interrupted)
    expect(stored?.finishedAt).toBeInstanceOf(Date)
  })
})
