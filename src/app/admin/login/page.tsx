import { AdminLoginForm } from "@/components/AdminLoginForm";

export const metadata = {
  title: "管理者ログイン",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <AdminLoginForm />
    </div>
  );
}
