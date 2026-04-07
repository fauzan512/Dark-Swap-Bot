import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useListAccounts, useAddAccount, useDeleteAccount, getListAccountsQueryKey, getListBotsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Eye, EyeOff, Trash2, KeyRound, Wallet } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { format } from "date-fns";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

const formSchema = z.object({
  label: z.string().min(1, "Label is required"),
  mnemonic: z.string().min(12, "Mnemonic phrase is required"),
});

export default function AccountManager() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [showMnemonic, setShowMnemonic] = useState(false);
  const [accountToDelete, setAccountToDelete] = useState<string | null>(null);

  const { data, isLoading } = useListAccounts();
  const accounts = data?.accounts || [];

  const addAccount = useAddAccount();
  const deleteAccount = useDeleteAccount();

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      label: "",
      mnemonic: "",
    },
  });

  const onSubmit = (values: z.infer<typeof formSchema>) => {
    addAccount.mutate({ data: values }, {
      onSuccess: () => {
        toast({ title: "Account added", description: "Successfully added new account" });
        form.reset();
        queryClient.invalidateQueries({ queryKey: getListAccountsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListBotsQueryKey() });
      },
      onError: (err) => {
        toast({ title: "Error", description: err.error?.error || "Failed to add account", variant: "destructive" });
      }
    });
  };

  const handleDelete = (id: string) => {
    deleteAccount.mutate({ id }, {
      onSuccess: () => {
        toast({ title: "Account deleted", description: "Successfully removed account" });
        setAccountToDelete(null);
        queryClient.invalidateQueries({ queryKey: getListAccountsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListBotsQueryKey() });
      },
      onError: (err) => {
        toast({ title: "Error", description: err.error?.error || "Failed to delete account", variant: "destructive" });
        setAccountToDelete(null);
      }
    });
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
      <div className="xl:col-span-1">
        <Card className="bg-card border-card-border rounded-sm">
          <CardHeader>
            <CardTitle className="text-lg font-mono flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-primary" /> Add Account
            </CardTitle>
            <CardDescription className="font-mono text-xs">Import a new wallet via mnemonic phrase.</CardDescription>
          </CardHeader>
          <CardContent>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                <FormField
                  control={form.control}
                  name="label"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-mono text-xs uppercase tracking-wider text-muted-foreground">Label</FormLabel>
                      <FormControl>
                        <Input placeholder="Main Arbitrage Wallet" className="font-mono text-sm bg-background/50 rounded-sm" {...field} data-testid="input-account-label" />
                      </FormControl>
                      <FormMessage className="text-xs" />
                    </FormItem>
                  )}
                />
                
                <FormField
                  control={form.control}
                  name="mnemonic"
                  render={({ field }) => (
                    <FormItem>
                      <div className="flex items-center justify-between">
                        <FormLabel className="font-mono text-xs uppercase tracking-wider text-muted-foreground">Mnemonic Phrase</FormLabel>
                        <Button 
                          type="button" 
                          variant="ghost" 
                          size="sm" 
                          className="h-6 px-2 text-[10px] font-mono text-muted-foreground hover:text-primary"
                          onClick={() => setShowMnemonic(!showMnemonic)}
                          data-testid="button-toggle-mnemonic"
                        >
                          {showMnemonic ? <><EyeOff className="h-3 w-3 mr-1" /> Hide</> : <><Eye className="h-3 w-3 mr-1" /> Show</>}
                        </Button>
                      </div>
                      <FormControl>
                        <div className="relative">
                          {showMnemonic ? (
                            <Textarea 
                              placeholder="word1 word2 word3..." 
                              className="font-mono text-sm resize-none bg-background/50 rounded-sm min-h-[100px]" 
                              {...field} 
                              data-testid="input-account-mnemonic"
                            />
                          ) : (
                            <Textarea 
                              placeholder="•••• •••• •••• •••• •••• •••• •••• •••• •••• •••• •••• ••••" 
                              className="font-mono text-sm resize-none bg-background/50 rounded-sm min-h-[100px] text-transparent"
                              style={{ textShadow: "0 0 8px rgba(255,255,255,0.5)" }}
                              {...field} 
                              data-testid="input-account-mnemonic-hidden"
                            />
                          )}
                        </div>
                      </FormControl>
                      <FormMessage className="text-xs" />
                    </FormItem>
                  )}
                />

                <Button 
                  type="submit" 
                  className="w-full font-mono uppercase tracking-wider rounded-sm text-xs" 
                  disabled={addAccount.isPending}
                  data-testid="button-submit-account"
                >
                  {addAccount.isPending ? "Importing..." : "Import Account"}
                </Button>
              </form>
            </Form>
          </CardContent>
        </Card>
      </div>

      <div className="xl:col-span-2">
        <Card className="bg-card border-card-border rounded-sm h-full">
          <CardHeader>
            <CardTitle className="text-lg font-mono flex items-center gap-2">
              <Wallet className="h-4 w-4 text-primary" /> Managed Accounts
            </CardTitle>
            <CardDescription className="font-mono text-xs">Accounts currently configured for arbitrage.</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="space-y-3">
                {[1, 2, 3].map(i => <div key={i} className="h-12 bg-border/20 rounded-sm animate-pulse" />)}
              </div>
            ) : accounts.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-12 border border-dashed border-border/50 rounded-sm bg-background/30 text-center">
                <Wallet className="h-8 w-8 text-muted-foreground/50 mb-3" />
                <p className="text-sm font-mono text-muted-foreground">No accounts configured</p>
                <p className="text-xs text-muted-foreground/70 mt-1">Add an account to the left to get started</p>
              </div>
            ) : (
              <div className="rounded-sm border border-border/50 overflow-hidden">
                <Table>
                  <TableHeader className="bg-background/50">
                    <TableRow className="border-border/50 hover:bg-transparent">
                      <TableHead className="font-mono text-xs uppercase tracking-wider h-10">Label</TableHead>
                      <TableHead className="font-mono text-xs uppercase tracking-wider h-10">ID</TableHead>
                      <TableHead className="font-mono text-xs uppercase tracking-wider h-10">Added</TableHead>
                      <TableHead className="font-mono text-xs uppercase tracking-wider h-10 text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {accounts.map((account) => (
                      <TableRow key={account.id} className="border-border/50 hover:bg-white/[0.02]">
                        <TableCell className="font-medium font-mono text-sm">{account.label}</TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">{account.id.substring(0, 12)}...</TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {format(new Date(account.createdAt), "MMM d, yyyy")}
                        </TableCell>
                        <TableCell className="text-right">
                          <AlertDialog open={accountToDelete === account.id} onOpenChange={(open) => !open && setAccountToDelete(null)}>
                            <AlertDialogTrigger asChild>
                              <Button 
                                variant="ghost" 
                                size="icon" 
                                className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-sm"
                                onClick={() => setAccountToDelete(account.id)}
                                data-testid={`button-delete-account-${account.id}`}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent className="bg-card border-border sm:max-w-[425px]">
                              <AlertDialogHeader>
                                <AlertDialogTitle className="font-mono">Delete Account?</AlertDialogTitle>
                                <AlertDialogDescription className="text-sm">
                                  This will stop any active bots for this account and remove it from the system. This action cannot be undone.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel className="font-mono text-xs rounded-sm">Cancel</AlertDialogCancel>
                                <AlertDialogAction 
                                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90 font-mono text-xs rounded-sm"
                                  onClick={() => handleDelete(account.id)}
                                  disabled={deleteAccount.isPending}
                                  data-testid="button-confirm-delete"
                                >
                                  {deleteAccount.isPending ? "Deleting..." : "Delete Account"}
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}