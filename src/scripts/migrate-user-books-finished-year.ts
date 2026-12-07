import mongo from '../mongo.js'
import userBooksDao from '../resources/user-books/user-books.dao.js'

const OLD_INDEX = 'userId_1_readingStatus_1_finishedAt_-1__id_-1'

/** Keeps only the year of the finish date: finishedAt becomes finishedYear, in UTC, or null. Safe to run more than once. */
async function migrateUserBooksFinishedYear (): Promise<void> {
  await mongo.start()

  const result = await userBooksDao.collection.updateMany(
    { finishedYear: { $exists: false } },
    [
      { $set: { finishedYear: { $cond: [{ $eq: [{ $type: '$finishedAt' }, 'date'] }, { $year: '$finishedAt' }, null] } } },
      { $unset: 'finishedAt' }
    ]
  )

  const indexes = await userBooksDao.collection.indexes()
  const droppedIndex = indexes.some(index => index.name === OLD_INDEX)
  if (droppedIndex) await userBooksDao.collection.dropIndex(OLD_INDEX)

  console.log(`User books migrated: finishedYear ${result.modifiedCount}, old index dropped ${String(droppedIndex)}`)
  await mongo.stop()
}

await migrateUserBooksFinishedYear()
