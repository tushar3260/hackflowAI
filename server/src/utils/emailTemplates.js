const escapeHtml = (value = '') => {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
};

const renderEmailLayout = ({ preheader, badge, title, bodyHtml, footerNote }) => {
    const safePreheader = escapeHtml(preheader || '');
    const safeBadge = escapeHtml(badge || 'Hackflow.AI');
    const safeTitle = escapeHtml(title || '');
    const safeFooter = escapeHtml(
        footerNote || 'You received this transactional email from Hackflow.AI. Please do not reply directly to this automated message.'
    );

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${safePreheader}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f3f4f6;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background-color:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e5e7eb;box-shadow:0 4px 16px rgba(15,23,42,0.06);">
          <!-- Header -->
          <tr>
            <td style="background-color:#0f172a;padding:24px 32px;border-bottom:3px solid #4f46e5;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td>
                    <span style="font-size:20px;font-weight:800;letter-spacing:-0.02em;color:#ffffff;">Hackflow<span style="color:#818cf8;">.AI</span></span>
                  </td>
                  <td align="right">
                    <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#1e293b;border:1px solid #334155;color:#c7d2fe;font-size:11px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;">${safeBadge}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding:32px;">
              <h1 style="margin:0 0 16px 0;font-size:22px;line-height:1.3;font-weight:700;color:#0f172a;">${safeTitle}</h1>
              ${bodyHtml}
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="background-color:#f9fafb;padding:20px 32px;border-top:1px solid #e5e7eb;">
              <p style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:#6b7280;">${safeFooter}</p>
              <p style="margin:0;font-size:12px;color:#9ca3af;">&copy; ${new Date().getFullYear()} Hackflow.AI. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

export const buildOtpVerificationTemplate = ({
    name = 'Builder',
    otp,
    expiresInMinutes = 10,
    isResend = false
}) => {
    const safeName = escapeHtml(name);
    const safeOtp = escapeHtml(otp);
    const subject = isResend
        ? 'Hackflow.AI - New Email Verification Code'
        : 'Hackflow.AI - Verify Your Email Address';

    const text = [
        `Hi ${name},`,
        '',
        isResend
            ? 'Here is your new Hackflow.AI email verification code:'
            : 'Welcome to Hackflow.AI! Use the verification code below to verify your email address:',
        '',
        `Verification Code: ${otp}`,
        '',
        `This code expires in ${expiresInMinutes} minutes.`,
        'If you did not request this code, you can safely ignore this email.'
    ].join('\n');

    const bodyHtml = `
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#374151;">
        Hi <strong>${safeName}</strong>,
      </p>
      <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:#374151;">
        ${isResend
            ? 'You requested a new verification code for your Hackflow.AI account. Enter the 6-digit code below to complete your verification:'
            : 'Welcome to Hackflow.AI! Enter the 6-digit verification code below to activate your account:'}
      </p>
      <div style="margin:24px 0;padding:20px;background-color:#f5f3ff;border:1px solid #ddd6fe;border-radius:10px;text-align:center;">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#6d28d9;margin-bottom:8px;">Verification Code</div>
        <div style="font-family:'Courier New',Courier,monospace;font-size:34px;font-weight:800;letter-spacing:8px;color:#4f46e5;">${safeOtp}</div>
      </div>
      <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:#4b5563;">
        This code will expire in <strong>${expiresInMinutes} minutes</strong>.
      </p>
      <p style="margin:0;font-size:13px;line-height:1.5;color:#6b7280;">
        For your security, never share this code with anyone. If you did not create a Hackflow.AI account, please ignore this email.
      </p>
    `;

    const html = renderEmailLayout({
        preheader: `Your Hackflow.AI verification code expires in ${expiresInMinutes} minutes.`,
        badge: 'Email Verification',
        title: isResend ? 'Your New Verification Code' : 'Verify Your Email Address',
        bodyHtml
    });

    return { subject, text, html };
};

export const buildPasswordResetTemplate = ({
    name = 'User',
    otp,
    expiresInMinutes = 10
}) => {
    const safeName = escapeHtml(name);
    const safeOtp = escapeHtml(otp);
    const subject = 'Hackflow.AI - Password Reset Verification Code';

    const text = [
        `Hi ${name},`,
        '',
        'We received a request to reset the password for your Hackflow.AI account.',
        '',
        `Password Reset Code: ${otp}`,
        '',
        `This code expires in ${expiresInMinutes} minutes.`,
        'If you did not request a password reset, you can safely ignore this email and your password will remain unchanged.'
    ].join('\n');

    const bodyHtml = `
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#374151;">
        Hi <strong>${safeName}</strong>,
      </p>
      <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:#374151;">
        We received a request to reset your Hackflow.AI password. Enter the 6-digit verification code below to choose a new password:
      </p>
      <div style="margin:24px 0;padding:20px;background-color:#eef2ff;border:1px solid #c7d2fe;border-radius:10px;text-align:center;">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#4338ca;margin-bottom:8px;">Password Reset Code</div>
        <div style="font-family:'Courier New',Courier,monospace;font-size:34px;font-weight:800;letter-spacing:8px;color:#4f46e5;">${safeOtp}</div>
      </div>
      <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:#4b5563;">
        This code will expire in <strong>${expiresInMinutes} minutes</strong>.
      </p>
      <p style="margin:0;font-size:13px;line-height:1.5;color:#6b7280;">
        If you did not request a password reset, you can safely ignore this email. Your account remains secure.
      </p>
    `;

    const html = renderEmailLayout({
        preheader: `Your Hackflow.AI password reset code expires in ${expiresInMinutes} minutes.`,
        badge: 'Password Reset',
        title: 'Reset Your Password',
        bodyHtml
    });

    return { subject, text, html };
};

export const buildJudgeInvitationTemplate = ({
    hackathonTitle,
    organizerName,
    acceptUrl,
    expiresInHours = 48,
    hackathonTheme = '',
    startDate = null,
    endDate = null
}) => {
    const safeTitle = escapeHtml(hackathonTitle);
    const safeOrganizer = escapeHtml(organizerName || 'Hackathon Organizer');
    const safeUrl = escapeHtml(acceptUrl);
    const safeTheme = escapeHtml(hackathonTheme);

    const formatDate = (value) => {
        if (!value) return null;
        const parsed = new Date(value);
        if (Number.isNaN(parsed.getTime())) return null;
        return parsed.toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
        });
    };

    const startFormatted = formatDate(startDate);
    const endFormatted = formatDate(endDate);
    const dateRange = startFormatted && endFormatted ? `${startFormatted} – ${endFormatted}` : null;

    const subject = `Invitation to Judge: ${hackathonTitle} | Hackflow.AI`;

    const text = [
        `You have been invited to serve as a Judge for "${hackathonTitle}" on Hackflow.AI!`,
        '',
        `Organizer: ${organizerName || 'Hackathon Organizer'}`,
        hackathonTheme ? `Theme: ${hackathonTheme}` : null,
        dateRange ? `Schedule: ${dateRange}` : null,
        `Invitation Expires: In ${expiresInHours} hours`,
        '',
        'Accept your invitation using the link below:',
        acceptUrl,
        '',
        'Instructions:',
        '- Existing Judges: Log in with this invited email address and open the link above.',
        '- New to Hackflow.AI: Register with this exact email address and select the "Judge" role, verify your email, then open the link above to join the judging panel.'
    ].filter(Boolean).join('\n');

    const detailsRows = [
        `<tr><td style="padding:6px 0;font-size:13px;color:#6b7280;width:110px;">Hackathon</td><td style="padding:6px 0;font-size:14px;font-weight:600;color:#111827;">${safeTitle}</td></tr>`,
        `<tr><td style="padding:6px 0;font-size:13px;color:#6b7280;">Organizer</td><td style="padding:6px 0;font-size:14px;font-weight:600;color:#111827;">${safeOrganizer}</td></tr>`,
        safeTheme
            ? `<tr><td style="padding:6px 0;font-size:13px;color:#6b7280;">Theme</td><td style="padding:6px 0;font-size:14px;color:#374151;">${safeTheme}</td></tr>`
            : '',
        dateRange
            ? `<tr><td style="padding:6px 0;font-size:13px;color:#6b7280;">Dates</td><td style="padding:6px 0;font-size:14px;color:#374151;">${escapeHtml(dateRange)}</td></tr>`
            : '',
        `<tr><td style="padding:6px 0;font-size:13px;color:#6b7280;">Expires</td><td style="padding:6px 0;font-size:14px;color:#b45309;font-weight:600;">In ${expiresInHours} hours</td></tr>`
    ].filter(Boolean).join('');

    const bodyHtml = `
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#374151;">
        Hello,
      </p>
      <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:#374151;">
        <strong>${safeOrganizer}</strong> has invited you to join the judging panel for <strong>${safeTitle}</strong> on Hackflow.AI.
      </p>

      <div style="margin:20px 0;padding:16px 20px;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
          ${detailsRows}
        </table>
      </div>

      <div style="margin:28px 0;text-align:center;">
        <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 28px;background-color:#4f46e5;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;border-radius:8px;">
          Accept Invitation
        </a>
      </div>

      <div style="margin:20px 0;padding:14px 16px;background-color:#f9fafb;border-left:3px solid #4f46e5;border-radius:4px;">
        <div style="font-size:13px;font-weight:700;color:#111827;margin-bottom:6px;">How to get started</div>
        <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.6;color:#4b5563;">
          <li><strong>Existing Judge:</strong> Sign in with this invited email address and click <em>Accept Invitation</em>.</li>
          <li><strong>New to Hackflow.AI:</strong> Sign up using this exact email address with the <strong>Judge</strong> role, verify your email, and return to this invitation link.</li>
        </ul>
      </div>

      <p style="margin:16px 0 6px 0;font-size:12px;color:#6b7280;">
        If the button above does not work, copy and paste this link into your browser:
      </p>
      <p style="margin:0;font-size:12px;word-break:break-all;color:#4f46e5;">
        <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="color:#4f46e5;text-decoration:underline;">${safeUrl}</a>
      </p>
    `;

    const html = renderEmailLayout({
        preheader: `You have been invited to judge ${hackathonTitle} on Hackflow.AI.`,
        badge: 'Judge Invitation',
        title: `Invitation to Judge: ${hackathonTitle}`,
        bodyHtml
    });

    return { subject, text, html };
};
