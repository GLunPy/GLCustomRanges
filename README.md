# Preflop Matrix

A Vercel-ready Next.js app for creating and reviewing custom poker preflop hand matrices. It is a personal study/reference tool only: it has no poker-room integration, no solver, no equity calculator, no screen scraping, and no real-time decision support.

## Features

- Standard 13x13 poker hand matrix with pairs, suited, and offsuit hands.
- Cell actions: `none`, `threeBet`, `flat`, `mixed`, `fold`, and `custom`.
- Mixed-action support with primary/secondary actions and weighted frequencies.
- Fast `Mixed 50/50` workflow for 50% 3Bet / 50% Flat hands.
- Optional hand notes and mixed frequency presets.
- Multiple named charts with descriptions, position context, and tags.
- Duplicate, delete, rename, search, and filter charts.
- Edit Mode for painting and note taking.
- Grind Mode for read-only reference.
- Combo summary with pure and weighted mixed allocations.
- Chart comparison with changed action/frequency highlights.
- Keyboard shortcuts:
  - `E`: toggle edit mode
  - `G`: grind mode
  - `1`: 3Bet paint mode
  - `2`: Flat paint mode
  - `5`: Mixed 50/50 paint mode
  - `0`: Clear paint mode
  - `Esc`: click cycle mode
- JSON import/export, CSV import, and plain-text copy export.
- Demo charts on first load.
- Data persisted in `localStorage`.

## Installation

```bash
npm install
```

On Windows PowerShell, if `npm` is blocked by the local execution policy, use:

```bash
npm.cmd install
```

## Local Development

```bash
npm run dev
```

Or on Windows PowerShell:

```bash
npm.cmd run dev
```

Then open the local URL printed by Next.js, usually `http://localhost:3000`.

## Vercel Deployment

This project uses standard Next.js App Router files and needs no backend or environment variables.

1. Push this folder to a Git repository.
2. Import the project in Vercel.
3. Set the project root to `preflop-matrix` if this repository contains other folders.
4. Keep the default build command: `next build`.
5. Deploy.

## Import and Export

JSON export downloads a file shaped like:

```json
{
  "version": 2,
  "exportedAt": "2026-05-15T00:00:00.000Z",
  "charts": []
}
```

Import accepts either that object shape or a raw array of charts. Imported data is validated before replacing local charts. If the JSON is invalid or missing required chart fields, the app shows a friendly error.

CSV import creates a new chart from a file with either the full mixed-action format:

```csv
hand,action,primaryAction,secondaryAction,frequency,note
A5s,mixed,threeBet,flat,50,Default 50/50 bluff 3bet and flat
KQo,flat,,,100,Flat vs weak opener
77,mixed,threeBet,flat,50,Mix 3bet and call
QQ,threeBet,,,100,Always 3bet
```

Or the simpler backwards-compatible format:

```csv
hand,action,frequency,note
A5s,mixed,50,Good mixed hand
KQo,flat,100,Flat vs weak opener
```

If a CSV row is `mixed` and omits mixed-action columns, the app defaults to `threeBet` / `flat` at `50`, unless another frequency is provided.

The `Copy chart text` button copies the selected chart grouped by action:

```text
Pure 3Bet:
AA, KK, QQ, AKs

Mixed 3Bet/Flat:
A5s 3B 50 / F 50, KTs 3B 75 / F 25
```

## Data Model

```ts
type HandAction = "none" | "threeBet" | "flat" | "mixed" | "fold" | "custom";

type MixedAction = {
  primaryAction: "threeBet" | "flat" | "fold" | "custom";
  secondaryAction: "threeBet" | "flat" | "fold" | "custom";
  primaryFrequency: number;
};

type HandCell = {
  hand: string;
  action: HandAction;
  note?: string;
  frequency?: number;
  mixedAction?: MixedAction;
};

type Chart = {
  id: string;
  name: string;
  description?: string;
  positionContext?: string;
  tags: string[];
  hands: Record<string, HandCell>;
  createdAt: string;
  updatedAt: string;
};
```

For the default 50/50 3Bet/Flat mix:

```json
{
  "hand": "A5s",
  "action": "mixed",
  "mixedAction": {
    "primaryAction": "threeBet",
    "secondaryAction": "flat",
    "primaryFrequency": 50
  }
}
```

The secondary frequency is always calculated as `100 - primaryFrequency`. The app normalizes every chart to a complete 169-hand matrix during load/import, including older localStorage data that used the simpler `frequency` field.
