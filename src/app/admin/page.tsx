import { AdminDashboard } from "@/components/AdminDashboard";

export const metadata = {
  title: "管理ダッシュボード",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <AdminDashboard />;
}
