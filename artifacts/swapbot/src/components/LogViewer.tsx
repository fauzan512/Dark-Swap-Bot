import { useState, useRef, useEffect, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useGetLogs } from "@workspace/api-client-react";
import { Terminal, Filter, ShieldAlert } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useListAccounts } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";

export default function LogViewer() {
  const [filterAccountId, setFilterAccountId] = useState<string>("all");
  const scrollRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);

  const { data: accountsData } = useListAccounts();
  const accounts = accountsData?.accounts || [];

  const { data: logsData, isLoading } = useGetLogs(
    { accountId: filterAccountId !== "all" ? filterAccountId : undefined, limit: 100 },
    { query: { refetchInterval: 3000 } }
  );

  const logs = useMemo(() => {
    if (!logsData?.logs) return [];
    // API returns newest first usually, we want to show oldest at top, newest at bottom like a terminal
    return [...logsData.logs].reverse();
  }, [logsData]);

  const handleScroll = () => {
    if (!scrollRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
    // If user scrolled up (not at bottom), disable auto-scroll
    const isAtBottom = Math.abs(scrollHeight - clientHeight - scrollTop) < 10;
    setAutoScroll(isAtBottom);
  };

  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs, autoScroll]);

  const getLogColor = (level: string) => {
    switch (level) {
      case "SUCCESS": return "text-log-success";
      case "ERROR": return "text-log-error";
      case "WARNING": return "text-log-warning";
      case "INFO": return "text-log-info";
      case "SWAP": return "text-log-swap";
      case "RECAP": return "text-log-recap";
      default: return "text-foreground";
    }
  };

  return (
    <Card className="bg-[#0a0a0a] border-card-border h-[calc(100vh-280px)] flex flex-col rounded-sm">
      <CardHeader className="p-3 pb-2 border-b border-border/50 flex flex-row items-center justify-between space-y-0 bg-card/30">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-primary" />
          <CardTitle className="text-sm font-mono font-medium text-foreground tracking-wide">SYSTEM_LOGS</CardTitle>
        </div>
        <div className="flex items-center gap-2">
          {!autoScroll && (
            <div className="text-[10px] font-mono text-warning animate-pulse px-2 flex items-center">
              <ShieldAlert className="h-3 w-3 mr-1" /> PAUSED
            </div>
          )}
          <Select value={filterAccountId} onValueChange={setFilterAccountId}>
            <SelectTrigger className="w-[180px] h-7 text-xs font-mono border-border/50 bg-background/50" data-testid="select-log-filter">
              <div className="flex items-center gap-2">
                <Filter className="h-3 w-3 text-muted-foreground" />
                <SelectValue placeholder="All Accounts" />
              </div>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="font-mono text-xs">All Accounts</SelectItem>
              {accounts.map(acc => (
                <SelectItem key={acc.id} value={acc.id} className="font-mono text-xs">
                  {acc.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="p-0 flex-1 overflow-hidden relative">
        {isLoading && logs.length === 0 && (
          <div className="p-4 space-y-2">
            {[1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-4 w-full bg-border/20 rounded-none" />)}
          </div>
        )}
        <div 
          ref={scrollRef} 
          onScroll={handleScroll}
          className="h-full w-full overflow-y-auto p-4 font-mono text-xs leading-relaxed tracking-tight selection:bg-primary/30"
          data-testid="container-logs"
        >
          {logs.length === 0 && !isLoading && (
            <div className="text-muted-foreground/50 text-center mt-10 italic">No logs found...</div>
          )}
          {logs.map((log) => (
            <div key={log.id} className="flex gap-3 mb-1.5 hover:bg-white/5 px-1 -mx-1 rounded-sm transition-colors group">
              <div className="text-muted-foreground/50 whitespace-nowrap shrink-0">
                {new Date(log.timestamp).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute:'2-digit', second:'2-digit' })}
              </div>
              <div className={`font-semibold w-16 shrink-0 ${getLogColor(log.level)}`}>
                [{log.level}]
              </div>
              <div className="text-foreground/80 break-all group-hover:text-foreground transition-colors">
                <span className="text-muted-foreground mr-2">[{accounts.find(a => a.id === log.accountId)?.label || log.accountId.substring(0, 6)}]</span>
                {log.message}
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}