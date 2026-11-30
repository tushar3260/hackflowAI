import mongoose from 'mongoose';
import dotenv from 'dotenv';
dotenv.config();

await mongoose.connect(process.env.MONGO_URI);
const users = await mongoose.connection.collection('users').find({}).project({ email: 1, name: 1, role: 1 }).toArray();
console.log('--- USERS IN DATABASE ---');
console.log(JSON.stringify(users, null, 2));

const hackathons = await mongoose.connection.collection('hackathons').find({}).project({ title: 1 }).toArray();
console.log('--- CURRENT HACKATHONS COUNT:', hackathons.length);

await mongoose.disconnect();
