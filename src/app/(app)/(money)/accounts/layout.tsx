import { requirePermission } from "@/lib/dal";

export default async function AccountsLayout({ children }: LayoutProps<"/accounts">) {
  await requirePermission("accounts.view");
  return <>{children}</>;
}
