import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import User from '../models/User.js';
import { sendEmail } from '../utils/emailService.js';
import { buildOtpVerificationTemplate, buildPasswordResetTemplate } from '../utils/emailTemplates.js';

const generateOtp = () => crypto.randomInt(100000, 1000000).toString();

const hashOtp = (otp) => {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.pbkdf2Sync(String(otp), salt, 1000, 64, 'sha512').toString('hex');
    return `${salt}:${hash}`;
};

const verifyHashedOtp = (otp, storedToken) => {
    if (!otp || typeof storedToken !== 'string' || !storedToken.includes(':')) {
        return false;
    }
    const [salt, hash] = storedToken.split(':');
    if (!salt || !hash) return false;
    const verifyHash = crypto.pbkdf2Sync(String(otp).trim(), salt, 1000, 64, 'sha512').toString('hex');
    const hashBuf = Buffer.from(hash, 'hex');
    const verifyBuf = Buffer.from(verifyHash, 'hex');
    if (hashBuf.length !== verifyBuf.length) return false;
    return crypto.timingSafeEqual(hashBuf, verifyBuf);
};

// Generate JWT
const generateToken = (id) => {
    return jwt.sign({ id }, process.env.JWT_SECRET, {
        expiresIn: '30d'
    });
};

// @desc    Register new user
// @route   POST /api/auth/register
// @access  Public
export const registerUser = async (req, res) => {
    try {
        const { name, email, password, role } = req.body;

        if (!name || !email || !password) {
            return res.status(400).json({ message: 'Please add all fields' });
        }

        const normalizedEmail = email.toLowerCase().trim();

        // Check if user exists
        const userExists = await User.findOne({ email: normalizedEmail });

        if (userExists) {
            return res.status(400).json({ message: 'User already exists' });
        }

        // Generate & hash 6-digit OTP
        const otp = generateOtp();
        const emailVerificationToken = hashOtp(otp);

        // Create user
        const user = await User.create({
            name: name.trim(),
            email: normalizedEmail,
            password,
            role: role || 'participant',
            emailVerificationToken,
            emailVerificationExpire: Date.now() + 10 * 60 * 1000, // 10 minutes
            isEmailVerified: false
        });

        if (user) {
            // Send OTP Email via Nodemailer
            try {
                const emailTemplate = buildOtpVerificationTemplate({
                    name: user.name,
                    otp,
                    expiresInMinutes: 10,
                    isResend: false
                });
                await sendEmail({
                    to: user.email,
                    ...emailTemplate
                });
                console.log('✅ User Created & Verification Email Sent:', user._id);
                res.status(201).json({
                    message: 'OTP_SENT',
                    email: user.email
                });
            } catch (emailError) {
                console.error('❌ Registration Email Send Error:', emailError.message);
                // Clear unsent OTP so no undelivered code remains reusable
                user.emailVerificationToken = undefined;
                user.emailVerificationExpire = undefined;
                await user.save();
                res.status(500).json({ message: 'User created but failed to send OTP. Please try resending.' });
            }
        } else {
            res.status(400).json({ message: 'Invalid user data' });
        }
    } catch (error) {
        console.error('❌ Register Error:', error.message);
        res.status(400).json({ message: error.message });
    }
};

// @desc    Authenticate a user
// @route   POST /api/auth/login
// @access  Public
export const loginUser = async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) {
        return res.status(400).json({ message: 'Please provide email and password' });
    }

    const normalizedEmail = email.toLowerCase().trim();

    // Check for user email
    const user = await User.findOne({ email: normalizedEmail }).select('+password');

    if (user && user.password && (await user.matchPassword(password))) {
        // Check verification (skip for Google users)
        if (!user.googleId && !user.isEmailVerified) {
            return res.status(401).json({ message: 'EMAIL_NOT_VERIFIED', email: user.email });
        }

        res.json({
            _id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            token: generateToken(user._id)
        });
    } else {
        res.status(400).json({ message: 'Invalid credentials' });
    }
};

// @desc    Get user data
// @route   GET /api/auth/me
// @access  Private
export const getMe = async (req, res) => {
    try {
        const user = await User.findById(req.user.id);

        if (!user) {
            return res.status(404).json({ message: 'User not found in DB' });
        }

        res.status(200).json({
            _id: user.id,
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            collegeName: user.collegeName,
            course: user.course,
            yearOfStudy: user.yearOfStudy,
            phone: user.phone,
            skills: user.skills,
            githubUrl: user.githubUrl,
            linkedinUrl: user.linkedinUrl,
            resumeUrl: user.resumeUrl,
            avatar: user.avatar
        });
    } catch (e) {
        console.error('❌ GetMe Error:', e.message);
        res.status(500).json({ message: 'Server Error', error: e.message });
    }
};

