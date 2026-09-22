const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');
const { log } = '../utils/logger.js';

const sesClient = new SESClient({
  region: process.env.AWS_SES_REGION || 'us-east-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

/**
 * Generic wrapper to send an email via AWS SES.
 */
async function sendEmail({ to, subject, body, isHtml = false }) {
  const params = {
    Source: process.env.AWS_SES_SENDER_EMAIL,
    Destination: { ToAddresses: [to] },
    Message: {
      Subject: { Data: subject },
      Body: {
        [isHtml ? 'Html' : 'Text']: { Data: body },
      },
    },
  };

  try {
    const command = new SendEmailCommand(params);
    await sesClient.send(command);
    return { success: true };
  } catch (err) {
    console.error('[jaagruk] SES Email Error:', err);
    throw new Error('Failed to send email via SES');
  }
}

/**
 * Sends a verification email to a new user.
 */
async function sendVerificationEmail(user, token) {
  const verificationUrl = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/api/auth/verify-email?token=${token}`;
  const subject = 'Verify your Jaagruk account';
  const body = `Welcome to Jaagruk! Please verify your email address by clicking the link below:\n\n${verificationUrl}`;

  return sendEmail({ to: user.email, subject, body });
}

/**
 * Sends a password reset email to a user.
 */
async function sendResetPasswordEmail(user, token) {
  const resetUrl = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/reset-password?token=${token}`;
  const subject = 'Reset your Jaagruk password';
  const body = `You requested a password reset for your Jaagruk account. Please use the link below to set a new password:\n\n${resetUrl}\n\nThis link expires in 1 hour.`;

  return sendEmail({ to: user.email, subject, body });
}

module.exports = {
  sendEmail,
  sendVerificationEmail,
  sendResetPasswordEmail,
};
