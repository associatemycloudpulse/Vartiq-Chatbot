// Opens and closes the MongoDB connection through Mongoose.
// Imported by app.js (server startup and shutdown).
import mongoose from 'mongoose'
import { env } from './env.js'

/**
 * Connects Mongoose to MONGO_URI (validated in config/env.js) and logs the connected host/database.
 * Used in: app.js (before app.listen).
 */
export const connectDB = async () => {
  mongoose.set('strictQuery', true)
  // Log where we connect, never the credentials: deployment logs are read by more people than the secrets are meant for.
  console.log(`MongoDB URL: ${env.mongoUri.replace(/\/\/[^@/]+@/, '//[redacted]@')}`)
  const connection = await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 15000 })
  console.log(`MongoDB connected: ${connection.connection.host}/${connection.connection.name}`)
  return connection
}

/**
 * Stops startup with a clear message when MongoDB is a standalone server: saving a message and its conversation uses a
 * transaction, which only a replica set (or sharded cluster) supports. Atlas clusters always are one.
 * Used in: app.js (right after connectDB).
 */
export const assertTransactionsSupported = async () => {
  const hello = await mongoose.connection.db.admin().command({ hello: 1 })
  if (!hello.setName && hello.msg !== 'isdbgrid') {
    throw new Error(
      'MONGO_URI points to a standalone MongoDB, but this server saves messages in transactions. Use MongoDB Atlas or a replica set (a local one: start mongod with --replSet rs0, run rs.initiate() once, and add ?replicaSet=rs0 to MONGO_URI).',
    )
  }
}

/**
 * Closes the Mongoose connection so in-flight writes finish before the process exits.
 * Used in: app.js (graceful shutdown).
 */
export const disconnectDB = () => mongoose.disconnect()
