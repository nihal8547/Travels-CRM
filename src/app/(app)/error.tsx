"use client";
export default function Error({ reset }: { error: Error; reset: () => void }) {
  return <div className="py-24 text-center"><h1 className="text-2xl font-bold">Something went wrong</h1><p className="mt-2 text-sm text-neutral-500">Please try again.</p><button onClick={reset} className="btn mt-6">Try again</button></div>;
}
