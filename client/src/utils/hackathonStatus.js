/**
 * Centralized Hackathon Status Resolver for Hackflow AI.
 * Ensures 100% consistency between Organizer and Participant/User views.
 */

export const getHackathonStatusInfo = (hackathon) => {
    if (!hackathon) {
        return {
            status: 'active',
            label: 'Live',
            variant: 'success',
            isActive: true,
            isUpcoming: false,
            isEnded: false
        };
    }

    // 1. Explicit DB override
    if (hackathon.status === 'completed' || hackathon.status === 'ended') {
        return {
            status: 'completed',
            label: 'Ended',
            variant: 'default',
            isActive: false,
            isUpcoming: false,
            isEnded: true
        };
    }

    // 2. Live rounds override: If any round is actively 'open' or 'judging', the hackathon is definitely LIVE
    const hasLiveRound = hackathon.rounds?.some(r => r.status === 'open' || r.status === 'judging');
    if (hasLiveRound) {
        return {
            status: 'active',
            label: 'Live',
            variant: 'success',
            isActive: true,
            isUpcoming: false,
            isEnded: false
        };
    }

    const now = new Date();
    const start = hackathon.startDate ? new Date(hackathon.startDate) : null;
    const end = hackathon.endDate ? new Date(hackathon.endDate) : null;

    if (end) {
        // If end date is at midnight 00:00:00 (standard date input format), extend to end of that day (23:59:59.999)
        // so the event stays active throughout its final day
        if (end.getUTCHours() === 0 && end.getUTCMinutes() === 0 && end.getUTCSeconds() === 0) {
            end.setUTCHours(23, 59, 59, 999);
        }
    }

    // 3. Time comparison
    if (end && now > end) {
        return {
            status: 'completed',
            label: 'Ended',
            variant: 'default',
            isActive: false,
            isUpcoming: false,
            isEnded: true
        };
    }

    if (start && now < start) {
        return {
            status: 'upcoming',
            label: 'Upcoming',
            variant: 'primary',
            isActive: false,
            isUpcoming: true,
            isEnded: false
        };
    }

    if (start && end && now >= start && now <= end) {
        return {
            status: 'active',
            label: 'Live',
            variant: 'success',
            isActive: true,
            isUpcoming: false,
            isEnded: false
        };
    }

    // Fallback to raw status if present
    const isAct = hackathon.status === 'active' || hackathon.status === 'ongoing' || !hackathon.status;
    return {
        status: isAct ? 'active' : hackathon.status,
        label: isAct ? 'Live' : (hackathon.status === 'upcoming' ? 'Upcoming' : 'Ended'),
        variant: isAct ? 'success' : (hackathon.status === 'upcoming' ? 'primary' : 'default'),
        isActive: isAct,
        isUpcoming: hackathon.status === 'upcoming',
        isEnded: hackathon.status === 'completed' || hackathon.status === 'ended'
    };
};
