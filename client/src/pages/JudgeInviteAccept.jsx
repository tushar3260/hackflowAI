import React, { useState, useEffect, useContext, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../api/config';
import AuthContext from '../context/AuthContext';
import Button from '../components/ui/Button';
import Card, { CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import Logo from '../components/ui/Logo';
import { AlertCircle, CheckCircle, Loader2 } from 'lucide-react';

export default function JudgeInviteAccept() {
    const [status, setStatus] = useState('verifying'); // verifying, success, error
    const [message, setMessage] = useState('Verifying invitation...');
    const location = useLocation();
    const navigate = useNavigate();
    const { user, loading: authLoading } = useContext(AuthContext);
    // Store the single in-flight promise across React StrictMode remounts so we never
    // send duplicate POSTs AND never drop the response on cleanup.
    const inFlightRef = useRef({ key: null, promise: null });

    const searchParams = new URLSearchParams(location.search);
    const token = searchParams.get('token');

    useEffect(() => {
        if (!token || authLoading || !user) return;

        const attemptKey = `${token}:${user._id || user.id}`;
        if (inFlightRef.current.key !== attemptKey) {
            inFlightRef.current = {
                key: attemptKey,
                promise: api.post(
                    '/hackathons/accept-judge-invite',
                    { token },
                    { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } }
                )
            };
        }

        let active = true;
        let redirectTimer;

        inFlightRef.current.promise
            .then(() => {
                if (!active) return;
                setStatus('success');
                setMessage('Invitation accepted! You have been added as a judge.');

                redirectTimer = setTimeout(() => {
                    navigate('/dashboard');
                }, 2500);
            })
            .catch((err) => {
                if (!active) return;
                setStatus('error');
                setMessage(err.response?.data?.message || 'Failed to accept invitation.');
            });

        return () => {
            active = false;
            if (redirectTimer) clearTimeout(redirectTimer);
        };
    }, [token, user, authLoading, navigate]);

    const returnToPath = `${location.pathname}${location.search}`;

    const handleLoginRedirect = () => {
        navigate(`/login?returnTo=${encodeURIComponent(returnToPath)}`);
    };

    const handleRegisterRedirect = () => {
        navigate(`/register?returnTo=${encodeURIComponent(returnToPath)}`);
    };

    const effectiveStatus = !token
        ? 'error'
        : authLoading
            ? 'verifying'
            : !user
                ? 'error'
                : status;

    const effectiveMessage = !token
        ? 'Invalid invitation link. Token missing.'
        : !authLoading && !user
            ? 'Please log in with your invited Judge account to accept this invitation.'
            : message;

    return (
        <div className="min-h-screen bg-[var(--color-bg-primary)] flex items-center justify-center p-4">
            <Card className="max-w-md w-full animate-fade-up shadow-xl border border-[var(--color-border-default)]">
                <CardHeader className="text-center pb-2">
                    <div className="flex justify-center mb-6">
                        <Logo size="md" />
                    </div>
                    <CardTitle className="text-display-sm text-[var(--color-text-primary)]">
                        Judge Invitation
                    </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col items-center justify-center py-8 text-center">

                    {effectiveStatus === 'verifying' && (
                        <>
                            <Loader2 className="h-10 w-10 animate-spin text-[var(--color-primary)] mb-4" />
                            <p className="text-[var(--color-text-secondary)]">{effectiveMessage}</p>
                        </>
                    )}

                    {effectiveStatus === 'success' && (
                        <>
                            <CheckCircle className="h-12 w-12 text-green-500 mb-4" />
                            <h3 className="text-xl font-semibold mb-2 text-[var(--color-text-primary)]">Success!</h3>
                            <p className="text-[var(--color-text-secondary)] mb-6">{effectiveMessage}</p>
                            <Button onClick={() => navigate('/dashboard')} variant="primary">
                                Go to Dashboard
                            </Button>
                        </>
                    )}

                    {effectiveStatus === 'error' && (
                        <>
                            <AlertCircle className="h-12 w-12 text-[var(--color-danger)] mb-4" />
                            <h3 className="text-xl font-semibold mb-2 text-[var(--color-text-primary)]">Unable to Accept</h3>
                            <p className="text-[var(--color-text-secondary)] mb-6">{effectiveMessage}</p>

                            {!user ? (
                                <div className="flex flex-col sm:flex-row gap-3 w-full justify-center">
                                    <Button onClick={handleLoginRedirect} variant="primary">
                                        Log In
                                    </Button>
                                    <Button onClick={handleRegisterRedirect} variant="secondary">
                                        Create Judge Account
                                    </Button>
                                </div>
                            ) : (
                                <Button onClick={() => navigate('/dashboard')} variant="secondary">
                                    Return to Dashboard
                                </Button>
                            )}
                        </>
                    )}

                </CardContent>
            </Card>
        </div>
    );
}
