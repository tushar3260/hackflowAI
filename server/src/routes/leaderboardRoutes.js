import express from 'express';
const router = express.Router();
import { getLeaderboard, refreshLeaderboard } from '../controllers/leaderboardController.js';
import { protect, authorize } from '../middleware/authMiddleware.js';
import organizerOwnershipGuard from '../middleware/organizerOwnershipGuard.js';

router.get('/:hackathonId', protect, getLeaderboard);
router.post('/:hackathonId/refresh', protect, authorize('organizer'), organizerOwnershipGuard, refreshLeaderboard);

export default router;
