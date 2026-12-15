# BETA-B Design System (`DESIGN.md`)

**App Name:** BETA-B  
**Subtitle:** Best Expense Tracking and Budgeting App  
**Target Region:** Canada (`CAD`, HST/GST, TFSA/RRSP/RESP)

## Typography
- **Display & Headings:** `Plus Jakarta Sans`, `Inter`, system-ui, sans-serif
- **Body UI:** `Inter`, system-ui, sans-serif
- **Financial Numerals:** `JetBrains Mono` with `font-variant-numeric: tabular-nums`

## Color Tokens

### Light Mode (Alabaster Slate)
- **Canvas Background:** `#F8FAFC`
- **Elevated Surface:** `#FFFFFF` with `1px solid #E2E8F0`
- **Primary Brand Accent:** `#059669` (Emerald 600)
- **Secondary Wealth Accent:** `#4F46E5` (Indigo 600)
- **Primary Text:** `#0F172A`
- **Muted Text:** `#64748B`

### Dark Mode (Deep Obsidian)
- **Canvas Background:** `#0B0F19`
- **Elevated Surface:** `#111827` with `1px solid #1E293B`
- **Primary Brand Accent:** `#34D399` (Luminous Emerald)
- **Secondary Wealth Accent:** `#38BDF8` (Sky Cyan)
- **Primary Text:** `#F8FAFC`
- **Muted Text:** `#94A3B8`

## Navigation & Layout
- **Top Header:** BETA-B geometric logo mark + wordmark, Household/Member pill switcher (`Whole Household (4/10)` + Alex, Maya, Jiya, Leo), Light/Dark theme toggle, and `Gmail Disconnected` security shield pill.
- **Bottom Navigation (Android / Mobile-First):** 4 tabs — `Overview`, `Scan & Sync`, `1-Yr Forecast`, and `Family` with `env(safe-area-inset-bottom)` padding.
