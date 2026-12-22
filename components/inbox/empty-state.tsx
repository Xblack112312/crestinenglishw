import type { LucideIcon } from "lucide-react";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={`flex h-full flex-col items-center justify-center px-8 py-16 text-center ${className ?? ""}`}>
      <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-zinc-100">
        <Icon className="h-5 w-5 text-zinc-400" strokeWidth={1.75} />
      </div>
      <p className="text-[14px] font-medium text-zinc-700">{title}</p>
      {description ? <p className="mt-1 max-w-[280px] text-[13px] leading-relaxed text-zinc-500">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
