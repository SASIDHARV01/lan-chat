const mongoose = require('mongoose');

async function connectDB() {
  const hosted = process.env.LANCHAT_MODE === 'hosted';
  const uri = hosted ? process.env.LANCHAT_HOSTED_DB_URI : process.env.MONGODB_URI;
  if (!uri) {
    console.error('\n❌ MONGODB_URI is not set. Copy server/.env.example to server/.env and fill it in.\n');
    process.exit(1);
  }

  mongoose.set('strictQuery', true);

  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000, ...(hosted ? { dbName: 'lanchat_hosted' } : {}) });
    console.log('✅ Connected to MongoDB');
  } catch (err) {
    console.error('❌ MongoDB connection failed:', err.message);
    process.exit(1);
  }
}

module.exports = connectDB;
