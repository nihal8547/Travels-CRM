import Link from "next/link";
export default function NotFound() {
  return <div className="py-24 text-center"><h1 className="text-2xl font-bold">Not found</h1><p className="mt-2 text-sm text-neutral-500">This record doesn&apos;t exist.</p><Link href="/" className="btn mt-6">Back to dashboard</Link></div>;
}
