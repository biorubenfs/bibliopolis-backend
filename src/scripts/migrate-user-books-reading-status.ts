import mongo from '../mongo.js'
import userBooksDao from '../resources/user-books/user-books.dao.js'

/** Gives every user book an empty reading status: nothing is known about the books added before it existed. Safe to run more than once. */
async function migrateUserBooksReadingStatus (): Promise<void> {
  await mongo.start()

  const status = await userBooksDao.collection.updateMany({ readingStatus: { $exists: false } }, { $set: { readingStatus: null } })
  const finishedYear = await userBooksDao.collection.updateMany({ finishedYear: { $exists: false } }, { $set: { finishedYear: null } })

  console.log(`User books migrated: readingStatus ${status.modifiedCount}, finishedYear ${finishedYear.modifiedCount}`)
  await mongo.stop()
}

await migrateUserBooksReadingStatus()
