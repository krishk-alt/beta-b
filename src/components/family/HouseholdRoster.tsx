import { Check, Cloud, CloudOff, Cpu, Database, HardDrive, Lock, Pencil, Plus, Receipt, RefreshCw, ShieldCheck, Tags, Trash2, UserPlus, Users, X } from 'lucide-react';
import { useState } from 'react';
import { ASSIGNABLE_CATEGORIES } from '../../lib/categories';
import type { BackupStatus, LlmMode, LlmStatus } from '../../lib/desktopBridge';
import { formatCAD } from '../../lib/format';
import type { CategoryType, FixedCost, HouseholdMember, HouseholdSettings, MemberRole, MerchantRule } from '../../types';

interface HouseholdRosterProps {
  household: HouseholdSettings;
  members: HouseholdMember[];
  onUpdateHouseholdName?: (name: string) => void;
  onAddMember: (name: string, role: MemberRole, monthlyIncome?: number) => void;
  onUpdateMember?: (id: string, updates: { displayName?: string; role?: MemberRole; monthlyIncome?: number }) => void;
  onRemoveMember: (id: string) => void;
  onToggleAutoPurge: () => void;
  backupStatus?: BackupStatus | null;
  onBackupNow?: () => void;
  onConnectDrive?: (clientId: string, clientSecret?: string) => Promise<void>;
  onDisconnectDrive?: () => void;
  adminUsername?: string | null;
  onChangePassword?: (currentPassword: string, newPassword: string) => Promise<void>;
  llmStatus?: LlmStatus | null;
  onRefreshLlm?: () => void;
  onUpdateLlmConfig?: (cfg: { mode?: LlmMode; model?: string }) => void;
  merchantRules?: MerchantRule[];
  uniqueMerchants?: string[];
  onUpsertMerchantRule?: (pattern: string, category: CategoryType) => void;
  onRemoveMerchantRule?: (ruleId: string) => void;
  fixedCosts?: FixedCost[];
  onAddFixedCost?: (input: { name: string; category: CategoryType; monthlyAmount: number }) => void;
  onUpdateFixedCost?: (
    id: string,
    updates: { name?: string; category?: CategoryType; monthlyAmount?: number }
  ) => void;
  onRemoveFixedCost?: (id: string) => void;
}

const AVATAR_PALETTE = ['#059669', '#4F46E5', '#0EA5E9', '#F59E0B', '#EC4899', '#8B5CF6'];

