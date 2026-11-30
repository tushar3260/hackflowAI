# Creating Hackathons Guide

This document explains two ways to create a new hackathon in the **Hackathon Organizer** application.

## Option A – Using the UI (no code)
1. Open the application in your browser and log in with your organizer account.
2. Navigate to **Dashboard → Organizer → New Hackathon**.
3. Fill in the form:
   - **Title** – e.g., `Future Presentation Hackathon`.
   - **Description** – a brief overview.
   - **Start Date** – choose a date (tomorrow is fine).
   - **End Date** – choose a date far in the future (e.g., 6 months later). The UI now adjusts the end date to `23:59:59` of the selected day, so the hackathon stays active for the whole day.
   - **Rounds** – add at least one round (e.g., `Final Presentation`) with `Weightage % = 100` and `Max Score = 100`.
4. Click **Create**. The hackathon will appear under the **Active** tab once the start date is reached.
5. You can invite judges via the **Invite Judge** button on the hackathon card.

## Option B – API Script (run locally)
If you prefer a script that creates the hackathon automatically, use the Node script below. It logs in, obtains a JWT token, and posts the new hackathon.

### Prerequisites
- Node.js 18+ installed.
- `axios` package (`npm i axios`).
- Your organizer email and password.

### Script: `scripts/create_hackathon.js`
```javascript
// scripts/create_hackathon.js
// Run with: node scripts/create_hackathon.js <email> <password>

const axios = require('axios');

const [,, email, password] = process.argv;
if (!email || !password) {
  console.error('Usage: node create_hackathon.js <email> <password>');
  process.exit(1);
}

// Adjust these values for your new hackathon
const hackathonPayload = {
  title: 'Future Presentation Hackathon',
  description: 'A long‑run hackathon for upcoming presentations.',
  theme: 'Innovation',
  // start tomorrow, end six months later (ISO strings)
  startDate: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  endDate: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString(),
  rounds: [
    {
      name: 'Final Presentation',
      maxScore: 100,
      weightagePercent: 100,
      status: 'draft', // can be changed later
    },
  ],
};

async function main() {
  try {
    // 1️⃣ Login to obtain token
    const loginRes = await axios.post('http://localhost:5000/api/auth/login', {
      email,
      password,
    });
    const token = loginRes.data.token;
    console.log('✅ Logged in, token received');

    // 2️⃣ Create hackathon
    const createRes = await axios.post(
      'http://localhost:5000/api/hackathons',
      hackathonPayload,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    console.log('🛠️ Hackathon created, ID:', createRes.data._id);
  } catch (err) {
    console.error('❌ Error:', err.response ? err.response.data : err.message);
  }
}

main();
```

### How to Run
```bash
# From the repository root
node scripts/create_hackathon.js your.email@example.com yourPassword
```
The script will output the new hackathon ID. After creation, refresh the Organizer Dashboard – the hackathon should appear under **Active** (once the start date passes).

## Next Steps
- Verify the hackathon appears correctly on the dashboard.
- Invite judges via the UI or by using the `/api/hackathons/:id/invite-judge` endpoint (add a similar script if needed).
- If you wish to adjust the UI end‑date handling, let me know and I can commit the small change to `CreateHackathon.jsx`.

---
*This guide is stored as an artifact for future reference.*