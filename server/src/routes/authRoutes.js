import express from 'express';
const router = express.Router();
import upload from '../middleware/uploadMiddleware.js';
import { protect } from '../middleware/authMiddleware.js';
import { registerUser, loginUser, getMe, updateProfile, googleLogin, verifyEmail, resendOtp, forgotPassword, resetPassword } from '../controllers/authController.js';

router.post('/register', registerUser);
router.post('/verify-email', verifyEmail);
router.post('/resend-otp', resendOtp);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password', resetPassword);
router.post('/login', loginUser);
router.post('/google', googleLogin);
router.get('/me', protect, getMe);
router.put(
    '/profile',
    protect,
    upload.fields([
        { name: 'avatar', maxCount: 1 },
        { name: 'resume', maxCount: 1 }
    ]),
    updateProfile
);

export default router;
