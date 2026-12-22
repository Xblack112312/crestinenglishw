"use client";

import * as React from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useIsDesktop } from "@/lib/use-media-query";

interface ResponsivePayoutOverlayProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  desktopWidth?: string;
}

function CloseButton(): React.JSX.Element {
  return (
    <Button variant="ghost" size="icon-sm" aria-label="Close">
      <X className="h-4 w-4" aria-hidden="true" />
      <span className="sr-only">Close</span>
    </Button>
  );
}

/** Shared scroll/fixed-header/fixed-footer layout for desktop and mobile. */
export function ResponsivePayoutOverlay({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  desktopWidth = "sm:max-w-[440px]",
}: ResponsivePayoutOverlayProps): React.JSX.Element {
  const isDesktop = useIsDesktop();

  if (isDesktop) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          showCloseButton={false}
          className={`flex h-[100dvh] w-full flex-col gap-0 p-0 ${desktopWidth}`}
        >
          <SheetHeader className="shrink-0 border-b border-stone-200 px-5 py-4 text-left">
            <div className="flex items-start justify-between gap-4 pr-0">
              <div className="min-w-0">
                <SheetTitle className="text-sm font-medium text-stone-900">{title}</SheetTitle>
                <SheetDescription className={description ? "mt-1 text-xs text-stone-500" : "sr-only"}>{description ?? "Payout panel"}</SheetDescription>
              </div>
              <SheetClose asChild>
                <CloseButton />
              </SheetClose>
            </div>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
          {footer ? <SheetFooter className="shrink-0 border-t border-stone-200 px-5 py-4">{footer}</SheetFooter> : null}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange} direction="bottom">
      <DrawerContent className="h-[100dvh] max-h-[100dvh] rounded-none border-0">
        <DrawerHeader className="shrink-0 border-b border-stone-200 px-5 py-4 text-left">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <DrawerTitle className="text-sm font-medium text-stone-900">{title}</DrawerTitle>
              <DrawerDescription className={description ? "mt-1 text-xs text-stone-500" : "sr-only"}>{description ?? "Payout panel"}</DrawerDescription>
            </div>
            <DrawerClose asChild>
              <CloseButton />
            </DrawerClose>
          </div>
        </DrawerHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer ? <DrawerFooter className="shrink-0 border-t border-stone-200 px-5 py-4">{footer}</DrawerFooter> : null}
      </DrawerContent>
    </Drawer>
  );
}
