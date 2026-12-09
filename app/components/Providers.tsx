"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Suspense, useEffect, useState } from "react";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { useSingleActiveTab } from "@/app/hooks/useSingleActiveTab";

function SingleActiveTabGuard({
  onBlockChange,
}: {
  onBlockChange: (blocked: boolean) => void;
}) {
  const isBlocked = useSingleActiveTab();

  useEffect(() => {
    onBlockChange(isBlocked);
  }, [isBlocked, onBlockChange]);

  return null;
}

export default function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  const [isTabBlocked, setIsTabBlocked] = useState(false);

  return (
    <QueryClientProvider client={queryClient}>
      <Suspense fallback={null}>
        <SingleActiveTabGuard onBlockChange={setIsTabBlocked} />
      </Suspense>
      {isTabBlocked ? (
        <div className="w-full h-screen flex items-center justify-center bg-blue-50 text-sm text-blue-600 font-medium">
          Mengalihkan ke halaman login...
        </div>
      ) : (
        children
      )}
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  );
}
