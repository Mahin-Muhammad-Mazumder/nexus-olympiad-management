import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Nexus Olympiad Management',
  description: 'A browser-based portal for technical Olympiads and recruitment assessments.',
  openGraph: {
    title: 'Nexus Olympiad Management',
    description: 'A browser-based portal for technical Olympiads and recruitment assessments.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Nexus Olympiad Management',
    description: 'A browser-based portal for technical Olympiads and recruitment assessments.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${plusJakartaSans.variable} ${jetbrainsMono.variable} dark`}>
      <body
        suppressHydrationWarning
        className="min-h-screen bg-[#070B14] text-slate-100 antialiased selection:bg-indigo-500/30 selection:text-indigo-200"
      >
        {children}
      </body>
    </html>
  );
}
