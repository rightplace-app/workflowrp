/** One icon by its Lucide name. The model says "Repeat", and only here is it a picture. */
import {
  ArrowLeft, ArrowRight, Bookmark, Bot, Box, Braces, Check, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, ChevronUp, CircleX, Clock, Code, Columns2, Copy, CornerDownLeft, createLucideIcon, Dices, Ellipsis, ExternalLink,
  FileText, FileCode, FlaskConical, GitBranch, Globe, GripVertical, Hash, Heading, House, KeyRound, Layers, List, ListChecks, ListStart, ListTree, Lock, LogOut, Maximize, Maximize2, Minimize2,
  MessageCircleQuestion, Minus, PackageOpen, PanelRight, Pencil, Play, Plus, Repeat, ScrollText, Search, Settings2, Sigma, SkipForward, Sparkles, Square, SquareFunction,
  StickyNote, ToggleLeft, Trash2, TriangleAlert, Type, Undo2, UserCheck, Variable, Workflow, X, Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ResourceIcon } from "@rightplace/ui";

const ICONS: Record<string, LucideIcon> = {
  ArrowLeft, ArrowRight, Bookmark, Bot, Box, Braces, Check, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, ChevronUp, CircleX, Clock, Code, Columns2, Copy, CornerDownLeft, Dices, Ellipsis, ExternalLink,
  File: FileText, FileCode, FlaskConical, GitBranch, Globe, GripVertical, Hash, Heading, House, KeyRound, Layers, List, ListChecks, ListStart, ListTree, Lock, LogOut, Maximize, Maximize2, Minimize2,
  MessageCircleQuestion, Minus, PackageOpen, PanelRight, Pencil, Play, Plus, Repeat, ScrollText, Search, Settings2, Sigma, SkipForward, Sparkles, Square, SquareFunction,
  StickyNote, ToggleLeft, Trash2, TriangleAlert, Type, Undo2, UserCheck, Variable, Workflow, X, Zap,
};

/** Nothing, as wide as a picture: in a menu the words of all rows begin at the same place. */
export const NO_ICON: LucideIcon = createLucideIcon("none", []);

/** The picture itself, for menus of RightPlace that draw it on their own. A name nobody knows is a plain box. */
export const iconOf = (name: string): LucideIcon => ICONS[name] ?? Box;

/** 16 by 16 unless `size` says something else. It never has a name for screen readers: the text or button around it has one. */
export function Icon({ name, size = 16, className }: { name: string; size?: number; className?: string }) {
  const classes = className ? `wf-icon ${className}` : "wf-icon";
  // The Resources of an Applet have the picture RightPlace shows for them everywhere.
  if (name.startsWith("resource:")) return <ResourceIcon resourceType={name.slice(9)} size={size} className={classes} />;
  const Picture = iconOf(name);
  return <Picture className={classes} size={size} strokeWidth={1.75} aria-hidden="true" focusable="false" />;
}
