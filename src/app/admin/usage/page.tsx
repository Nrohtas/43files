import { redirect } from 'next/navigation';

// หน้าเดิมย้ายไป /plkgap/usage
export default function LegacyUsageRedirect() {
    redirect('/plkgap/usage');
}
