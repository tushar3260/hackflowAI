import Hackathon from '../models/Hackathon.js';
import User from '../models/User.js';
import Team from '../models/Team.js';
import Submission from '../models/Submission.js';
import Evaluation from '../models/Evaluation.js';
import JudgeInvitation from '../models/JudgeInvitation.js';
import crypto from 'crypto';
import { sendEmail } from '../utils/emailService.js';
import { buildJudgeInvitationTemplate } from '../utils/emailTemplates.js';

// @desc    Create new hackathon
// @route   POST /api/hackathons
// @access  Private (Organizer only)
export const createHackathon = async (req, res) => {
    try {
        const { title, description, theme, startDate, endDate, rounds } = req.body;

        if (!title || !description || !theme || !startDate || !endDate) {
            return res.status(400).json({ message: 'Please provide title, description, theme, startDate, and endDate' });
        }

        if (new Date(endDate) < new Date(startDate)) {
            return res.status(400).json({ message: 'End date cannot be earlier than start date' });
        }

        // Validation: Check total weightage
        if (rounds && rounds.length > 0) {
            const totalWeightage = rounds.reduce((sum, round) => sum + Number(round.weightagePercent), 0);
            if (totalWeightage !== 100) {
                return res.status(400).json({ message: `Total round weightage must be 100%. Current: ${totalWeightage}%` });
            }

            // Validation: Check maxScore matches criteria sum
            for (const round of rounds) {
                if (round.criteria && round.criteria.length > 0) {
                    const criteriaSum = round.criteria.reduce((sum, c) => sum + Number(c.maxMarks), 0);
                    if (criteriaSum !== Number(round.maxScore)) {
                        return res.status(400).json({
                            message: `Round "${round.name}" maxScore (${round.maxScore}) does not match sum of criteria marks (${criteriaSum})`
                        });
                    }
                }
            }
        }

        const hackathon = await Hackathon.create({
            title,
            description,
            theme,
            startDate,
            endDate,
            rounds,
            createdBy: req.user.id,
            organizer: req.user.id // Explicitly set organizer
        });

        res.status(201).json(hackathon);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

// @desc    Get all hackathons with filters, sort, and pagination
// @route   GET /api/hackathons
// @access  Public
export const getHackathons = async (req, res) => {
    try {
        const { status, theme, difficulty, search, sort, page = 1, limit = 9 } = req.query;

        const query = {};

        // Search
        if (search) {
            query.$or = [
                { title: { $regex: search, $options: 'i' } },
                { description: { $regex: search, $options: 'i' } }
            ];
        }

        // Filters
        if (theme && theme !== 'All') query.theme = theme;
        if (difficulty && difficulty !== 'All') query.difficulty = difficulty;

        // Status Filter (Dynamic based on Date)
        const now = new Date();
        if (status === 'upcoming') {
            query.startDate = { $gt: now };
        } else if (status === 'active') {
            query.startDate = { $lte: now };
            query.endDate = { $gte: now };
        } else if (status === 'past') {
            query.endDate = { $lt: now };
        }

        // Sorting
        let sortOption = { createdAt: -1 }; // Default: Newest
        if (sort === 'deadline') {
            sortOption = { endDate: 1 }; // Nearest deadline first
        } else if (sort === 'oldest') {
            sortOption = { createdAt: 1 };
        }

        // Pagination
        const skip = (page - 1) * limit;

        const hackathons = await Hackathon.find(query)
            .populate('createdBy', 'name email')
            .sort(sortOption)
            .skip(skip)
            .limit(Number(limit));

        const total = await Hackathon.countDocuments(query);

        res.status(200).json({
            data: hackathons,
            meta: {
                total,
                page: Number(page),
                limit: Number(limit),
                pages: Math.ceil(total / limit)
            }
        });
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

// @desc    Get hackathon by ID
// @route   GET /api/hackathons/:id
// @access  Public
export const getHackathonById = async (req, res) => {
    try {
        const hackathon = await Hackathon.findById(req.params.id)
            .populate('createdBy', 'name email')
            .populate('judges', 'name email');
        if (!hackathon) {
            return res.status(404).json({ message: 'Hackathon not found' });
        }
        res.status(200).json(hackathon);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

// @desc    Update hackathon
// @route   PUT /api/hackathons/:id
// @access  Private (Organizer only)
export const updateHackathon = async (req, res) => {
    try {
        const hackathon = await Hackathon.findById(req.params.id);

        if (!hackathon) {
            return res.status(404).json({ message: 'Hackathon not found' });
        }

        // Check user
        if (hackathon.createdBy.toString() !== req.user.id) {
            return res.status(403).json({ message: 'FORBIDDEN_NOT_OWNER: You can only manage hackathons you created.' });
        }

        // Validate dates if both provided
        const effectiveStart = req.body.startDate || hackathon.startDate;
        const effectiveEnd = req.body.endDate || hackathon.endDate;
        if (new Date(effectiveEnd) < new Date(effectiveStart)) {
            return res.status(400).json({ message: 'End date cannot be earlier than start date' });
        }

        // Validate rounds if provided
        if (req.body.rounds && req.body.rounds.length > 0) {
            const totalWeightage = req.body.rounds.reduce((sum, round) => sum + Number(round.weightagePercent), 0);
            if (totalWeightage !== 100) {
                return res.status(400).json({ message: `Total round weightage must be 100%. Current: ${totalWeightage}%` });
            }

            for (const round of req.body.rounds) {
                if (round.criteria && round.criteria.length > 0) {
                    const criteriaSum = round.criteria.reduce((sum, c) => sum + Number(c.maxMarks), 0);
                    if (criteriaSum !== Number(round.maxScore)) {
                        return res.status(400).json({
                            message: `Round "${round.name}" maxScore (${round.maxScore}) does not match sum of criteria marks (${criteriaSum})`
                        });
                    }
                }
            }
        }

        const allowedFields = ['title', 'description', 'theme', 'startDate', 'endDate', 'difficulty', 'rounds', 'status', 'isActive'];
        const updates = {};
        for (const field of allowedFields) {
            if (req.body[field] !== undefined) {
                updates[field] = req.body[field];
            }
        }

        const updatedHackathon = await Hackathon.findByIdAndUpdate(req.params.id, updates, {
            new: true,
            runValidators: true
        });

        res.status(200).json(updatedHackathon);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

// @desc    Delete hackathon
// @route   DELETE /api/hackathons/:id
// @access  Private (Organizer only)
export const deleteHackathon = async (req, res) => {
    try {
        const hackathon = await Hackathon.findById(req.params.id);

        if (!hackathon) {
            return res.status(404).json({ message: 'Hackathon not found' });
        }

        // Check user
        if (hackathon.createdBy.toString() !== req.user.id) {
            return res.status(403).json({ message: 'FORBIDDEN_NOT_OWNER: You can only manage hackathons you created.' });
        }

        await hackathon.deleteOne();

        res.status(200).json({ id: req.params.id });
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

// @desc    Invite a judge to hackathon
// @route   POST /api/hackathons/:id/invite-judge
// @access  Private (Organizer)
export const inviteJudge = async (req, res) => {
    try {
        const rawEmail = req.body?.email;
        if (!rawEmail || typeof rawEmail !== 'string' || !rawEmail.trim()) {
            return res.status(400).json({ message: 'Please provide a valid judge email address' });
        }

        const email = rawEmail.toLowerCase().trim();
        const hackathon = await Hackathon.findById(req.params.id);

        if (!hackathon) return res.status(404).json({ message: 'Hackathon not found' });

        // Check ownership
        if (hackathon.createdBy.toString() !== req.user.id) {
            return res.status(403).json({ message: 'FORBIDDEN_NOT_OWNER: You can only manage hackathons you created.' });
        }

        const rawFrontendUrl = process.env.FRONTEND_URL || process.env.CLIENT_URL;
        const frontendUrl = rawFrontendUrl ? rawFrontendUrl.trim().replace(/\/+$/, '') : '';
        if (!frontendUrl) {
            return res.status(500).json({
                message: 'Frontend URL is not configured on the server (FRONTEND_URL / CLIENT_URL).'
            });
        }

        // Check if judge already added
        const existingJudge = await User.findOne({ email });
        if (existingJudge && hackathon.judges.some(j => j.toString() === existingJudge._id.toString())) {
            return res.status(400).json({ message: 'Judge already added to this hackathon' });
        }

        // Mark any expired pending invites as expired so the judge can be re-invited
        await JudgeInvitation.updateMany(
            {
                hackathon: hackathon._id,
                judgeEmail: email,
                status: 'pending',
                expiresAt: { $lte: Date.now() }
            },
            { $set: { status: 'expired' } }
        );

        // Check for existing active pending invite
        const pendingInvite = await JudgeInvitation.findOne({
            hackathon: hackathon._id,
            judgeEmail: email,
            status: 'pending',
            expiresAt: { $gt: Date.now() }
        });

        if (pendingInvite) {
            return res.status(400).json({ message: 'Invitation already sent to this email' });
        }

        // Generate Token
        const rawToken = crypto.randomBytes(32).toString('hex');
        const inviteToken = crypto.createHash('sha256').update(rawToken).digest('hex');

        // Create Invitation
        const invitation = await JudgeInvitation.create({
            hackathon: hackathon._id,
            organizer: req.user.id,
            judgeEmail: email,
            inviteToken,
            expiresAt: Date.now() + 48 * 60 * 60 * 1000 // 48 hours
        });

        const acceptUrl = `${frontendUrl}/judge-invite/accept?token=${rawToken}`;

        try {
            const emailTemplate = buildJudgeInvitationTemplate({
                hackathonTitle: hackathon.title,
                organizerName: req.user.name,
                acceptUrl,
                expiresInHours: 48,
                hackathonTheme: hackathon.theme,
                startDate: hackathon.startDate,
                endDate: hackathon.endDate
            });

            await sendEmail({
                to: email,
                ...emailTemplate
            });
        } catch (emailError) {
            // Roll back the pending invitation if email delivery fails so organizer can retry
            await JudgeInvitation.findByIdAndDelete(invitation._id);
            console.error('❌ Judge Invitation Email Failed:', emailError.message);
            return res.status(500).json({
                message: 'Failed to send judge invitation email. Please try again later.'
            });
        }

        res.status(200).json({ message: `Invitation sent to ${email}` });
    } catch (error) {
        console.error('Invite Error:', error.message);
        res.status(500).json({ message: error.message });
    }
};

// @desc    Accept Judge Invitation
// @route   POST /api/hackathons/accept-judge-invite
// @access  Private (Logged in user)
export const acceptJudgeInvite = async (req, res) => {
    try {
        const { token } = req.body;
        if (!token || typeof token !== 'string' || !token.trim()) {
            return res.status(400).json({ message: 'Invitation token is required' });
        }

        const hashedToken = crypto.createHash('sha256').update(token.trim()).digest('hex');

        const invitation = await JudgeInvitation.findOne({
            inviteToken: hashedToken,
            status: 'pending',
            expiresAt: { $gt: Date.now() }
        });

        if (!invitation) {
            return res.status(400).json({ message: 'Invalid or expired invitation' });
        }

        // Check if logged in user email matches invite email (case-insensitive)
        if (req.user.email.toLowerCase().trim() !== invitation.judgeEmail.toLowerCase().trim()) {
            return res.status(403).json({ message: 'This invitation was sent to a different email address.' });
        }

        // Check if user is a judge
        if (req.user.role !== 'judge') {
            return res.status(403).json({ message: 'You must have a "Judge" account to accept. Please update your profile role or create a judge account.' });
        }

        const hackathon = await Hackathon.findById(invitation.hackathon);
        if (!hackathon) {
            return res.status(404).json({ message: 'Hackathon no longer exists' });
        }

        // Add judge if not already added
        if (!hackathon.judges.some(j => j.toString() === req.user.id)) {
            hackathon.judges.push(req.user.id);
            await hackathon.save();
        }

        // Update Invitation
        invitation.status = 'accepted';
        invitation.acceptedAt = Date.now();
        await invitation.save();

        res.status(200).json({ message: 'Invitation accepted successfully', hackathonId: hackathon._id });

    } catch (error) {
        console.error('Accept Invite Error:', error.message);
        res.status(500).json({ message: error.message });
    }
};

// @desc    Remove a judge from hackathon
// @route   DELETE /api/hackathons/:id/judges/:judgeId
// @access  Private (Organizer)
export const removeJudge = async (req, res) => {
    try {
        const { id, judgeId } = req.params;
        const hackathon = await Hackathon.findById(id);

        if (!hackathon) return res.status(404).json({ message: 'Hackathon not found' });

        // Check ownership
        if (hackathon.createdBy.toString() !== req.user.id) {
            return res.status(403).json({ message: 'FORBIDDEN_NOT_OWNER: You can only manage hackathons you created.' });
        }

        // Remove from list
        hackathon.judges = hackathon.judges.filter(j => j.toString() !== judgeId);

        // Also remove from roundJudges map if present
        if (hackathon.roundJudges) {
            for (const [roundKey, judges] of hackathon.roundJudges.entries()) {
                const updated = judges.filter(j => j.toString() !== judgeId);
                hackathon.roundJudges.set(roundKey, updated);
            }
        }

        await hackathon.save();
        await hackathon.populate('judges', 'name email');
        res.status(200).json(hackathon);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get hackathons where user is judge
// @route   GET /api/hackathons/judge/my
// @access  Private (Judge)
export const getJudgeHackathons = async (req, res) => {
    try {
        const hackathons = await Hackathon.find({ judges: req.user.id });
        res.status(200).json(hackathons);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get hackathons created by organizer
// @route   GET /api/hackathons/organizer/my
// @access  Private (Organizer)
export const getOrganizerHackathons = async (req, res) => {
    try {
        const hackathons = await Hackathon.find({ createdBy: req.user.id })
            .populate('createdBy', 'name email')
            .sort('-createdAt');
        res.status(200).json(hackathons);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get Organizer Stats
// @route   GET /api/hackathons/stats/organizer
// @access  Private (Organizer)
export const getOrganizerStats = async (req, res) => {
    try {
        const userId = req.user.id;

        // 1. Get all hackathons created by this organizer
        const hackathons = await Hackathon.find({ createdBy: userId });
        const hackathonIds = hackathons.map(h => h._id);

        // 2. Count Stats
        const totalEvents = hackathons.length;

        const teams = await Team.find({ hackathon: { $in: hackathonIds } }).select('leader members');
        const totalTeams = teams.length;
        const activeTeams = totalTeams; // For now assumed active

        const uniqueParticipants = new Set();
        teams.forEach(t => {
            if (t.leader) uniqueParticipants.add(t.leader.toString());
            (t.members || []).forEach(m => {
                if (m) uniqueParticipants.add(m.toString());
            });
        });
        const totalParticipants = uniqueParticipants.size;

        const totalSubmissions = await Submission.countDocuments({ hackathon: { $in: hackathonIds } });

        // Completion Rate: Teams with at least one submission / Total Teams
        // Find teams that have submitted
        const distinctTeamsSubmitted = await Submission.distinct('team', { hackathon: { $in: hackathonIds } });
        const completionRate = totalTeams > 0 ? ((distinctTeamsSubmitted.length / totalTeams) * 100).toFixed(1) : 0;

        // 3. Chart Data (Submissions over time - last 7 days or all time)
        // Aggregate submissions by date
        const submissionsByDate = await Submission.aggregate([
            { $match: { hackathon: { $in: hackathonIds } } },
            {
                $group: {
                    _id: { $dateToString: { format: "%Y-%m-%d", date: "$submittedAt" } },
                    count: { $sum: 1 }
                }
            },
            { $sort: { _id: 1 } }
        ]);

        // Format for Recharts
        const chartData = submissionsByDate.map(item => ({
            name: item._id,
            submissions: item.count
        }));

        res.status(200).json({
            stats: {
                totalEvents,
                activeTeams,
                totalSubmissions,
                completionRate,
                totalParticipants
            },
            chartData
        });

    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get Judge Stats
// @route   GET /api/hackathons/stats/judge
// @access  Private (Judge)
export const getJudgeStats = async (req, res) => {
    try {
        const userId = req.user.id;

        // 1. Assigned Hackathons
        const assignedHackathons = await Hackathon.find({ judges: userId });
        const assignedCount = assignedHackathons.length;
        const hackathonIds = assignedHackathons.map(h => h._id);

        // 2. Pending vs Completed Reviews
        // Total submissions in these hackathons
        // This is tricky because "Assigned" usually refers to submissions assigned to this judge.
        // For now, let's assume ALL submissions in assigned hackathons are open for this judge to review.
        // We will check if this judge has "evaluated" them.
        // We need an Evaluation model to check what this judge has done. 
        // Let's assume we don't have Evaluation model imported yet in this controller, but we should check Submission.evaluations if schema supports it or separate model.
        // Looking at file list, there is `evaluationController.js`.

        // Let's bring in Evaluation model if it exists, or check Submission. 
        // I'll adhere to "Simple" approach if Model isn't obvious. 
        // Re-reading file listing: `evaluationController.js` exists. implies `Evaluation` model exists?
        // I will assume `Evaluation` model relates Submission and Judge.

        // Actually, let's try to load Evaluation model dynamically or just count what we can. 
        // For "Pending", it's (Total Submissions in Assigned Hackathons) - (Submissions Evaluated by Me).

        const submissions = await Submission.find({ hackathon: { $in: hackathonIds } }).select('_id');
        const totalSubmissions = submissions.length;
        const submissionIds = submissions.map(s => s._id);

        const completedReviews = submissionIds.length > 0
            ? await Evaluation.countDocuments({ judge: userId, submission: { $in: submissionIds } })
            : 0;
        const pendingReviews = Math.max(0, totalSubmissions - completedReviews);

        res.status(200).json({
            assigned: assignedCount,
            completed: completedReviews,
            pending: pendingReviews
        });

    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get Participant Stats
// @route   GET /api/hackathons/stats/participant
// @access  Private (Participant)
export const getParticipantStats = async (req, res) => {
    try {
        const userId = req.user.id;

        // 1. Get My Teams
        const myTeams = await Team.find({ members: userId }).populate('hackathon');
        const teamIds = myTeams.map(t => t._id);

        // 2. Get Active Hackathons
        const now = new Date();
        const activeHackathons = myTeams.filter(t => t.hackathon && new Date(t.hackathon.endDate) > now).length;

        // 3. Submissions Count
        const submissions = await Submission.find({ team: { $in: teamIds } });
        const submissionsCount = submissions.length;

        // 4. Calculate Average Score & Rank
        let totalScore = 0;
        let scoredSubmissions = 0;
        const criteriaAggregation = {};

        submissions.forEach(sub => {
            if (sub.aiScore) {
                let scoresToAggregate = {};
                if (typeof sub.aiScore === 'object') {
                    if (sub.aiScore.breakdown && Array.isArray(sub.aiScore.breakdown)) {
                        sub.aiScore.breakdown.forEach(item => {
                            scoresToAggregate[item.criteria] = item.score;
                        });
                    } else {
                        scoresToAggregate = sub.aiScore;
                    }
                }
                Object.entries(scoresToAggregate).forEach(([key, val]) => {
                    if (typeof val === 'number') {
                        if (!criteriaAggregation[key]) criteriaAggregation[key] = { sum: 0, count: 0 };
                        criteriaAggregation[key].sum += val;
                        criteriaAggregation[key].count += 1;
                    }
                });
                if (sub.aiScore.totalAiScore) {
                    totalScore += sub.aiScore.totalAiScore;
                    scoredSubmissions++;
                }
            }
        });

        const avgScore = scoredSubmissions > 0 ? (totalScore / scoredSubmissions).toFixed(1) : 0;

        const chartData = Object.keys(criteriaAggregation).map(key => ({
            name: key.length > 10 ? key.substring(0, 10) + '..' : key,
            score: Math.round(criteriaAggregation[key].sum / criteriaAggregation[key].count)
        }));

        res.status(200).json({
            activeHackathons,
            submissionsCount,
            avgScore,
            currentRank: 0,
            chartData
        });

    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update Round Status
// @route   PUT /api/hackathons/:id/round/:roundIndex/status
// @access  Private (Organizer)
export const updateRoundStatus = async (req, res) => {
    try {
        const { id, roundIndex } = req.params;
        const { status } = req.body;
        const validStatuses = ['draft', 'open', 'submission_closed', 'judging', 'published'];

        if (!validStatuses.includes(status)) {
            return res.status(400).json({ message: 'Invalid status' });
        }

        const hackathon = await Hackathon.findById(id);
        if (!hackathon) return res.status(404).json({ message: 'Hackathon not found' });

        if (hackathon.createdBy.toString() !== req.user.id) {
            return res.status(403).json({ message: 'FORBIDDEN_NOT_OWNER: You can only manage hackathons you created.' });
        }

        const round = hackathon.rounds.find(r => r.order === parseInt(roundIndex));
        if (!round) return res.status(404).json({ message: 'Round not found' });

        round.status = status;

        // AUTO-LOCK LOGIC
        // If status changes to submission_closed, judging, or published -> Lock all submissions for this round
        const lockStatuses = ['submission_closed', 'judging', 'published'];
        if (lockStatuses.includes(status)) {
            const result = await Submission.updateMany(
                {
                    hackathon: id,
                    roundIndex: parseInt(roundIndex),
                    isLocked: false // Only lock unlocked ones
                },
                {
                    $set: {
                        isLocked: true,
                        lockedAt: new Date(),
                        status: 'locked'
                    }
                }
            );
            console.log(`Auto-locked ${result.modifiedCount} submissions for round ${roundIndex}`);
        }

        await hackathon.save();

        res.status(200).json(hackathon);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Publish Leaderboard for a Round
// @route   POST /api/hackathons/:id/round/:roundIndex/publish-leaderboard
// @access  Private (Organizer)
export const publishLeaderboard = async (req, res) => {
    try {
        const { id, roundIndex } = req.params;
        const hackathon = await Hackathon.findById(id);
        if (!hackathon) return res.status(404).json({ message: 'Hackathon not found' });

        if (hackathon.createdBy.toString() !== req.user.id) {
            return res.status(403).json({ message: 'FORBIDDEN_NOT_OWNER: You can only manage hackathons you created.' });
        }

        const round = hackathon.rounds.find(r => r.order === parseInt(roundIndex));
        if (!round) return res.status(404).json({ message: 'Round not found' });

        round.status = 'published';
        await hackathon.save();

        // Optional: Trigger any leaderboard refresh or notification here

        res.status(200).json({ message: 'Leaderboard published successfully', hackathon });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};


