import type { ReactNode } from 'react';

import { ChatDock } from '@/features/assistant/chat-dock';
import { PasswordNudge } from '@/features/profile/password-nudge';
import { SidebarNav } from '@/shared/components/layout/sidebar-nav';
import { Topbar } from '@/shared/components/layout/topbar';
import { RouteGate } from '@/shared/providers/route-gate';

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <RouteGate>
      <div className="flex min-h-screen bg-background">
        <SidebarNav />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar />
          <main className="flex-1 overflow-x-hidden p-4 sm:p-6 md:p-8">
            <PasswordNudge />
            {children}
          </main>
          <footer className="border-t border-border/60 bg-card py-3 text-center text-xs text-muted-foreground">
            © {new Date().getFullYear()} PedResearch Lab. Barcha huquqlar himoyalangan.
          </footer>
        </div>

        {/* Suzuvchi yordam oynasi: AI yordamchi va «Ustozga savol» */}
        <ChatDock />
      </div>
    </RouteGate>
  );
}
