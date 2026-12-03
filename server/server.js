
import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import connectDB from './src/config/db.js';

import authRoutes from './src/routes/authRoutes.js';
import hackathonRoutes from './src/routes/hackathonRoutes.js';
import teamRoutes from './src/routes/teamRoutes.js';
import submissionRoutes from './src/routes/submissionRoutes.js';
import evaluationRoutes from './src/routes/evaluationRoutes.js';
import leaderboardRoutes from './src/routes/leaderboardRoutes.js';
import participantProfileRoutes from './src/routes/participantProfileRoutes.js';
import participationRoutes from './src/routes/participationRoutes.js';
import debugRoutes from './src/routes/debugRoutes.js';

// Load environment variables
dotenv.config();

const app = express();

// Trust proxy (Render / Vercel deployments)
app.set('trust proxy', 1);

// ==========================================
// CORS CONFIGURATION
// ==========================================

const normalizeOrigin = (origin) =>
    origin.trim().replace(/\/+$/, '');

const envOrigins = [
    process.env.FRONTEND_URL,
    process.env.CLIENT_URL,
    process.env.ALLOWED_ORIGINS
]
    .filter(Boolean)
    .flatMap((value) => value.split(','))
    .map(normalizeOrigin)
    .filter(Boolean);

const defaultAllowedOrigins = [
    'http://localhost:5173',
    'http://localhost:3000',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:3000',
    'https://hackflow-ai.vercel.app'
];

const allowedOrigins = new Set([
    ...defaultAllowedOrigins,
    ...envOrigins
]);

// Allow localhost on any development port
const localhostOriginRegex =
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

// Optional Vercel preview deployments
const vercelPreviewRegex =
    /^https:\/\/hackflow-ai(?:-[a-z0-9-]+)?\.vercel\.app$/i;

const corsOptions = {
    origin: (origin, callback) => {

        // Allow requests without Origin (health checks, curl, server-to-server)
        if (!origin) {
            return callback(null, true);
        }

        const normalizedOrigin = normalizeOrigin(origin);

        const isAllowed =
            allowedOrigins.has(normalizedOrigin) ||
            localhostOriginRegex.test(normalizedOrigin) ||
            (
                process.env.ALLOW_VERCEL_PREVIEWS === 'true' &&
                vercelPreviewRegex.test(normalizedOrigin)
            );

        if (isAllowed) {
            return callback(null, true);
        }

        console.warn('[CORS] Blocked origin:', normalizedOrigin);

        // Do not throw an application error for a rejected browser origin
        return callback(null, false);
    },

    methods: [
        'GET',
        'POST',
        'PUT',
        'DELETE',
        'PATCH',
        'OPTIONS'
    ],

    allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Requested-With'
    ],

    credentials: true,
    optionsSuccessStatus: 204
};

app.use(cors(corsOptions));

// ==========================================
// BODY PARSING
// ==========================================

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({
    extended: true,
    limit: '2mb'
}));

// Static uploads
app.use('/uploads', express.static('uploads'));

// ==========================================
// API ROUTES
// ==========================================

app.use('/api/auth', authRoutes);
app.use('/api/hackathons', hackathonRoutes);
app.use('/api/teams', teamRoutes);
app.use('/api/submissions', submissionRoutes);
app.use('/api/evaluations', evaluationRoutes);
app.use('/api/leaderboard', leaderboardRoutes);
app.use('/api/participant-profile', participantProfileRoutes);
app.use('/api/participation', participationRoutes);
app.use('/api/debug', debugRoutes);

// ==========================================
// HEALTH CHECK
// ==========================================

app.get('/api/health', (req, res) => {
    res.status(200).json({
        success: true,
        status: 'ok',
        service: 'Hackflow API',
        timestamp: new Date().toISOString()
    });
});

// ==========================================
// 404 HANDLER
// ==========================================

app.use((req, res) => {
    res.status(404).json({
        success: false,
        error: 'API route not found'
    });
});

// ==========================================
// GLOBAL ERROR HANDLER
// ==========================================

app.use((err, req, res, next) => {
    console.error('[Server Error]', {
        name: err.name,
        message: err.message,
        path: req.path,
        method: req.method
    });

    if (res.headersSent) {
        return next(err);
    }

    const statusCode = err.status || 500;

    res.status(statusCode).json({
        success: false,
        error: statusCode >= 500
            ? 'Internal Server Error'
            : err.message
    });
});

// ==========================================
// SERVER STARTUP
// ==========================================

const PORT = process.env.PORT || 5000;

const startServer = async () => {
    try {
        console.log('[Startup] Connecting to MongoDB...');

        // Wait for database connection before accepting requests
        await connectDB();

        console.log('[Startup] MongoDB connected successfully');

        const server = app.listen(PORT, () => {
            console.log(
                `[Startup] Hackflow API running on port ${PORT}`
            );

            console.log(
                `[Startup] Environment: ${process.env.NODE_ENV || 'development'}`
            );

            console.log(
                `[Startup] Allowed origins: ${allowedOrigins.size}`
            );
        });

        server.on('error', (error) => {
            console.error('[Server Startup Error]', error);
            process.exit(1);
        });

    } catch (error) {
        console.error('[Startup Failed]', error.message);

        // Do not start the API without a database connection
        process.exit(1);
    }
};

startServer();

export default app;
