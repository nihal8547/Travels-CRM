export default function NoAccess() {
  return (
    <div className="py-24 text-center">
      <h1 className="text-2xl font-bold">No access</h1>
      <p className="mt-2 text-sm text-neutral-500">Your role doesn&apos;t include this page. Ask an admin if you need it.</p>
      <p className="mt-1 text-sm text-neutral-500">Use the menu on the left to open the pages you can use.</p>
    </div>
  );
}
