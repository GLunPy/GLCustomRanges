"use client";

import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

type HandAction = "none" | "threeBet" | "flat" | "fold" | "custom" | "mixed";
type MixedPureAction = "threeBet" | "flat" | "fold" | "custom";

type MixedAction = {
  primaryAction: MixedPureAction;
  secondaryAction: MixedPureAction;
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

type Mode = "edit" | "grind";
type PaintMode = "threeBet" | "flat" | "mixed50" | "fold" | "custom" | "none" | null;
type FilterMode = HandAction | "all" | "mixed50";

const STORAGE_KEY = "preflop-matrix.charts.v2";
const LEGACY_STORAGE_KEY = "preflop-matrix.charts.v1";
const RANKS = ["A", "K", "Q", "J", "T", "9", "8", "7", "6", "5", "4", "3", "2"];
const PURE_ACTIONS: MixedPureAction[] = ["threeBet", "flat", "fold", "custom"];
const CYCLE_ORDER: HandAction[] = ["none", "threeBet", "flat", "mixed", "fold"];
const FILTERS: FilterMode[] = ["all", "threeBet", "flat", "mixed", "mixed50", "fold", "custom", "none"];
const PRESETS = [25, 33, 50, 67, 75];

const ACTION_META: Record<HandAction, { label: string; short: string; className: string }> = {
  none: { label: "None", short: "-", className: "cell-none" },
  threeBet: { label: "3Bet", short: "3B", className: "cell-threeBet" },
  flat: { label: "Flat", short: "F", className: "cell-flat" },
  mixed: { label: "Mixed", short: "MIX", className: "cell-mixed" },
  fold: { label: "Fold", short: "FO", className: "cell-fold" },
  custom: { label: "Custom", short: "CU", className: "cell-custom" },
};

const SHORT_ACTION: Record<MixedPureAction, string> = {
  threeBet: "3B",
  flat: "F",
  fold: "FO",
  custom: "CU",
};

function handAt(row: number, col: number) {
  const rowRank = RANKS[row];
  const colRank = RANKS[col];

  if (row === col) return `${rowRank}${colRank}`;
  if (row < col) return `${rowRank}${colRank}s`;
  return `${colRank}${rowRank}o`;
}

function makeId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `chart-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function nowIso() {
  return new Date().toISOString();
}

function clampFrequency(value: unknown, fallback = 50) {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(0, Math.min(100, Math.round(numeric)));
}

function defaultMixedAction(frequency = 50): MixedAction {
  return {
    primaryAction: "threeBet",
    secondaryAction: "flat",
    primaryFrequency: clampFrequency(frequency),
  };
}

function isPureMixedAction(value: unknown): value is MixedPureAction {
  return typeof value === "string" && PURE_ACTIONS.includes(value as MixedPureAction);
}

function normalizeMixedAction(cell: Partial<HandCell>): MixedAction {
  const raw = cell.mixedAction;

  if (raw && typeof raw === "object") {
    return {
      primaryAction: isPureMixedAction(raw.primaryAction) ? raw.primaryAction : "threeBet",
      secondaryAction: isPureMixedAction(raw.secondaryAction) ? raw.secondaryAction : "flat",
      primaryFrequency: clampFrequency(raw.primaryFrequency ?? cell.frequency ?? 50),
    };
  }

  return defaultMixedAction(cell.frequency ?? 50);
}

function normalizeCell(hand: string, raw?: Partial<HandCell>): HandCell {
  const action = raw?.action && Object.keys(ACTION_META).includes(raw.action) ? raw.action : "none";
  const base: HandCell = {
    hand,
    action,
    note: typeof raw?.note === "string" ? raw.note : undefined,
    frequency: typeof raw?.frequency === "number" ? raw.frequency : undefined,
  };

  if (action === "mixed") {
    base.mixedAction = normalizeMixedAction(raw ?? {});
    base.frequency = base.mixedAction.primaryFrequency;
  }

  return base;
}

function emptyHands(): Record<string, HandCell> {
  return Object.fromEntries(
    RANKS.flatMap((_, row) =>
      RANKS.map((__, col) => {
        const hand = handAt(row, col);
        return [hand, normalizeCell(hand)];
      }),
    ),
  );
}

function chartWithHands(partial: Omit<Chart, "hands"> & { hands?: Partial<Record<string, Partial<HandCell>>> }): Chart {
  const hands = emptyHands();

  Object.entries(partial.hands ?? {}).forEach(([key, cell]) => {
    const hand = cell?.hand ?? key;
    if (hands[hand]) hands[hand] = normalizeCell(hand, cell);
  });

  return { ...partial, hands };
}

function setCellAction(cell: HandCell, action: PaintMode): HandCell {
  if (action === null) return cell;
  if (action === "mixed50") {
    return {
      ...cell,
      action: "mixed",
      frequency: 50,
      mixedAction: defaultMixedAction(50),
    };
  }
  if (action === "none") {
    return { hand: cell.hand, action: "none", note: cell.note };
  }
  return {
    ...cell,
    action,
    frequency: undefined,
    mixedAction: undefined,
  };
}

function comboCount(hand: string) {
  if (hand.length === 2) return 6;
  if (hand.endsWith("s")) return 4;
  return 12;
}

function mixedLabel(cell: HandCell) {
  const mixed = cell.mixedAction ?? defaultMixedAction(cell.frequency ?? 50);
  const secondaryFrequency = 100 - mixed.primaryFrequency;
  return `${SHORT_ACTION[mixed.primaryAction]} ${mixed.primaryFrequency} / ${SHORT_ACTION[mixed.secondaryAction]} ${secondaryFrequency}`;
}

function isMixed50(cell: HandCell) {
  const mixed = cell.mixedAction;
  return (
    cell.action === "mixed" &&
    mixed?.primaryAction === "threeBet" &&
    mixed.secondaryAction === "flat" &&
    mixed.primaryFrequency === 50
  );
}

function cellSignature(cell: HandCell) {
  if (cell.action !== "mixed") return cell.action;
  const mixed = cell.mixedAction ?? defaultMixedAction(cell.frequency ?? 50);
  return `${cell.action}:${mixed.primaryAction}:${mixed.secondaryAction}:${mixed.primaryFrequency}`;
}

function formatNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function chartSummary(chart: Chart) {
  const summary = {
    pureThreeBet: 0,
    pureFlat: 0,
    mixedThreeBet: 0,
    mixedFlat: 0,
    fold: 0,
    custom: 0,
    totalActive: 0,
    weightedThreeBet: 0,
    weightedFlat: 0,
  };

  Object.values(chart.hands).forEach((cell) => {
    const combos = comboCount(cell.hand);
    if (cell.action !== "none") summary.totalActive += combos;
    if (cell.action === "threeBet") {
      summary.pureThreeBet += combos;
      summary.weightedThreeBet += combos;
    }
    if (cell.action === "flat") {
      summary.pureFlat += combos;
      summary.weightedFlat += combos;
    }
    if (cell.action === "fold") summary.fold += combos;
    if (cell.action === "custom") summary.custom += combos;
    if (cell.action === "mixed") {
      const mixed = cell.mixedAction ?? defaultMixedAction(cell.frequency ?? 50);
      const primaryCombos = combos * (mixed.primaryFrequency / 100);
      const secondaryCombos = combos - primaryCombos;
      if (mixed.primaryAction === "threeBet") summary.mixedThreeBet += primaryCombos;
      if (mixed.primaryAction === "flat") summary.mixedFlat += primaryCombos;
      if (mixed.secondaryAction === "threeBet") summary.mixedThreeBet += secondaryCombos;
      if (mixed.secondaryAction === "flat") summary.mixedFlat += secondaryCombos;
    }
  });

  summary.weightedThreeBet += summary.mixedThreeBet;
  summary.weightedFlat += summary.mixedFlat;
  return summary;
}

function chartTextExport(chart: Chart) {
  const groups = {
    threeBet: [] as string[],
    flat: [] as string[],
    mixed: [] as string[],
    fold: [] as string[],
    custom: [] as string[],
  };

  Object.values(chart.hands).forEach((cell) => {
    if (cell.action === "threeBet") groups.threeBet.push(cell.hand);
    if (cell.action === "flat") groups.flat.push(cell.hand);
    if (cell.action === "fold") groups.fold.push(cell.hand);
    if (cell.action === "custom") groups.custom.push(cell.hand);
    if (cell.action === "mixed") groups.mixed.push(`${cell.hand} ${mixedLabel(cell)}`);
  });

  return [
    `Chart: ${chart.name}`,
    "",
    "Pure 3Bet:",
    groups.threeBet.join(", ") || "-",
    "",
    "Pure Flat:",
    groups.flat.join(", ") || "-",
    "",
    "Mixed 3Bet/Flat:",
    groups.mixed.join(", ") || "-",
    "",
    "Fold:",
    groups.fold.join(", ") || "-",
    "",
    "Custom:",
    groups.custom.join(", ") || "-",
  ].join("\n");
}

function csvRows(input: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    const next = input[index + 1];

    if (char === '"' && quoted && next === '"') {
      field += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(field.trim());
      field = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(field.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  row.push(field.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function chartFromCsv(text: string, name: string): Chart {
  const rows = csvRows(text);
  if (rows.length < 2) throw new Error("CSV needs a header row and at least one hand row.");

  const header = rows[0].map((item) => item.trim());
  const indexOf = (key: string) => header.findIndex((item) => item.toLowerCase() === key.toLowerCase());
  const handIndex = indexOf("hand");
  const actionIndex = indexOf("action");
  const primaryIndex = indexOf("primaryAction");
  const secondaryIndex = indexOf("secondaryAction");
  const frequencyIndex = indexOf("frequency");
  const noteIndex = indexOf("note");

  if (handIndex < 0 || actionIndex < 0) throw new Error("CSV must include at least hand and action columns.");

  const timestamp = nowIso();
  const chart = chartWithHands({
    id: makeId(),
    name,
    description: "Imported from CSV.",
    positionContext: "",
    tags: ["csv-import"],
    createdAt: timestamp,
    updatedAt: timestamp,
    hands: {},
  });

  rows.slice(1).forEach((row, index) => {
    const hand = row[handIndex]?.trim();
    if (!hand || !chart.hands[hand]) throw new Error(`CSV row ${index + 2} has an unknown hand: ${hand || "(blank)"}.`);

    const rawAction = row[actionIndex]?.trim() as HandAction;
    if (!Object.keys(ACTION_META).includes(rawAction)) throw new Error(`CSV row ${index + 2} has an unknown action: ${rawAction}.`);

    const frequency = frequencyIndex >= 0 && row[frequencyIndex] ? clampFrequency(row[frequencyIndex]) : 50;
    const note = noteIndex >= 0 ? row[noteIndex] : undefined;

    if (rawAction === "mixed") {
      chart.hands[hand] = {
        hand,
        action: "mixed",
        note,
        frequency,
        mixedAction: {
          primaryAction: isPureMixedAction(row[primaryIndex]) ? row[primaryIndex] : "threeBet",
          secondaryAction: isPureMixedAction(row[secondaryIndex]) ? row[secondaryIndex] : "flat",
          primaryFrequency: frequency,
        },
      };
      return;
    }

    chart.hands[hand] = {
      hand,
      action: rawAction,
      note,
      frequency: undefined,
      mixedAction: undefined,
    };
  });

  return chart;
}

function demoCharts(): Chart[] {
  const timestamp = nowIso();
  const btnVsCo = chartWithHands({
    id: makeId(),
    name: "BTN vs CO Open",
    description: "Sample response chart with fast 50/50 mixed hands.",
    positionContext: "BTN vs CO open",
    tags: ["3bet", "flat", "population"],
    createdAt: timestamp,
    updatedAt: timestamp,
    hands: {},
  });

  ["AA", "KK", "QQ", "JJ", "AKs", "AQs", "AJs", "KQs", "AKo", "AQo"].forEach((hand) => {
    btnVsCo.hands[hand] = setCellAction(btnVsCo.hands[hand], "threeBet");
  });
  ["TT", "99", "88", "77", "ATs", "KJs", "QJs", "JTs", "T9s", "AJo", "KQo"].forEach((hand) => {
    btnVsCo.hands[hand] = setCellAction(btnVsCo.hands[hand], "flat");
  });
  ["A5s", "A4s", "KTs", "QTs", "98s"].forEach((hand) => {
    btnVsCo.hands[hand] = {
      ...setCellAction(btnVsCo.hands[hand], "mixed50"),
      note: "Default 50/50 3Bet and Flat mix.",
    };
  });

  const sbVsBtn = chartWithHands({
    id: makeId(),
    name: "SB vs BTN Open",
    description: "Demo polarized 3Bet shell with adjustable mixed bluffs.",
    positionContext: "SB vs BTN open",
    tags: ["3bet", "exploit", "coach note"],
    createdAt: timestamp,
    updatedAt: timestamp,
    hands: {},
  });

  ["AA", "KK", "QQ", "JJ", "TT", "AKs", "AQs", "AJs", "KQs", "AKo", "AQo"].forEach((hand) => {
    sbVsBtn.hands[hand] = setCellAction(sbVsBtn.hands[hand], "threeBet");
  });
  ["A5s", "A4s", "A3s", "K9s", "Q9s", "J9s", "T8s", "97s"].forEach((hand) => {
    sbVsBtn.hands[hand] = {
      ...setCellAction(sbVsBtn.hands[hand], "mixed50"),
      mixedAction: defaultMixedAction(75),
      frequency: 75,
      note: "Higher-frequency bluff candidates.",
    };
  });
  ["72o", "82o", "92o", "T2o", "J2o", "Q2o", "K2o"].forEach((hand) => {
    sbVsBtn.hands[hand] = setCellAction(sbVsBtn.hands[hand], "fold");
  });

  return [btnVsCo, sbVsBtn];
}

function validateCharts(value: unknown): Chart[] {
  const input = Array.isArray(value)
    ? value
    : typeof value === "object" && value !== null && Array.isArray((value as { charts?: unknown }).charts)
      ? (value as { charts: unknown[] }).charts
      : null;

  if (!input) throw new Error("JSON must be an array of charts or an object with a charts array.");

  return input.map((raw, index) => {
    if (typeof raw !== "object" || raw === null) throw new Error(`Chart ${index + 1} is not an object.`);
    const chart = raw as Partial<Chart>;
    if (typeof chart.name !== "string" || chart.name.trim().length === 0) throw new Error(`Chart ${index + 1} needs a name.`);
    if (!Array.isArray(chart.tags) || chart.tags.some((tag) => typeof tag !== "string")) {
      throw new Error(`Chart ${index + 1} needs a tags array.`);
    }

    return chartWithHands({
      id: typeof chart.id === "string" ? chart.id : makeId(),
      name: chart.name.trim(),
      description: typeof chart.description === "string" ? chart.description : "",
      positionContext: typeof chart.positionContext === "string" ? chart.positionContext : "",
      tags: chart.tags.map((tag) => tag.trim()).filter(Boolean),
      hands: typeof chart.hands === "object" && chart.hands !== null ? chart.hands : {},
      createdAt: typeof chart.createdAt === "string" ? chart.createdAt : nowIso(),
      updatedAt: nowIso(),
    });
  });
}

export default function Home() {
  const [charts, setCharts] = useState<Chart[]>([]);
  const [selectedChartId, setSelectedChartId] = useState("");
  const [compareChartId, setCompareChartId] = useState("");
  const [selectedHand, setSelectedHand] = useState("AA");
  const [mode, setMode] = useState<Mode>("edit");
  const [paintMode, setPaintMode] = useState<PaintMode>("mixed50");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [search, setSearch] = useState("");
  const [importError, setImportError] = useState("");
  const [copyMessage, setCopyMessage] = useState("");
  const [showHelp, setShowHelp] = useState(false);
  const [isPainting, setIsPainting] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
      const nextCharts = stored ? validateCharts(JSON.parse(stored)) : demoCharts();
      setCharts(nextCharts);
      setSelectedChartId(nextCharts[0]?.id ?? "");
      setCompareChartId(nextCharts[1]?.id ?? "");
    } catch {
      const fallback = demoCharts();
      setCharts(fallback);
      setSelectedChartId(fallback[0]?.id ?? "");
      setCompareChartId(fallback[1]?.id ?? "");
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (loaded) localStorage.setItem(STORAGE_KEY, JSON.stringify(charts));
  }, [charts, loaded]);

  const selectedChart = useMemo(
    () => charts.find((chart) => chart.id === selectedChartId) ?? charts[0],
    [charts, selectedChartId],
  );
  const compareChart = useMemo(
    () => charts.find((chart) => chart.id === compareChartId && chart.id !== selectedChart?.id),
    [charts, compareChartId, selectedChart?.id],
  );
  const selectedCell = selectedChart?.hands[selectedHand];
  const summary = useMemo(() => (selectedChart ? chartSummary(selectedChart) : null), [selectedChart]);

  const changedHands = useMemo(() => {
    const changes = new Set<string>();
    if (!selectedChart || !compareChart) return changes;

    Object.keys(selectedChart.hands).forEach((hand) => {
      if (cellSignature(selectedChart.hands[hand]) !== cellSignature(compareChart.hands[hand])) changes.add(hand);
    });

    return changes;
  }, [compareChart, selectedChart]);

  const filteredCharts = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return charts;
    return charts.filter((chart) =>
      [chart.name, chart.description, chart.positionContext, chart.tags.join(" ")]
        .join(" ")
        .toLowerCase()
        .includes(term),
    );
  }, [charts, search]);

  const updateChart = useCallback((chartId: string, updater: (chart: Chart) => Chart) => {
    setCharts((current) =>
      current.map((chart) => (chart.id === chartId ? { ...updater(chart), updatedAt: nowIso() } : chart)),
    );
  }, []);

  const updateSelectedHand = useCallback(
    (updater: (cell: HandCell) => HandCell) => {
      if (!selectedChart) return;
      updateChart(selectedChart.id, (chart) => ({
        ...chart,
        hands: {
          ...chart.hands,
          [selectedHand]: updater(chart.hands[selectedHand]),
        },
      }));
    },
    [selectedChart, selectedHand, updateChart],
  );

  const applyActionToHand = useCallback(
    (hand: string, action: PaintMode) => {
      if (!selectedChart || action === null) return;
      updateChart(selectedChart.id, (chart) => ({
        ...chart,
        hands: {
          ...chart.hands,
          [hand]: setCellAction(chart.hands[hand], action),
        },
      }));
    },
    [selectedChart, updateChart],
  );

  const cycleHand = useCallback(
    (hand: string) => {
      if (!selectedChart) return;
      const current = selectedChart.hands[hand]?.action ?? "none";
      const next = CYCLE_ORDER[(CYCLE_ORDER.indexOf(current) + 1) % CYCLE_ORDER.length];
      applyActionToHand(hand, next === "mixed" ? "mixed50" : next);
    },
    [applyActionToHand, selectedChart],
  );

  const applyToHand = useCallback(
    (hand: string) => {
      if (mode !== "edit") return;
      setSelectedHand(hand);
      if (paintMode === null) cycleHand(hand);
      else applyActionToHand(hand, paintMode);
    },
    [applyActionToHand, cycleHand, mode, paintMode],
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) {
        return;
      }

      const key = event.key.toLowerCase();
      if (key === "e") setMode((current) => (current === "edit" ? "grind" : "edit"));
      if (key === "g") setMode("grind");
      if (key === "?") setShowHelp(true);
      if (key === "1") {
        setPaintMode("threeBet");
        setMode("edit");
      }
      if (key === "2") {
        setPaintMode("flat");
        setMode("edit");
      }
      if (key === "3" || key === "5") {
        setPaintMode("mixed50");
        setMode("edit");
      }
      if (key === "4") {
        setPaintMode("fold");
        setMode("edit");
      }
      if (key === "0") {
        setPaintMode("none");
        setMode("edit");
      }
      if (key === "escape") setPaintMode(null);
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const createChart = () => {
    const timestamp = nowIso();
    const chart = chartWithHands({
      id: makeId(),
      name: "Untitled Chart",
      description: "",
      positionContext: "",
      tags: ["study"],
      createdAt: timestamp,
      updatedAt: timestamp,
      hands: {},
    });
    setCharts((current) => [chart, ...current]);
    setSelectedChartId(chart.id);
    setMode("edit");
  };

  const duplicateChart = () => {
    if (!selectedChart) return;
    const timestamp = nowIso();
    const copy = chartWithHands({
      ...selectedChart,
      id: makeId(),
      name: `${selectedChart.name} Copy`,
      createdAt: timestamp,
      updatedAt: timestamp,
      hands: selectedChart.hands,
    });
    setCharts((current) => [copy, ...current]);
    setSelectedChartId(copy.id);
  };

  const deleteChart = () => {
    if (!selectedChart || charts.length <= 1) return;
    const nextCharts = charts.filter((chart) => chart.id !== selectedChart.id);
    setCharts(nextCharts);
    setSelectedChartId(nextCharts[0]?.id ?? "");
  };

  const exportCharts = () => {
    const data = JSON.stringify({ version: 2, exportedAt: nowIso(), charts }, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "preflop-matrix-charts.json";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const copySelectedChart = async () => {
    if (!selectedChart) return;
    const text = chartTextExport(selectedChart);
    await navigator.clipboard.writeText(text);
    setCopyMessage("Copied chart text.");
    window.setTimeout(() => setCopyMessage(""), 1800);
  };

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setImportError("");
    if (!file) return;

    try {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith(".csv") || file.type.includes("csv")) {
        const chart = chartFromCsv(text, file.name.replace(/\.[^.]+$/, "") || "CSV Import");
        setCharts((current) => [chart, ...current]);
        setSelectedChartId(chart.id);
        setMode("edit");
      } else {
        const nextCharts = validateCharts(JSON.parse(text));
        setCharts(nextCharts);
        setSelectedChartId(nextCharts[0]?.id ?? "");
        setCompareChartId(nextCharts[1]?.id ?? "");
        setMode("edit");
      }
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "Could not import this file.");
    } finally {
      event.target.value = "";
    }
  };

  const resetDemoData = () => {
    const nextCharts = demoCharts();
    setCharts(nextCharts);
    setSelectedChartId(nextCharts[0]?.id ?? "");
    setCompareChartId(nextCharts[1]?.id ?? "");
    setSelectedHand("AA");
    setImportError("");
  };

  const setSelectedMixedFrequency = (frequency: number) => {
    updateSelectedHand((cell) => {
      const mixed = cell.mixedAction ?? defaultMixedAction(frequency);
      return {
        ...cell,
        action: "mixed",
        frequency,
        mixedAction: {
          ...mixed,
          primaryFrequency: frequency,
        },
      };
    });
  };

  const setSelectedMixedSide = (key: keyof Pick<MixedAction, "primaryAction" | "secondaryAction">, value: MixedPureAction) => {
    updateSelectedHand((cell) => {
      const mixed = cell.mixedAction ?? defaultMixedAction(50);
      return {
        ...cell,
        action: "mixed",
        frequency: mixed.primaryFrequency,
        mixedAction: {
          ...mixed,
          [key]: value,
        },
      };
    });
  };

  if (!loaded || !selectedChart || !selectedCell || !summary) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#090b0f] text-[#eef2f7]">
        <div className="text-sm text-[#8c96a8]">Loading matrix...</div>
      </main>
    );
  }

  const matrixCellSize = mode === "grind" ? "grid-cols-[repeat(13,minmax(54px,72px))]" : "grid-cols-[repeat(13,minmax(46px,62px))]";

  return (
    <main className="min-h-screen bg-[#090b0f] text-[#eef2f7]">
      <div className="grid min-h-screen grid-cols-1 lg:grid-cols-[292px_minmax(660px,1fr)_348px]">
        <aside className={`${mode === "grind" ? "hidden lg:block" : ""} border-b border-[#242b36] bg-[#0c1016] lg:border-b-0 lg:border-r`}>
          <div className="flex h-full flex-col gap-4 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-semibold tracking-[0]">Preflop Matrix</h1>
                <p className="mt-1 text-xs text-[#8c96a8]">Manual range study charts</p>
              </div>
              <button className="h-9 rounded-md border border-[#2b3543] px-3 text-sm text-[#dce3ed] hover:bg-[#151b24]" onClick={() => setShowHelp(true)}>
                Help
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button className={`rounded-md px-3 py-2 text-sm font-medium ${mode === "edit" ? "bg-[#dce3ed] text-[#090b0f]" : "bg-[#151b24] text-[#b7bfcc]"}`} onClick={() => setMode("edit")}>
                Edit Mode
              </button>
              <button className={`rounded-md px-3 py-2 text-sm font-medium ${mode === "grind" ? "bg-[#67e8f9] text-[#08202a]" : "bg-[#151b24] text-[#b7bfcc]"}`} onClick={() => setMode("grind")}>
                Grind Mode
              </button>
            </div>

            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search charts, tags, spots..."
              className="h-10 rounded-md border border-[#2b3543] bg-[#10141b] px-3 text-sm text-[#eef2f7] placeholder:text-[#596374]"
            />

            <div className="flex gap-2">
              <button className="flex-1 rounded-md bg-[#151b24] px-3 py-2 text-sm hover:bg-[#1b2430]" onClick={createChart}>
                New
              </button>
              <button className="flex-1 rounded-md bg-[#151b24] px-3 py-2 text-sm hover:bg-[#1b2430]" onClick={duplicateChart}>
                Duplicate
              </button>
              <button className="flex-1 rounded-md bg-[#2a1519] px-3 py-2 text-sm text-[#ffc0ca] hover:bg-[#381b21] disabled:opacity-40" onClick={deleteChart} disabled={charts.length <= 1}>
                Delete
              </button>
            </div>

            <div className="matrix-scroll flex-1 space-y-2 overflow-y-auto pr-1">
              {filteredCharts.map((chart) => (
                <button
                  key={chart.id}
                  onClick={() => setSelectedChartId(chart.id)}
                  className={`w-full rounded-md border p-3 text-left transition ${
                    chart.id === selectedChart.id ? "border-[#67e8f9] bg-[#111b23]" : "border-[#242b36] bg-[#10141b] hover:border-[#364253]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{chart.name}</div>
                      <div className="mt-1 truncate text-xs text-[#8c96a8]">{chart.positionContext || "No position context"}</div>
                    </div>
                    <span className="rounded bg-[#1b2430] px-2 py-1 text-[11px] text-[#b7bfcc]">{Object.values(chart.hands).filter((cell) => cell.action !== "none").length}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {chart.tags.slice(0, 4).map((tag) => (
                      <span key={tag} className="rounded border border-[#2b3543] px-1.5 py-0.5 text-[11px] text-[#aab4c4]">
                        {tag}
                      </span>
                    ))}
                  </div>
                </button>
              ))}
            </div>

            <div className="space-y-2 border-t border-[#242b36] pt-3">
              <div className="grid grid-cols-2 gap-2">
                <button className="rounded-md bg-[#151b24] px-3 py-2 text-sm hover:bg-[#1b2430]" onClick={exportCharts}>
                  Export JSON
                </button>
                <button className="rounded-md bg-[#151b24] px-3 py-2 text-sm hover:bg-[#1b2430]" onClick={() => fileInputRef.current?.click()}>
                  Import JSON/CSV
                </button>
              </div>
              <button className="w-full rounded-md bg-[#151b24] px-3 py-2 text-sm hover:bg-[#1b2430]" onClick={copySelectedChart}>
                Copy chart text
              </button>
              <input ref={fileInputRef} type="file" accept="application/json,.json,text/csv,.csv" className="hidden" onChange={importFile} />
              <button className="w-full rounded-md border border-[#2b3543] px-3 py-2 text-sm text-[#b7bfcc] hover:bg-[#151b24]" onClick={resetDemoData}>
                Reset demo data
              </button>
              {copyMessage ? <p className="text-xs text-[#c5f7d7]">{copyMessage}</p> : null}
              {importError ? <p className="text-xs text-[#ffc0ca]">{importError}</p> : null}
            </div>
          </div>
        </aside>

        <section className="flex min-w-0 flex-col">
          <header className="border-b border-[#242b36] bg-[#0b0f15] p-4">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
              <div className="min-w-0">
                {mode === "edit" ? (
                  <input
                    value={selectedChart.name}
                    onChange={(event) => updateChart(selectedChart.id, (chart) => ({ ...chart, name: event.target.value }))}
                    className="w-full min-w-0 bg-transparent text-xl font-semibold text-[#eef2f7] outline-none"
                  />
                ) : (
                  <h2 className="truncate text-xl font-semibold">{selectedChart.name}</h2>
                )}
                <div className="mt-1 text-sm text-[#8c96a8]">{selectedChart.positionContext || "No position context"}</div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {FILTERS.map((item) => (
                  <button
                    key={item}
                    onClick={() => setFilter(item)}
                    className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
                      filter === item ? "border-[#67e8f9] bg-[#11202a] text-[#b9f4ff]" : "border-[#2b3543] bg-[#10141b] text-[#b7bfcc]"
                    }`}
                  >
                    {item === "all" ? "All" : item === "mixed50" ? "Mixed 50/50" : ACTION_META[item].label}
                  </button>
                ))}
                <button className="rounded-md px-3 py-1.5 text-xs text-[#8c96a8] hover:bg-[#151b24]" onClick={() => setFilter("all")}>
                  Clear filter
                </button>
              </div>
            </div>
          </header>

          {mode === "edit" ? (
            <div className="border-b border-[#242b36] bg-[#0d1218] px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-1 text-xs uppercase tracking-[0.14em] text-[#8c96a8]">Paint</span>
                <button onClick={() => setPaintMode(null)} className={`rounded-md border px-3 py-1.5 text-sm ${paintMode === null ? "border-[#dce3ed] bg-[#dce3ed] text-[#090b0f]" : "border-[#2b3543] bg-[#10141b]"}`}>
                  Click cycle
                </button>
                {(["threeBet", "flat", "mixed50", "fold", "custom", "none"] as PaintMode[]).map((action) => (
                  <button
                    key={action}
                    onClick={() => setPaintMode(action)}
                    className={`rounded-md border px-3 py-1.5 text-sm font-medium ${paintMode === action ? "border-[#67e8f9] bg-[#11202a]" : "border-[#2b3543] bg-[#10141b]"} ${
                      action === "mixed50" ? "cell-mixed" : action ? ACTION_META[action].className : ""
                    }`}
                  >
                    {action === "mixed50" ? "Mixed 50/50" : action === "none" ? "Clear" : action ? ACTION_META[action].label : ""}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="matrix-scroll flex-1 overflow-auto p-3 sm:p-4">
            <div className={`mx-auto grid w-fit select-none gap-1 ${matrixCellSize}`} onPointerLeave={() => setIsPainting(false)} onPointerUp={() => setIsPainting(false)}>
              {RANKS.flatMap((_, row) =>
                RANKS.map((__, col) => {
                  const hand = handAt(row, col);
                  const cell = selectedChart.hands[hand];
                  const compareChanged = changedHands.has(hand);
                  const hidden =
                    (filter !== "all" && filter !== "mixed50" && cell.action !== filter) ||
                    (filter === "mixed50" && !isMixed50(cell));
                  const active = selectedHand === hand;

                  return (
                    <button
                      key={hand}
                      onClick={() => {
                        if (mode === "grind") setSelectedHand(hand);
                      }}
                      onPointerDown={() => {
                        setIsPainting(true);
                        mode === "edit" ? applyToHand(hand) : setSelectedHand(hand);
                      }}
                      onPointerEnter={() => {
                        if (isPainting && mode === "edit" && paintMode !== null) applyToHand(hand);
                      }}
                      className={`${ACTION_META[cell.action].className} ${
                        mode === "grind" ? "h-16" : "h-14"
                      } relative overflow-hidden rounded-md border p-1 text-center transition hover:brightness-110 ${
                        active ? "ring-2 ring-[#67e8f9] ring-offset-2 ring-offset-[#090b0f]" : ""
                      } ${hidden ? "opacity-20 grayscale" : ""} ${compareChanged ? "changed-cell" : ""}`}
                    >
                      <div className="relative z-10 text-sm font-bold sm:text-base">{hand}</div>
                      <div className="relative z-10 mt-0.5 text-[10px] font-semibold leading-tight tracking-[0.03em] opacity-90">
                        {cell.action === "mixed" ? mixedLabel(cell) : ACTION_META[cell.action].short}
                      </div>
                    </button>
                  );
                }),
              )}
            </div>
          </div>
        </section>

        <aside className={`${mode === "grind" ? "hidden xl:block" : ""} border-t border-[#242b36] bg-[#0c1016] lg:border-l lg:border-t-0`}>
          <div className="matrix-scroll flex h-full flex-col gap-4 overflow-y-auto p-4">
            <section>
              <h3 className="text-sm font-semibold text-[#dce3ed]">Legend</h3>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {(["threeBet", "flat", "mixed", "fold", "custom", "none"] as HandAction[]).map((action) => (
                  <button key={action} onClick={() => setFilter(action)} className="flex items-center gap-2 rounded-md border border-[#2b3543] bg-[#10141b] p-2 text-left text-xs hover:bg-[#151b24]">
                    <span className={`h-4 w-4 rounded border ${ACTION_META[action].className}`} />
                    <span>{action === "mixed" ? "Mixed / 50-50" : ACTION_META[action].label}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-[#dce3ed]">Range Summary</h3>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <SummaryBox label="Pure 3Bet" value={summary.pureThreeBet} />
                <SummaryBox label="Pure Flat" value={summary.pureFlat} />
                <SummaryBox label="Mixed to 3Bet" value={summary.mixedThreeBet} />
                <SummaryBox label="Mixed to Flat" value={summary.mixedFlat} />
                <SummaryBox label="Fold" value={summary.fold} />
                <SummaryBox label="Active combos" value={summary.totalActive} />
              </div>
              <div className="rounded-md border border-[#2b3543] bg-[#10141b] p-3 text-xs text-[#b7bfcc]">
                Weighted totals: <span className="text-[#b9f4ff]">3Bet {formatNumber(summary.weightedThreeBet)}</span> ·{" "}
                <span className="text-[#c5f7d7]">Flat {formatNumber(summary.weightedFlat)}</span>
              </div>
            </section>

            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-[#dce3ed]">Compare</h3>
              <select
                value={compareChartId}
                onChange={(event) => setCompareChartId(event.target.value)}
                className="h-10 w-full rounded-md border border-[#2b3543] bg-[#10141b] px-3 text-sm text-[#eef2f7]"
              >
                <option value="">No comparison</option>
                {charts
                  .filter((chart) => chart.id !== selectedChart.id)
                  .map((chart) => (
                    <option key={chart.id} value={chart.id}>
                      {chart.name}
                    </option>
                  ))}
              </select>
              <p className="text-xs text-[#8c96a8]">{compareChart ? `${changedHands.size} changed hands highlighted.` : "Select a second chart to highlight action and frequency changes."}</p>
            </section>

            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-[#dce3ed]">Chart Details</h3>
              <label className="block text-xs text-[#8c96a8]">
                Position context
                <input
                  disabled={mode === "grind"}
                  value={selectedChart.positionContext ?? ""}
                  onChange={(event) => updateChart(selectedChart.id, (chart) => ({ ...chart, positionContext: event.target.value }))}
                  className="mt-1 h-10 w-full rounded-md border border-[#2b3543] bg-[#10141b] px-3 text-sm text-[#eef2f7] disabled:opacity-70"
                />
              </label>
              <label className="block text-xs text-[#8c96a8]">
                Tags
                <input
                  disabled={mode === "grind"}
                  value={selectedChart.tags.join(", ")}
                  onChange={(event) => updateChart(selectedChart.id, (chart) => ({ ...chart, tags: event.target.value.split(",").map((tag) => tag.trim()).filter(Boolean) }))}
                  className="mt-1 h-10 w-full rounded-md border border-[#2b3543] bg-[#10141b] px-3 text-sm text-[#eef2f7] disabled:opacity-70"
                />
              </label>
            </section>

            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#dce3ed]">Selected Hand</h3>
                <span className={`rounded-md border px-2 py-1 text-xs ${ACTION_META[selectedCell.action].className}`}>
                  {selectedCell.action === "mixed" ? mixedLabel(selectedCell) : ACTION_META[selectedCell.action].label}
                </span>
              </div>
              <div className="rounded-md border border-[#2b3543] bg-[#10141b] p-4">
                <div className="text-3xl font-bold">{selectedHand}</div>
                {mode === "edit" ? (
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    {(["threeBet", "flat", "mixed50", "fold", "custom", "none"] as PaintMode[]).map((action) => (
                      <button
                        key={action}
                        onClick={() => updateSelectedHand((cell) => setCellAction(cell, action))}
                        className={`rounded-md border px-2 py-2 text-xs ${
                          (action === "mixed50" && selectedCell.action === "mixed") || selectedCell.action === action ? "border-[#67e8f9]" : "border-[#2b3543]"
                        } ${action === "mixed50" ? "cell-mixed" : action ? ACTION_META[action].className : ""}`}
                      >
                        {action === "mixed50" ? "Mixed 50/50" : action === "none" ? "Clear" : action ? ACTION_META[action].label : ""}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {selectedCell.action === "mixed" ? (
                <div className="space-y-3 rounded-md border border-[#2b3543] bg-[#10141b] p-3">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs text-[#8c96a8]">
                      Primary
                      <select
                        disabled={mode === "grind"}
                        value={(selectedCell.mixedAction ?? defaultMixedAction()).primaryAction}
                        onChange={(event) => setSelectedMixedSide("primaryAction", event.target.value as MixedPureAction)}
                        className="mt-1 h-9 w-full rounded-md border border-[#2b3543] bg-[#0c1016] px-2 text-sm text-[#eef2f7]"
                      >
                        {PURE_ACTIONS.map((action) => (
                          <option key={action} value={action}>
                            {ACTION_META[action].label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs text-[#8c96a8]">
                      Secondary
                      <select
                        disabled={mode === "grind"}
                        value={(selectedCell.mixedAction ?? defaultMixedAction()).secondaryAction}
                        onChange={(event) => setSelectedMixedSide("secondaryAction", event.target.value as MixedPureAction)}
                        className="mt-1 h-9 w-full rounded-md border border-[#2b3543] bg-[#0c1016] px-2 text-sm text-[#eef2f7]"
                      >
                        {PURE_ACTIONS.map((action) => (
                          <option key={action} value={action}>
                            {ACTION_META[action].label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className="block text-xs text-[#8c96a8]">
                    Frequency: {mixedLabel(selectedCell)}
                    <input
                      disabled={mode === "grind"}
                      type="range"
                      min={0}
                      max={100}
                      value={(selectedCell.mixedAction ?? defaultMixedAction()).primaryFrequency}
                      onChange={(event) => setSelectedMixedFrequency(Number(event.target.value))}
                      className="mt-2 w-full"
                    />
                  </label>
                  <div className="grid grid-cols-5 gap-1">
                    {PRESETS.map((preset) => (
                      <button
                        key={preset}
                        disabled={mode === "grind"}
                        onClick={() => setSelectedMixedFrequency(preset)}
                        className={`rounded-md border px-1 py-2 text-xs font-semibold ${
                          preset === 50 ? "border-[#67e8f9] bg-[#11202a] text-[#b9f4ff]" : "border-[#2b3543] bg-[#0c1016] text-[#b7bfcc]"
                        }`}
                      >
                        {preset}/{100 - preset}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <label className="block text-xs text-[#8c96a8]">
                Note
                <textarea
                  disabled={mode === "grind"}
                  value={selectedCell.note ?? ""}
                  onChange={(event) => updateSelectedHand((cell) => ({ ...cell, note: event.target.value }))}
                  rows={5}
                  placeholder="Manual study note for this hand..."
                  className="mt-1 w-full resize-none rounded-md border border-[#2b3543] bg-[#10141b] p-3 text-sm text-[#eef2f7] placeholder:text-[#596374] disabled:opacity-70"
                />
              </label>
            </section>

            <footer className="border-t border-[#242b36] pt-3 text-[11px] leading-4 text-[#7c8798]">
              This tool is for personal study and manual chart review only. It does not connect to poker clients, read game state,
              calculate equities, or provide automated real-time assistance. Always follow the rules of the poker sites you play on.
            </footer>
          </div>
        </aside>
      </div>

      {showHelp ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setShowHelp(false)}>
          <div className="w-full max-w-md rounded-lg border border-[#2b3543] bg-[#10141b] p-5 shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Shortcuts</h2>
              <button className="rounded-md border border-[#2b3543] px-3 py-1 text-sm hover:bg-[#151b24]" onClick={() => setShowHelp(false)}>
                Close
              </button>
            </div>
            <div className="mt-4 grid grid-cols-[64px_1fr] gap-2 text-sm">
              <kbd className="rounded bg-[#1b2430] px-2 py-1 text-center">E</kbd>
              <span className="text-[#b7bfcc]">Toggle edit mode</span>
              <kbd className="rounded bg-[#1b2430] px-2 py-1 text-center">G</kbd>
              <span className="text-[#b7bfcc]">Switch to grind mode</span>
              <kbd className="rounded bg-[#1b2430] px-2 py-1 text-center">1</kbd>
              <span className="text-[#b7bfcc]">Select 3Bet paint mode</span>
              <kbd className="rounded bg-[#1b2430] px-2 py-1 text-center">2</kbd>
              <span className="text-[#b7bfcc]">Select Flat paint mode</span>
              <kbd className="rounded bg-[#1b2430] px-2 py-1 text-center">5</kbd>
              <span className="text-[#b7bfcc]">Select Mixed 50/50 paint mode</span>
              <kbd className="rounded bg-[#1b2430] px-2 py-1 text-center">0</kbd>
              <span className="text-[#b7bfcc]">Clear paint mode</span>
              <kbd className="rounded bg-[#1b2430] px-2 py-1 text-center">Esc</kbd>
              <span className="text-[#b7bfcc]">Use click cycle mode</span>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function SummaryBox({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-[#2b3543] bg-[#10141b] p-3">
      <div className="text-[11px] text-[#8c96a8]">{label}</div>
      <div className="mt-1 text-base font-semibold text-[#eef2f7]">{formatNumber(value)}</div>
    </div>
  );
}