export function HouseholdRoster({
  household,
  members,
  onUpdateHouseholdName,
  onAddMember,
  onUpdateMember,
  onRemoveMember,
  onToggleAutoPurge,
  backupStatus,
  onBackupNow,
  onConnectDrive,
  onDisconnectDrive,
  adminUsername,
  onChangePassword,
  llmStatus,
  onRefreshLlm,
  onUpdateLlmConfig,
  merchantRules = [],
  uniqueMerchants = [],
  onUpsertMerchantRule,
  onRemoveMerchantRule,
  fixedCosts = [],
  onAddFixedCost,
  onUpdateFixedCost,
  onRemoveFixedCost,
}: HouseholdRosterProps) {
  const [rulePattern, setRulePattern] = useState('');
  const [ruleCategory, setRuleCategory] = useState<CategoryType>('Groceries');
  const [fcName, setFcName] = useState('');
  const [fcCategory, setFcCategory] = useState<CategoryType>('Utilities');
  const [fcAmount, setFcAmount] = useState('');
  const [editingFcId, setEditingFcId] = useState<string | null>(null);
  const [editFcName, setEditFcName] = useState('');
  const [editFcCategory, setEditFcCategory] = useState<CategoryType>('Utilities');
  const [editFcAmount, setEditFcAmount] = useState('');
  const [hhNameDraft, setHhNameDraft] = useState(household.name);
  const [hhSaved, setHhSaved] = useState(false);

  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<MemberRole>('adult');
  const [newIncome, setNewIncome] = useState('');

  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editMemName, setEditMemName] = useState('');
  const [editMemRole, setEditMemRole] = useState<MemberRole>('adult');
  const [editMemIncome, setEditMemIncome] = useState('');
  const [driveClientId, setDriveClientId] = useState('');
  const [driveClientSecret, setDriveClientSecret] = useState('');
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const atLimit = members.length >= 10;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || atLimit) return;
    onAddMember(newName.trim(), newRole, Number(newIncome) || 0);
    setNewName('');
    setNewIncome('');
  }

  async function handleConnectDrive(e: React.FormEvent) {
    e.preventDefault();
    if (!onConnectDrive || !driveClientId.trim()) return;
    setDriveBusy(true);
    setDriveError(null);
    try {
      await onConnectDrive(driveClientId.trim(), driveClientSecret.trim() || undefined);
      setDriveClientId('');
      setDriveClientSecret('');
    } catch (err) {
      setDriveError(String(err));
    } finally {
      setDriveBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* General Settings & Household Name */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-slate-50">
              Settings & Household Management
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Update household details, add/edit/remove members, manage merchant rules, AI engine, and security.
            </p>
          </div>
        </div>

        {onUpdateHouseholdName && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!hhNameDraft.trim()) return;
              onUpdateHouseholdName(hhNameDraft.trim());
              setHhSaved(true);
              setTimeout(() => setHhSaved(false), 2000);
            }}
            className="mt-4 flex flex-wrap items-center gap-2"
          >
            <input
              type="text"
              value={hhNameDraft}
              onChange={(e) => setHhNameDraft(e.target.value)}
              placeholder="Household Name"
              className="min-w-48 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {hhSaved ? 'Saved!' : 'Save Household Name'}
            </button>
          </form>
        )}
      </section>

      {/* 10-Member Household Roster */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                {household.name} — Household Roster ({members.length}/10)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Supports up to 10 household members.
              </p>
            </div>
          </div>

          <span className="font-mono-num rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            {10 - members.length} slots left
          </span>
        </div>

        {/* Member List */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {members.map((m, idx) => {
            const isEditing = editingMemberId === m.id;
            if (isEditing && onUpdateMember) {
              return (
                <form
                  key={m.id}
                  onSubmit={(e) => {
                    e.preventDefault();
                    onUpdateMember(m.id, {
                      displayName: editMemName.trim(),
                      role: editMemRole,
                      monthlyIncome: Number(editMemIncome) || 0,
                    });
                    setEditingMemberId(null);
                  }}
                  className="space-y-2 rounded-xl border border-emerald-300 bg-emerald-50/40 p-3 dark:border-emerald-500/40 dark:bg-emerald-500/10"
                >
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={editMemName}
                      onChange={(e) => setEditMemName(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                    {m.role !== 'admin' && (
                      <select
                        value={editMemRole}
                        onChange={(e) => setEditMemRole(e.target.value as MemberRole)}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                      >
                        <option value="adult">Adult</option>
                        <option value="dependent">Dependent</option>
                      </select>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="number"
                      value={editMemIncome}
                      onChange={(e) => setEditMemIncome(e.target.value)}
                      placeholder="Monthly income (CAD)"
                      className="w-36 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                    <div className="flex gap-1">
                      <button
                        type="submit"
                        className="rounded-lg bg-emerald-600 p-1.5 text-white"
                        title="Save member"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingMemberId(null)}
                        className="rounded-lg bg-slate-200 p-1.5 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                        title="Cancel"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </form>
              );
            }

            return (
              <div
                key={m.id}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/60"
              >
                <div className="flex items-center gap-3">
                  <span
                    className="flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold text-white"
                    style={{ backgroundColor: m.avatarColor || AVATAR_PALETTE[idx % AVATAR_PALETTE.length] }}
                  >
                    {m.initials}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                      {m.displayName}
                    </p>
                    <p className="text-[11px] capitalize text-slate-500 dark:text-slate-400">
                      {m.role} • {m.monthlyIncome > 0 ? `${formatCAD(m.monthlyIncome)}/mo` : 'No income set'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  {onUpdateMember && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMemberId(m.id);
                        setEditMemName(m.displayName);
                        setEditMemRole(m.role);
                        setEditMemIncome(String(m.monthlyIncome || 0));
                      }}
                      aria-label={`Edit ${m.displayName}`}
                      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {m.role !== 'admin' && (
                    <button
                      type="button"
                      onClick={() => onRemoveMember(m.id)}
                      aria-label={`Remove ${m.displayName}`}
                      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Add Member Form */}
        <form onSubmit={handleSubmit} className="mt-4 flex flex-wrap gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={atLimit ? 'Household limit (10/10) reached' : 'Add family member name...'}
            disabled={atLimit}
            className="min-w-44 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as MemberRole)}
            disabled={atLimit}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="adult">Adult</option>
            <option value="dependent">Dependent (RESP)</option>
          </select>
          <input
            type="number"
            value={newIncome}
            onChange={(e) => setNewIncome(e.target.value)}
            placeholder="Monthly income (CAD)"
            disabled={atLimit}
            className="w-36 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={atLimit || !newName.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-400 dark:text-slate-950"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Add Member
          </button>
        </form>
      </section>

      {/* Fixed Monthly Costs (Phone, Internet, Mortgage, Loan Repayments) */}
      {onAddFixedCost && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Receipt className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                  Fixed Monthly Costs ({fixedCosts.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Add recurring monthly obligations (e.g., Phone, Internet, Mortgage, Loan Repayments) and their expense category.
                </p>
              </div>
            </div>
            <span className="font-mono-num rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              {formatCAD(fixedCosts.reduce((s, f) => s + f.monthlyAmount, 0))}/mo
            </span>
          </div>

          {fixedCosts.length > 0 && (
            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {fixedCosts.map((fc) => {
                if (editingFcId === fc.id && onUpdateFixedCost) {
                  return (
                    <form
                      key={fc.id}
                      onSubmit={(e) => {
                        e.preventDefault();
                        onUpdateFixedCost(fc.id, {
                          name: editFcName.trim(),
                          category: editFcCategory,
                          monthlyAmount: Number(editFcAmount) || 0,
                        });
                        setEditingFcId(null);
                      }}
                      className="space-y-2 rounded-xl border border-emerald-300 bg-emerald-50/40 p-3 dark:border-emerald-500/40 dark:bg-emerald-500/10"
                    >
                      <input
                        type="text"
                        required
                        value={editFcName}
                        onChange={(e) => setEditFcName(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                      <div className="flex items-center gap-2">
                        <select
                          value={editFcCategory}
                          onChange={(e) => setEditFcCategory(e.target.value as CategoryType)}
                          className="flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                        >
                          {ASSIGNABLE_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={editFcAmount}
                          onChange={(e) => setEditFcAmount(e.target.value)}
                          className="w-24 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                        />
                        <button type="submit" className="rounded-lg bg-emerald-600 p-1.5 text-white">
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingFcId(null)}
                          className="rounded-lg bg-slate-200 p-1.5 text-slate-700 dark:bg-slate-700"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </form>
                  );
                }

                return (
                  <div
                    key={fc.id}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/60"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                        {fc.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold dark:bg-slate-800">
                          {fc.category}
                        </span>{' '}
                        • <span className="font-mono-num font-bold">{formatCAD(fc.monthlyAmount)}/mo</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      {onUpdateFixedCost && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFcId(fc.id);
                            setEditFcName(fc.name);
                            setEditFcCategory(fc.category);
                            setEditFcAmount(String(fc.monthlyAmount));
                          }}
                          aria-label={`Edit ${fc.name}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {onRemoveFixedCost && (
                        <button
                          type="button"
                          onClick={() => onRemoveFixedCost(fc.id)}
                          aria-label={`Remove ${fc.name}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!fcName.trim()) return;
              onAddFixedCost({
                name: fcName.trim(),
                category: fcCategory,
                monthlyAmount: Number(fcAmount) || 0,
              });
              setFcName('');
              setFcAmount('');
            }}
            className="mt-4 flex flex-wrap gap-2"
          >
            <input
              type="text"
              required
              value={fcName}
              onChange={(e) => setFcName(e.target.value)}
              placeholder="Fixed cost (e.g. Phone, Internet, Mortgage, Loan)"
              className="min-w-48 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <select
              value={fcCategory}
              onChange={(e) => setFcCategory(e.target.value as CategoryType)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {ASSIGNABLE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <input
              type="number"
              step="0.01"
              min="0"
              required
              value={fcAmount}
              onChange={(e) => setFcAmount(e.target.value)}
              placeholder="Monthly $ (CAD)"
              className="w-32 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={!fcName.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50 dark:bg-emerald-400 dark:text-slate-950"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Fixed Cost
            </button>
          </form>
        </section>
      )}

      {/* Merchant Category Rules (Auto-Learning) */}
      {onUpsertMerchantRule && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
          <div className="flex items-center gap-2.5">
            <Tags className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                Merchant Category Rules ({merchantRules.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Map any merchant or transaction keyword to a category. Applies immediately to all matching transactions and future uploads.
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!rulePattern.trim()) return;
              onUpsertMerchantRule(rulePattern.trim(), ruleCategory);
              setRulePattern('');
            }}
            className="mt-4 flex flex-wrap gap-2"
          >
            <input
              type="text"
              list="beta-b-unique-merchants"
              value={rulePattern}
              onChange={(e) => setRulePattern(e.target.value)}
              placeholder="Merchant or keyword (e.g. COSTCO, ACME)..."
              className="min-w-48 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <datalist id="beta-b-unique-merchants">
              {uniqueMerchants.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            <select
              value={ruleCategory}
              onChange={(e) => setRuleCategory(e.target.value as CategoryType)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {ASSIGNABLE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={!rulePattern.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50 dark:bg-emerald-400 dark:text-slate-950"
            >
              <Plus className="h-3.5 w-3.5" />
              Save & Apply to All
            </button>
          </form>

          {merchantRules.length > 0 && (
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {merchantRules.map((rule) => (
                <div
                  key={rule.id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/60"
                >
                  <div>
                    <span className="font-mono-num font-bold text-slate-900 dark:text-slate-50">
                      {rule.merchantPattern}
                    </span>
                    <span className="mx-1.5 text-slate-400">→</span>
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                      {rule.category}
                    </span>
                  </div>
                  {onRemoveMerchantRule && (
                    <button
                      type="button"
                      onClick={() => onRemoveMerchantRule(rule.id)}
                      aria-label={`Delete rule ${rule.merchantPattern}`}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Local SQLite & 24-Hour Google Drive Auto-Backup (Desktop App) */}
      {backupStatus && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-sky-500/15 dark:text-sky-400">
                <Database className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                  Local Mac Database & 24h Google Drive Auto-Backup
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Checks every 24h via SHA-256 hash — uploads to Google Drive only when changes are detected.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  backupStatus.connected
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {backupStatus.connected ? <Cloud className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />}
                {backupStatus.connected ? 'Drive Connected' : 'Local Snapshots Only'}
              </span>

              {onBackupNow && (
                <button
                  type="button"
                  onClick={onBackupNow}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 dark:bg-sky-400 dark:text-slate-950"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Backup Now
                </button>
              )}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-900/60">
              <p className="font-semibold text-slate-700 dark:text-slate-300">SQLite Database Path</p>
              <p className="font-mono-num mt-1 break-all text-[11px] text-slate-500 dark:text-slate-400">
                {backupStatus.dbPath}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-900/60">
              <p className="font-semibold text-slate-700 dark:text-slate-300">Change Detection (SHA-256)</p>
              <p className="font-mono-num mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Current: {backupStatus.currentHash.slice(0, 12)}… •{' '}
                {backupStatus.hasUnsyncedChanges ? 'Changes pending backup' : 'In sync'}
              </p>
            </div>
          </div>

          <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
            {backupStatus.lastStatusMessage}
          </p>

          {!backupStatus.connected && onConnectDrive && (
            <form onSubmit={handleConnectDrive} className="mt-4 space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Connect Google Drive for 24h Cloud Backups (`drive.file` scope)
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={driveClientId}
                  onChange={(e) => setDriveClientId(e.target.value)}
                  placeholder="Google OAuth Desktop Client ID..."
                  className="min-w-56 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <input
                  type="password"
                  value={driveClientSecret}
                  onChange={(e) => setDriveClientSecret(e.target.value)}
                  placeholder="Client Secret (if required)"
                  className="w-48 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={driveBusy || !driveClientId.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50 dark:bg-emerald-400 dark:text-slate-950"
                >
                  <Cloud className="h-3.5 w-3.5" />
                  {driveBusy ? 'Authorizing...' : 'Connect Google Drive'}
                </button>
              </div>
              {driveError && (
                <p className="text-xs text-rose-600 dark:text-rose-400">{driveError}</p>
              )}
            </form>
          )}

          {backupStatus.connected && onDisconnectDrive && (
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={onDisconnectDrive}
                className="text-xs font-medium text-slate-500 underline hover:text-rose-600 dark:text-slate-400"
              >
                Disconnect Google Drive
              </button>
            </div>
          )}
        </section>
      )}

      {/* Encrypted Storage Vault & Retention Controls */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
        <div className="flex items-center gap-2.5">
          <HardDrive className="h-5 w-5 text-indigo-600 dark:text-sky-400" />
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
            Zero-Cost Encrypted Storage Vault
          </h3>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
              <Lock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              AES-256-GCM Envelope
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Per-household Data Encryption Key before writing to private vault storage.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              60-Second Signed URLs
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Zero public bucket access. Viewing originals issues ephemeral 60s URLs after RLS check.
            </p>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="pr-2">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Auto-Purge Raw PDFs
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Delete raw statements right after AI JSON extraction
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={household.autoPurgeRawStatements}
              onClick={onToggleAutoPurge}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full transition ${
                household.autoPurgeRawStatements
                  ? 'bg-emerald-600 dark:bg-emerald-400'
                  : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition mt-0.5 ${
                  household.autoPurgeRawStatements ? 'translate-x-5.5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>
        </div>
      </section>

      {/* Admin Security & Password Rotation */}
      {onChangePassword && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
          <div className="flex items-center gap-2.5">
            <Lock className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                Admin Security ({adminUsername ?? 'admin'})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Changing the master password re-encrypts beta-b.db.enc and all vault/*.enc files with a new AES-256-GCM key.
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPwMsg(null);
              void onChangePassword(curPw, newPw)
                .then(() => {
                  setCurPw('');
                  setNewPw('');
                  setPwMsg('Master password updated and vault re-encrypted.');
                })
                .catch((err) => setPwMsg(err instanceof Error ? err.message : String(err)));
            }}
            className="mt-4 flex flex-wrap gap-2"
          >
            <input
              type="password"
              required
              minLength={8}
              value={curPw}
              onChange={(e) => setCurPw(e.target.value)}
              placeholder="Current password"
              className="min-w-44 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <input
              type="password"
              required
              minLength={8}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="New password (min 8 chars)"
              className="min-w-44 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 dark:bg-emerald-400 dark:text-slate-950"
            >
              Update Password
            </button>
          </form>
          {pwMsg && (
            <p className="mt-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">{pwMsg}</p>
          )}
        </section>
      )}

      {/* Local AI Engine (Ollama on Mac) */}
      {llmStatus && onUpdateLlmConfig && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#111827]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                <Cpu className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                  Local AI Engine (Ollama on Mac)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Parse statements and generate CAD budgets 100% locally on your Mac ({llmStatus.endpoint}).
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  llmStatus.available
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                    : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                }`}
              >
                {llmStatus.available ? `Connected (${llmStatus.installedModels.length} models)` : 'Ollama Offline'}
              </span>
              {onRefreshLlm && (
                <button
                  type="button"
                  onClick={onRefreshLlm}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  title="Refresh Ollama models"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                AI Inference Mode
              </label>
              <div className="mt-1.5 flex gap-2">
                <button
                  type="button"
                  onClick={() => onUpdateLlmConfig({ mode: 'local' })}
                  className={`flex-1 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                    llmStatus.mode === 'local'
                      ? 'bg-emerald-600 text-white dark:bg-emerald-400 dark:text-slate-950'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  Local Ollama (Private)
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateLlmConfig({ mode: 'cloud' })}
                  className={`flex-1 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                    llmStatus.mode === 'cloud'
                      ? 'bg-indigo-600 text-white dark:bg-sky-400 dark:text-slate-950'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  Cloud Gemini
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Active Local Model
              </label>
              <select
                value={llmStatus.model}
                onChange={(e) => onUpdateLlmConfig({ model: e.target.value })}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {llmStatus.installedModels.length > 0 ? (
                  llmStatus.installedModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))
                ) : (
                  <option value={llmStatus.model}>{llmStatus.model}</option>
                )}
              </select>
            </div>
          </div>

          {llmStatus.error && (
            <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">{llmStatus.error}</p>
          )}
        </section>
      )}
    </div>
  );
}
