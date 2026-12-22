"use client";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { useSession } from "next-auth/react";
import React from "react";

interface HomeLayout {
  children: React.ReactNode;
}

const HomeLayout = ({ children }: HomeLayout) => {
  const { data: session, status } = useSession();

  return (
    <div className="flex min-h-screen flex-col px-4 sm:px-8 lg:px-12">
      <Navbar session={session} status={status} />
      <main className="flex-1">{children}</main>
      <Footer />
    </div>
  );
};

export default HomeLayout;
