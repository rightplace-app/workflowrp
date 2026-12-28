/**
 * Navigation atoms - breadcrumb state
 */

import { atom } from "jotai";
import type { ASTNode } from "../types";

// Breadcrumb types
export interface BreadcrumbItem {
  nodeKey: string;
  label: string;
  node: ASTNode | null;
}

export const breadcrumbAtom = atom([] as BreadcrumbItem[]);
