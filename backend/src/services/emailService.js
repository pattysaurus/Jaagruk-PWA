const { Resend } = require('resend');
const { log } = require('../utils/logger.js');

const resend = new Resend(process.env.RESEND_API_KEY);

/**
 * Generic wrapper to send an email via Resend.
 */
async function sendEmail({ to, subject, body, isHtml = false }) {
  try {
    await resend.emails.send({
      from: process.env.RESEND_SENDER_EMAIL || 'onboarding@resend.dev',
      to: [to],
      subject: subject,
      text: isHtml ? undefined : body,
      html: isHtml ? body : undefined,
    });
    return { success: true };
  } catch (err) {
    log('Email Error:', err);
    throw new Error('Failed to send email via Resend');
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