// @desc    Update user profile
// @route   PUT /api/auth/profile
// @access  Private
export const updateProfile = async (req, res) => {
    const user = await User.findById(req.user.id);

    if (user) {
        user.name = req.body.name || user.name;
        if (req.body.email) {
            user.email = req.body.email.toLowerCase().trim();
        }
        if (req.body.password) {
            user.password = req.body.password;
        }
        // Support upload.fields([{ name: 'avatar' }, { name: 'resume' }]) as well as single upload
        const avatarFile = req.files?.avatar?.[0] || (req.file && req.file.fieldname !== 'resume' ? req.file : null);
        const resumeFile = req.files?.resume?.[0] || (req.file && req.file.fieldname === 'resume' ? req.file : null);
        if (avatarFile) {
            user.avatar = avatarFile.path;
        }
        if (resumeFile) {
            user.resumeUrl = resumeFile.path;
        }

        // Participant fields
        if (req.body.collegeName !== undefined) user.collegeName = req.body.collegeName;
        if (req.body.course !== undefined) user.course = req.body.course;
        if (req.body.yearOfStudy !== undefined) user.yearOfStudy = req.body.yearOfStudy;
        if (req.body.phone !== undefined) user.phone = req.body.phone;
        if (req.body.skills !== undefined) {
            user.skills = typeof req.body.skills === 'string'
                ? req.body.skills.split(',').map(s => s.trim()).filter(Boolean)
                : req.body.skills;
        }
        if (req.body.githubUrl !== undefined) user.githubUrl = req.body.githubUrl;
        if (req.body.linkedinUrl !== undefined) user.linkedinUrl = req.body.linkedinUrl;

        const updatedUser = await user.save();

        res.json({
            _id: updatedUser._id,
            name: updatedUser.name,
            email: updatedUser.email,
            role: updatedUser.role,
            avatar: updatedUser.avatar,
            collegeName: updatedUser.collegeName,
            course: updatedUser.course,
            yearOfStudy: updatedUser.yearOfStudy,
            phone: updatedUser.phone,
            skills: updatedUser.skills,
            githubUrl: updatedUser.githubUrl,
            linkedinUrl: updatedUser.linkedinUrl,
            resumeUrl: updatedUser.resumeUrl,
            token: generateToken(updatedUser._id)
        });
    } else {
        res.status(404).json({ message: 'User not found' });
    }
};

