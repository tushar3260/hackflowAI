import LeaderboardSnapshot from '../models/LeaderboardSnapshot.js';
import Team from '../models/Team.js';
import Submission from '../models/Submission.js';
import Evaluation from '../models/Evaluation.js';
import Hackathon from '../models/Hackathon.js';
import { calculateFinalScore, calculateWeightedScore } from './scoringService.js';

const DEFAULT_JUDGE_WEIGHT = 0.7;
const DEFAULT_AI_WEIGHT = 0.3;

export const generateLeaderboard = async (hackathonId) => {
    try {
        const hackathon = await Hackathon.findById(hackathonId);
        if (!hackathon) throw new Error('Hackathon not found');

        // 1. Fetch all teams participating in this hackathon
        const teams = await Team.find({ hackathon: hackathonId })
            .populate('members', 'name email');

        const leaderboardRows = [];

        // 2. Process each team
        for (const team of teams) {
            let totalWeightedScore = 0;
            const roundScores = [];

            // 3. Process each round configured in the hackathon
            for (const round of hackathon.rounds) {
                // Fetch submission for this round
                const submission = await Submission.findOne({
                    team: team._id,
                    hackathon: hackathonId,
                    roundIndex: round.order
                });

                let judgeAverage = 0;
                let aiScoreVal = null;

                // Fetch Evaluations (use raw judgeTotal to avoid double-counting AI score)
                if (submission) {
                    const evaluations = await Evaluation.find({ submission: submission._id });
                    if (evaluations.length > 0) {
                        const sumJudges = evaluations.reduce((acc, curr) => acc + (curr.judgeTotal ?? 0), 0);
                        judgeAverage = sumJudges / evaluations.length;
                    }

                    // AI Score (stored directly on submission)
                    if (submission.aiScore && typeof submission.aiScore.totalAiScore === 'number') {
                        aiScoreVal = submission.aiScore.totalAiScore;
                    }
                }

                const scoringMode = round.scoringMode || 'hybrid';
                const judgeWeight = round.judgeWeight !== undefined ? round.judgeWeight : DEFAULT_JUDGE_WEIGHT;
                const aiWeight = round.aiWeight !== undefined ? round.aiWeight : DEFAULT_AI_WEIGHT;
                const aiScore = aiScoreVal !== null ? aiScoreVal : 0;

                const finalRoundScore = calculateFinalScore(judgeAverage, aiScoreVal, {
                    mode: scoringMode,
                    aiWeight,
                    judgeWeight
                });

                let judgeContribution = 0;
                let aiContribution = 0;
                if (scoringMode === 'ai_only') {
                    aiContribution = aiScore;
                } else if (scoringMode === 'judge_only') {
                    judgeContribution = judgeAverage;
                } else if (aiScoreVal === null) {
                    judgeContribution = judgeAverage;
                } else {
                    judgeContribution = judgeAverage * judgeWeight;
                    aiContribution = aiScore * aiWeight;
                }

                const weightedRoundScore = round.maxScore > 0
                    ? calculateWeightedScore(finalRoundScore, round.maxScore, round.weightagePercent)
                    : (finalRoundScore * round.weightagePercent) / 100;

                totalWeightedScore += weightedRoundScore;

                roundScores.push({
                    roundIndex: round.order,
                    roundName: round.name,
                    maxRoundScore: round.maxScore,
                    weightagePercent: round.weightagePercent,
                    totalJudgeScore: judgeAverage,
                    averageJudgeScore: judgeAverage,
                    aiScore,
                    judgeContribution,
                    aiContribution,
                    finalRoundScore,
                    weightedRoundScore
                });
            }

            leaderboardRows.push({
                team: {
                    _id: team._id,
                    name: team.name,
                    teamCode: team.teamCode,
                    members: team.members
                },
                roundScores,
                totalScore: Number(totalWeightedScore.toFixed(2)),
                rank: 0 // Assign later
            });
        }

        // 6. Sort by Total Score (Descending)
        leaderboardRows.sort((a, b) => b.totalScore - a.totalScore);

        // 7. Assign Ranks (standard competition ranking for ties)
        leaderboardRows.forEach((row, index) => {
            if (index > 0 && row.totalScore === leaderboardRows[index - 1].totalScore) {
                row.rank = leaderboardRows[index - 1].rank;
            } else {
                row.rank = index + 1;
            }
        });

        // 8. Save Snapshot
        const snapshot = await LeaderboardSnapshot.create({
            hackathon: hackathonId,
            rows: leaderboardRows
        });

        return snapshot;

    } catch (error) {
        console.error('Error generating leaderboard:', error);
        throw error;
    }
};

export const getLatestSnapshot = async (hackathonId) => {
    return await LeaderboardSnapshot.findOne({ hackathon: hackathonId })
        .sort({ generatedAt: -1 });
};


