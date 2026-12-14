import type { Metadata } from "next";
import UsageDashboard from '@/components/UsageDashboard';
import NavBar from '@/components/NavBar';
import Header from '@/components/Header';

export const metadata: Metadata = {
    title: "การใช้งาน PlkGap - 43 Files",
    description: "สถานะการใช้งานโปรแกรม PlkGap ของหน่วยบริการ",
};

export default function UsagePage() {
    return (
        <main className="main-content">
            <Header />
            <NavBar />
            <UsageDashboard />
        </main>
    );
}
