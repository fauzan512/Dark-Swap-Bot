import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Activity, LayoutDashboard, Settings, Users } from "lucide-react";
import { useListBots } from "@workspace/api-client-react";
import BotCard from "@/components/BotCard";
import LogViewer from "@/components/LogViewer";
import AccountManager from "@/components/AccountManager";
import ConfigEditor from "@/components/ConfigEditor";
import GlobalStats from "@/components/GlobalStats";

export default function Dashboard() {
  const { data: botsData, isLoading } = useListBots({
    query: { refetchInterval: 3000 }
  });

  const bots = botsData?.bots || [];

  return (
    <div className="min-h-[100dvh] w-full bg-background text-foreground flex flex-col font-sans">
      <header className="border-b border-border/60 bg-card/40 backdrop-blur-md sticky top-0 z-10 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 bg-primary/20 border border-primary/50 flex items-center justify-center rounded-sm">
            <Activity className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="text-lg font-bold font-mono tracking-tight text-foreground leading-none">SwapCC<span className="text-primary">_OS</span></h1>
            <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest mt-0.5">Automated Arbitrage Network</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 px-3 py-1 bg-background/50 border border-border/50 rounded-sm">
            <div className="h-2 w-2 rounded-full bg-success animate-pulse shadow-[0_0_8px_rgba(52,211,153,0.8)]"></div>
            <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">System Online</span>
          </div>
        </div>
      </header>

      <main className="flex-1 p-6 max-w-[1600px] w-full mx-auto flex flex-col gap-6">
        <GlobalStats bots={bots} />

        <Tabs defaultValue="overview" className="w-full">
          <TabsList className="bg-card border border-border/50 p-1 w-full justify-start rounded-sm mb-6 overflow-x-auto">
            <TabsTrigger value="overview" className="font-mono text-xs uppercase tracking-wider data-[state=active]:bg-primary/10 data-[state=active]:text-primary data-[state=active]:border-primary/30 border border-transparent rounded-sm">
              <LayoutDashboard className="h-3 w-3 mr-2" /> Overview
            </TabsTrigger>
            <TabsTrigger value="accounts" className="font-mono text-xs uppercase tracking-wider data-[state=active]:bg-primary/10 data-[state=active]:text-primary data-[state=active]:border-primary/30 border border-transparent rounded-sm">
              <Users className="h-3 w-3 mr-2" /> Accounts
            </TabsTrigger>
            <TabsTrigger value="config" className="font-mono text-xs uppercase tracking-wider data-[state=active]:bg-primary/10 data-[state=active]:text-primary data-[state=active]:border-primary/30 border border-transparent rounded-sm">
              <Settings className="h-3 w-3 mr-2" /> Configuration
            </TabsTrigger>
          </TabsList>
          
          <TabsContent value="overview" className="mt-0 outline-none">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-mono font-medium text-foreground uppercase tracking-widest border-b border-border/50 pb-2 flex-1 flex items-center">
                    <span className="bg-primary h-4 w-1 mr-2 inline-block"></span> Active Bots
                  </h2>
                </div>
                
                {isLoading ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {[1, 2, 3, 4].map(i => (
                      <div key={i} className="h-[180px] rounded-sm bg-card border border-border animate-pulse"></div>
                    ))}
                  </div>
                ) : bots.length === 0 ? (
                  <div className="flex flex-col items-center justify-center p-12 border border-dashed border-border/50 rounded-sm bg-card/30">
                    <Activity className="h-8 w-8 text-muted-foreground/50 mb-3" />
                    <p className="text-sm text-muted-foreground font-mono">No bots configured</p>
                    <p className="text-xs text-muted-foreground/70 mt-1">Add an account to get started</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {bots.map((bot) => (
                      <BotCard key={bot.accountId} bot={bot} />
                    ))}
                  </div>
                )}
              </div>
              <div className="lg:col-span-1 h-full">
                <LogViewer />
              </div>
            </div>
          </TabsContent>
          
          <TabsContent value="accounts" className="mt-0 outline-none">
            <AccountManager />
          </TabsContent>
          
          <TabsContent value="config" className="mt-0 outline-none">
            <ConfigEditor />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}