"use client";

import LearningStudio from "@/components/student/learning/LearningStudio";
import { Loader2 } from "lucide-react";
import { Suspense, use } from "react";

interface LearnPageProps {
  params: Promise<{ courseId: string }>;
}

function LearnPageContent({ params }: LearnPageProps) {
  const { courseId } = use(params);

  if (!courseId) {
    return null;
  }

  return <LearningStudio courseId={courseId} />;
}

export default function LearnPage({ params }: LearnPageProps) {
  return (
    <Suspense
      fallback={
        <div className="min-h-[70vh] px-4 py-8 sm:px-8">
          <div className="mx-auto max-w-375 animate-pulse space-y-8">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Loader2 size={18} className="animate-spin" />
              Loading your learning space...
            </div>

            <div className="h-4 w-40 bg-neutral-200" />
            <div className="h-10 max-w-xl bg-neutral-200" />

            <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="aspect-video bg-neutral-200" />
              <div className="h-125 bg-neutral-200" />
            </div>

            <span className="sr-only">
              Loading your learning space...
            </span>
          </div>
        </div>
      }
    >
      <LearnPageContent params={params} />
    </Suspense>
  );
}