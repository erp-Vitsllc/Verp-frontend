import { Inter } from 'next/font/google';
import './globals.css';
import ToasterProvider from '@/components/ToasterProvider';
import AnalyticsWrapper from '@/components/AnalyticsWrapper';
import ErpNavigationShell from '@/components/ErpNavigationShell';
import ClientSessionShell from '@/components/ClientSessionShell';

const inter = Inter({
    subsets: ['latin'],
    weight: ['400', '500', '600', '700'],
    variable: '--font-inter',
    display: 'swap'
});

export const viewport = {
    width: 'device-width',
    initialScale: 1,
    viewportFit: 'cover',
};

export const metadata = {
    title: 'VeRP',
    description: 'VEGA Digital ERP Portal',
    icons: {
        icon: [
            { url: '/favicon.png', type: 'image/png', sizes: 'any' },
            { url: '/assets/employee/sidebar-logo.png', type: 'image/png' },
        ],
        shortcut: '/favicon.png',
        apple: [{ url: '/apple-icon.png', type: 'image/png' }],
    },
};

export default function RootLayout({ children }) {
    return (
        <html lang="en" className="overflow-x-hidden max-w-full">
            <body className={`${inter.variable} font-sans antialiased overflow-x-hidden max-w-full`}>
                <ClientSessionShell>
                    <div className="w-full max-w-full overflow-x-hidden">
                        {children}
                    </div>
                </ClientSessionShell>
                <ToasterProvider />
                <AnalyticsWrapper />
                <ErpNavigationShell />
            </body>
        </html>
    );
}
