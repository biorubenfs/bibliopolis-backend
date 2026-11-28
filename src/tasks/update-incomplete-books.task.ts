import { WithId } from 'mongodb'
import booksDao from '../resources/books/books.dao.js'
import userBooksDao from '../resources/user-books/user-books.dao.js'
import { getBookFromSourcesApis } from '../utils.js'
import { DBBook } from '../resources/books/books.interfaces.js'
import logger from '../logger.js'
import { BooksApiError } from '../error/errors.js'
import { runInTransaction } from '../transaction-helper.js'
import { NewTaskRunItem, TaskRunItemOutcome, TaskRunItemReason, TaskRunRecorder } from '../resources/task-runs/task-runs.interfaces.js'

const NO_CHANGES = { authors: null, cover: null }

export async function syncBooksFromSources (recorder: TaskRunRecorder): Promise<void> {
  const booksCursor = booksDao.collection.find({
    $or: [
      { authors: { $size: 0 } },
      { 'cover.value': { $eq: null } }
    ]
  })

  const counts = { total: 0, updated: 0, skipped: 0, failed: 0, userBooksModified: 0 }

  try {
    for await (const book of booksCursor) {
      const item = await processBook(book)
      // Outside processBook: a failure storing the item is not a failure of the book, it stops the run
      await recorder.record(item)

      counts.total++
      counts[item.outcome]++
      counts.userBooksModified += item.userBooksModified
    }
  } finally {
    await booksCursor.close()
  }

  logger.info(`[ UPDATE BOOKS TASK ] books data update complete, total: ${counts.total}, updated: ${counts.updated}, skipped: ${counts.skipped}, failed: ${counts.failed}, userBooksModified: ${counts.userBooksModified}`)
}

async function processBook (book: WithId<DBBook>): Promise<NewTaskRunItem> {
  const isbn = book.isbn13 ?? book.isbn10
  const base = { bookId: book._id, isbn, bookTitle: book.title, changes: NO_CHANGES, userBooksModified: 0, errorMessage: null }

  if (isbn == null) {
    logger.warn(`[ UPDATE BOOKS TASK ] book skipped: no ISBN available, bookId: ${book._id}`)
    return { ...base, outcome: TaskRunItemOutcome.Skipped, reason: TaskRunItemReason.NoIsbn }
  }

  try {
    const bookData = await getBookFromSourcesApis(isbn)

    // Only fill what the book is missing: existing data may be handwritten or come from a source that failed today
    const hasNewAuthors = book.authors.length === 0 && bookData.authors.length > 0
    const hasNewCover = book.cover.value == null && bookData.cover.value != null

    if (!hasNewAuthors && !hasNewCover) {
      logger.warn(`[ UPDATE BOOKS TASK ] book skipped: sources returned no useful data, bookId: ${book._id}, isbn: ${isbn}`)
      return { ...base, outcome: TaskRunItemOutcome.Skipped, reason: TaskRunItemReason.NoUsefulData }
    }

    const authors = hasNewAuthors ? bookData.authors : book.authors
    const cover = hasNewCover ? bookData.cover : book.cover

    // The same propagation as a correction from the backoffice: the book and its user books change together
    const { modifiedCount } = await runInTransaction(async (session) => {
      const updatedBook = await booksDao.update(book._id, { authors, cover }, session)
      if (updatedBook == null) throw new Error(`book ${book._id} not found`)
      // Wrapped in an object: runInTransaction treats a null or undefined result as an aborted transaction
      return { modifiedCount: await userBooksDao.syncBookData(book._id, { title: updatedBook.title, authors: updatedBook.authors, cover: updatedBook.cover }, session) }
    })

    logger.info(`[ UPDATE BOOKS TASK ] book updated, bookId: ${book._id}, isbn: ${isbn}, newAuthors: ${String(hasNewAuthors)}, newCover: ${String(hasNewCover)}`)
    return {
      ...base,
      outcome: TaskRunItemOutcome.Updated,
      reason: null,
      changes: { authors: hasNewAuthors ? authors : null, cover: hasNewCover ? cover : null },
      userBooksModified: modifiedCount
    }
  } catch (err) {
    if (err instanceof BooksApiError) {
      logger.warn(`[ UPDATE BOOKS TASK ] book skipped: not found in any source, bookId: ${book._id}, isbn: ${isbn}`)
      return { ...base, outcome: TaskRunItemOutcome.Skipped, reason: TaskRunItemReason.NotFoundInSources }
    }

    logger.error(`[ UPDATE BOOKS TASK ] failed to process book, bookId: ${book._id}, isbn: ${isbn}`, err)
    return { ...base, outcome: TaskRunItemOutcome.Failed, reason: TaskRunItemReason.Error, errorMessage: err instanceof Error ? err.message : String(err) }
  }
}
