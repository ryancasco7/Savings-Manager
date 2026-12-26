"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  Wallet, Landmark, Smartphone, ArrowLeftRight, History, HandCoins,
  LayoutDashboard, LogOut, Plus, Minus, TrendingUp, TrendingDown,
  ShieldCheck, Menu, X, RefreshCw, CircleDollarSign, Users, CalendarDays
} from "lucide-react";

type Profile = { id: string; email: string; full_name: string | null; role: "user" | "admin"; is_active: boolean };
type Account = { id: string; name: string; institution: string; account_type: "bank" | "wallet"; balance: number | string; created_at: string };
type Loan = { id: string; direction: "borrowed" | "lent"; counterparty: string; principal: number | string; outstanding: number | string; due_date: string | null; status: string; notes: string | null };
type Tx = { id: string; type: string; amount: number | string; description: string | null; created_at: string; account_id: string; accounts?: { name: string } | null };
type Tab = "overview" | "accounts" | "loans" | "transactions" | "admin";
const money = (n: number | string) => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(Number(n || 0));
const dateLabel = (s: string) => new Date(s).toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" });

export default function Home() {
  const [configured, setConfigured] = useState(true);
  const [session, setSession] = useState<any>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [transactions, setTransactions] = useState<Tx[]>([]);
  const [users, setUsers] = useState<Profile[]>([]);
  const [tab, setTab] = useState<Tab>("overview");
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [showLoan, setShowLoan] = useState(false);
  const [showMoney, setShowMoney] = useState<"add" | "deduct" | null>(null);
  const [selectedAccount, setSelectedAccount] = useState("");
  const [accountForm, setAccountForm] = useState({ name: "", institution: "", account_type: "bank" });
  const [moneyForm, setMoneyForm] = useState({ amount: "", description: "" });
  const [loanForm, setLoanForm] = useState({ direction: "borrowed", counterparty: "", amount: "", due_date: "", notes: "", account_id: "" });

  const loadData = useCallback(async (userId: string) => {
    if (!supabase) return;
    const [p, a, l, t] = await Promise.all([
      supabase.from("profiles").select("id,email,full_name,role,is_active").eq("id", userId).single(),
      supabase.from("accounts").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
      supabase.from("loans").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
      supabase.from("transactions").select("*, accounts(name)").eq("user_id", userId).order("created_at", { ascending: false }).limit(100)
    ]);
    if (p.error) throw p.error;
    if (!p.data.is_active) { await supabase.auth.signOut(); throw new Error("Your account is currently inactive. Contact the administrator."); }
    setProfile(p.data as Profile);
    setAccounts((a.data || []) as Account[]);
    setLoans((l.data || []) as Loan[]);
    setTransactions((t.data || []) as Tx[]);
    if (p.data.role === "admin") {
      const { data } = await supabase.from("profiles").select("id,email,full_name,role,is_active").order("created_at", { ascending: false });
      setUsers((data || []) as Profile[]);
    } else setUsers([]);
  }, []);

  useEffect(() => {
    if (!supabase) { setConfigured(false); return; }
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session?.user?.id) { setProfile(null); setAccounts([]); setLoans([]); setTransactions([]); return; }
    loadData(session.user.id).catch((e) => setError(e.message || "Unable to load your data."));
  }, [session, loadData]);

  const refresh = async () => { if (session?.user?.id) { setError(""); await loadData(session.user.id); } };
  const totalAssets = useMemo(() => accounts.reduce((s, a) => s + Number(a.balance), 0), [accounts]);
  const borrowed = useMemo(() => loans.filter(l => l.direction === "borrowed").reduce((s, l) => s + Number(l.outstanding), 0), [loans]);
  const lent = useMemo(() => loans.filter(l => l.direction === "lent").reduce((s, l) => s + Number(l.outstanding), 0), [loans]);
  const netWorth = totalAssets + lent - borrowed;

  const submitAuth = async (e: FormEvent) => {
    e.preventDefault(); if (!supabase) return;
    setBusy(true); setError(""); setMessage("");
    try {
      if (authMode === "signup") {
        const { error: e1 } = await supabase.auth.signUp({ email, password, options: { data: { full_name: fullName } } });
        if (e1) throw e1;
        setMessage("Registration submitted. Check your email if confirmation is enabled, then sign in.");
        setAuthMode("login");
      } else {
        const { error: e1 } = await supabase.auth.signInWithPassword({ email, password });
        if (e1) throw e1;
      }
    } catch (e: any) { setError(e.message || "Authentication failed."); }
    finally { setBusy(false); }
  };

  const addAccount = async (e: FormEvent) => {
    e.preventDefault(); if (!supabase || !session) return;
    setBusy(true); setError("");
    try {
      const { error: e1 } = await supabase.from("accounts").insert({ user_id: session.user.id, name: accountForm.name, institution: accountForm.institution, account_type: accountForm.account_type, balance: 0 });
      if (e1) throw e1;
      setShowAccount(false); setAccountForm({ name: "", institution: "", account_type: "bank" }); await refresh();
    } catch (e: any) { setError(e.message || "Could not add account."); } finally { setBusy(false); }
  };

  const adjustBalance = async (e: FormEvent) => {
    e.preventDefault(); if (!supabase || !showMoney || !selectedAccount) return;
    setBusy(true); setError("");
    try {
      const { error: e1 } = await supabase.rpc("adjust_account_balance", {
        p_account_id: selectedAccount, p_action: showMoney, p_amount: Number(moneyForm.amount), p_description: moneyForm.description || null
      });
      if (e1) throw e1;
      setShowMoney(null); setMoneyForm({ amount: "", description: "" }); await refresh();
    } catch (e: any) { setError(e.message || "Balance update failed."); } finally { setBusy(false); }
  };

  const addLoan = async (e: FormEvent) => {
    e.preventDefault(); if (!supabase) return;
    setBusy(true); setError("");
    try {
      const { error: e1 } = await supabase.rpc("create_loan_record", {
        p_account_id: loanForm.account_id, p_direction: loanForm.direction, p_counterparty: loanForm.counterparty,
        p_amount: Number(loanForm.amount), p_due_date: loanForm.due_date || null, p_notes: loanForm.notes || null
      });
      if (e1) throw e1;
      setShowLoan(false); setLoanForm({ direction: "borrowed", counterparty: "", amount: "", due_date: "", notes: "", account_id: "" }); await refresh();
    } catch (e: any) { setError(e.message || "Could not save loan."); } finally { setBusy(false); }
  };

  const payLoan = async (loan: Loan) => {
    if (!supabase) return;
    const raw = window.prompt("Enter payment amount in PHP:");
    if (!raw) return;
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount <= 0) { setError("Enter a valid amount."); return; }
    const accountId = window.prompt("Enter the account ID to use for this payment. You can copy it from your account details.");
    if (!accountId) return;
    setBusy(true); setError("");
    try {
      const { error: e1 } = await supabase.rpc("pay_loan_record", { p_loan_id: loan.id, p_account_id: accountId, p_amount: amount });
      if (e1) throw e1;
      await refresh();
    } catch (e: any) { setError(e.message || "Payment failed."); } finally { setBusy(false); }
  };

  const transfer = async () => {
    if (!supabase || accounts.length < 2) return;
    const from = window.prompt("Enter the source account ID:");
    const to = window.prompt("Enter the destination account ID:");
    const amount = Number(window.prompt("Transfer amount in PHP:"));
    if (!from || !to || !Number.isFinite(amount) || amount <= 0) return;
    setBusy(true); setError("");
    try {
      const { error: e1 } = await supabase.rpc("transfer_between_accounts", { p_from_account_id: from, p_to_account_id: to, p_amount: amount, p_description: "Account transfer" });
      if (e1) throw e1;
      await refresh();
    } catch (e: any) { setError(e.message || "Transfer failed."); } finally { setBusy(false); }
  };

  const setUserStatus = async (u: Profile) => {
    if (!supabase || u.id === profile?.id) return;
    const { error: e1 } = await supabase.rpc("admin_set_user_active", { p_user_id: u.id, p_is_active: !u.is_active });
    if (e1) setError(e1.message); else await refresh();
  };

  const signOut = async () => { if (supabase) { await supabase.auth.signOut(); setTab("overview"); } };
  const nav = [
    { id: "overview" as Tab, label: "Overview", icon: LayoutDashboard },
    { id: "accounts" as Tab, label: "Bank & e-wallets", icon: Wallet },
    { id: "loans" as Tab, label: "Loans", icon: HandCoins },
    { id: "transactions" as Tab, label: "Transactions", icon: History },
    ...(profile?.role === "admin" ? [{ id: "admin" as Tab, label: "Administration", icon: ShieldCheck }] : [])
  ];

  if (!configured) return <main className="setup-screen"><div className="setup-card"><div className="brand-mark"><Wallet/></div><h1>Asset Manager</h1><p>Connect your Supabase project to start managing your finances.</p><code>Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in your Vercel environment variables.</code><a href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">Open Supabase dashboard ↗</a></div></main>;

  if (!session) return <main className="auth-screen"><div className="auth-art"><div className="brand"><span className="brand-mark"><Wallet/></span><span>Asset Manager</span></div><div className="hero-copy"><span className="eyebrow">YOUR MONEY, IN ONE PLACE</span><h1>See the bigger picture of your finances.</h1><p>Keep your bank accounts, e-wallets, loans and transactions organized in one secure workspace.</p><div className="hero-points"><span><ShieldCheck size={17}/> Private by design</span><span><CircleDollarSign size={17}/> Philippine peso support</span></div></div><div className="hero-foot">Personal finance, made clearer.</div></div><div className="auth-panel"><form className="auth-card" onSubmit={submitAuth}><span className="eyebrow">{authMode === "login" ? "WELCOME BACK" : "GET STARTED"}</span><h2>{authMode === "login" ? "Sign in to your account" : "Create your account"}</h2><p className="muted">Your financial overview starts here.</p>{authMode === "signup" && <label>Full name<input required value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Your name"/></label>}<label>Email address<input required type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com"/></label><label>Password<input required minLength={8} type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 8 characters"/></label>{error && <div className="alert error">{error}</div>}{message && <div className="alert success">{message}</div>}<button className="primary full" disabled={busy}>{busy ? "Please wait…" : authMode === "login" ? "Sign in" : "Create account"}</button><p className="switch-auth">{authMode === "login" ? "New to Asset Manager?" : "Already have an account?"} <button type="button" className="text-button" onClick={() => {setAuthMode(authMode === "login" ? "signup" : "login");setError("");setMessage("");}}>{authMode === "login" ? "Create an account" : "Sign in"}</button></p><p className="security-note"><ShieldCheck size={15}/> Your records are private to your account.</p></form></div></main>;

  return <main className="app-shell"><aside className={mobileNav ? "sidebar open" : "sidebar"}><div className="sidebar-brand"><span className="brand-mark"><Wallet/></span><span>Asset Manager<small>PERSONAL FINANCE</small></span><button className="mobile-close" onClick={() => setMobileNav(false)}><X/></button></div><div className="workspace-label">WORKSPACE</div><nav>{nav.map(n => <button key={n.id} className={tab === n.id ? "nav-item active" : "nav-item"} onClick={() => {setTab(n.id);setMobileNav(false);}}><n.icon size={18}/>{n.label}</button>)}</nav><div className="sidebar-bottom"><div className="user-chip"><div className="avatar">{(profile?.full_name || profile?.email || "U").slice(0,1).toUpperCase()}</div><div className="user-info"><strong>{profile?.full_name || "My account"}</strong><small>{profile?.email}</small></div></div><button className="nav-item logout" onClick={signOut}><LogOut size={18}/> Sign out</button></div></aside><section className="main-area"><header className="topbar"><button className="mobile-menu" onClick={() => setMobileNav(true)}><Menu/></button><div><span className="eyebrow">PERSONAL FINANCE</span><h1>{tab === "overview" ? "Overview" : tab === "accounts" ? "Bank & e-wallets" : tab === "loans" ? "Loans" : tab === "transactions" ? "Transactions" : "Administration"}</h1></div><button className="icon-button" onClick={refresh} title="Refresh"><RefreshCw size={18}/></button></header>{error && <div className="alert error page-alert">{error}<button onClick={() => setError("")}>Dismiss</button></div>}
  {tab === "overview" && <><div className="welcome-row"><div><h2>Good to see you, {profile?.full_name?.split(" ")[0] || "there"}.</h2><p className="muted">Here is your financial snapshot.</p></div><button className="primary" onClick={() => setShowAccount(true)}><Plus size={17}/> Add account</button></div><div className="stat-grid"><article className="stat-card dark"><div className="stat-top"><span>Estimated net worth</span><CircleDollarSign/></div><strong>{money(netWorth)}</strong><small>Assets + money lent − money borrowed</small></article><article className="stat-card"><div className="stat-top"><span>Total assets</span><Wallet/></div><strong>{money(totalAssets)}</strong><small>{accounts.length} accounts</small></article><article className="stat-card"><div className="stat-top"><span>Money borrowed</span><TrendingDown/></div><strong>{money(borrowed)}</strong><small>Outstanding balance</small></article><article className="stat-card"><div className="stat-top"><span>Money lent</span><TrendingUp/></div><strong>{money(lent)}</strong><small>Outstanding receivables</small></article></div><div className="content-grid"><section className="panel"><div className="panel-heading"><div><h3>Your accounts</h3><p className="muted">Balances across your banks and wallets</p></div><button className="text-button" onClick={() => setTab("accounts")}>View all</button></div>{accounts.length ? accounts.slice(0,5).map(a => <div className="account-row" key={a.id}><div className="account-icon">{a.account_type === "bank" ? <Landmark/> : <Smartphone/>}</div><div className="row-main"><strong>{a.name}</strong><small>{a.institution} · {a.account_type === "bank" ? "Bank" : "E-wallet"}</small></div><strong>{money(a.balance)}</strong></div>) : <div className="empty"><Wallet/><strong>No accounts yet</strong><span>Add your first bank or e-wallet to get started.</span></div>}</section><section className="panel"><div className="panel-heading"><div><h3>Recent activity</h3><p className="muted">Your latest money movements</p></div><button className="text-button" onClick={() => setTab("transactions")}>View all</button></div>{transactions.length ? transactions.slice(0,6).map(t => <div className="activity-row" key={t.id}><div className="activity-icon">{t.type.includes("deduct") || t.type.includes("out") ? <Minus/> : <Plus/>}</div><div className="row-main"><strong>{t.description || t.type.replaceAll("_"," ")}</strong><small>{dateLabel(t.created_at)}</small></div><strong className={t.type.includes("deduct") || t.type.includes("out") ? "negative" : "positive"}>{t.type.includes("deduct") || t.type.includes("out") ? "−" : "+"}{money(t.amount)}</strong></div>) : <div className="empty"><History/><strong>No transactions yet</strong><span>Your account activity will appear here.</span></div>}</section></div></>}
  {tab === "accounts" && <><div className="page-actions"><p className="muted">Manage your bank accounts and e-wallet balances.</p><button className="primary" onClick={() => setShowAccount(true)}><Plus size={17}/> Add account</button></div><div className="account-grid">{accounts.map(a => <article className="account-card" key={a.id}><div className="account-card-top"><div className="account-icon">{a.account_type === "bank" ? <Landmark/> : <Smartphone/>}</div><span className="pill">{a.account_type === "bank" ? "BANK" : "E-WALLET"}</span></div><h3>{a.name}</h3><p className="muted">{a.institution}</p><strong className="account-balance">{money(a.balance)}</strong><div className="account-actions"><button className="secondary" onClick={() => {setSelectedAccount(a.id);setShowMoney("add");}}><Plus size={15}/> Add</button><button className="secondary" onClick={() => {setSelectedAccount(a.id);setShowMoney("deduct");}}><Minus size={15}/> Deduct</button><button className="secondary" onClick={() => {navigator.clipboard?.writeText(a.id);setMessage("Account ID copied.");}} title="Copy account ID">ID</button></div></article>)}</div>{!accounts.length && <div className="panel empty"><Wallet/><strong>No accounts added</strong><span>Add your bank accounts and e-wallets to see your total assets.</span></div>}<div className="transfer-strip"><div><ArrowLeftRight/><div><strong>Move money between accounts</strong><small>Transfers update both balances and create linked records.</small></div></div><button className="secondary" onClick={transfer} disabled={accounts.length < 2}>Transfer funds</button></div></>}
  {tab === "loans" && <><div className="page-actions"><p className="muted">Track money you borrow and money you lend.</p><button className="primary" onClick={() => setShowLoan(true)}><Plus size={17}/> Record loan</button></div><div className="stat-grid two"><article className="stat-card"><span>Borrowed outstanding</span><strong>{money(borrowed)}</strong></article><article className="stat-card"><span>Money owed to you</span><strong>{money(lent)}</strong></article></div><div className="panel table-panel"><div className="panel-heading"><div><h3>Loan records</h3><p className="muted">Outstanding balances and repayment status</p></div></div>{loans.length ? <div className="table-wrap"><table><thead><tr><th>Type</th><th>Person / institution</th><th>Principal</th><th>Outstanding</th><th>Due date</th><th>Status</th><th></th></tr></thead><tbody>{loans.map(l => <tr key={l.id}><td><span className={l.direction === "borrowed" ? "pill amber" : "pill green"}>{l.direction}</span></td><td>{l.counterparty}</td><td>{money(l.principal)}</td><td><strong>{money(l.outstanding)}</strong></td><td>{l.due_date ? dateLabel(l.due_date) : "—"}</td><td>{l.status}</td><td>{l.status === "active" && <button className="text-button" onClick={() => payLoan(l)}>Record payment</button>}</td></tr>)}</tbody></table></div> : <div className="empty"><HandCoins/><strong>No loan records</strong><span>Record money borrowed or lent to someone.</span></div>}</div></>}
  {tab === "transactions" && <section className="panel table-panel"><div className="panel-heading"><div><h3>Transaction history</h3><p className="muted">Your latest 100 recorded movements</p></div></div>{transactions.length ? <div className="table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Account</th><th>Description</th><th>Amount</th></tr></thead><tbody>{transactions.map(t => <tr key={t.id}><td>{dateLabel(t.created_at)}</td><td>{t.type.replaceAll("_"," ")}</td><td>{t.accounts?.name || "—"}</td><td>{t.description || "—"}</td><td className={t.type.includes("deduct") || t.type.includes("out") ? "negative" : "positive"}>{t.type.includes("deduct") || t.type.includes("out") ? "−" : "+"}{money(t.amount)}</td></tr>)}</tbody></table></div> : <div className="empty"><History/><strong>No transactions yet</strong><span>Balance changes and transfers will be listed here.</span></div>}</section>}
  {tab === "admin" && profile?.role === "admin" && <><div className="stat-grid"><article className="stat-card"><div className="stat-top"><span>Registered users</span><Users/></div><strong>{users.length}</strong><small>All application users</small></article><article className="stat-card"><div className="stat-top"><span>Active users</span><ShieldCheck/></div><strong>{users.filter(u => u.is_active).length}</strong><small>Accounts currently enabled</small></article></div><section className="panel table-panel"><div className="panel-heading"><div><h3>User management</h3><p className="muted">Manage access to Asset Manager. Financial records remain private.</p></div></div><div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Action</th></tr></thead><tbody>{users.map(u => <tr key={u.id}><td>{u.full_name || "—"}</td><td>{u.email}</td><td>{u.role}</td><td><span className={u.is_active ? "pill green" : "pill amber"}>{u.is_active ? "Active" : "Suspended"}</span></td><td>{u.id !== profile.id && <button className="text-button" onClick={() => setUserStatus(u)}>{u.is_active ? "Suspend" : "Activate"}</button>}</td></tr>)}</tbody></table></div></section></>}
  </section>
  {showAccount && <div className="modal-backdrop" onClick={() => setShowAccount(false)}><form className="modal" onSubmit={addAccount} onClick={e => e.stopPropagation()}><div className="modal-head"><h2>Add account</h2><button type="button" className="icon-button" onClick={() => setShowAccount(false)}><X/></button></div><label>Account name<input required value={accountForm.name} onChange={e => setAccountForm({...accountForm,name:e.target.value})} placeholder="e.g. Personal Savings"/></label><label>Bank or e-wallet name<input required value={accountForm.institution} onChange={e => setAccountForm({...accountForm,institution:e.target.value})} placeholder="e.g. BDO, BPI, GCash, Maya"/></label><label>Account type<select value={accountForm.account_type} onChange={e => setAccountForm({...accountForm,account_type:e.target.value})}><option value="bank">Bank</option><option value="wallet">E-wallet</option></select></label><p className="hint">New accounts start at ₱0. Add your current balance after creating the account.</p><button className="primary full" disabled={busy}>{busy ? "Saving…" : "Create account"}</button></form></div>}
  {showMoney && <div className="modal-backdrop" onClick={() => setShowMoney(null)}><form className="modal" onSubmit={adjustBalance} onClick={e => e.stopPropagation()}><div className="modal-head"><h2>{showMoney === "add" ? "Add money" : "Deduct money"}</h2><button type="button" className="icon-button" onClick={() => setShowMoney(null)}><X/></button></div><label>Amount (PHP)<input required type="number" min="0.01" step="0.01" value={moneyForm.amount} onChange={e => setMoneyForm({...moneyForm,amount:e.target.value})} placeholder="0.00"/></label><label>Note<input value={moneyForm.description} onChange={e => setMoneyForm({...moneyForm,description:e.target.value})} placeholder="e.g. Cash deposit"/></label><button className="primary full" disabled={busy}>{busy ? "Saving…" : "Confirm balance change"}</button></form></div>}
  {showLoan && <div className="modal-backdrop" onClick={() => setShowLoan(false)}><form className="modal" onSubmit={addLoan} onClick={e => e.stopPropagation()}><div className="modal-head"><h2>Record a loan</h2><button type="button" className="icon-button" onClick={() => setShowLoan(false)}><X/></button></div><label>Loan type<select value={loanForm.direction} onChange={e => setLoanForm({...loanForm,direction:e.target.value})}><option value="borrowed">I borrowed money</option><option value="lent">I lent money</option></select></label><label>Person or institution<input required value={loanForm.counterparty} onChange={e => setLoanForm({...loanForm,counterparty:e.target.value})} placeholder="Name"/></label><label>Amount (PHP)<input required type="number" min="0.01" step="0.01" value={loanForm.amount} onChange={e => setLoanForm({...loanForm,amount:e.target.value})} placeholder="0.00"/></label><label>Cash account<select required value={loanForm.account_id} onChange={e => setLoanForm({...loanForm,account_id:e.target.value})}><option value="">Choose account</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name} ({money(a.balance)})</option>)}</select></label><label>Due date (optional)<input type="date" value={loanForm.due_date} onChange={e => setLoanForm({...loanForm,due_date:e.target.value})}/></label><label>Notes (optional)<textarea rows={2} value={loanForm.notes} onChange={e => setLoanForm({...loanForm,notes:e.target.value})}/></label><p className="hint">Borrowed money is added to the selected account. Lent money is deducted from it.</p><button className="primary full" disabled={busy}>{busy ? "Saving…" : "Save loan"}</button></form></div>}
  </main>;
}