// @desc    Verify Email OTP
// @route   POST /api/auth/verify-email
// @access  Public
export const verifyEmail = async (req, res) => {
    try {
        const { email, otp } = req.body;
        if (!email || !otp) {
            return res.status(400).json({ message: 'Email and OTP are required' });
        }

        const user = await User.findOne({ email: email.toLowerCase().trim() });

        if (!user) {
            return res.status(400).json({ message: 'User not found' });
        }

        if (user.isEmailVerified) {
            return res.status(400).json({ message: 'Email already verified' });
        }

        if (!user.emailVerificationToken || !user.emailVerificationExpire) {
            return res.status(400).json({ message: 'Invalid verification request' });
        }

        if (Date.now() > user.emailVerificationExpire) {
            return res.status(400).json({ message: 'OTP expired' });
        }

        // Verify OTP
        if (!verifyHashedOtp(otp, user.emailVerificationToken)) {
            return res.status(400).json({ message: 'Invalid OTP' });
        }

        // Success
        user.isEmailVerified = true;
        user.emailVerificationToken = undefined;
        user.emailVerificationExpire = undefined;
        await user.save();

        res.json({
            _id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            token: generateToken(user._id)
        });

    } catch (error) {
        console.error('❌ Verify Email Error:', error.message);
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Resend OTP
// @route   POST /api/auth/resend-otp
// @access  Public
export const resendOtp = async (req, res) => {
    try {
        const { email } = req.body;
        if (!email) {
            return res.status(400).json({ message: 'Email is required' });
        }

        const user = await User.findOne({ email: email.toLowerCase().trim() });

        if (!user) {
            return res.status(400).json({ message: 'User not found' });
        }

        if (user.isEmailVerified) {
            return res.status(400).json({ message: 'Email already verified' });
        }

        // Generate & hash OTP
        const otp = generateOtp();
        user.emailVerificationToken = hashOtp(otp);
        user.emailVerificationExpire = Date.now() + 10 * 60 * 1000; // 10 mins
        await user.save();

        try {
            const emailTemplate = buildOtpVerificationTemplate({
                name: user.name,
                otp,
                expiresInMinutes: 10,
                isResend: true
            });
            await sendEmail({
                to: user.email,
                ...emailTemplate
            });
            res.json({ message: 'OTP resent successfully' });
        } catch (emailError) {
            console.error('❌ Resend OTP Email Error:', emailError.message);
            user.emailVerificationToken = undefined;
            user.emailVerificationExpire = undefined;
            await user.save();
            res.status(500).json({ message: 'Failed to resend verification email. Please try again later.' });
        }

    } catch (error) {
        console.error('❌ Resend OTP Error:', error.message);
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Forgot Password - Send Reset OTP
// @route   POST /api/auth/forgot-password
// @access  Public
export const forgotPassword = async (req, res) => {
    try {
        const { email } = req.body;
        if (!email) {
            return res.status(400).json({ message: 'Please provide an email address' });
        }

        const user = await User.findOne({ email: email.toLowerCase().trim() });
        if (!user) {
            return res.status(404).json({ message: 'No account found with this email' });
        }

        // Generate & hash 6-digit OTP
        const otp = generateOtp();
        user.resetPasswordToken = hashOtp(otp);
        user.resetPasswordExpire = Date.now() + 10 * 60 * 1000; // 10 minutes
        await user.save();

        // Send Email via Nodemailer
        try {
            const emailTemplate = buildPasswordResetTemplate({
                name: user.name,
                otp,
                expiresInMinutes: 10
            });
            await sendEmail({
                to: user.email,
                ...emailTemplate
            });
            console.log('✅ Password Reset Email Sent for user:', user._id);
            res.json({ message: 'OTP_SENT', email: user.email });
        } catch (emailError) {
            console.error('❌ Reset Email Send Error:', emailError.message);
            // Roll back unsent reset token so stale/undelivered OTPs cannot linger
            user.resetPasswordToken = undefined;
            user.resetPasswordExpire = undefined;
            await user.save();
            res.status(500).json({
                message: 'Failed to send reset email. Please try again later.'
            });
        }
    } catch (error) {
        console.error('❌ Forgot Password Error:', error.message);
        res.status(500).json({ message: 'Server Error', error: error.message });
    }
};

// @desc    Reset Password with OTP
// @route   POST /api/auth/reset-password
// @access  Public
export const resetPassword = async (req, res) => {
    try {
        const { email, otp, newPassword } = req.body;

        if (!email || !otp || !newPassword) {
            return res.status(400).json({ message: 'Please provide email, verification code, and new password' });
        }

        if (newPassword.length < 6) {
            return res.status(400).json({ message: 'Password must be at least 6 characters' });
        }

        const user = await User.findOne({ email: email.toLowerCase().trim() });
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        if (!user.resetPasswordToken || !user.resetPasswordExpire) {
            return res.status(400).json({ message: 'No active password reset request found. Please request a new code.' });
        }

        if (Date.now() > user.resetPasswordExpire) {
            return res.status(400).json({ message: 'Verification code has expired. Please request a new code.' });
        }

        // Verify OTP
        if (!verifyHashedOtp(otp, user.resetPasswordToken)) {
            return res.status(400).json({ message: 'Invalid verification code' });
        }

        // Update password and clear reset tokens
        user.password = newPassword;
        user.resetPasswordToken = undefined;
        user.resetPasswordExpire = undefined;
        user.isEmailVerified = true; // Verified since they received the OTP on their email
        await user.save();

        res.json({
            message: 'Password reset successfully',
            _id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            token: generateToken(user._id)
        });
    } catch (error) {
        console.error('❌ Reset Password Error:', error.message);
        res.status(500).json({ message: 'Server Error', error: error.message });
    }
};


import { OAuth2Client } from 'google-auth-library';

const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

// @desc    Login with Google
// @route   POST /api/auth/google
// @access  Public
export const googleLogin = async (req, res) => {
    try {
        const { token } = req.body;

        const ticket = await client.verifyIdToken({
            idToken: token,
            audience: process.env.GOOGLE_CLIENT_ID
        });

        const { name, email, picture, sub: googleId } = ticket.getPayload();
        const normalizedEmail = email.toLowerCase().trim();

        // Check if user exists
        let user = await User.findOne({ $or: [{ email: normalizedEmail }, { googleId }] });

        if (user) {
            // If user exists but doesn't have googleId (registered via email/password), update it
            if (!user.googleId) {
                user.googleId = googleId;
                user.isEmailVerified = true;
                if (!user.avatar) user.avatar = picture;
                await user.save();
            }
        } else {
            // Create new user without empty string password so minlength validator does not fail
            user = await User.create({
                name,
                email: normalizedEmail,
                googleId,
                avatar: picture,
                role: 'participant',
                isEmailVerified: true
            });
        }

        res.json({
            _id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            avatar: user.avatar,
            token: generateToken(user._id)
        });

    } catch (error) {
        console.error('❌ Google Login Error:', error.message);
        res.status(400).json({ message: 'Google Login Failed', error: error.message });
    }
};
