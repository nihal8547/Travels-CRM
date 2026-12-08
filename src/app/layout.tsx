import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TravelDesk CRM",
  description: "Manage enquiries, bookings, payments and daily operations",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
