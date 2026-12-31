import type { ComponentType } from 'react';
import {
  ChartNoAxesCombined,
  CirclePlay,
  ClipboardList,
  Cloud,
  Compass,
  FileClock,
  Files,
  Gauge,
  GitMerge,
  GitPullRequest,
  Monitor,
  MonitorSmartphone,
  PackageCheck,
  ScanSearch,
  ShieldCheck,
  Terminal,
  UserRound,
} from 'lucide-react';
import type { WorkflowIconName } from '@/lib/workflow/schema';

export type LucideIcon = ComponentType<{ size?: number; className?: string; 'aria-hidden'?: boolean }>;

export const WORKFLOW_ICON_MAP: Record<WorkflowIconName, LucideIcon> = {
  Compass,
  Monitor,
  GitPullRequest,
  ShieldCheck,
  Cloud,
  UserRound,
  ClipboardList,
  Files,
  Terminal,
  MonitorSmartphone,
  ScanSearch,
  GitMerge,
  Gauge,
  FileClock,
  CirclePlay,
  ChartNoAxesCombined,
  PackageCheck,
};
