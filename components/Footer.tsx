"use client";

import Link from "next/link";

export default function Footer() {
  return (
    <footer className="border-t border-neutral-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 lg:flex-row lg:items-end lg:justify-between lg:px-8">
        <div className="max-w-sm">
          <Link href="/" className="text-lg font-bold tracking-tight">
            CrestInEnglish.
          </Link>
          <p className="mt-2 text-sm leading-6 text-neutral-500">
            Practical English learning for students who want to think clearly,
            speak confidently, and achieve more.
          </p>
        </div>

        <nav aria-label="Footer navigation" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-neutral-600">
          <Link href="/#courses" className="transition hover:text-neutral-950">
            Courses
          </Link>
          <Link href="/" className="transition hover:text-neutral-950">
            Home
          </Link>
        </nav>

        <p className="text-xs text-neutral-400">
          © CrestInEnglish. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
