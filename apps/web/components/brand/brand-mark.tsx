import Link from "next/link";

export function BrandMark() {
  return (
    <Link href="/" className="flex items-center gap-3 text-white">
      <span className="h-6 w-6 rounded-full bg-gradient-to-r from-indigo-500 to-fuchsia-500" />
      <span className="text-lg font-black uppercase tracking-wide">March Fitness</span>
    </Link>
  );
}
