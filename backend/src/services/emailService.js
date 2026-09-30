import { Resend } from 'resend';
import { log } from '../utils/logger.js';

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;

/**
 * Generic wrapper to send an email via Resend.
 */
export async function sendEmail({ to, subject, body, isHtml = false }) {
  if (!resend) {
    log('Email Error: RESEND_API_KEY missing. Email not sent.');
    return { success: false, error: 'Email service not configured' };
  }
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
export async function sendVerificationEmail(user, token) {
  const verificationUrl = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/api/auth/verify-email?token=${token}`;
  const subject = 'Verify your Jaagruk account';
  const body = `Welcome to Jaagruk! Please verify your email address by clicking the link below:\n\n${verificationUrl}`;

  return sendEmail({ to: user.email, subject, body });
}

/**
 * Sends a password reset email to a user.
 */
export async function sendResetPasswordEmail(user, token) {
  const resetUrl = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/reset-password?token=${token}`;
  const subject = 'Reset your Jaagruk password';
  const body = `You requested a password reset for your Jaagruk account. Please use the link below to set a new password:\n\n${resetUrl}\n\nThis link expires in 1 hour.`;

  return sendEmail({ to: user.email, subject, body });
}
