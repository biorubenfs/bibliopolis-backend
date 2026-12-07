import { z } from 'zod'
import { paginationQuerySchema } from '../../pagination.schema.js'
import { UserBookRating, DownloadFormat, ReadingStatus } from './user-books.interfaces.js'

/** The oldest year a book can be finished in, the same one the frontend offers. */
export const FIRST_FINISHED_YEAR = 2000

/** The year of tomorrow in UTC: on the 31st of December, the new year has already started somewhere ahead of UTC. */
function latestAllowedYear (): number {
  return new Date(Date.now() + 24 * 60 * 60 * 1000).getUTCFullYear()
}

export const userBookUpdateSchema = z.object({
  // rating: z.union([
  //   z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5),
  //   z.literal(6), z.literal(7), z.literal(8), z.literal(9), z.literal(10),
  // ]).nullable(),
  rating: z.nativeEnum(UserBookRating).nullable(),
  notes: z.string().trim().max(150).nullable(),
  readingStatus: z.nativeEnum(ReadingStatus).nullable(),
  // Only the year, not the day
  finishedYear: z.number().int().min(FIRST_FINISHED_YEAR).nullable()
}).superRefine((data, ctx) => {
  if (data.finishedYear == null) return
  if (data.readingStatus !== ReadingStatus.READ) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['finishedYear'], message: 'only a read book can have a finish year' })
  }
  if (data.finishedYear > latestAllowedYear()) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['finishedYear'], message: 'the finish year cannot be in the future' })
  }
})

/** In the query, the books without a reading status: null cannot be sent as a query param. */
export const WITHOUT_READING_STATUS = 'none'

export const userBooksQuerySchema = paginationQuerySchema.extend({
  userId: z.string().optional(),
  libraryId: z.union([z.string(), z.array(z.string())]).optional(),
  search: z.string().trim().max(100).optional(),
  readingStatus: z.union([z.nativeEnum(ReadingStatus), z.literal(WITHOUT_READING_STATUS)])
    .transform(value => value === WITHOUT_READING_STATUS ? null : value)
    .optional(),
  readYear: z.string().regex(/^\d{4}$/, 'readYear must be a year of four digits').transform(Number).optional()
}).refine(
  query => query.readYear == null || query.readingStatus === ReadingStatus.READ,
  { path: ['readYear'], message: 'readYear requires readingStatus=read' }
)

export const userBooksDownloadQuerySchema = z.object({
  libraryId: z.string(),
  format: z.nativeEnum(DownloadFormat).default(DownloadFormat.PDF)
})
