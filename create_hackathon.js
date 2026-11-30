// create_hackathon.js
const axios = require('axios');

const API_BASE = 'http://localhost:5000/api';
const USER_EMAIL = 'tusharbansal2322@gmail.com';
const USER_PASSWORD = '12345678';

function getFutureDate(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(23, 59, 59, 999);
  return d.toISOString();
}

const hackathonPayload = {
  title: 'Future Presentation Hackathon',
  description: 'A long‑running hackathon for upcoming presentations. Participants should upload PPTs for each round.',
  theme: 'Innovation',
  startDate: getFutureDate(1),
  endDate: getFutureDate(180),
  rounds: [
    {
      name: 'Idea Pitch',
      description: 'Initial idea submission. Teams upload a PPT describing their concept.',
      maxScore: 100,
      weightagePercent: 30,
      order: 1,
      status: 'draft',
    },
    {
      name: 'Prototype Demo',
      description: 'Teams showcase a working prototype. PPT with demo details required.',
      maxScore: 100,
      weightagePercent: 30,
      order: 2,
      status: 'draft',
    },
    {
      name: 'Final Presentation',
      description: 'Final PPT presentation for judging.',
      maxScore: 100,
      weightagePercent: 40,
      order: 3,
      status: 'draft',
    },
  ],
};

async function main() {
  try {
    console.log('Logging in...');
    const loginResp = await axios.post(`${API_BASE}/auth/login`, {
      email: USER_EMAIL,
      password: USER_PASSWORD,
    });
    const token = loginResp.data.token;
    console.log('✅ Logged in.');

    console.log('Creating hackathon...');
    const createResp = await axios.post(
      `${API_BASE}/hackathons`,
      hackathonPayload,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    console.log('✅ Hackathon created with ID:', createResp.data._id || createResp.data.id);
  } catch (err) {
    if (err.response) {
      console.error('❌ API error:', err.response.status, err.response.data);
    } else {
      console.error('❌ Unexpected error:', err.message);
    }
  }
}

main();