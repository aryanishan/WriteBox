import type { Metadata } from 'next';
import { ForgotPasswordPage } from '@/frontend/components/auth/ForgotPasswordPage';

export const metadata: Metadata = {
  title: 'Reset Password — ScratchPen',
  description: 'Reset your ScratchPen account password.',
};

export default function ForgotPassword() {
  return <ForgotPasswordPage />;
}
