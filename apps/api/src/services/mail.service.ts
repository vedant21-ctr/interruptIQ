import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { AppError } from '../errors/app-error';
import { logger } from '../config/logger';

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

type TestMailSink = (mail: OutgoingMail) => void | Promise<void>;
let testMailSink: TestMailSink | null = null;

export function setTestMailSink(sink: TestMailSink | null) {
  if (env.NODE_ENV === 'test') {
    testMailSink = sink;
  }
}

export class MailService {
  isConfigured(): boolean {
    return Boolean(env.SMTP_HOST);
  }

  private getTransporter() {
    if (!env.SMTP_HOST) {
      throw new AppError(
        'Email delivery service is not configured on this server (SMTP_HOST missing).',
        503,
        'EmailServiceUnavailable'
      );
    }

    return nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      ...(env.SMTP_USER && env.SMTP_PASS
        ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } }
        : {}),
    });
  }

  async sendMail(mail: OutgoingMail): Promise<void> {
    if (env.NODE_ENV === 'test' && testMailSink && !env.SMTP_HOST) {
      await testMailSink(mail);
      return;
    }

    const transporter = this.getTransporter();
    await transporter.sendMail({
      from: env.SMTP_FROM,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    });

    logger.info({ subject: mail.subject }, 'Transactional email dispatched');
  }

  async sendVerificationEmail(to: string, token: string): Promise<void> {
    const base = env.FRONTEND_URL.replace(/\/+$/, '');
    const verifyUrl = `${base}/verify-email?token=${encodeURIComponent(token)}`;
    await this.sendMail({
      to,
      subject: 'Verify your InterruptIQ email address',
      text: `Verify your InterruptIQ email address by opening:\n\n${verifyUrl}\n\nThis link expires in 24 hours.`,
      html: `<p>Verify your InterruptIQ email address by clicking the link below (expires in 24 hours):</p><p><a href="${verifyUrl}">Verify Email Address</a></p>`,
    });
  }

  async sendPasswordResetEmail(to: string, token: string): Promise<void> {
    const base = env.FRONTEND_URL.replace(/\/+$/, '');
    const resetUrl = `${base}/reset-password?token=${encodeURIComponent(token)}`;
    await this.sendMail({
      to,
      subject: 'Reset your InterruptIQ password',
      text: `Reset your InterruptIQ password by opening:\n\n${resetUrl}\n\nThis link expires in 30 minutes. If you did not request this, you can safely ignore this email.`,
      html: `<p>Reset your InterruptIQ password (link expires in 30 minutes):</p><p><a href="${resetUrl}">Reset Password</a></p><p>If you did not request this, ignore this email.</p>`,
    });
  }
}

export const mailService = new MailService();
