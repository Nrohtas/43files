import type { Metadata } from "next";
import UsageDashboard from '@/components/UsageDashboard';
import NavBar from '@/components/NavBar';
import Header from '@/components/Header';

export const metadata: Metadata = {
    title: "การใช้งาน PLK Gap - 43 Files",
    description: "สถานะการใช้งาน PLK Gap ของหน่วยบริการ",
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
