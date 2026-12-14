import Image from 'next/image';
import VerpPrivacyPolicyContent from '@/components/VerpPrivacyPolicyContent';

export const privacyPolicyMetadata = {
    title: 'VERP ERP Privacy Policy',
    description:
        'Privacy Policy for VERP, the ERP application from VEGA DIGITAL IT SOLUTIONS LLC, including the employee mobile app and web portal. Explains how employee information is collected, used, stored, and protected. This page can be read without login.',
    robots: 'index, follow',
    alternates: {
        canonical: 'https://live.verp.cloud/privacypolicy',
    },
};

export default function PrivacyPolicyScreen() {
    return (
        <main className="min-h-screen bg-[#F2F6F9] text-gray-800">
            <header className="border-b border-gray-200 bg-white">
                <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-4 sm:px-5 md:px-8">
                    <Image
                        src="/assets/auth/verp-logo-3.png"
                        alt="VERP"
                        width={160}
                        height={48}
                        priority
                        className="h-8 w-auto max-w-[46%] sm:h-10 md:h-12"
                    />
                    <span className="text-right text-[calc(10px*var(--erp-ui))] font-medium uppercase tracking-[0.12em] text-gray-400 sm:text-xs sm:tracking-[0.16em] md:text-sm">
                        ERP
                    </span>
                </div>
            </header>

            <div className="mx-auto max-w-3xl px-5 py-10 md:px-8 md:py-14">
                <VerpPrivacyPolicyContent />
            </div>
        </main>
    );
}
