"use client";

import Navbar from "@/components/Navbar";
import { useSession } from "next-auth/react";
import Image from "next/image";
import React, { useEffect } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePathname, useRouter } from "next/navigation";

interface AccountLayoutProps {
  children: React.ReactNode;
}

export default function AccountLayout({ children }: AccountLayoutProps) {
  const { data: session, status } = useSession();

  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (status !== "authenticated") {
      router.replace("/sign-in");
      return;
    }
  }, [status, router]);

  const activeTab =
    pathname === "/account" || pathname.startsWith("/account/")
      ? "overview"
      : pathname === "/my-courses" || pathname.startsWith("/my-courses/")
        ? "courses"
        : pathname === "/inbox" || pathname.startsWith("/inbox/")
          ? "inbox"
          : undefined;

  const handleTabChange = (value: string) => {
    const routes: Record<string, string> = {
      overview: "/account",
      courses: "/my-courses",
      inbox: "/inbox",
    };

    const destination = routes[value];

    if (destination) router.push(destination);
  };

  const displayName = session?.user?.name?.trim() || "Student";

  const avatar =
    typeof session?.user?.avatar === "string" && session.user.avatar.trim()
      ? session.user.avatar
      : null;

  return (
    <div className="min-h-screen px-12">
      <Navbar session={session} status={status} />

      <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-8 lg:px-12">
        <section className="flex items-center gap-3">
          {status === "authenticated" && (
            <>
              {avatar ? (
                <Image
                  src={avatar}
                  width={44}
                  height={44}
                  alt={`${displayName}'s profile`}
                  className="size-11 rounded-full object-cover"
                />
              ) : (
                <div
                  className="flex size-11 items-center justify-center rounded-full bg-neutral-900 text-sm font-semibold text-white"
                  aria-label={`${displayName}'s profile`}
                >
                  {displayName.charAt(0).toUpperCase()}
                </div>
              )}
            </>
          )}

          <div className="flex flex-col gap-0.5">
            <p className="text-sm font-medium text-zinc-900">{displayName}</p>
            <p className="text-sm text-zinc-500">
              {session?.user?.email ?? ""}
            </p>
          </div>
        </section>

        <div className="mt-6 overflow-x-auto">
          <Tabs value={activeTab} onValueChange={handleTabChange}>
            <TabsList variant="line">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="courses">Courses</TabsTrigger>
              <TabsTrigger value="inbox">Inbox</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      {children}
    </div>
  );
}
