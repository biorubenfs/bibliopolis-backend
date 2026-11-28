import { Entity, EntityType } from '../../entity.js'
import { getCoverUrl } from '../../utils.js'
import { DBTaskRunItem, TaskRunItemChanges, TaskRunItemOutcome, TaskRunItemReason } from './task-runs.interfaces.js'

export class TaskRunItemEntity extends Entity<EntityType.TaskRunItems> {
  readonly runId: string
  readonly bookId: string
  readonly isbn: string | null
  readonly bookTitle: string
  readonly outcome: TaskRunItemOutcome
  readonly reason: TaskRunItemReason | null
  readonly changes: TaskRunItemChanges
  readonly userBooksModified: number
  readonly errorMessage: string | null
  readonly createdAt: Date

  constructor (data: DBTaskRunItem) {
    super(EntityType.TaskRunItems, data._id)
    this.runId = data.runId
    this.bookId = data.bookId
    this.isbn = data.isbn
    this.bookTitle = data.bookTitle
    this.outcome = data.outcome
    this.reason = data.reason
    this.changes = data.changes
    this.userBooksModified = data.userBooksModified
    this.errorMessage = data.errorMessage
    this.createdAt = data.createdAt
  }

  attributes (): Object {
    return {
      runId: this.runId,
      bookId: this.bookId,
      isbn: this.isbn,
      bookTitle: this.bookTitle,
      outcome: this.outcome,
      reason: this.reason,
      changes: {
        authors: this.changes.authors,
        // The URL is built when reading, as in the books, so it follows the cover URL patterns of the environment
        cover: this.changes.cover == null
          ? null
          : { ...this.changes.cover, coverUrl: getCoverUrl(this.changes.cover.source, this.changes.cover.value) }
      },
      userBooksModified: this.userBooksModified,
      errorMessage: this.errorMessage,
      createdAt: this.createdAt
    }
  }
}
