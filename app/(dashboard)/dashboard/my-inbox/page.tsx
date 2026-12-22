import { AdminInbox } from "@/components/inbox/email-inbox";

export default function MyInboxPage() {
  return (
    // -m-4 / -m-6 / -m-8 cancel DashboardShell's content padding
    // (p-4 sm:p-6 lg:p-8) so the inbox goes edge-to-edge.
    // Height: below `lg` there's a 4rem (h-16) sticky mobile header
    // above this, so the available height is 100dvh minus that; at
    // `lg` the header is hidden, so it's the full viewport height.
    <div className="-m-4 h-[calc(100dvh-4rem)] sm:-m-6 lg:-m-8 lg:h-dvh">
      <AdminInbox />
    </div>
  );
}